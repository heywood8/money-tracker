import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { LayoutAnimation, Platform, UIManager } from 'react-native';
import { getPendingNotifications } from '../services/PendingNotificationsDB';
import {
  processBankNotifications,
  resolvePendingNotification,
  dismissPendingNotification,
  resolveAtmTargetAccount,
} from '../services/notifications/processBankNotifications';
import { reconcilePendingNotifications } from '../services/notifications/duplicateOperations';
import { getAccountByCardMask } from '../services/AccountsDB';
import { resolveAccountBinding } from '../services/notifications/accountBindings';
import {
  readMerchantRules,
  seedSkipCategory,
  followSkipCategory,
  followDetailPayee,
} from '../services/notifications/skipCategoryChoice';
import { appEvents, EVENTS } from '../services/eventEmitter';
import useOnForeground from './useOnForeground';

// Enable LayoutAnimation on the classic Android renderer (a no-op on Fabric, where
// the New Architecture drives layout animations natively). Guarded so it never
// throws when the method is absent. Mirrors NotificationProcessingContentPanel.
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// A short ease so a card leaving the stack (accepted/dismissed) reads as a smooth
// collapse and the quick-add form below slides up, instead of an abrupt jump.
// Matches the settings review panel's CARD_COLLAPSE_ANIMATION timing.
// How long a foreground/pull refresh waits for the ingestion pass before it
// reads the queue anyway. The pass can wait on the network (exchange rates) or
// a GPS fix; a queued card must not wait with it, let alone on a pass that never
// returns. When it finishes late, the queue is read again behind it.
export const PIPELINE_WAIT_MS = 4000;

const CARD_LEAVE_ANIMATION = {
  duration: 220,
  create: { type: LayoutAnimation.Types.easeOut, property: LayoutAnimation.Properties.opacity },
  update: { type: LayoutAnimation.Types.easeInEaseOut },
  delete: { type: LayoutAnimation.Types.easeIn, property: LayoutAnimation.Properties.opacity },
};

/**
 * The type a suggestion will be booked as: the one the user switched the card to,
 * else the type the notification was parsed as. A parsed "expense" can really be a
 * transfer between the user's own accounts (a top-up of a savings account, a
 * payment to oneself), which the bank's wording cannot tell apart.
 *
 * @param {Object} item - the pending notification
 * @param {Object} [choice] - the card's editable choice
 * @returns {'expense'|'income'|'transfer'}
 */
export const getSuggestionType = (item, choice = {}) => choice.type || item.type;

/**
 * The first field a suggestion still needs before it can be booked, in the order
 * the card lays them out: 'account', then 'toAccount' for an ATM-withdrawal
 * transfer (a target distinct from the source) or 'category' for anything else.
 * Every expense and income needs a category: one booked without shows up as "?"
 * and falls out of every chart and budget. Null when nothing is missing.
 *
 * The review cards flash this field red on a Save tap that cannot book, as the
 * quick-add form does (see getQuickAddFlashField in OperationsScreen).
 *
 * @param {Object} item - the pending notification
 * @param {Object} [choice] - the card's editable choice
 * @returns {'account'|'toAccount'|'category'|null}
 */
export const getSuggestionMissingField = (item, choice = {}) => {
  if (choice.accountId == null) return 'account';
  if (getSuggestionType(item, choice) === 'transfer') {
    return choice.toAccountId == null || choice.toAccountId === choice.accountId ? 'toAccount' : null;
  }
  return choice.categoryId == null || choice.categoryId === '' ? 'category' : null;
};

/**
 * The message a screen reader announces for each field getSuggestionMissingField
 * can return, since the red flash alone says nothing to TalkBack.
 */
export const MISSING_FIELD_MESSAGE_KEYS = {
  account: 'account_required',
  toAccount: 'destination_account_required',
  category: 'category_required',
};

/**
 * Whether a suggestion is bookable with the user's current choice. The one gate
 * for both review surfaces (these cards and Settings → Notification processing),
 * checked against the editable `choice` rather than the raw item;
 * resolvePendingNotification refuses the same missing category.
 */
export const canSaveSuggestion = (item, choice = {}) => getSuggestionMissingField(item, choice) == null;

/**
 * Pending "suggested operations from notifications" for the main operations page.
 *
 * Mirrors the review queue shown in Settings → Notification processing, but as a
 * lightweight surface: it loads the queued items, keeps them in sync via the
 * app-wide RELOAD_ALL event (the ingestion pipeline emits it whenever it books or
 * enqueues something), and exposes per-item binding choices (account, category,
 * transfer target, custom label) plus save/dismiss/refresh actions for the
 * stacked binding cards rendered over the quick-add form.
 *
 * There is intentionally no polling here — the queue is re-read whenever the app
 * comes back to the foreground (where the pipeline also runs, via AppInitializer)
 * and on the pull-to-refresh gesture (refresh), so the main page stays cheap
 * while idle.
 *
 * Saving is non-blocking: on accept the card leaves the deck at once (revealing
 * the next suggestion, or the quick-add form) while the booking runs in the
 * background. The host injects `onOptimisticAdd(item, choice) => placeholderId`,
 * `onOptimisticSettle(placeholderId, operation)`, and
 * `onOptimisticRemove(placeholderId)` so the just-accepted operation appears in
 * the list immediately (carrying its own in-flight spinner), is swapped for the
 * persisted row once the write lands, or is rolled back on failure. All default
 * to no-ops, so the hook stays usable — and testable — standalone.
 *
 * `onCardSaved(item, choice, placeholderId)` is told of the card that is about to
 * leave, in the same pass, so that it can be shown on its way into its row.
 */
export default function usePendingOperationSuggestions({
  onOptimisticAdd = null,
  onOptimisticSettle = null,
  onOptimisticRemove = null,
  onCardSaved = null,
} = {}) {
  const [suggestions, setSuggestions] = useState([]);
  // Per-item "commit in flight" flags. The accepted card is hidden from the deck
  // (its operation now lives in the list) while its background write runs, and
  // repeat taps can't book duplicates. Kept until the item leaves the queue.
  const [committingIds, setCommittingIds] = useState({});
  // Per-item save-failure flags (e.g. no exchange rate for a cross-currency
  // booking), so the card can show an inline error instead of failing silently.
  const [saveErrors, setSaveErrors] = useState({});
  // Per-item chosen { accountId, categoryId, toAccountId, labelOverride,
  // labelDirty, secondaryLabels, skipCategoryBinding, skipCategoryLocked } keyed
  // by pending id — the editable bindings behind the inline review cards.
  // `labelDirty` marks a label the user has actually typed, so a best-effort
  // learned-label seed is never mistaken for a deliberate value.
  // `secondaryLabels` (held serialized, the label editor's own contract) belong
  // to this operation only: nothing seeds them, and nothing learns them.
  // `skipCategoryLocked` mirrors a merchant already flagged "don't bind to
  // category": the box is then ticked and cannot be unticked from the card.
  const [choices, setChoices] = useState({});
  // Mirror of `choices` so reload/accept can read the latest values without
  // depending on `choices` (which would re-create them on every keystroke).
  const choicesRef = useRef(choices);
  useEffect(() => { choicesRef.current = choices; }, [choices]);
  // Synchronous mirror of the in-flight set — state updates are async, so the
  // double-tap guard must not rely on `committingIds` alone.
  const savingRef = useRef(new Set());
  // pending id -> placeholder operation id, so a failed background write can roll
  // back the exact optimistic row it inserted.
  const optimisticIdsRef = useRef(new Map());
  // Guards async setters from firing after unmount.
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  // Monotonic token for reload runs. Two reloads are routinely in flight at
  // once — the foreground resync runs alongside the RELOAD_ALL the very pipeline
  // pass it awaits emits — and they take different paths through the DB, so the
  // one that started first can finish last. Only the newest run may publish, or
  // an older snapshot would write back over the queue as it now stands and hide
  // a suggestion until the next event.
  const reloadSeqRef = useRef(0);
  // Whether any reload has completed yet, and how many items the last one
  // published. Both exist for the log below rather than for behaviour.
  const readOnceRef = useRef(false);
  const lastPublishedCountRef = useRef(0);

  const reload = useCallback(async () => {
    const seq = reloadSeqRef.current + 1;
    reloadSeqRef.current = seq;
    const started = Date.now();
    try {
      // An empty queue is by far the common case — the deck is usually not
      // showing anything — and it has nothing to reconcile, no ATM target worth
      // resolving and no per-item lookups to do. Read it first and stop there:
      // this runs on every operation change, and the three queries below were
      // paid for a deck with nothing in it.
      const queued = await getPendingNotifications();
      if (!Array.isArray(queued) || queued.length === 0) {
        if (!mountedRef.current || seq !== reloadSeqRef.current) return;
        // Say so on the first read of a session and on each emptying — not on
        // every operation change, which is how often this path runs. An early
        // return that logged nothing at all is what left `[deck] mount reload`
        // with no line after it meaning either "the queue was empty" or "the
        // read threw before it got anywhere", and the 2026-09-19 export could
        // not be read past that fork.
        if (!readOnceRef.current || lastPublishedCountRef.current > 0) {
          console.log('[deck] reload empty', { seq, ms: Date.now() - started });
        }
        readOnceRef.current = true;
        lastPublishedCountRef.current = 0;
        setSuggestions((prev) => (prev.length === 0 ? prev : []));
        return;
      }

      // Drop any card the user has already recorded by hand before reading the
      // queue, so a matching operation makes its suggestion disappear at once.
      // Always, including right after an ingestion pass: that pass reconciles at
      // its start, so anything it went on to book is still queued here.
      const pruned = await reconcilePendingNotifications();
      const [items, atmAccount] = await Promise.all([
        // Re-read only when something was actually pruned; otherwise the queue
        // is exactly what was read a moment ago, so the pre-read above costs
        // nothing on this path either.
        pruned > 0 ? getPendingNotifications() : Promise.resolve(queued),
        resolveAtmTargetAccount().catch(() => null),
      ]);
      const list = Array.isArray(items) ? items : [];
      const atmId = atmAccount ? atmAccount.id : null;
      console.log('[deck] reload read', { seq, pending: list.length, pruned, ms: Date.now() - started });
      // Read each merchant's rule once for two things. The custom-name field is
      // pre-filled with any override already learned for the merchant; a field the
      // user has edited (labelDirty) is authoritative and never overwritten, while
      // other cards pick up a name just learned on a sibling. The rule's "don't
      // bind to category" flag locks that card's checkbox. On a transient lookup
      // failure keep the card's current values rather than blanking them — both
      // are best-effort seeds, and the save path re-checks the flag itself.
      const prevChoices = choicesRef.current;
      const rules = await readMerchantRules(list);
      const ruleSeeds = list.map((item, i) => {
        const existing = prevChoices[item.id];
        const rule = rules[i];
        const current = {
          label: existing?.labelOverride ?? '',
          skipCategory: existing?.skipCategoryLocked ?? false,
        };
        // No merchant, or the lookup failed: keep the card as it stands.
        if (!item.merchant || rule === undefined) return current;
        return {
          label: existing?.labelDirty ? current.label : (rule?.labelOverride || ''),
          skipCategory: !!rule?.skipCategory,
        };
      });
      // Re-resolve the account for any item the pipeline enqueued without one: a
      // binding created (or made matchable) after the item was queued should
      // backfill its account instead of leaving the field blank. A card item
      // re-resolves via its card mask; a card-less item (SBP / account-level, no
      // mask) re-resolves via the learned (source app + currency) binding — so
      // binding one sibling unblocks the rest of the queued batch.
      const resolvedAccountIds = await Promise.all(
        list.map((item) => {
          if (item.accountId != null) return Promise.resolve(item.accountId);
          if (item.cardMask) {
            return getAccountByCardMask(item.cardMask)
              .then((account) => (account ? account.id : null))
              .catch(() => null);
          }
          return resolveAccountBinding(item.packageName, item.currency)
            .then((account) => (account ? account.id : null))
            .catch(() => null);
        }),
      );
      if (!mountedRef.current || seq !== reloadSeqRef.current) {
        console.log('[deck] reload discarded', {
          seq, latest: reloadSeqRef.current, mounted: mountedRef.current, pending: list.length,
        });
        return;
      }
      console.log('[deck] reload publish', { seq, count: list.length, ids: list.map((item) => item.id) });
      readOnceRef.current = true;
      lastPublishedCountRef.current = list.length;
      setSuggestions(list);
      // Seed choices with any suggested account/category, the bound ATM target
      // for transfers, and the learned label.
      setChoices((prev) => {
        const next = { ...prev };
        list.forEach((item, i) => {
          const learned = ruleSeeds[i].label;
          const skipLocked = ruleSeeds[i].skipCategory;
          const resolvedAccountId = resolvedAccountIds[i];
          const existing = next[item.id];
          if (!existing) {
            next[item.id] = {
              accountId: item.accountId ?? resolvedAccountId ?? null,
              categoryId: item.categoryId ?? null,
              toAccountId: item.type === 'transfer' ? atmId : null,
              labelOverride: learned,
              labelDirty: false,
              secondaryLabels: '',
              ...seedSkipCategory(skipLocked),
              ...(item.detailPayee ? { detailPayee: item.detailPayee } : {}),
            };
            return;
          }
          let updated = existing;
          // Backfill a transfer target the user hasn't set yet with the now-bound
          // ATM cash account, so a target learned after this card first appeared
          // (e.g. by saving a sibling ATM card) unblocks Save without a re-pick.
          if (item.type === 'transfer' && existing.toAccountId == null && atmId != null) {
            updated = { ...updated, toAccountId: atmId };
          }
          // Backfill an unresolved account with one now matched from the card mask
          // (a binding created after this card first appeared), mirroring the ATM
          // target backfill. Never overrides an account already chosen/suggested.
          if (existing.accountId == null && resolvedAccountId != null) {
            updated = { ...updated, accountId: resolvedAccountId };
          }
          // Refresh a non-edited label with the latest learned name (e.g. a
          // sibling just renamed this shop); never touch a field being edited.
          if (!existing.labelDirty && learned !== existing.labelOverride) {
            updated = { ...updated, labelOverride: learned };
          }
          // Follow the merchant's "don't bind" flag if it changed under the card
          // (a sibling's save, or Settings lifting it).
          updated = followDetailPayee(followSkipCategory(updated, item, skipLocked), item);
          if (updated !== existing) next[item.id] = updated;
        });
        return next;
      });
    } catch (error) {
      // Non-fatal (e.g. storage not ready) — keep the last known state, but say
      // so: a queue that never reaches the deck has looked exactly like this.
      console.warn('[deck] reload failed', { seq, ms: Date.now() - started, error: String(error?.message || error) });
    }
  }, []);

  /** Patch one item's binding choice (account, category, target, label). */
  const setChoice = useCallback((id, patch) => {
    setChoices((prev) => {
      const merged = { ...prev[id], ...patch };
      // A typed label is authoritative from now on — mark it so reload never
      // re-seeds it from the learned merchant label (and a cleared field stays
      // cleared instead of being refilled).
      if ('labelOverride' in patch) merged.labelDirty = true;
      return { ...prev, [id]: merged };
    });
    // Editing a card clears its stale save-error banner.
    setSaveErrors((prev) => {
      if (!prev[id]) return prev;
      const next = { ...prev };
      delete next[id];
      return next;
    });
  }, []);

  // Initial load, then stay in sync with every app-wide data change: the
  // ingestion pipeline and the settings review panel both emit RELOAD_ALL after
  // enqueueing/booking/dismissing notifications. OPERATION_CHANGED (emitted when
  // the user adds/edits/deletes an operation by hand) also triggers a reload so a
  // just-entered operation prunes its matching suggestion from the deck at once.
  useEffect(() => {
    console.log('[deck] mount reload');
    reload();
    // Wrap so an event payload is never read as reload's options argument.
    const onEvent = (event) => () => {
      console.log('[deck] event reload', { event });
      reload();
    };
    const offReloadAll = appEvents.on(EVENTS.RELOAD_ALL, onEvent('RELOAD_ALL'));
    const offOperationChanged = appEvents.on(EVENTS.OPERATION_CHANGED, onEvent('OPERATION_CHANGED'));
    return () => {
      offReloadAll();
      offOperationChanged();
    };
  }, [reload]);

  // Drop save flags and choices for items that left the queue (accepted or
  // dismissed — possibly from the settings panel), so the maps only track live
  // cards.
  useEffect(() => {
    const live = new Set(suggestions.map((s) => s.id));
    const prune = (prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      let changed = false;
      const next = {};
      keys.forEach((id) => {
        if (live.has(id)) next[id] = prev[id];
        else changed = true;
      });
      return changed ? next : prev;
    };
    setCommittingIds(prune);
    setChoices(prune);
    setSaveErrors(prune);
  }, [suggestions]);

  // The deck shows only suggestions that aren't mid-commit: an accepted card is
  // hidden the instant its background write starts, so the next suggestion (or the
  // quick-add form, when the queue empties) surfaces without waiting on the write.
  const visibleSuggestions = useMemo(
    () => suggestions.filter((s) => !committingIds[s.id]),
    [suggestions, committingIds],
  );

  /**
   * Pull-to-refresh entry point: re-run the ingestion pipeline (a no-op when the
   * feature is disabled; already-seen notifications are skipped) and reload the
   * queue. Operations created by the run surface via its RELOAD_ALL emit.
   */
  const refresh = useCallback(async (reason = 'manual') => {
    const started = Date.now();
    console.log('[deck] refresh start', { reason });
    let settled = false;
    const pass = processBankNotifications()
      .then((summary) => {
        settled = true;
        console.log('[deck] pipeline done', {
          ms: Date.now() - started,
          created: summary?.created ?? null,
          pending: summary?.pending ?? null,
          skipped: summary?.skipped ?? null,
        });
      })
      .catch((error) => {
        // Ingestion failure is non-fatal — still reload whatever is queued.
        settled = true;
        console.warn('[deck] pipeline failed', { ms: Date.now() - started, error: String(error?.message || error) });
      });
    // The queue is read after the pass, but never held hostage by it: a pass
    // stuck on the network or a lock would otherwise keep a queued card off the
    // screen for as long as it stays stuck. Past the wait the queue is read as it
    // stands, and read again once the pass does finish.
    await Promise.race([
      pass,
      new Promise((resolve) => { setTimeout(resolve, PIPELINE_WAIT_MS); }),
    ]);
    if (!settled) {
      console.warn('[deck] pipeline still running, reading the queue without it', { ms: Date.now() - started });
      pass.then(() => reload());
    }
    // Reconcile before publishing, even though the pass just reconciled: it does
    // so at its *start*, before it books anything, so a row the pass has since
    // made redundant — it auto-created the same transaction, or the user recorded
    // it by hand while away — is still in the queue this read sees. Publishing it
    // put a card on screen that the next reconciling reload then took away, which
    // on the foreground path is a card that appears and vanishes half a second
    // later.
    await reload();
  }, [reload]);

  // Re-read the queue whenever the app comes back to the foreground.
  //
  // RELOAD_ALL is a live event, and everything that fills the queue while the
  // user is away fires it somewhere this hook cannot hear: the background task
  // runs in its own headless JS context, and the foreground pass AppInitializer
  // starts on the same transition stays silent when that task has already marked
  // those notifications seen (nothing booked, nothing queued, nothing pruned —
  // so nothing emitted). Screens stay mounted for the whole session, so there is
  // no remount to re-read the queue either: without this the deck would keep
  // showing the queue as it stood when the app was opened, and a card sitting in
  // the review queue would never reach the operations page at all.
  //
  // Runs the pipeline rather than only re-reading: overlapping calls share one
  // run, so this joins the pass AppInitializer just started instead of racing it,
  // and the reload then sees whatever that pass queued.
  useOnForeground(useCallback(() => {
    // The reason rides on the one line the refresh already logs: a separate
    // "foreground refresh" said nothing `refresh start` did not, and the log is
    // a 500-entry ring buffer that a duplicate per app-open is measured against.
    refresh('foreground');
  }, [refresh]));

  /**
   * Book the suggestion with the bindings the user picked (or the seeded
   * defaults): type, account, category, transfer target, custom label, plus any
   * secondary labels for this operation. No-ops while the choice is still
   * invalid. The card never gets here with one: its Save tap flashes the
   * missing field instead (getSuggestionMissingField).
   *
   * `overrides` patches the choice for this save only, read synchronously: the
   * card passes a secondary label still being typed, which it flushed on Save and
   * which the state update it also fired has not yet reached `choicesRef` for.
   * An overridden name counts as typed, as it would through setChoice.
   */
  const accept = useCallback(async (item, overrides = null) => {
    const stored = choicesRef.current[item.id] || {};
    const choice = overrides
      ? { ...stored, ...overrides, ...('labelOverride' in overrides ? { labelDirty: true } : {}) }
      : stored;
    if (!canSaveSuggestion(item, choice)) return;
    if (savingRef.current.has(item.id)) return;
    savingRef.current.add(item.id);

    // Optimistically drop the operation into the list so the user can act on the
    // next suggestion immediately; its row shows an in-flight spinner until the
    // background write lands. Track the placeholder id so a failure can roll back
    // the exact row it inserted.
    let optimisticId = null;
    if (onOptimisticAdd) {
      try {
        optimisticId = onOptimisticAdd(item, choice);
      } catch (error) {
        optimisticId = null;
      }
    }
    if (optimisticId != null) optimisticIdsRef.current.set(item.id, optimisticId);

    // Hide the card from the deck (it now lives in the list) and clear any stale
    // error, revealing the next suggestion — or the quick-add form — beneath it.
    try {
      onCardSaved?.(item, choice, optimisticId);
    } catch (error) {
      // Only the way the card leaves: the save goes on without it.
      console.warn('[usePendingOperationSuggestions] Failed to show the card leaving:', error);
    }
    LayoutAnimation.configureNext(CARD_LEAVE_ANIMATION);
    setCommittingIds((prev) => ({ ...prev, [item.id]: true }));
    setSaveErrors((prev) => {
      if (!prev[item.id]) return prev;
      const next = { ...prev };
      delete next[item.id];
      return next;
    });

    try {
      const resolveChoices = {
        // Sent only when the user changed it: the resolver otherwise books the
        // type the notification was parsed as.
        ...(choice.type && choice.type !== item.type ? { type: choice.type } : {}),
        accountId: choice.accountId,
        categoryId: choice.categoryId || null,
        toAccountId: choice.toAccountId ?? null,
      };
      // Only override the label when the user actually typed one. Otherwise omit
      // it so the resolver applies (and preserves) the learned merchant label at
      // resolve time — sending a best-effort-seeded value would, on a failed seed
      // lookup, book the raw shop name and wipe the learned label.
      if (choice.labelDirty) {
        resolveChoices.labelOverride = choice.labelOverride ?? '';
      }
      // Secondary labels are this operation's alone (never learned), so there is
      // no learned value to protect: whatever the card holds is booked.
      if (choice.secondaryLabels) {
        resolveChoices.secondaryLabels = choice.secondaryLabels;
      }
      if (choice.skipCategoryBinding) {
        resolveChoices.skipCategoryBinding = true;
      }
      const created = await resolvePendingNotification(item.id, resolveChoices);
      // Booked: swap the placeholder for the persisted row deterministically, so a
      // silently-failing RELOAD_ALL reload can't strand a permanent spinner (and
      // the exact booked amount replaces the offline estimate at once). Roll back
      // instead if nothing was created (the pending row had already vanished).
      const placeholderId = optimisticIdsRef.current.get(item.id);
      optimisticIdsRef.current.delete(item.id);
      if (placeholderId != null) {
        if (created && onOptimisticSettle) onOptimisticSettle(placeholderId, created);
        else if (!created && onOptimisticRemove) onOptimisticRemove(placeholderId);
      }
      // Drop the item from the queue so the card is gone even if the reload below
      // (which swallows its own errors) can't reach the DB; pruning then clears
      // its committing flag and choices.
      if (mountedRef.current) {
        setSuggestions((prev) => prev.filter((s) => s.id !== item.id));
      }
      // resolve emits RELOAD_ALL, but reload explicitly so the stack reconciles
      // with the DB even if no listener chain is mounted (and to keep tests direct).
      await reload();
    } catch (error) {
      // The save failed (e.g. no exchange rate for a cross-currency booking) —
      // roll back the placeholder row, un-hide the card, and surface an inline
      // error so the user can adjust their choices and retry instead of losing the
      // suggestion into a silent void.
      const placeholderId = optimisticIdsRef.current.get(item.id);
      optimisticIdsRef.current.delete(item.id);
      if (placeholderId != null && onOptimisticRemove) {
        try {
          onOptimisticRemove(placeholderId);
        } catch (removeError) {
          // Best-effort rollback — a stuck placeholder is preferable to a throw here.
        }
      }
      if (mountedRef.current) {
        LayoutAnimation.configureNext(CARD_LEAVE_ANIMATION);
        setCommittingIds((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
        setSaveErrors((prev) => ({ ...prev, [item.id]: true }));
      }
    } finally {
      savingRef.current.delete(item.id);
    }
  }, [reload, onOptimisticAdd, onOptimisticSettle, onOptimisticRemove, onCardSaved]);

  /** Dismiss a suggestion without creating an operation. */
  const dismiss = useCallback(async (item) => {
    try {
      await dismissPendingNotification(item.id);
    } catch (error) {
      // Row still exists; leave the card in place. Log so a persistent failure
      // (rather than a silently unresponsive Dismiss) is diagnosable.
      console.warn('[usePendingOperationSuggestions] Failed to dismiss suggestion:', error);
      return;
    }
    // Animate the removal so the card collapses and the form below slides up.
    LayoutAnimation.configureNext(CARD_LEAVE_ANIMATION);
    await reload();
  }, [reload]);

  return {
    suggestions: visibleSuggestions,
    committingIds,
    saveErrors,
    choices,
    setChoice,
    reload,
    refresh,
    accept,
    dismiss,
  };
}
