import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  View,
  StyleSheet,
  ActivityIndicator,
  RefreshControl,
  LayoutAnimation,
  Platform,
  UIManager,
  AccessibilityInfo,
} from 'react-native';
import { Text } from 'react-native-paper';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { useAccountsData } from '../contexts/AccountsDataContext';
import { useCategories } from '../contexts/CategoriesContext';
import SimplePicker from './SimplePicker';
import FormInput from './FormInput';
import FormScrollView from './FormScrollView';
import SwipeActionRow from './SwipeActionRow';
import Tappable from './Tappable';
import LabelInput from './operations/LabelInput';
import CategoryGridSelector from './CategoryGridSelector';
import SkipCategoryBindingToggle from './SkipCategoryBindingToggle';
import { getCategoryDisplayName } from '../utils/categoryUtils';
import { NotificationFeedRow, formatDescriptorAmount } from './NotificationsContentPanel';
import AppAvatar from './notifications/AppAvatar';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, HORIZONTAL_PADDING, SPACING } from '../styles/designTokens';
import { ensureCustomTemplatesLoaded } from '../services/notifications/customTemplates';
import {
  isBankNotificationsEnabled,
  processBankNotifications,
  resolvePendingNotification,
  dismissPendingNotification,
  reAddNotification,
  resolveAtmTargetAccount,
} from '../services/notifications/processBankNotifications';
import { itemRequiresCategory, parseBankNotification } from '../services/notifications/parseBankNotification';
import { createChargeDetails } from '../services/notifications/chargeDetails';
import { appDisplayName } from '../services/notifications/appLabels';
import { getSuggestionMissingField, MISSING_FIELD_MESSAGE_KEYS } from '../hooks/usePendingOperationSuggestions';
import useFieldFlash from '../hooks/useFieldFlash';
import {
  getHiddenPackages,
  registerSeenPackages,
  filterNotificationsByApp,
  hidePackage,
} from '../services/notifications/notificationFilters';
import { getPendingNotifications } from '../services/PendingNotificationsDB';
import { reconcilePendingNotifications } from '../services/notifications/duplicateOperations';
import {
  readMerchantRules,
  seedSkipCategory,
  followSkipCategory,
  followDetailPayee,
} from '../services/notifications/skipCategoryChoice';
import { getRecentNotifications } from '../services/NotificationAccess';
import { normalizeMerchantLabel, hasLabel, parseLabels } from '../utils/labelUtils';
import { cardMasksMatch, parseCardMasks } from '../utils/cardMask';
import { localDateOf, todayLocalDate } from '../utils/dateUtils';
import { withAlpha } from '../utils/colorUtils';
import useLabelSuggestions from '../hooks/useLabelSuggestions';
import * as Currency from '../services/currency';
import { startTrace } from '../services/perfTrace';
import { BUTTON_PILL, BUTTON_TEXT, CARD_SURFACE, LIST_GROUP, SECTION_LABEL } from '../styles/componentStyles';
import EmptyState from './EmptyState';

// How often the panel silently re-runs the pipeline and reloads its lists so
// newly-arrived notifications surface on their own, without a manual pull.
const AUTO_REFRESH_MS = 3000;

// Enable LayoutAnimation on the classic Android renderer. It is a no-op on Fabric
// (the New Architecture drives layout animations natively), and the guard keeps it
// from throwing when the method is absent.
if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

// A short ease used when a review card collapses into its "Adding…" state and when
// the finished card leaves the queue, so a save reads as a smooth transition
// instead of an abrupt jump. Kept snappy to match the app's other 200–260ms moves.
const CARD_COLLAPSE_ANIMATION = {
  duration: 220,
  create: { type: LayoutAnimation.Types.easeOut, property: LayoutAnimation.Properties.opacity },
  update: { type: LayoutAnimation.Types.easeInEaseOut },
  delete: { type: LayoutAnimation.Types.easeIn, property: LayoutAnimation.Properties.opacity },
};

/**
 * "Notification processing" settings subpanel — the main view.
 *
 * Shows two things:
 *   1. Review queue: notifications that parsed as bank transactions but couldn't
 *      be matched automatically, each with an account + category picker.
 *   2. Recent notifications: the raw feed the listener has captured, with the
 *      bank-parseable ones highlighted (see NotificationCard). The feed is
 *      filtered by the per-app filters the user manages from the "Filters" menu
 *      (the panel's Filters tab), so hidden apps don't clutter the list.
 *
 * The "process bank notifications" switch sits above the tabs (NotificationPanel);
 * the notification-access permission is on the Filters tab, the last one.
 *
 * The panel owns all of its async state so the host screen only has to mount it.
 */
export default function NotificationProcessingContentPanel({ active = true, onCreateTemplate = null, bottomInset = 0 }) {
  const { colors } = useThemeColors();
  const { t, language } = useLocalization();
  const { accounts } = useAccountsData();
  const { categories } = useCategories();

  const [loading, setLoading] = useState(true);
  const [processing, setProcessing] = useState(false);
  const [pending, setPending] = useState([]);
  const [recent, setRecent] = useState([]);
  const [hidden, setHidden] = useState([]);
  // Per-item chosen { accountId, categoryId, toAccountId, labelOverride,
  // secondaryLabels, skipCategoryBinding, skipCategoryLocked } keyed by pending id.
  // `toAccountId` is only used by transfer items (ATM withdrawals);
  // `skipCategoryLocked` mirrors a merchant already flagged "don't bind to
  // category" (its box stays ticked). `secondaryLabels` (held serialized, the
  // label editor's contract) belong to this operation only: never seeded from the
  // merchant's binding, never learned into it.
  const [choices, setChoices] = useState({});
  // Per-recent-card re-add feedback: key -> 'loading' | 'created' | 'pending'.
  const [reAddState, setReAddState] = useState({});
  // Per-review-card save state: pending id -> true while its save is in flight.
  // A card mid-save collapses into a compact "Adding…" row and drops its action
  // buttons, so a slow save can't be double-tapped into duplicate operations.
  const [savingIds, setSavingIds] = useState({});
  // Each review card's secondary-label editor, by pending id, so Save can commit
  // a label still being typed (see handleSave).
  const secondaryLabelRefs = useRef({});
  // Review cards whose "name and labels" fields are unfolded, by pending id.
  // Folded by default: most cards are saved with the learned name as it is, and
  // two text fields with their help lines were half of every card's height.
  const [openDetails, setOpenDetails] = useState({});
  // Mirror of `choices` so reloadPending can read the latest values without
  // taking `choices` as a dependency (which would re-create it on every keystroke).
  const choicesRef = useRef(choices);
  useEffect(() => { choicesRef.current = choices; }, [choices]);
  // Guards async setters from firing after unmount — the panel is remounted
  // when the notification panel closes or the template editor takes over.
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);
  // Keys of recent-feed cards already shown. New keys (notifications captured
  // after the panel opened) animate in; the initial batch is seeded silently so
  // opening the panel doesn't fire a flurry of animations. `null` until seeded.
  const seenRecentKeys = useRef(null);
  // Guards the auto-refresh timer so a slow run can't overlap the next tick.
  const autoRefreshingRef = useRef(false);

  const accountItems = accounts.map((a) => ({
    label: a.name,
    subLabel: a.currency,
    value: a.id,
  }));

  const reloadPending = useCallback(async ({ reconcile = true } = {}) => {
    // Drop any queued item the user has already recorded by hand so it never
    // shows as something still needing review. Skipped when the caller just ran
    // the pipeline (which already reconciled the queue).
    if (reconcile) await reconcilePendingNotifications();
    const items = await getPendingNotifications();
    // The bound cash account pre-fills the target picker on transfer (ATM) items.
    let atmAccount = null;
    try {
      atmAccount = await resolveAtmTargetAccount();
    } catch (error) {
      atmAccount = null;
    }
    const atmId = atmAccount ? atmAccount.id : null;
    const prevChoices = choicesRef.current;
    // Read each merchant's rule for two things: the learned name that pre-fills
    // the custom-name field, and the "don't bind to category" flag that locks the
    // card's checkbox. The flag can flip under a card at any time (a sibling save,
    // or the Bindings tab next door), so every merchant is looked up, not just
    // the still-blank cards — once per distinct merchant, however many of its
    // notifications are queued. A failed lookup keeps the card as it is.
    const rules = await readMerchantRules(items);
    const ruleSeeds = items.map((item, i) => {
      const rule = rules[i];
      if (rule === undefined) {
        return { label: null, skipCategory: prevChoices[item.id]?.skipCategoryLocked ?? false };
      }
      return { label: rule?.labelOverride || null, skipCategory: !!rule?.skipCategory };
    });
    if (!mountedRef.current) return;
    setPending(items);
    // Seed choices with any suggested account/category/target and learned label.
    setChoices((prev) => {
      const next = { ...prev };
      items.forEach((item, i) => {
        const learned = ruleSeeds[i].label ?? '';
        const skipLocked = ruleSeeds[i].skipCategory;
        if (!next[item.id]) {
          next[item.id] = {
            accountId: item.accountId ?? null,
            categoryId: item.categoryId ?? null,
            // Transfer (ATM) items pre-fill the target with the bound cash account.
            toAccountId: item.type === 'transfer' ? atmId : null,
            labelOverride: learned,
            // The name as the card filled it in, to tell it from one the user typed.
            labelSeed: learned,
            secondaryLabels: '',
            ...seedSkipCategory(skipLocked),
            ...(item.detailPayee ? { detailPayee: item.detailPayee } : {}),
          };
          return;
        }
        // A charge that has just been given its payee stops being called what the
        // bank's gateway is called, unless the user typed the name.
        const renamed = item.detailPayee && next[item.id].detailPayee !== item.detailPayee;
        if (renamed && next[item.id].labelOverride === (next[item.id].labelSeed ?? '')) {
          next[item.id] = { ...next[item.id], labelOverride: learned, labelSeed: learned };
        }
        if (learned && !next[item.id].labelOverride) {
          // A sibling save just learned this shop's name — surface it on a
          // still-blank card without clobbering a value the user is editing.
          next[item.id] = { ...next[item.id], labelOverride: learned, labelSeed: learned };
        }
        // Follow the merchant's "don't bind" flag if it changed under the card
        // (a sibling's save, or the Bindings tab lifting it).
        next[item.id] = followDetailPayee(followSkipCategory(next[item.id], item, skipLocked), item);
      });
      return next;
    });
  }, []);

  const reloadRecent = useCallback(async () => {
    const items = await getRecentNotifications();
    const list = Array.isArray(items) ? items : [];
    // Remember which apps we've seen so they appear in the Filters list, and
    // refresh the hidden set so the feed reflects the latest filter choices.
    await registerSeenPackages(list.map((n) => n.packageName));
    const hiddenList = await getHiddenPackages();
    if (!mountedRef.current) return;
    setRecent(list);
    setHidden(Array.isArray(hiddenList) ? hiddenList : []);
  }, []);

  const handleRefresh = useCallback(async () => {
    setProcessing(true);
    try {
      const ran = await isBankNotificationsEnabled();
      if (ran) {
        await processBankNotifications();
      }
      // Skip a redundant reconcile when the pipeline just performed one.
      await Promise.all([reloadPending({ reconcile: !ran }), reloadRecent()]);
    } finally {
      if (mountedRef.current) setProcessing(false);
    }
  }, [reloadPending, reloadRecent]);

  // Silent variant of handleRefresh for the auto-refresh timer: same work, but no
  // RefreshControl spinner and guarded against overlapping runs.
  const runSilentRefresh = useCallback(async () => {
    if (autoRefreshingRef.current) return;
    autoRefreshingRef.current = true;
    try {
      const ran = await isBankNotificationsEnabled();
      if (ran) {
        await processBankNotifications();
      }
      if (mountedRef.current) await Promise.all([reloadPending({ reconcile: !ran }), reloadRecent()]);
    } catch (error) {
      // Non-fatal; keep the last good data until the next tick.
    } finally {
      autoRefreshingRef.current = false;
    }
  }, [reloadPending, reloadRecent]);

  // On mount: put the feed on screen from what is already on the device, then
  // run the ingestion pass behind it.
  //
  // The panel used to await processBankNotifications() before its first render,
  // so the spinner covered work that has nothing to do with *showing*
  // notifications: a best-effort GPS fix (bounded at 8 s), a live exchange-rate
  // lookup per foreign-currency charge, and a database sweep per notification.
  // The messages themselves arrived on the phone long ago and reading them is a
  // SharedPreferences lookup, so displaying them never needed to wait on any of
  // it — which is exactly why the wait had no visible cause. Ingestion still
  // runs, a tick later, and its results land through the same reload the
  // auto-refresh timer uses.
  useEffect(() => {
    (async () => {
      const trace = startTrace('notifications.panel-open');
      setLoading(true);
      try {
        // Every card in the feed parses itself as it renders, and that parse
        // reads the user's templates from a synchronous cache. Load it before
        // the first render — otherwise a notification only a template can read
        // would draw as unrecognized until something else happened to populate
        // the cache. Runs regardless of the feature toggle: the feed and its
        // highlighting are shown either way.
        await ensureCustomTemplatesLoaded();
        trace.mark('templates');
        // Skip the reconcile sweep here: the pass started below opens with one,
        // and this load exists to paint, not to be right about a queued item a
        // second before that pass is.
        await Promise.all([reloadPending({ reconcile: false }), reloadRecent()]);
        trace.mark('lists');
      } catch (error) {
        // Non-fatal; show whatever loaded.
      } finally {
        if (mountedRef.current) setLoading(false);
        trace.end();
      }
      if (mountedRef.current) runSilentRefresh();
    })();
  }, [reloadPending, reloadRecent, runSilentRefresh]);

  // Auto-refresh every AUTO_REFRESH_MS once the initial load has finished, so
  // notifications arriving while the panel is open surface without a manual pull.
  // Only while this is the showing tab: the page stays mounted behind the
  // panel's pager, and a feed nobody is looking at should not be re-running the
  // pipeline every three seconds.
  useEffect(() => {
    if (loading || !active) return undefined;
    const intervalId = setInterval(runSilentRefresh, AUTO_REFRESH_MS);
    return () => clearInterval(intervalId);
  }, [active, loading, runSilentRefresh]);

  // Coming back to the tab shows whatever the paused timer missed straight
  // away, rather than after up to another AUTO_REFRESH_MS.
  const wasActiveRef = useRef(active);
  useEffect(() => {
    if (active && !wasActiveRef.current) runSilentRefresh();
    wasActiveRef.current = active;
  }, [active, runSilentRefresh]);

  const setChoice = useCallback((id, patch) => {
    setChoices((prev) => ({ ...prev, [id]: { ...prev[id], ...patch } }));
  }, []);

  // Labels already in use, for the secondary-label editors' autocomplete. Read
  // only while a card that shows the editor (anything but a transfer) is queued.
  const hasLabelEditor = pending.some((item) => item.type !== 'transfer');
  const labelSuggestions = useLabelSuggestions(null, hasLabelEditor);

  // Drop save flags for cards that have left the queue (saved or dismissed) so the
  // map only ever tracks cards still on screen.
  useEffect(() => {
    setSavingIds((prev) => {
      const keys = Object.keys(prev);
      if (keys.length === 0) return prev;
      const live = new Set(pending.map((p) => p.id));
      let changed = false;
      const next = {};
      keys.forEach((id) => {
        if (live.has(id)) next[id] = prev[id];
        else changed = true;
      });
      return changed ? next : prev;
    });
  }, [pending]);

  // Save stays tappable, as the quick-add form's add button does: a tap with a
  // field still missing flashes that field red on its card instead of booking.
  const [flashingFields, flashField] = useFieldFlash();

  const handleSave = useCallback(async (item) => {
    // Commit a secondary label still being typed: tapping Save neither blurs the
    // field nor waits for the state update the commit fires, so the flushed set
    // is merged into this save directly.
    const editor = secondaryLabelRefs.current[item.id];
    const flushed = editor ? editor.flush() : null;
    const stored = choices[item.id] || {};
    const choice = flushed != null ? { ...stored, secondaryLabels: flushed } : stored;
    // An account and a category, or a distinct target account for a transfer.
    const missing = getSuggestionMissingField(item, choice);
    if (missing) {
      flashField(item.id, missing);
      AccessibilityInfo.announceForAccessibility(t(MISSING_FIELD_MESSAGE_KEYS[missing]));
      return;
    }
    // Ignore repeat taps while this item's save is already running.
    if (savingIds[item.id]) return;

    // Collapse the card into an "Adding…" state right away so the save feels
    // instant while resolve runs in the background. Dropping the Save button
    // from the tree, together with the guard above, stops a second tap from
    // booking a duplicate operation during the save.
    LayoutAnimation.configureNext(CARD_COLLAPSE_ANIMATION);
    setSavingIds((prev) => ({ ...prev, [item.id]: true }));

    try {
      await resolvePendingNotification(item.id, {
        accountId: choice.accountId,
        categoryId: choice.categoryId || null,
        toAccountId: choice.toAccountId ?? null,
        // Send the field verbatim (string, possibly blank) so resolve treats it as
        // authoritative — a cleared field reverts to the raw shop name.
        labelOverride: choice.labelOverride ?? '',
        // This operation's own labels, booked after the name and never learned.
        ...(choice.secondaryLabels ? { secondaryLabels: choice.secondaryLabels } : {}),
        skipCategoryBinding: !!choice.skipCategoryBinding,
      });
      // The pending row is deleted now; reloading drops the collapsed card from
      // the queue (the effect above prunes its stale saving flag).
      LayoutAnimation.configureNext(CARD_COLLAPSE_ANIMATION);
      await reloadPending();
    } catch (error) {
      // The save failed (e.g. no exchange rate for a cross-currency booking) —
      // expand the card again so the user can retry or adjust their choices.
      if (mountedRef.current) {
        LayoutAnimation.configureNext(CARD_COLLAPSE_ANIMATION);
        setSavingIds((prev) => {
          const next = { ...prev };
          delete next[item.id];
          return next;
        });
      }
    }
  }, [choices, flashField, reloadPending, savingIds, t]);

  const handleDismiss = useCallback(async (item) => {
    await dismissPendingNotification(item.id);
    await reloadPending();
  }, [reloadPending]);

  // Re-add an already-processed bank notification from the recent feed. Shows a
  // brief spinner, then created/queued feedback, and refreshes the review queue.
  const handleReAdd = useCallback(async (notification, key) => {
    setReAddState((prev) => ({ ...prev, [key]: 'loading' }));
    try {
      const result = await reAddNotification(notification);
      const outcome = result.created > 0 ? 'created' : result.pending > 0 ? 'pending' : undefined;
      await reloadPending();
      if (!mountedRef.current) return;
      setReAddState((prev) => ({ ...prev, [key]: outcome }));
    } catch (error) {
      if (mountedRef.current) {
        setReAddState((prev) => {
          const next = { ...prev };
          delete next[key];
          return next;
        });
      }
    }
  }, [reloadPending]);

  // Deactivate an app straight from the recent feed: swiping a card left reveals
  // a "Hide" action that filters out every notification from that app. Hiding
  // updates the local set immediately so the swiped card (and its siblings from
  // the same app) drop out of the feed at once, without waiting for a refresh.
  const handleDeactivateApp = useCallback(async (packageName) => {
    if (!packageName) return;
    try {
      const next = await hidePackage(packageName);
      if (mountedRef.current) setHidden(Array.isArray(next) ? next : []);
    } catch (error) {
      // Non-fatal; the next silent refresh reconciles the hidden set from storage.
    }
  }, []);

  // Hand a notification to the template editor, along with the rest of the feed
  // so the editor can report how much of it a draft template would also read.
  // `recent` (not the filtered view) is passed on purpose: the match-rate should
  // measure the app's real traffic, not what the app filters happen to show.
  const handleCreateTemplate = useCallback((notification) => {
    if (!onCreateTemplate) return;
    onCreateTemplate(notification, recent);
  }, [onCreateTemplate, recent]);

  const renderDeactivateAction = useCallback((packageName) => (
    <Tappable
      testID={`deactivate-app-${packageName}`}
      style={[styles.swipeDeactivate, { backgroundColor: colors.delete }]}
      onPress={() => handleDeactivateApp(packageName)}
      accessibilityRole="button"
      accessibilityLabel={t('notification_filter_hide') || 'Hide'}
      accessibilityHint={t('notification_filter_hide_app') || 'Hide notifications from this app'}
    >
      <Ionicons name="notifications-off" size={20} color="#ffffff" />
      <Text style={styles.swipeDeactivateText} numberOfLines={1}>
        {t('notification_filter_hide') || 'Hide'}
      </Text>
    </Tappable>
  ), [colors.delete, handleDeactivateApp, t]);

  // The feed, with hidden apps filtered out.
  const visibleRecent = useMemo(
    () => filterNotificationsByApp(recent, hidden),
    [recent, hidden],
  );

  // Give each row a content-stable key (not the array index) so a row keeps
  // its identity across refreshes even as newer notifications are prepended —
  // only genuinely new rows mount, so only they animate. A per-render counter
  // disambiguates the rare notifications that share every field. Each is parsed
  // once here, for the day summary and the rows alike.
  const keyedRecent = useMemo(() => {
    const counts = {};
    // A charge that names nobody shows the payee its details name, as its card does.
    const details = createChargeDetails(recent);
    return visibleRecent.map((notification) => {
      const base = `${notification.postTime || 0}|${notification.packageName || ''}|${notification.title || ''}|${notification.text || ''}`;
      counts[base] = (counts[base] || 0) + 1;
      const key = counts[base] > 1 ? `${base}#${counts[base]}` : base;
      let descriptor = null;
      try {
        descriptor = details.describe(notification, parseBankNotification(notification));
      } catch (error) {
        descriptor = null;
      }
      return { notification, key, descriptor, day: localDateOf(notification.postTime) };
    });
  }, [recent, visibleRecent]);

  // The feed as one group per calendar day, newest first (the feed's own order).
  // Newest first whatever order the native window hands over, and one group
  // per day even when an undated or out-of-order notification sits between two
  // of the same day's (the day is the group's key).
  const dayGroups = useMemo(() => {
    const sorted = [...keyedRecent].sort(
      (a, b) => (b.notification.postTime || 0) - (a.notification.postTime || 0),
    );
    const byDay = new Map();
    sorted.forEach((entry) => {
      const day = entry.day || '';
      if (!byDay.has(day)) byDay.set(day, { day: entry.day, entries: [] });
      byDay.get(day).entries.push(entry);
    });
    return [...byDay.values()];
  }, [keyedRecent]);

  // Today's counts for the strip over the queue.
  const today = todayLocalDate();
  const summary = useMemo(() => {
    const todays = keyedRecent.filter((entry) => entry.day === today);
    return {
      today: todays.length,
      bank: todays.filter((entry) => entry.descriptor).length,
    };
  }, [keyedRecent, today]);

  // A feed row whose notification is the one waiting in the queue says so.
  // Queued items keep the text the parser read (`raw`), which is the
  // notification's text, so app + text pairs the two.
  const pendingKeys = useMemo(
    () => new Set(pending.map((item) => `${item.packageName || ''}|${item.raw || ''}`)),
    [pending],
  );

  // The account a card is bound to, for the row's subtitle ("Ameriabank ·
  // Checking" rather than "Ameriabank · •• 4242").
  // Each account's masks are parsed once per accounts change, not once per row.
  const boundCards = useMemo(
    () => accounts.flatMap((a) => parseCardMasks(a.cardMask).map((m) => ({ mask: m, name: a.name }))),
    [accounts],
  );
  const accountNameForCard = useCallback((mask) => {
    if (!mask) return null;
    const owner = boundCards.find((card) => cardMasksMatch(card.mask, mask));
    return owner ? owner.name : null;
  }, [boundCards]);

  const dayLabel = useCallback((day) => {
    if (!day) return '';
    if (day === today) return t('today') || 'Today';
    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    if (day === localDateOf(yesterday)) return t('yesterday') || 'Yesterday';
    const [y, m, d] = day.split('-').map(Number);
    try {
      return new Date(y, m - 1, d).toLocaleDateString(language || undefined, { day: 'numeric', month: 'long' });
    } catch (error) {
      return day;
    }
  }, [language, t, today]);

  // Track which keys have been shown. Runs after render, so the render below sees
  // the pre-update set and can flag brand-new cards. The first feed load seeds the
  // set without animating anything.
  const previouslySeen = seenRecentKeys.current;
  useEffect(() => {
    if (seenRecentKeys.current === null) {
      seenRecentKeys.current = new Set(keyedRecent.map((k) => k.key));
      return;
    }
    keyedRecent.forEach((k) => seenRecentKeys.current.add(k.key));
  }, [keyedRecent]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <FormScrollView
      style={styles.scroll}
      contentContainerStyle={{ paddingBottom: bottomInset, paddingHorizontal: HORIZONTAL_PADDING }}
      refreshControl={<RefreshControl refreshing={processing} onRefresh={handleRefresh} />}
    >
      {/* ── Today at a glance ── */}
      <View style={styles.summaryRow} testID="notification-summary">
        {[
          { key: 'today', value: summary.today, label: t('notification_summary_today') || 'today' },
          { key: 'bank', value: summary.bank, label: t('notification_summary_bank') || 'from banks' },
          { key: 'review', value: pending.length, label: t('notification_summary_review') || 'to review' },
        ].map((tile) => {
          const attention = tile.key === 'review' && tile.value > 0;
          return (
            <View
              key={tile.key}
              accessible
              accessibilityLabel={`${tile.value} ${tile.label}`}
              style={[
                styles.summaryTile,
                {
                  backgroundColor: attention ? withAlpha(colors.warning, 0.14) : colors.surface,
                  borderColor: attention ? withAlpha(colors.warning, 0.4) : colors.border,
                },
              ]}
              testID={`notification-summary-${tile.key}`}
            >
              <Text style={[styles.summaryValue, { color: attention ? colors.warning : colors.text }]}>
                {tile.value}
              </Text>
              <Text style={[styles.summaryLabel, { color: colors.mutedText }]} numberOfLines={2}>
                {tile.label}
              </Text>
            </View>
          );
        })}
      </View>

      {/* ── Review queue ── */}
      <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
        {t('bank_notifications_review') || 'Review queue'}
      </Text>

      {pending.length === 0 ? (
        // A clear queue is good news, not an empty screen: one line in the
        // success tint rather than a centred illustration.
        <View
          style={[styles.queueClear, { backgroundColor: withAlpha(colors.success || colors.primary, 0.12) }]}
          testID="review-queue-empty"
        >
          <Ionicons name="checkmark-done" size={20} color={colors.success || colors.primary} />
          <Text style={[styles.queueClearText, { color: colors.text }]}>
            {t('bank_notifications_empty') || 'Nothing to review. Matched notifications are saved automatically.'}
          </Text>
        </View>
      ) : (
        pending.map((item) => {
          // Mid-save: the full form is collapsed into a compact progress row so
          // the save reads as instant, and the (now-absent) Save button can't be
          // tapped again while the save resolves.
          if (savingIds[item.id]) {
            return (
              <View
                key={item.id}
                style={[styles.card, styles.savingCard, { backgroundColor: colors.surface, borderColor: colors.border }]}
                accessibilityRole="progressbar"
                accessibilityLabel={t('bank_notifications_adding') || 'Adding operation…'}
              >
                <ActivityIndicator size="small" color={colors.primary} />
                <View style={styles.savingBody}>
                  <Text
                    style={[styles.savingMerchant, { color: colors.text }]}
                    numberOfLines={1}
                    testID={`pending-merchant-${item.id}`}
                  >
                    {item.merchant || item.kind}
                  </Text>
                  <Text style={[styles.savingStatus, { color: colors.mutedText }]} numberOfLines={1}>
                    {t('bank_notifications_adding') || 'Adding operation…'}
                  </Text>
                </View>
                <Text style={[styles.cardAmount, { color: colors.mutedText }]}>
                  {formatDescriptorAmount(item, language) || `${item.amount} ${item.currency}`}
                </Text>
              </View>
            );
          }
          const choice = choices[item.id] || {};
          // ATM withdrawals resolve to a target (cash) account instead of a
          // category — they are booked as a transfer between the user's accounts.
          const isTransfer = item.type === 'transfer';
          // The field a Save tap flashed, while it is still the one missing: the
          // flash goes out as soon as it is filled in.
          const flashed = flashingFields[item.id];
          const flashingField = flashed && flashed === getSuggestionMissingField(item, choice) ? flashed : null;
          const flashBorder = (field) => (flashingField === field ? colors.destructive : colors.border);
          // C2C transfers / DEBIT ACCOUNT never teach the merchant a category.
          const neverBindsCategory = itemRequiresCategory(item);
          // Target-account options exclude the chosen source account (a transfer
          // must move money between two different accounts).
          const targetAccountItems = accountItems.filter((a) => a.value !== choice.accountId);
          // Preview the converted amount when the chosen account's currency differs
          // from the charge currency — the operation is booked in the account
          // currency at save time, so show an estimate (offline rate) up front so
          // the user can sanity-check it. The actual booking uses the live rate.
          const chosenAccount = accounts.find((a) => a.id === choice.accountId);
          const convertedPreview =
            chosenAccount && item.currency && chosenAccount.currency !== item.currency
              ? Currency.convertAmount(item.amount, item.currency, chosenAccount.currency)
              : null;
          const detailsOpen = !!openDetails[item.id];
          const typedName = (choice.labelOverride ?? '').trim();
          const extraLabels = !isTransfer ? parseLabels(choice.secondaryLabels || '').length : 0;
          // What the folded row says it holds: the name this operation will be
          // booked under, and how many extra labels ride along.
          const detailsSummary = [
            typedName || normalizeMerchantLabel(item.merchant) || null,
            extraLabels > 0 ? `+${extraLabels}` : null,
          ].filter(Boolean).join(' · ');
          return (
            <View
              key={item.id}
              testID={`pending-card-${item.id}`}
              style={[
                styles.card,
                { backgroundColor: colors.surface, borderColor: withAlpha(colors.warning, 0.45) },
              ]}
            >
              <View style={styles.cardHeader}>
                <AppAvatar packageName={item.packageName} colors={colors} />
                <View style={styles.cardHeaderText}>
                  <Text
                    style={[styles.cardMerchant, { color: colors.text }]}
                    numberOfLines={1}
                    testID={`pending-merchant-${item.id}`}
                  >
                    {item.merchant || item.kind}
                  </Text>
                  <Text style={[styles.cardMeta, { color: colors.mutedText }]} numberOfLines={1}>
                    {[appDisplayName(item.packageName), item.date, item.cardMask].filter(Boolean).join(' · ')}
                  </Text>
                </View>
                <Text style={[styles.cardAmount, { color: item.type === 'income' ? colors.income : colors.text }]}>
                  {formatDescriptorAmount(item, language) || `${item.amount} ${item.currency}`}
                </Text>
              </View>
              {convertedPreview && (
                <Text style={[styles.cardConversion, { color: colors.mutedText }]}>
                  ≈ {convertedPreview} {chosenAccount.currency}
                </Text>
              )}

              <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
                {isTransfer
                  ? (t('bank_notifications_transfer_from') || 'From account')
                  : (t('account') || 'Account')}
              </Text>
              <View
                testID={`pending-account-${item.id}`}
                style={[styles.pickerWrap, { borderColor: flashBorder('account'), backgroundColor: colors.background }]}
              >
                <SimplePicker
                  value={choice.accountId}
                  onValueChange={(v) => setChoice(item.id, { accountId: v })}
                  items={accountItems}
                  colors={colors}
                  closeLabel={t('close') || 'Close'}
                />
              </View>

              {isTransfer ? (
                <>
                  {/* ATM withdrawals move money from the card account into a cash
                      account. The chosen target is bound and reused next time. */}
                  <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
                    {t('bank_notifications_transfer_to') || 'To account'}
                    {' *'}
                  </Text>
                  <View
                    testID={`pending-target-account-${item.id}`}
                    style={[styles.pickerWrap, { borderColor: flashBorder('toAccount'), backgroundColor: colors.background }]}
                  >
                    <SimplePicker
                      value={choice.toAccountId}
                      onValueChange={(v) => setChoice(item.id, { toAccountId: v })}
                      items={targetAccountItems}
                      colors={colors}
                      closeLabel={t('close') || 'Close'}
                    />
                  </View>
                </>
              ) : (
                <>
                  <View style={styles.categoryLabelRow}>
                    <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
                      {t('category') || 'Category'}
                      {' *'}
                    </Text>
                    {choice.categoryId ? (
                      <View style={styles.selectedCategoryRow}>
                        <Ionicons name="pricetag" size={12} color={colors.primary} />
                        <Text style={[styles.selectedCategoryText, { color: colors.text }]} numberOfLines={1}>
                          {getCategoryDisplayName(choice.categoryId, categories, t)}
                        </Text>
                      </View>
                    ) : null}
                  </View>
                  {/* A kind that never learns a category (C2C, DEBIT ACCOUNT) shows
                      the box ticked and locked; any other needs a merchant to key
                      the rule on. */}
                  {neverBindsCategory || item.merchant ? (
                    <SkipCategoryBindingToggle
                      checked={neverBindsCategory || !!choice.skipCategoryBinding}
                      locked={neverBindsCategory || !!choice.skipCategoryLocked}
                      lockReason={neverBindsCategory ? 'kind' : 'saved'}
                      onChange={(skipCategoryBinding) => setChoice(item.id, { skipCategoryBinding })}
                      colors={colors}
                      t={t}
                      testID={`pending-skip-category-${item.id}`}
                    />
                  ) : null}
                  <CategoryGridSelector
                    categories={categories}
                    categoryType={item.type}
                    selectedCategoryId={choice.categoryId || null}
                    onSelect={(categoryId) => setChoice(item.id, { categoryId })}
                    colors={colors}
                    t={t}
                    flashError={flashingField === 'category'}
                  />
                </>
              )}

              {/* Name and labels: folded to one row that says what they hold. */}
              <Tappable
                onPress={() => setOpenDetails((prev) => ({ ...prev, [item.id]: !prev[item.id] }))}
                style={[styles.detailsToggle, { borderTopColor: colors.border }]}
                accessibilityRole="button"
                accessibilityState={{ expanded: detailsOpen }}
                testID={`pending-details-toggle-${item.id}`}
              >
                <Ionicons name="pricetag-outline" size={18} color={colors.mutedText} />
                <Text style={[styles.detailsToggleText, { color: colors.text }]} numberOfLines={1}>
                  {isTransfer
                    ? (t('bank_notifications_custom_label') || 'Custom name')
                    : (t('bank_notifications_name_and_labels') || 'Name and labels')}
                </Text>
                {detailsSummary ? (
                  <Text style={[styles.detailsSummary, { color: colors.mutedText }]} numberOfLines={1}>
                    {detailsSummary}
                  </Text>
                ) : null}
                <Ionicons name={detailsOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedText} />
              </Tappable>

              {detailsOpen ? (
                <>
                  <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
                    {t('bank_notifications_custom_label') || 'Custom name'}
                  </Text>
                  <FormInput
                    value={choice.labelOverride ?? ''}
                    onChangeText={(v) => setChoice(item.id, { labelOverride: v })}
                    // The suggested label matches what a blank field books: the raw
                    // shop name tidied from ALL CAPS ("GURMAN" -> "Gurman").
                    placeholder={normalizeMerchantLabel(item.merchant) || ''}
                    accessibilityLabel={t('bank_notifications_custom_label') || 'Custom name'}
                  />
                  <Text style={[styles.helpText, { color: colors.mutedText }]}>
                    {isTransfer
                      ? (t('bank_notifications_transfer_label_help')
                        || 'Optional label for this transfer')
                      : (t('bank_notifications_custom_label_help')
                        || 'Used as the label for this and future transactions from this shop')}
                  </Text>
                </>
              ) : null}

              {/* The label editor stays mounted while folded, so a label still
                  being typed when the row is folded is not lost, and Save can
                  still flush it (see handleSave). */}
              {!isTransfer && (
                <View style={detailsOpen ? null : styles.hidden}>
                  <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
                    {t('bank_notifications_secondary_labels') || 'Secondary labels'}
                  </Text>
                  <LabelInput
                    ref={(editor) => {
                      if (editor) secondaryLabelRefs.current[item.id] = editor;
                      else delete secondaryLabelRefs.current[item.id];
                    }}
                    value={choice.secondaryLabels ?? ''}
                    onChangeText={(v) => setChoice(item.id, { secondaryLabels: v })}
                    // The name is booked first anyway; offering it again is noise.
                    suggestions={labelSuggestions.filter((label) => !hasLabel(
                      [(choice.labelOverride ?? '').trim() || normalizeMerchantLabel(item.merchant) || ''],
                      label,
                    ))}
                    placeholder={t('add_label_placeholder') || 'Add a label…'}
                    colors={colors}
                    t={t}
                    containerStyle={styles.secondaryLabels}
                    suggestionsStyle={styles.secondaryLabelSuggestions}
                    testID={`pending-secondary-labels-${item.id}`}
                  />
                  <Text style={[styles.helpText, { color: colors.mutedText }]}>
                    {t('bank_notifications_secondary_labels_help')
                      || 'Added after the name to this transaction only. Not remembered for the shop'}
                  </Text>
                </View>
              )}

              <View style={styles.actions}>
                <Tappable
                  onPress={() => handleDismiss(item)}
                  style={styles.actionButton}
                  accessibilityRole="button"
                >
                  <Text style={[styles.actionLabel, { color: colors.primaryStrong }]}>
                    {t('dismiss') || 'Dismiss'}
                  </Text>
                </Tappable>
                <Tappable
                  onPress={() => handleSave(item)}
                  style={[
                    styles.actionButton,
                    styles.actionButtonPrimary,
                    { backgroundColor: colors.primaryFill || colors.primary },
                  ]}
                  accessibilityRole="button"
                >
                  <Text style={[styles.actionLabel, { color: colors.onPrimaryFill || '#ffffff' }]}>
                    {t('save') || 'Save'}
                  </Text>
                </Tappable>
              </View>
            </View>
          );
        })
      )}

      {/* ── Recent notifications: one grouped list per day ── */}
      {visibleRecent.length === 0 ? (
        <>
          <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
            {t('notifications_recent') || 'Recent notifications'}
          </Text>
          {/* Distinguish "nothing captured" from "everything is hidden by the
              app filters" so an empty feed never looks like a broken listener. */}
          <EmptyState
            icon={recent.length > 0 ? 'funnel-outline' : 'notifications-off-outline'}
            iconSet="ionicons"
            iconSize={40}
            fill={false}
            style={styles.emptyState}
            message={recent.length > 0
              ? (t('notifications_all_filtered') ||
                'All recent notifications are hidden by your app filters.')
              : (t('notifications_empty') ||
                'No notifications recorded yet. New notifications will appear here.')}
          />
        </>
      ) : (
        dayGroups.map((group) => (
          <View key={group.day || 'undated'}>
            <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
              {dayLabel(group.day) || t('notifications_recent') || 'Recent notifications'}
            </Text>
            <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              {group.entries.map(({ notification, key, descriptor }, index) => {
                // A row is "new" (and animates in) when its key wasn't shown
                // before. Before the first seed (`null`) nothing is new, so the
                // initial batch renders at rest.
                const isNew = previouslySeen != null && !previouslySeen.has(key);
                const row = (
                  <NotificationFeedRow
                    notification={notification}
                    descriptor={descriptor}
                    first={index === 0}
                    status={descriptor && pendingKeys.has(`${notification.packageName || ''}|${descriptor.raw || ''}`)
                      ? 'pending'
                      : null}
                    accountName={descriptor ? accountNameForCard(descriptor.cardMask) : null}
                    colors={colors}
                    t={t}
                    language={language}
                    onReAdd={(n) => handleReAdd(n, key)}
                    reAddState={reAddState[key]}
                    animateIn={isNew}
                    onCreateTemplate={onCreateTemplate ? handleCreateTemplate : null}
                    testID={`feed-row-${notification.packageName || 'unknown'}`}
                  />
                );
                // Only offer swipe-to-hide when the source app is known — a row
                // with no packageName can't be filtered by app, so it stays a
                // plain row. A keyed Fragment carries the list key without adding
                // an extra layout node.
                if (!notification.packageName) {
                  return <React.Fragment key={key}>{row}</React.Fragment>;
                }
                return (
                  <SwipeActionRow
                    key={key}
                    renderAction={() => renderDeactivateAction(notification.packageName)}
                  >
                    {row}
                  </SwipeActionRow>
                );
              })}
            </View>
          </View>
        ))
      )}
    </FormScrollView>
  );
}

NotificationProcessingContentPanel.propTypes = {
  // Whether this is the panel's showing tab. False keeps the page mounted (so a
  // swipe reveals it fully drawn) and pauses its auto-refresh.
  active: PropTypes.bool,
  // Called with (notification, recentNotifications) when the user asks to build
  // a parse template from a card in the feed. Omitted when the host has nowhere
  // to open the editor.
  onCreateTemplate: PropTypes.func,
  bottomInset: PropTypes.number,
};

const styles = StyleSheet.create({
  // Pill-shaped, as M3 draws a card's text and filled buttons.
  actionButton: BUTTON_PILL,
  actionButtonPrimary: {
    minWidth: 104,
  },
  actionLabel: BUTTON_TEXT,
  actions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'flex-end',
    marginTop: SPACING.md,
  },
  card: {
    ...CARD_SURFACE,
    marginBottom: SPACING.md,
    padding: SPACING.lg,
  },
  cardAmount: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.bold,
  },
  cardConversion: {
    fontSize: FONT_SIZE.sm,
    fontStyle: 'italic',
    marginTop: 2,
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
  },
  cardHeaderText: {
    flex: 1,
    minWidth: 0,
  },
  cardMerchant: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.semibold,
  },
  cardMeta: {
    fontSize: FONT_SIZE.sm,
    marginTop: 2,
  },
  categoryLabelRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'space-between',
  },
  centered: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingVertical: SPACING.xl,
  },
  detailsSummary: {
    flexShrink: 1,
    fontSize: FONT_SIZE.sm,
    textAlign: 'right',
  },
  detailsToggle: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.md,
    minHeight: HEIGHTS.listItem,
  },
  detailsToggleText: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
  emptyState: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: SPACING.xl,
  },
  fieldLabel: {
    ...SECTION_LABEL,
    marginBottom: SPACING.xs,
    marginTop: SPACING.sm,
  },
  group: LIST_GROUP,
  helpText: {
    fontSize: FONT_SIZE.caption,
    lineHeight: 15,
    marginTop: 4,
  },
  hidden: {
    display: 'none',
  },
  pickerWrap: {
    borderRadius: BORDER_RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
  },
  queueClear: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.lg,
    flexDirection: 'row',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  queueClearText: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    lineHeight: 20,
  },
  savingBody: {
    flex: 1,
  },
  savingCard: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
  },
  savingMerchant: {
    fontSize: FONT_SIZE.row,
    fontWeight: '700',
  },
  savingStatus: {
    fontSize: FONT_SIZE.sm,
    marginTop: 2,
  },
  scroll: {
    flex: 1,
  },
  secondaryLabelSuggestions: {
    marginBottom: 0,
  },
  secondaryLabels: {
    marginBottom: 0,
  },
  sectionTitle: {
    ...SECTION_LABEL,
    marginBottom: SPACING.sm,
    marginTop: SPACING.xl,
  },
  selectedCategoryRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: SPACING.xs,
  },
  selectedCategoryText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '600',
  },
  summaryLabel: {
    fontSize: FONT_SIZE.sm,
    marginTop: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.lg,
  },
  summaryTile: {
    ...CARD_SURFACE,
    flex: 1,
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.md,
  },
  summaryValue: {
    fontSize: FONT_SIZE.xl,
    fontWeight: FONT_WEIGHT.bold,
  },
  // Swipe-to-deactivate action revealed under a feed row: the row's full
  // height, flush with the group's edge (the group clips its corners).
  swipeDeactivate: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
    width: 80,
  },
  swipeDeactivateText: {
    color: '#ffffff',
    fontSize: FONT_SIZE.caption,
    fontWeight: '600',
    marginTop: 2,
  },
});
