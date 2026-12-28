import React, {
  useState, useEffect, useMemo, useCallback, useRef, forwardRef, useImperativeHandle,
} from 'react';
import { View, Text, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useThemeColors } from '../../contexts/ThemeColorsContext';
import { useLocalization } from '../../contexts/LocalizationContext';
import { useDialog } from '../../contexts/DialogContext';
import { useBudgetPlans } from '../../contexts/BudgetPlansContext';
import * as Currency from '../../services/currency';
import { PREF_KEYS, getJsonPreference, setJsonPreference } from '../../services/PreferencesDB';
import usePlanLineAmounts from '../../hooks/usePlanLineAmounts';
import useBudgetSuggestions from '../../hooks/useBudgetSuggestions';
import { loadBudgetSuggestions, snoozeBudgetSuggestions } from '../../services/BudgetSuggestions';
import { BORDER_RADIUS, FONT_SIZE, SPACING } from '../../styles/designTokens';
import { envelopeHue, envelopeTint } from '../../styles/envelopePalette';
import BudgetPlanLineModal from './BudgetPlanLineModal';
import BudgetLineGroupModal from './BudgetLineGroupModal';
import BudgetSuggestionsCard from './BudgetSuggestionsCard';
import BudgetSuggestionsSheet from './BudgetSuggestionsSheet';
import PlanLineRow from './PlanLineRow';
import PlanGroupRow from './PlanGroupRow';
import RowActionMenu, { NO_ACTIONS } from '../RowActionMenu';
import { currentMonthKey, addMonths, formatMonthLabel } from '../../utils/monthUtils';
import { budgetLineSearch } from '../../utils/budgetLineSearch';
import { suggestionTargetMonth } from '../../utils/budgetSuggestions';
import { groupAmountKey, groupAmountSources, planTotals } from '../../utils/planTotals';
import { appEvents, EVENTS } from '../../services/eventEmitter';
import { BUTTON, BUTTON_TEXT, CARD_SURFACE, SECTION_HEADING } from '../../styles/componentStyles';
import EmptyState from '../EmptyState';
import IconButton from '../IconButton';
import Tappable from '../Tappable';

const CLOSED_MODAL = { visible: false, line: null, kind: 'expense' };
const CLOSED_GROUP_MODAL = { visible: false, group: null };
const CLOSED_SUGGESTIONS = { visible: false, data: null };
// The "list" a lifted copy belongs to: it stands alone, so its length is 1 and
// its index is 0 — a constant rather than a fresh array per press.
const SINGLE_ROW = { length: 1 };

// amountById key for the plan's stored expected income (see amountSources).
const EXPECTED_INCOME_KEY = 'plan:expected-income';

/**
 * MonthlyPlanSection — the unified Budgets list: one month-scoped envelope view
 * with an income section (expected vs actual), an allocation section
 * (per-category / transfer targets with plan-vs-actual progress bars), and the
 * month's totals.
 *
 * Month can be controlled by the host (Budgets screen) via the `month` prop so a
 * single shared ‹ Month › header drives the whole screen; in that mode the
 * section's own header is hidden and the host owns navigation. When `month` is
 * omitted the section stays self-contained and renders its own month header
 * (uncontrolled, used in isolation/tests).
 *
 * Budgets v3 phase 2 consolidated the old per-category `budgets` (v1) model into
 * RECURRING lines here: a recurring line is a global template (not scoped to any
 * one month's plan) that applies to every calendar month automatically. Lines
 * shown for a month are the union of every recurring line and the month's own
 * one-off lines (see BudgetPlansDB.getLinesForMonth).
 *
 * Income lines replace the plan's single stored expected-income figure — their
 * sum IS the expected income. Exposes `openAddLine` via ref so a host FAB can
 * open the "add allocation" flow without lifting the modal's state.
 */
const MonthlyPlanSection = forwardRef(function MonthlyPlanSection({
  currency = 'USD',
  expenseCategories = [],
  incomeCategories = [],
  accounts = [],
  month: monthProp = null,
  convertAll = true,
  onTotalsChange = null,
  onShowMonth = null,
}, ref) {
  const { colors } = useThemeColors();
  const { t, language } = useLocalization();
  const { showDialog } = useDialog();
  const {
    plans,
    planStatuses,
    refreshPlanStatuses,
    addPlan,
    copyPlan,
    addLine,
    addRecurringLine,
    updateLine,
    deleteLine,
    changeLineAmounts,
    reorderLines,
    reorderRecurringLines,
    getLinesForMonth,
    getLineGroups,
    addLineGroup,
    updateLineGroup,
    deleteLineGroup,
    reorderLineGroups,
    setStatusMonth,
  } = useBudgetPlans();

  // Month is controlled by the host when `monthProp` is provided; otherwise the
  // section owns it via internal state (uncontrolled).
  const controlledMonth = monthProp != null;
  const [internalMonth, setInternalMonth] = useState(currentMonthKey);
  const month = controlledMonth ? monthProp : internalMonth;

  // Tell the context which month is on screen, so plan statuses are computed for
  // it alone rather than for every month the user has ever had.
  useEffect(() => {
    setStatusMonth?.(month);
  }, [month, setStatusMonth]);
  const [lines, setLines] = useState([]);
  // Until the first read lands, "no lines" is not yet a fact about the month.
  // Not reset on month changes: the lines on screen stay the previous month's
  // until the next read, so paging between two blank months does not flash the
  // headings in between.
  const [linesLoaded, setLinesLoaded] = useState(false);
  // Groups are global (not month-scoped), but they are loaded alongside the
  // month's lines: the two are read together on every render below, and fetching
  // them from separate effects would let the list render a group's children under
  // a header that has not arrived yet.
  const [groups, setGroups] = useState([]);
  // Which envelopes are OPEN. Everything not in here is folded, which is the
  // default state of a plan on first load: an envelope's header carries the
  // whole budget (its own figure, its actual and its bar), so the six rows under
  // it are detail, and a plan of five envelopes was forty rows of scrolling for
  // five numbers. Persisted, because folding a group is a statement about how
  // the person reads their plan and it would be tedious to restate on every
  // visit — it is UI state though, not plan data, so it goes to the app's
  // preferences rather than into the plan's own tables (and never into a
  // backup's budget rows).
  const [expandedGroupIds, setExpandedGroupIds] = useState(() => new Set());
  const [modal, setModal] = useState(CLOSED_MODAL);
  const [groupModal, setGroupModal] = useState(CLOSED_GROUP_MODAL);
  // The long-press action menu: which row was pressed, where it sits on screen,
  // and what its move handler is. Null when closed. The actions themselves are
  // derived from it below rather than stored, so a menu left open across a
  // reload never offers an action against a stale row.
  const [actionMenu, setActionMenu] = useState(null);
  const [busy, setBusy] = useState(false);
  // Synchronous double-tap guard (Fix 3, adversarial review round 2): `busy`
  // (React state) only reflects reality AFTER a re-render commits, so two taps
  // landing in the same JS task/microtask both read `busy === false` before
  // either's setBusy(true) has flushed — a state-only guard does not actually
  // stop the race, it just makes it less likely. A ref is mutated synchronously,
  // so the second tap in the same task sees the first tap's guard immediately.
  // `busy` (state) is kept alongside it purely to drive the UI (disabled
  // buttons/spinner) — it is not relied on for correctness anymore.
  const busyRef = useRef(false);
  // Separate guard for the reorder (move) handlers below, which have no
  // save-in-flight UI to disable and shouldn't be blocked by an unrelated save.
  const moveGuardRef = useRef(false);

  const plan = useMemo(() => plans.find(p => p.month === month) || null, [plans, month]);
  const prevMonth = useMemo(() => addMonths(month, -1), [month]);
  const prevPlanExists = useMemo(() => plans.some(p => p.month === prevMonth), [plans, prevMonth]);

  const planId = plan?.id ?? null;
  // What a one-off line's null currency means (the plan's STORED currency), and
  // the stored expected income in it. Primitives, so a refreshed plan object
  // alone does not rebuild the conversion inputs.
  const planStoredCurrency = plan?.currency || null;
  const planExpectedIncome = plan?.expectedIncome || null;
  // The currency the section READS in, which is the one the host's chip names —
  // not the one the plan happens to be stored in. Those are different things: a
  // plan created back when the only account was in RUB stays a RUB row forever,
  // while the person looking at it today wants the month in AMD. Reading the
  // stored currency first made the chip decorative — every figure kept coming out
  // in the plan's currency however the chip was set. `plan?.currency` survives
  // only as the fallback for a host that names no currency at all.
  const planCurrency = currency || plan?.currency || '';

  // The screen shows one currency and the host header names it, next to the
  // control that changes it. Repeating the code on the summary strip, the income
  // header and both totals printed "RUB" five times on one screen for a fact
  // that cannot vary within it. Uncontrolled mode has no host header, so there
  // the code stays — it would otherwise appear nowhere at all.
  const currencySuffix = controlledMonth ? '' : ` ${planCurrency}`;

  // Plan-vs-actual status for the shown month (may be null while computing),
  // keyed by month: a month with no plan has one too when recurring lines apply
  // to it (BudgetPlansDB.calculatePlanStatusesForMonth).
  const storedPlanStatus = (planStatuses && planStatuses.get(month)) || null;
  // A status computed in another currency is not this section's status. The
  // context recomputes them whenever the display currency changes, but that is
  // async: for a render or two after the chip is switched the map still holds the
  // previous currency's figures, and printing those under rows already converted
  // to the new one is the mixed-units bug the conversion exists to prevent. Treat
  // a currency mismatch exactly like "not computed yet" — the local same-currency
  // estimate below covers the gap.
  const planStatus = storedPlanStatus && storedPlanStatus.currency === planCurrency
    ? storedPlanStatus
    : null;

  // Freshness tracking (Fix 2, adversarial review round 2 — mirrors Bug 3):
  // refreshPlanStatuses() is fired-and-forgotten by the mutation handlers below
  // (it's async and NOT awaited), while this component's own `lines`/`plan`
  // state is already fresh by the time a save/delete resolves (reloadLines()
  // IS awaited, and plan-level edits update context state synchronously). That
  // means `planStatus` can lag behind the local state for one or more renders
  // right after a mutation — showing its (now stale) totals would contradict
  // the numbers the user just saved. Each successful mutation below marks
  // `statusStale`; it clears the moment a NEW planStatus object lands (context
  // always produces a fresh object/Map on every recompute, so a reference
  // change reliably means "the recompute finished").
  const [statusStale, setStatusStale] = useState(false);
  const planStatusRef = useRef(planStatus);
  useEffect(() => {
    if (planStatus !== planStatusRef.current) {
      planStatusRef.current = planStatus;
      setStatusStale(false);
    }
  }, [planStatus]);
  const freshPlanStatus = statusStale ? null : planStatus;

  const lineStatusById = useMemo(() => {
    const map = new Map();
    for (const lineStatus of planStatus?.lines || []) {
      map.set(lineStatus.lineId, lineStatus);
    }
    return map;
  }, [planStatus]);

  // Group statuses arrive on the same object and go stale the same way, so they
  // read off `planStatus` exactly as the line ones do.
  const groupStatusById = useMemo(() => {
    const map = new Map();
    for (const groupStatus of planStatus?.groups || []) {
      map.set(groupStatus.groupId, groupStatus);
    }
    return map;
  }, [planStatus]);

  const categoriesById = useMemo(
    () => new Map([...expenseCategories, ...incomeCategories].map(c => [c.id, c])),
    [expenseCategories, incomeCategories],
  );
  const accountsById = useMemo(
    () => new Map(accounts.map(a => [a.id, a])),
    [accounts],
  );

  // Lines shown for the month are the union of every recurring (global) line and
  // the month's own one-off lines — recurring lines render even for a month with
  // no plan created yet (see BudgetPlansDB.getLinesForMonth).
  const reloadLines = useCallback(async () => {
    try {
      const [data, groupData] = await Promise.all([getLinesForMonth(month), getLineGroups()]);
      setLines(data);
      setGroups(groupData);
    } catch (error) {
      console.error('Failed to load plan lines:', error);
      setLines([]);
      setGroups([]);
    }
  }, [getLinesForMonth, getLineGroups, month]);

  // Everything may have changed under the section: a restore, an import.
  const [reloadCount, setReloadCount] = useState(0);
  useEffect(() => appEvents.on(EVENTS.RELOAD_ALL, () => setReloadCount(count => count + 1)), []);

  // Load lines whenever the shown month changes (navigation, plan create/copy).
  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const [data, groupData] = await Promise.all([getLinesForMonth(month), getLineGroups()]);
        if (!cancelled) {
          setLines(data);
          setGroups(groupData);
        }
      } catch (error) {
        console.error('Failed to load plan lines:', error);
        if (!cancelled) {
          setLines([]);
          setGroups([]);
        }
      }
      if (!cancelled) setLinesLoaded(true);
    })();
    return () => { cancelled = true; };
  }, [month, getLinesForMonth, getLineGroups, reloadCount]);

  // Restore which envelopes were left open, again when a backup may have replaced
  // them. Groups are global rather than month-scoped, so this survives month
  // navigation — an envelope the user opened stays open as they page through the
  // year, which is how they were reading it in the first place. A missing or
  // unparseable preference changes nothing, and at first nothing is open.
  //
  // `foldStateSettled` marks the point where what is on screen becomes the
  // authoritative fold state — either because the stored one has been read, or
  // because the user folded something themselves. Before that nothing is
  // written back, so the empty initial set can never overwrite a stored one by
  // racing the read.
  const foldStateSettled = useRef(false);
  const expandedGroupIdsRef = useRef(expandedGroupIds);
  expandedGroupIdsRef.current = expandedGroupIds;
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const before = expandedGroupIdsRef.current;
      const stored = await getJsonPreference(PREF_KEYS.BUDGET_EXPANDED_GROUPS, null);
      // A tap that landed while the read was in flight is the newer of the two
      // statements; restoring over it would undo what the user just did.
      if (cancelled || expandedGroupIdsRef.current !== before) return;
      if (Array.isArray(stored)) setExpandedGroupIds(new Set(stored));
      foldStateSettled.current = true;
    })();
    return () => { cancelled = true; };
  }, [reloadCount]);

  // Fire-and-forget: the fold has already happened on screen by the time the
  // write lands, and a preference that fails to save is not worth interrupting
  // the user over — it costs one tap next time.
  useEffect(() => {
    if (!foldStateSettled.current) return;
    setJsonPreference(PREF_KEYS.BUDGET_EXPANDED_GROUPS, [...expandedGroupIds]).catch((error) => {
      console.warn('Failed to persist expanded budget groups:', error);
    });
  }, [expandedGroupIds]);

  // Income lines declare the expected income; the rest allocate it. Recurring
  // (global template) lines and this month's one-off lines are edited and
  // reordered independently — each has its own sort_order sequence at the DB
  // layer (see BudgetPlansDB) — so allocations are split for move actions.
  const incomeLines = useMemo(() => lines.filter(l => l.kind === 'income'), [lines]);
  const allocationLines = useMemo(() => lines.filter(l => l.kind !== 'income'), [lines]);

  // Group membership (migration 0022). A line pointing at a group this screen
  // doesn't know about is treated as ungrouped rather than vanishing into a
  // header that never renders.
  const groupIdSet = useMemo(() => new Set(groups.map(g => g.id)), [groups]);
  const isGrouped = useCallback(
    (line) => line.groupId != null && groupIdSet.has(line.groupId),
    [groupIdSet],
  );
  const recurringLines = useMemo(
    () => allocationLines.filter(l => l.isRecurring && !isGrouped(l)),
    [allocationLines, isGrouped],
  );
  const oneOffLines = useMemo(
    () => allocationLines.filter(l => !l.isRecurring && !isGrouped(l)),
    [allocationLines, isGrouped],
  );

  // Every line's target amount expressed in the screen's single currency — plus
  // each OVERRIDE group's own figure, which is priced in a currency of its own
  // for the same reason a recurring line is (a group belongs to no plan). Sharing
  // one conversion pass is what keeps a group's row and its children in the same
  // units. The array keeps `lines`' identity when no group overrides exist, so
  // the common case adds no work and no extra render.
  const amountSources = useMemo(() => {
    const extras = groupAmountSources(groups, planCurrency);
    // The stored expected income (the fallback below) is in the plan's own
    // currency, exactly like a one-off line.
    if (planExpectedIncome) {
      extras.push({ id: EXPECTED_INCOME_KEY, amount: planExpectedIncome, currency: planStoredCurrency });
    }
    return extras.length > 0 ? [...lines, ...extras] : lines;
  }, [lines, groups, planCurrency, planExpectedIncome, planStoredCurrency]);
  // A one-off line stores currency: null for "the plan's", and the plan's is the
  // STORED one, not the chip's: a RUB plan read in USD still has RUB lines.
  const { amountById, converting } = usePlanLineAmounts(amountSources, planCurrency, planStoredCurrency);

  // Live totals: allocated = Σ allocation amounts, expected = Σ income lines,
  // remainder = expected − allocated. Same precise decimal math as
  // BudgetPlansDB.getPlanTotals, computed locally so the numbers update
  // immediately as lines change, BEFORE the async plan status lands. A line
  // whose currency has no rate is absent from `amountById` and drops out of the
  // estimate — the render below prefers planStatus.totals once available, and
  // those flag the currency via the unconvertible warning.
  const totals = useMemo(() => {
    const { allocated, income: lineIncome, hasIncomeLine } = planTotals(lines, groups, amountById, planCurrency);
    let income = lineIncome;
    // Fallback for a plan whose expected income was never bridged into lines
    // (migration 0020 only skips that when income templates already exist).
    // Until it is converted (or when no rate exists) it counts as no basis at
    // all, which hasIncomeBasis below reports, rather than as zero income.
    if (!hasIncomeLine && planExpectedIncome) {
      const expected = amountById.get(EXPECTED_INCOME_KEY);
      if (expected != null) income = Currency.add(expected, '0', planCurrency);
    }
    const remainder = Currency.subtract(income, allocated, planCurrency);
    return { income, allocated, remainder };
  }, [planExpectedIncome, lines, groups, amountById, planCurrency]);

  // Once the plan status has resolved (and is not stale — see freshPlanStatus
  // above), prefer its totals: those are computed with correct cross-currency
  // conversion for lines whose currency differs from the plan's (see
  // BudgetPlansDB.calculatePlanStatus). The local `totals` memo above is only a
  // same-currency estimate and undercounts a mixed-currency plan; showing it
  // after planStatus is ready would silently contradict the more accurate number
  // the app already computed. But a STALE planStatus is worse than either — it
  // would contradict the mutation just saved — so a stale one is treated as "not
  // ready yet" and the fresh local estimate is shown instead.
  const displayAllocated = freshPlanStatus ? freshPlanStatus.totals.allocated : totals.allocated;
  const displayExpectedIncome = freshPlanStatus ? freshPlanStatus.totals.expectedIncome : totals.income;
  const displayRemainder = freshPlanStatus ? freshPlanStatus.totals.plannedRemainder : totals.remainder;

  // The remainder is `expected income − allocated`. With no income declared yet
  // there is nothing to allocate FROM, so the figure degenerates into "minus
  // everything you planned" and renders in alarm red the moment a first-time user
  // adds their first line — even while the month's REAL income sits in the header
  // right above it. Gate on the very figure the income header prints, so the two
  // can never disagree (deriving it from the lines separately would count an
  // income line in another currency that `totals` deliberately skipped).
  const hasIncomeBasis = !Currency.isZero(displayExpectedIncome);

  // The remainder is the one figure on this screen a person acts on — "what can
  // I still commit this month" — so the host lifts it into the sticky header
  // rather than leaving it in muted 14px at the bottom of a long scrolling card.
  // Reported rather than lifted wholesale: computing it needs the lines, the
  // plan status and the staleness gate above, all of which live here.
  // `allocated` and `actual` ride along for the same reason: they used to sit in
  // 12px muted type at the very bottom of the card, which on a plan of any
  // length means below the fold and half-covered by the FAB. They are the
  // month's two orientation figures, so they belong beside the one figure the
  // remainder answers with.
  //
  // `expectedIncome` completes the set: the host draws the month as a bar
  // (MonthSummaryCard), and the income is the length of it — allocated and
  // actual say how much of the month is committed and gone, but only against
  // what there was to commit. Deriving it host-side from the remainder and the
  // allocation would be arithmetic on two figures this component may still be
  // reporting from different sources (a fresh status, a stale-gated estimate),
  // which is exactly how the two ended up disagreeing before.
  const displayActual = freshPlanStatus ? freshPlanStatus.totals.totalActual : null;

  // A month with neither a plan nor a single line, recurring ones included.
  // There is nothing to head, total or draw as a bar, so the section shows its
  // empty state alone and the host leaves its summary card out.
  const hasAnyLines = lines.length > 0;
  const isBlank = !plan && !hasAnyLines && linesLoaded;

  useEffect(() => {
    onTotalsChange?.({
      remainder: displayRemainder,
      hasIncomeBasis,
      currency: planCurrency,
      allocated: displayAllocated,
      actual: displayActual,
      expectedIncome: displayExpectedIncome,
      isBlank,
    });
  }, [onTotalsChange, displayRemainder, hasIncomeBasis, planCurrency, displayAllocated,
    displayActual, displayExpectedIncome, isBlank]);

  // Only invoked from the section's own header, which renders in uncontrolled
  // mode only; in controlled mode the host header drives month navigation.
  const handlePrev = useCallback(() => setInternalMonth(m => addMonths(m, -1)), []);
  const handleNext = useCallback(() => setInternalMonth(m => addMonths(m, 1)), []);

  const handleCreateEmpty = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      await addPlan({ month, currency: currency || 'USD' });
    } catch (error) {
      // Error dialog already shown by the context.
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [addPlan, month, currency]);

  /* ── Budget suggestions ──────────────────────────────────────────────────── */

  const [suggestionsSheet, setSuggestionsSheet] = useState(CLOSED_SUGGESTIONS);
  // Bumped when the stored rejections change, which no plan status reflects.
  const [snoozeVersion, setSnoozeVersion] = useState(0);
  // Statuses are recomputed after every change to operations and budgets alike, but
  // late; an edited line is a new version with a new id, so `lines` counts as well.
  const suggestionsKey = useMemo(
    () => ({ lines, planStatuses, snoozeVersion }),
    [lines, planStatuses, snoozeVersion],
  );
  const suggestions = useBudgetSuggestions(suggestionTargetMonth(month), {
    currency: planCurrency, convertAll, refreshKey: suggestionsKey,
  });
  const openSuggestions = useCallback(
    () => setSuggestionsSheet({ visible: true, data: suggestions }),
    [suggestions],
  );
  // `data` stays, so the sheet does not empty while it slides out.
  const closeSuggestions = useCallback(() => setSuggestionsSheet(prev => ({ ...prev, visible: false })), []);

  const handleApplySuggestions = useCallback(async ({ changes, rejected }) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const { targetMonth, copyFrom } = suggestionsSheet.data;
    try {
      if (copyFrom) {
        await copyPlan(copyFrom, targetMonth, { changes });
      } else if (changes.length > 0) {
        await changeLineAmounts(changes, targetMonth);
      }
    } catch (error) {
      // A failed copy has shown its own dialog in the context.
      if (!copyFrom) showDialog(t('error'), error.message, [{ text: t('ok') }]);
      busyRef.current = false;
      setBusy(false);
      return;
    }
    try {
      await snoozeBudgetSuggestions(rejected, targetMonth);
    } catch (error) {
      // The budgets are saved; the worst that follows is a repeated suggestion.
      console.warn('Failed to remember rejected budget suggestions:', error);
    }
    setSnoozeVersion(version => version + 1);
    await reloadLines();
    setStatusStale(true);
    refreshPlanStatuses?.();
    busyRef.current = false;
    setBusy(false);
    closeSuggestions();
    // The change is in the month ahead: show it.
    if (changes.length > 0 && targetMonth !== month) onShowMonth?.(targetMonth);
  }, [suggestionsSheet.data, copyPlan, changeLineAmounts, reloadLines, refreshPlanStatuses,
    closeSuggestions, showDialog, t, month, onShowMonth]);

  const handleCopyLast = useCallback(async () => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      // Copying is the moment to ask, but only about the month ahead or the one
      // that has just begun; and advice that fails to load must not stop the copy.
      const data = suggestionTargetMonth(month) === month
        ? await loadBudgetSuggestions({
          targetMonth: month, copyFrom: prevMonth, currency: planCurrency, convertAll,
        }).catch(() => null)
        : null;
      if (data?.suggestions.length > 0) {
        setSuggestionsSheet({ visible: true, data });
        return;
      }
      await copyPlan(prevMonth, month);
    } catch (error) {
      // Error dialog already shown by the context.
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [copyPlan, prevMonth, month, planCurrency, convertAll]);

  const openAddLine = useCallback(() => {
    setModal({ visible: true, line: null, kind: 'expense' });
  }, []);
  const openAddIncome = useCallback(() => {
    setModal({ visible: true, line: null, kind: 'income' });
  }, []);
  const openEditLine = useCallback((line) => {
    setModal({ visible: true, line, kind: line.kind });
  }, []);
  const closeModal = useCallback(() => setModal(CLOSED_MODAL), []);

  // What the edited line's actual is made of, as a search of the Operations tab.
  // Null for a new line and for one that tracks nothing.
  const lineSearch = useMemo(
    () => budgetLineSearch(modal.line, {
      month, accounts, onlyCurrency: convertAll ? null : planCurrency,
    }),
    [modal.line, month, accounts, convertAll, planCurrency],
  );
  // Back from there opens the line again, as it is by then. It may also be gone.
  const linesRef = useRef(lines);
  linesRef.current = lines;
  const handleShowOperations = useCallback(() => {
    const lineId = modal.line.id;
    closeModal();
    appEvents.emit(EVENTS.OPEN_FILTERED_OPERATIONS, {
      filters: lineSearch,
      returnTo: {
        tab: 'Budget',
        restore: () => {
          const line = linesRef.current.find(({ id }) => id === lineId);
          if (line) openEditLine(line);
        },
      },
    });
  }, [closeModal, openEditLine, modal.line, lineSearch]);

  // Let a host FAB (BudgetScreen) open the "add allocation" flow without
  // lifting this section's modal state up.
  useImperativeHandle(ref, () => ({ openAddLine, openAddIncome }), [openAddLine, openAddIncome]);

  // A one-off line needs a plan to hang off; auto-create an empty one for the
  // shown month the first time one is saved, so recurring lines showing for a
  // plan-less month don't block entry.
  const ensurePlan = useCallback(async () => {
    if (plan) return plan;
    return addPlan({ month, currency: currency || 'USD' });
  }, [plan, addPlan, month, currency]);

  // Line-level context actions don't surface their own errors (unlike plan-level
  // ones), so report failures here and keep the editor open on error rather than
  // silently dropping the user's input.
  //
  // Currency conversion note: the recurring<->one-off scope toggle and a direct
  // currency edit both change what a line's amount MEANS, and that invariant
  // lives in BudgetPlansDB.updateLine (the single choke point for every
  // currency-affecting update) — this handler just forwards the raw
  // amount/currency the user entered and lets the DB layer convert (or reject
  // with `exchange_rate_unavailable` when no rate exists, translated below).
  const handleSaveLine = useCallback(async (lineData) => {
    // Same double-tap guard as handleCreateEmpty: the one-off branch below
    // lazily creates the plan via ensurePlan(), which races the same way a bare
    // "create empty plan" tap does.
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      const { isRecurring: wantsRecurring, currency: lineCurrency, ...core } = lineData;
      const wasRecurring = modal.line?.isRecurring ?? false;
      const scopeChanged = !!modal.line && wasRecurring !== wantsRecurring;
      const sameKindLines = core.kind === 'income' ? incomeLines : allocationLines;

      if (wantsRecurring) {
        if (modal.line) {
          const updates = { ...core, currency: lineCurrency };
          if (scopeChanged) updates.isRecurring = true;
          await updateLine(modal.line.id, updates, { fromMonth: month });
        } else {
          await addRecurringLine({
            ...core,
            currency: lineCurrency,
            sortOrder: sameKindLines.filter(l => l.isRecurring).length,
            // The budget starts in the month it was added in: a recurring line
            // added in August is not a claim about how July was budgeted.
            effectiveFrom: month,
          });
        }
      } else {
        const targetPlan = await ensurePlan();
        if (modal.line) {
          const updates = { ...core, currency: lineCurrency };
          if (scopeChanged) {
            updates.isRecurring = false;
            updates.planId = targetPlan.id;
          }
          await updateLine(modal.line.id, updates, { fromMonth: month });
        } else {
          await addLine(targetPlan.id, {
            ...core,
            currency: lineCurrency,
            sortOrder: sameKindLines.filter(l => !l.isRecurring).length,
          });
        }
      }
      await reloadLines();
      setStatusStale(true);
      // Line mutations don't touch the plans list, so trigger the status
      // recompute explicitly (plan-level edits refresh via the context effect).
      refreshPlanStatuses?.();
      closeModal();
    } catch (error) {
      console.error('Failed to save plan line:', error);
      // BudgetPlansDB.updateLine throws this specific (untranslated) message
      // when a currency change has no rate to convert through — translate it
      // for display; other errors are already user-facing English strings.
      const message = error.message === 'exchange_rate_unavailable' ? t('exchange_rate_unavailable') : error.message;
      showDialog(t('error'), message, [{ text: t('ok') }]);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [modal.line, month, updateLine, addLine, addRecurringLine, incomeLines, allocationLines,
    ensurePlan, reloadLines, refreshPlanStatuses, closeModal, showDialog, t]);

  const handleDeleteLine = useCallback(async (lineId) => {
    try {
      // From this month on. A recurring line with months behind it is closed
      // rather than erased, so those months keep the budget they were spent
      // against (BudgetPlansDB.deleteLine).
      await deleteLine(lineId, { fromMonth: month });
      await reloadLines();
      setStatusStale(true);
      refreshPlanStatuses?.();
      closeModal();
    } catch (error) {
      console.error('Failed to delete plan line:', error);
      showDialog(t('error'), error.message, [{ text: t('ok') }]);
    }
  }, [deleteLine, month, reloadLines, refreshPlanStatuses, closeModal, showDialog, t]);

  const confirmDeleteLine = useCallback((line) => {
    showDialog(
      t('delete_allocation'),
      t('delete_allocation_confirm'),
      [
        { text: t('cancel'), style: 'cancel' },
        { text: t('delete'), style: 'destructive', onPress: () => handleDeleteLine(line.id) },
      ],
    );
  }, [showDialog, t, handleDeleteLine]);

  /* ── Row naming ──────────────────────────────────────────────────────────── */

  // The label a row shows — a line's own `label` is optional, so it is not a
  // usable title on its own. Hoisted above the handlers that consume it.
  const lineDisplayName = useCallback((line) => {
    if (line.label) return line.label;
    const categoryIds = line.categoryIds ?? (line.categoryId != null ? [line.categoryId] : []);
    // An income line names its LABELS ahead of its category, because the labels
    // are what tell it apart: a salary and its advance necessarily share one
    // income category, so naming both rows after it puts two identical titles on
    // the screen — the very ambiguity the label filter exists to remove.
    const trackedLabels = line.trackedLabels ?? [];
    if (line.kind === 'income' && trackedLabels.length > 0) {
      return trackedLabels.length > 1
        ? `${trackedLabels[0]} +${trackedLabels.length - 1}`
        : trackedLabels[0];
    }
    if (categoryIds.length > 0) {
      const first = categoriesById.get(categoryIds[0])?.name || t('allocation_unlinked');
      // A multi-category line names its first category and counts the rest, the
      // same shorthand the editor's target row uses. The label field is right
      // there for anyone who wants "Eating out" instead of "Groceries +2".
      return categoryIds.length > 1 ? `${first} +${categoryIds.length - 1}` : first;
    }
    if (line.toAccountId != null) return accountsById.get(line.toAccountId)?.name || t('allocation_unlinked');
    // An account-only line (migration 0024) has no category to borrow a name
    // from, so it names its accounts the same way — otherwise "everything on the
    // corporate card" would render as "Unlinked" and read as broken.
    const sourceAccountIds = line.sourceAccountIds ?? [];
    if (sourceAccountIds.length > 0) {
      const first = accountsById.get(sourceAccountIds[0])?.name || t('allocation_unlinked');
      return sourceAccountIds.length > 1 ? `${first} +${sourceAccountIds.length - 1}` : first;
    }
    if (line.kind === 'income') return t('expected_income');
    return t('allocation_unlinked');
  }, [categoriesById, accountsById, t]);

  // Long-pressing a row lifts it above a blurred backdrop and floats an icon bar
  // over it (RowActionMenu) instead of naming it in a dialog title — the row
  // itself says which budget the actions apply to, and it stays where the user
  // was already looking.
  //
  // `index`/`listLength`/`onMove` carry the row's position in its own block plus
  // that block's move handler — reordering used to be a pair of chevrons on every
  // row, which cost 40dp of horizontal space next to the amount on all of them
  // and took one tap per position moved. It lives in the menu now, where it is
  // out of the way until asked for and sits next to the other whole-row actions.
  const handleLongPressLine = useCallback((line, index, listLength, onMove, layout) => {
    setActionMenu({ type: 'line', line, index, listLength, onMove, layout });
  }, []);

  /* ── Reordering ──────────────────────────────────────────────────────────── */

  // Move a line up/down within its block and persist the order. Updates `lines`
  // optimistically first so the reorder is visible immediately (no lag waiting on
  // the round-trip), then reconciles with the DB truth via reloadLines() either
  // way — on success to pick up any server-side normalization, on failure to
  // revert a reorder that didn't actually persist.
  // moveGuardRef (Fix 3, adversarial review round 2): without a guard, two fast
  // taps on the same arrow (or one tap each on the recurring and one-off lists)
  // could both read the same pre-move snapshot and fire two overlapping reorder
  // calls, the second clobbering the first's optimistic update and persisting a
  // wrong order. A synchronous ref (not `busy` state, and not shared with the
  // save guard above — a move shouldn't be blocked by an unrelated in-flight
  // save) closes that off.
  const moveInBlock = useCallback(async (block, index, direction, recurringBlock) => {
    if (moveGuardRef.current) return;
    const target = index + direction;
    if (target < 0 || target >= block.length) return;
    if (!recurringBlock && !plan) return;
    moveGuardRef.current = true;
    const reordered = block.slice();
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    // Blocks are derived by filtering `lines`, so only the relative order WITHIN
    // the moved block matters; the other lines keep theirs.
    const blockIds = new Set(block.map(l => l.id));
    setLines(prev => [...reordered, ...prev.filter(l => !blockIds.has(l.id))]);
    try {
      const orderedIds = reordered.map(l => l.id);
      if (recurringBlock) {
        await reorderRecurringLines(orderedIds);
      } else {
        await reorderLines(plan.id, orderedIds);
      }
      await reloadLines();
    } catch (error) {
      console.error('Failed to reorder plan lines:', error);
      await reloadLines();
    } finally {
      moveGuardRef.current = false;
    }
  }, [plan, reorderRecurringLines, reorderLines, reloadLines]);

  const handleMoveRecurring = useCallback(
    (index, direction) => moveInBlock(recurringLines, index, direction, true),
    [moveInBlock, recurringLines],
  );
  const handleMoveOneOff = useCallback(
    (index, direction) => moveInBlock(oneOffLines, index, direction, false),
    [moveInBlock, oneOffLines],
  );

  /* ── Groups (migration 0022) ─────────────────────────────────────────────── */

  // The groups that have something to show THIS month, each with its children
  // split by scope — recurring and one-off lines keep separate sort_order
  // sequences at the DB layer, so they also move within separate blocks here.
  const groupViews = useMemo(() => {
    const childrenByGroup = new Map();
    for (const line of allocationLines) {
      if (!isGrouped(line)) continue;
      const current = childrenByGroup.get(line.groupId);
      if (current) current.push(line);
      else childrenByGroup.set(line.groupId, [line]);
    }
    return groups
      .filter(group => childrenByGroup.has(group.id))
      .map((group, groupIndex) => {
        const children = childrenByGroup.get(group.id);
        // The derived figure the group shows until (and unless) the async status
        // lands: the same sum, from the same converted amounts the rows print.
        let derived = '0';
        for (const child of children) {
          const amount = amountById.get(child.id);
          if (amount != null) derived = Currency.add(derived, amount, planCurrency);
        }
        const override = amountById.get(groupAmountKey(group.id));
        return {
          group,
          children,
          recurring: children.filter(l => l.isRecurring),
          oneOff: children.filter(l => !l.isRecurring),
          displayAmount: group.isDerived ? derived : (override ?? null),
          derived,
          // Assigned by position, and carried on the view so the tint, the header
          // and the copy the action menu lifts all read one value —
          // deriving it a second time at any of those sites is how one envelope
          // ends up rendering in two colours. See envelopePalette for why colour
          // identifies an envelope here rather than flagging a status.
          hue: envelopeHue(groupIndex),
        };
      });
  }, [groups, allocationLines, isGrouped, amountById, planCurrency]);

  // One stable pair of movers per group, rebuilt only when the blocks themselves
  // change — building them inline in the render would hand every child row a new
  // `onMove` on each pass and defeat PlanLineRow's memo.
  const groupMovers = useMemo(() => {
    const map = new Map();
    for (const view of groupViews) {
      map.set(`${view.group.id}|r`, (index, direction) => moveInBlock(view.recurring, index, direction, true));
      map.set(`${view.group.id}|o`, (index, direction) => moveInBlock(view.oneOff, index, direction, false));
    }
    return map;
  }, [groupViews, moveInBlock]);

  const moveGroup = useCallback(async (index, direction) => {
    if (moveGuardRef.current) return;
    const target = index + direction;
    const ordered = groupViews.map(v => v.group);
    if (target < 0 || target >= ordered.length) return;
    moveGuardRef.current = true;
    const reordered = ordered.slice();
    const [moved] = reordered.splice(index, 1);
    reordered.splice(target, 0, moved);
    // Optimistic, then reconciled from the DB either way — same contract as
    // moveInBlock. Groups not shown this month keep their stored order: only the
    // visible ones are renumbered, and their relative order is all that shows.
    const movedIds = new Set(reordered.map(g => g.id));
    setGroups(prev => [...reordered, ...prev.filter(g => !movedIds.has(g.id))]);
    try {
      await reorderLineGroups(reordered.map(g => g.id));
      await reloadLines();
    } catch (error) {
      console.error('Failed to reorder budget line groups:', error);
      await reloadLines();
    } finally {
      moveGuardRef.current = false;
    }
  }, [groupViews, reorderLineGroups, reloadLines]);

  // Tapping an envelope folds or unfolds it. Editing it is the long-press
  // sheet's first item — the tap can only mean one thing, and on a row whose
  // children are the thing being hidden, folding is the thing it should mean.
  //
  // The write is the effect below, not part of this updater: an updater that
  // saves is an updater React may not call twice, and the fold has already
  // happened on screen either way.
  const toggleGroup = useCallback((group) => {
    // The user has now said what they want folded, so the restore above must
    // not land on top of it and this state is worth writing back.
    foldStateSettled.current = true;
    setExpandedGroupIds((prev) => {
      const next = new Set(prev);
      if (!next.delete(group.id)) next.add(group.id);
      return next;
    });
  }, []);

  const openEditGroup = useCallback((group) => setGroupModal({ visible: true, group }), []);
  const closeGroupModal = useCallback(() => setGroupModal(CLOSED_GROUP_MODAL), []);

  const handleSaveGroup = useCallback(async (groupData) => {
    if (busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    try {
      if (groupModal.group) {
        await updateLineGroup(groupModal.group.id, groupData);
      } else {
        await addLineGroup(groupData);
      }
      await reloadLines();
      setStatusStale(true);
      refreshPlanStatuses?.();
      closeGroupModal();
    } catch (error) {
      // Error dialog already shown by the context.
      console.error('Failed to save budget line group:', error);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [groupModal.group, updateLineGroup, addLineGroup, reloadLines, refreshPlanStatuses, closeGroupModal]);

  const handleDeleteGroup = useCallback(async (groupId) => {
    try {
      await deleteLineGroup(groupId);
      // The lines inside are ungrouped, not deleted (ON DELETE SET NULL), so they
      // reappear in the ungrouped blocks after this reload.
      await reloadLines();
      setStatusStale(true);
      refreshPlanStatuses?.();
      closeGroupModal();
    } catch (error) {
      console.error('Failed to delete budget line group:', error);
    }
  }, [deleteLineGroup, reloadLines, refreshPlanStatuses, closeGroupModal]);

  // Creating a group from inside the line editor, so a line can join an envelope
  // that doesn't exist yet without the form being abandoned.
  const handleCreateGroupInline = useCallback(async (label) => {
    const created = await addLineGroup({ label, sortOrder: groups.length });
    if (created) setGroups(prev => [...prev, created]);
    return created;
  }, [addLineGroup, groups.length]);

  const confirmDeleteGroup = useCallback((group) => {
    showDialog(
      t('delete_group'),
      t('delete_group_confirm'),
      [
        { text: t('cancel'), style: 'cancel' },
        { text: t('delete'), style: 'destructive', onPress: () => handleDeleteGroup(group.id) },
      ],
    );
  }, [showDialog, t, handleDeleteGroup]);

  const handleLongPressGroup = useCallback((group, index, listLength, onMove, layout) => {
    setActionMenu({ type: 'group', group, index, listLength, onMove, layout });
  }, []);

  /* ── Rendering ───────────────────────────────────────────────────────────── */

  const lineIcon = useCallback((line) => {
    if (line.isBroken) return 'link-off';
    if (line.toAccountId != null) return 'bank-transfer';
    // Ahead of the category icon, for the reason lineDisplayName prefers the
    // labels: two same-category income rows would otherwise draw the same glyph
    // next to the same name.
    if (line.kind === 'income' && line.trackedLabels?.length) return 'tag-outline';
    const categoryIcon = categoriesById.get(line.categoryId)?.icon;
    if (categoryIcon) return categoryIcon;
    // An account-only line has no category icon to show; the card glyph says at
    // a glance that this row is scoped to where the money left from.
    if (line.sourceAccountIds?.length) return 'credit-card-outline';
    return line.kind === 'income' ? 'cash-plus' : 'shape-outline';
  }, [categoriesById]);

  // Shared row renderer for every block — each list moves independently (own
  // sort_order sequence), so `list` and `onMove` are passed in per block.
  //
  // `lifted` renders the static copy the action menu floats over the row: same
  // row, no handlers, under its own testID namespace. It goes through this
  // renderer rather than a second hand-written <PlanLineRow> so the copy cannot
  // drift from the row it covers.
  const renderLine = useCallback((line, index, list, onMove, {
    indented = false, lifted = false,
  } = {}) => (
    <PlanLineRow
      key={line.id}
      line={line}
      index={index}
      indented={indented}
      name={lineDisplayName(line)}
      icon={lineIcon(line)}
      status={lineStatusById.get(line.id) || null}
      planCurrency={planCurrency}
      inheritedCurrency={plan?.currency || null}
      displayAmount={amountById.get(line.id) ?? null}
      converting={converting}
      colors={colors}
      t={t}
      // An income line earns a meter once it tracks something of its own
      // (migration 0028) — `tracked` on its status says whether it does. One
      // that merely declares expected income has no per-line actual to draw.
      showProgress={line.kind !== 'income' || !!lineStatusById.get(line.id)?.tracked}
      overflowIsPositive={line.kind === 'income'}
      listLength={list.length}
      lifted={lifted}
      onMove={lifted ? null : onMove}
      onPress={lifted ? undefined : openEditLine}
      onLongPress={lifted ? undefined : handleLongPressLine}
    />
  ), [colors, t, lineStatusById, planCurrency, amountById, converting,
    openEditLine, handleLongPressLine, lineDisplayName, lineIcon]);

  // Same idea for an envelope header: one renderer for the list and for the copy.
  const renderGroupRow = useCallback((view, index, lifted = false) => (
    <PlanGroupRow
      group={view.group}
      index={index}
      listLength={groupViews.length}
      status={groupStatusById.get(view.group.id) || null}
      displayAmount={view.displayAmount}
      converting={converting}
      childCount={view.children.length}
      envelopeColor={view.hue}
      planCurrency={planCurrency}
      colors={colors}
      t={t}
      collapsed={!expandedGroupIds.has(view.group.id)}
      lifted={lifted}
      onMove={lifted ? null : moveGroup}
      onToggle={lifted ? undefined : toggleGroup}
      onLongPress={lifted ? undefined : handleLongPressGroup}
    />
  ), [groupViews.length, groupStatusById, converting, planCurrency, colors, t,
    expandedGroupIds, moveGroup, toggleGroup, handleLongPressGroup]);

  // The way into a month without a plan. Copying last month is the main action
  // wherever there is one to copy; starting from nothing is the main action only
  // when it is the only one.
  const emptyActions = [
    prevPlanExists && {
      key: 'copy', icon: 'content-copy', label: t('copy_from_last_month'), onPress: handleCopyLast, testID: 'plan-copy-last',
    },
    {
      key: 'create', icon: 'plus', label: t('create_empty_plan'), onPress: handleCreateEmpty, testID: 'plan-create-empty',
    },
  ].filter(Boolean);

  /* ── Long-press action menu ──────────────────────────────────────────────── */

  const closeActionMenu = useCallback(() => setActionMenu(null), []);

  // The static copy of the pressed row that the menu lifts above the backdrop.
  // Rebuilt from the current data rather than captured at press time, so a figure
  // that lands while the menu is open shows in the copy too.
  const menuRow = useMemo(() => {
    if (!actionMenu) return null;
    // The envelope's tint is drawn behind its rows, not by them, so a copy taken
    // out of an envelope brings its own.
    const tinted = (view, row) => (
      <View style={{ backgroundColor: envelopeTint(view.hue) }} testID="plan-lifted-tint">{row}</View>
    );
    if (actionMenu.type === 'group') {
      const index = groupViews.findIndex(v => v.group.id === actionMenu.group.id);
      return index < 0 ? null : tinted(groupViews[index], renderGroupRow(groupViews[index], index, true));
    }
    const { line } = actionMenu;
    const view = groupViews.find(v => v.children.some(c => c.id === line.id));
    const row = renderLine(line, 0, SINGLE_ROW, null, { indented: !!view, lifted: true });
    return view ? tinted(view, row) : row;
  }, [actionMenu, groupViews, renderGroupRow, renderLine]);

  // Memoized because RowActionMenu is memoized: it draws through an overlay portal
  // that re-mounts its slot whenever the children change identity, and this
  // section re-renders on every conversion result while the menu is up.
  const menu = useMemo(
    () => (actionMenu ? { layout: actionMenu.layout, row: menuRow } : null),
    [actionMenu, menuRow],
  );

  const menuActions = useMemo(() => {
    // Dismissing is RowActionMenu's job, not each action's — see its docblock.
    if (!actionMenu) return NO_ACTIONS;
    const { index, listLength, onMove } = actionMenu;
    const moveActions = [];
    if (onMove) {
      // Offered only where the move can actually land, so the bar never shows an
      // action that silently does nothing.
      if (index > 0) {
        moveActions.push({
          key: 'move-up', icon: 'arrow-up', label: t('move_up'), onPress: () => onMove(index, -1),
        });
      }
      if (index < listLength - 1) {
        moveActions.push({
          key: 'move-down', icon: 'arrow-down', label: t('move_down'), onPress: () => onMove(index, 1),
        });
      }
    }

    if (actionMenu.type === 'group') {
      const { group } = actionMenu;
      return [
        // The bar has room for a word per button, so the buttons say what they do
        // and the screen reader gets what they do it to.
        {
          key: 'edit', icon: 'pencil', label: t('edit'), a11yLabel: t('edit_group'), onPress: () => openEditGroup(group),
        },
        ...moveActions,
        {
          key: 'delete',
          icon: 'trash-can-outline',
          label: t('delete'),
          a11yLabel: t('delete_group'),
          tone: 'destructive',
          onPress: () => confirmDeleteGroup(group),
        },
      ];
    }

    const { line } = actionMenu;
    return [
      { key: 'edit', icon: 'pencil', label: t('edit'), a11yLabel: t('edit_allocation'), onPress: () => openEditLine(line) },
      ...moveActions,
      {
        key: 'delete',
        icon: 'trash-can-outline',
        label: t('delete'),
        a11yLabel: t('delete_allocation'),
        tone: 'destructive',
        onPress: () => confirmDeleteLine(line),
      },
    ];
  }, [actionMenu, t, openEditGroup, confirmDeleteGroup, openEditLine, confirmDeleteLine]);

  // Currencies the group editor may price an override in: the same set the line
  // editor offers, for the same reason (a group belongs to no plan, so it needs
  // to name its own).
  const currencyOptions = useMemo(() => {
    const set = new Set(accounts.map(a => a.currency));
    if (planCurrency) set.add(planCurrency);
    return [...set];
  }, [accounts, planCurrency]);

  // What the group being edited adds up to right now, shown next to the
  // custom-budget toggle so an override is typed with the number it replaces in
  // view.
  const editedGroupDerivedTotal = groupModal.group
    ? (groupViews.find(v => v.group.id === groupModal.group.id)?.derived ?? null)
    : null;

  return (
    <>
      {suggestions && (
        <BudgetSuggestionsCard
          suggestions={suggestions.suggestions}
          targetMonth={suggestions.targetMonth}
          onPress={openSuggestions}
          colors={colors}
          t={t}
          language={language}
        />
      )}
      <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]} testID="monthly-plan-section">
        {/* Month header with ‹ › navigation — rendered only when the section owns
            the month; when the host controls it a single shared header sits above. */}
        {!controlledMonth && (
          <View style={styles.monthHeader}>
            <IconButton
              testID="plan-prev-month"
              name="chevron-left"
              size={26}
              box={34}
              label={t('previous_month')}
              color={colors.text}
              onPress={handlePrev}
            />
            <Text style={[styles.monthTitle, { color: colors.text }]} testID="plan-month-label">
              {formatMonthLabel(month, language)}
            </Text>
            <IconButton
              testID="plan-next-month"
              name="chevron-right"
              size={26}
              box={34}
              label={t('next_month')}
              color={colors.text}
              onPress={handleNext}
            />
          </View>
        )}

        {/* Income: the month's expected income is the sum of these lines, shown
            against the income actually received. */}
        {!isBlank && (
          <View style={styles.sectionHeader} testID="plan-income-header">
            <View style={styles.sectionTitleGroup}>
              <Icon name="cash-plus" size={20} color={colors.text} />
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>{t('income')}</Text>
            </View>
            {/* Compact magnitudes, not exact figures: this is a context number
                ("am I roughly on track for the month"), and two 6-digit amounts
                plus a currency code did not fit beside the section title. The
                exact income is one tap away on the lines themselves. */}
            <Text style={[styles.sectionAmount, { color: colors.text }]} testID="plan-income-total">
              {planStatus && hasIncomeBasis
                ? `${Currency.formatCompact(planStatus.totals.actualIncome, language)} / ${Currency.formatCompact(displayExpectedIncome, language)}${currencySuffix}`
                : `${Currency.formatCompact(planStatus ? planStatus.totals.actualIncome : displayExpectedIncome, language)}${currencySuffix}`}
            </Text>
          </View>
        )}

        {incomeLines.map((line, index) => renderLine(line, index, incomeLines, null))}

        {/* Allocations: recurring (global) ones apply to every month, one-off ones
            belong to this month's plan. */}
        {!isBlank && (
          <View style={[styles.sectionHeader, styles.sectionHeaderSpaced]} testID="plan-allocations-header">
            <View style={styles.sectionTitleGroup}>
              <Icon name="chart-donut" size={20} color={colors.text} />
              <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>{t('allocations')}</Text>
            </View>
          </View>
        )}

        {/* Groups first, each followed by its own lines one indent deeper. A
            group is an envelope over allocations that need share nothing
            structurally — categories from unrelated trees, a transfer target, a
            recurring line next to a one-off one — so it sits above the loose
            ones rather than among them. */}
        {groupViews.map((view, groupIndex) => {
          // Folded is the default, so an envelope shows its children only once
          // the user has said to — see `expandedGroupIds`.
          const expanded = expandedGroupIds.has(view.group.id);
          const childOptions = { indented: true };
          return (
            // One tinted block behind the header and its children: it is what
            // says a row is inside an envelope. The indent alone was a small
            // offset that read as a typo next to a full-width loose row.
            <View
              key={view.group.id}
              style={[styles.envelope, { backgroundColor: envelopeTint(view.hue) }]}
              testID={`plan-envelope-${view.group.id}`}
            >
              {renderGroupRow(view, groupIndex)}
              {expanded && view.recurring.map((line, index) => renderLine(
                line, index, view.recurring, groupMovers.get(`${view.group.id}|r`), childOptions,
              ))}
              {expanded && view.oneOff.map((line, index) => renderLine(
                line, index, view.oneOff, groupMovers.get(`${view.group.id}|o`), childOptions,
              ))}
            </View>
          );
        })}

        {recurringLines.map((line, index) => renderLine(line, index, recurringLines, handleMoveRecurring))}
        {oneOffLines.map((line, index) => renderLine(line, index, oneOffLines, handleMoveOneOff))}

        {/* No add rows here: the screen's single FAB opens this same editor, and
            the editor's own income/expense/transfer segment picks the kind — two
            dashed "+ Add …" buttons inside a card that already sits under a FAB
            were a third way to do one thing. Adding a line is always available:
            a recurring one needs no plan, a one-off one lazily creates the
            month's plan on save. */}

        {!plan && (hasAnyLines || isBlank) && (
          <View style={styles.emptyPlan} testID="plan-empty-state">
            {/* "No plan yet" is only true when the month is genuinely blank.
                Recurring lines render even without a plan row, so with lines
                already on screen (and a totals row below them) the message
                contradicted everything around it — keep just the bootstrap
                actions in that case. */}
            {isBlank && (
              <EmptyState
                icon="clipboard-text-outline"
                iconSize={40}
                fill={false}
                message={t('no_plan_for_month')}
              />
            )}
            <View style={styles.emptyActions}>
              {emptyActions.map(({ key, icon, label, onPress, testID }, index) => {
                const isMain = index === 0;
                const color = isMain ? colors.onPrimaryFill : colors.text;
                return (
                  <Tappable
                    key={key}
                    style={[
                      styles.emptyAction,
                      isMain
                        ? { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill }
                        : { borderColor: colors.border },
                    ]}
                    onPress={onPress}
                    disabled={busy}
                    accessibilityRole="button"
                    accessibilityLabel={label}
                    testID={testID}
                  >
                    <Icon name={icon} size={18} color={color} />
                    <Text style={[styles.emptyActionText, { color }]}>{label}</Text>
                  </Tappable>
                );
              })}
            </View>
          </View>
        )}

        {(plan || hasAnyLines) && (
          <>
            {/* Allocated / actual / remainder are all reported to the host,
                which prints them in the sticky header: they are the month's
                orientation figures, and at the bottom of a card this long they
                were below the fold and half-covered by the FAB. Rendered here
                only in uncontrolled mode (no host header to carry them), so the
                two can never appear at once.

                Both labels get flexShrink + a gap: in Russian they are long
                enough that a bare space-between row let them collide into
                "…800.00 USDФактический: …". */}
            {!controlledMonth && (
              <View style={[styles.totalsRow, { borderTopColor: colors.border }]} testID="plan-totals">
                <Text style={[styles.totalsLabel, { color: colors.mutedText }]} numberOfLines={1}>
                  {t('allocated')}: {Currency.formatCompact(displayAllocated, language)}{currencySuffix}
                </Text>
                {planStatus && (
                  <Text
                    style={[styles.totalsLabel, styles.totalsLabelRight, { color: colors.mutedText }]}
                    numberOfLines={1}
                    testID="plan-actual-total"
                  >
                    {t('actual')}: {Currency.formatCompact(planStatus.totals.totalActual, language)}{currencySuffix}
                  </Text>
                )}
              </View>
            )}
            {!controlledMonth && (
              <View style={styles.remainderRow}>
                {hasIncomeBasis ? (
                  <Text
                    style={[styles.totalsRemainder, {
                      color: Currency.isNegative(displayRemainder) ? colors.danger : colors.text,
                    }]}
                    testID="plan-remainder"
                  >
                    {t('remainder')}: {Currency.formatAmount(displayRemainder, planCurrency)} {planCurrency}
                  </Text>
                ) : (
                  <Text style={[styles.totalsHint, { color: colors.mutedText }]} testID="plan-remainder-hint">
                    {t('add_income_for_remainder')}
                  </Text>
                )}
              </View>
            )}
            {planStatus?.unconvertible?.length > 0 && (
              <View style={styles.convertWarning} testID="plan-unconverted-warning">
                <Icon name="alert-circle-outline" size={14} color={colors.mutedText} />
                <Text style={[styles.convertWarningText, { color: colors.mutedText }]}>
                  {t('graphs_currencies_not_converted')}: {planStatus.unconvertible.join(', ')}
                </Text>
              </View>
            )}
          </>
        )}

        <BudgetPlanLineModal
          visible={modal.visible}
          line={modal.line}
          initialKind={modal.kind}
          currency={planCurrency}
          inheritedCurrency={plan?.currency || null}
          month={month}
          convertAll={convertAll}
          expenseCategories={expenseCategories}
          incomeCategories={incomeCategories}
          accounts={accounts}
          groups={groups}
          saving={busy}
          onSaveLine={handleSaveLine}
          onDeleteLine={handleDeleteLine}
          onCreateGroup={handleCreateGroupInline}
          onShowOperations={lineSearch ? handleShowOperations : null}
          onClose={closeModal}
        />

        <BudgetSuggestionsSheet
          visible={suggestionsSheet.visible}
          data={suggestionsSheet.data}
          currency={planCurrency}
          lineName={lineDisplayName}
          saving={busy}
          onApply={handleApplySuggestions}
          onClose={closeSuggestions}
        />

        {/* Long-press menu for both kinds of row. It draws into the app-wide
            overlay layer, so it renders nothing in place here. */}
        <RowActionMenu
          menu={menu}
          actions={menuActions}
          colors={colors}
          onClose={closeActionMenu}
          testIDPrefix="plan-action"
        />

        <BudgetLineGroupModal
          visible={groupModal.visible}
          group={groupModal.group}
          currency={planCurrency}
          currencyOptions={currencyOptions}
          derivedTotal={editedGroupDerivedTotal}
          saving={busy}
          onSave={handleSaveGroup}
          onDelete={handleDeleteGroup}
          onClose={closeGroupModal}
        />
      </View>
    </>
  );
});

MonthlyPlanSection.displayName = 'MonthlyPlanSection';
MonthlyPlanSection.propTypes = {
  currency: PropTypes.string,
  expenseCategories: PropTypes.array,
  incomeCategories: PropTypes.array,
  accounts: PropTypes.array,
  month: PropTypes.string,
  // The multi-currency toggle: off, the budgets count only accounts of `currency`.
  convertAll: PropTypes.bool,
  onTotalsChange: PropTypes.func,
  // Asked to move the host to another month, after a change that took effect there.
  onShowMonth: PropTypes.func,
};

export default MonthlyPlanSection;

const styles = StyleSheet.create({
  card: {
    ...CARD_SURFACE,
    marginBottom: SPACING.md,
    padding: SPACING.md,
  },
  convertWarning: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    marginTop: SPACING.sm,
  },
  convertWarningText: {
    flex: 1,
    fontSize: FONT_SIZE.sm,
  },
  emptyAction: {
    ...BUTTON,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  emptyActionText: BUTTON_TEXT,
  emptyActions: {
    gap: SPACING.sm,
    marginTop: SPACING.md,
    width: '100%',
  },
  emptyPlan: {
    alignItems: 'center',
    paddingVertical: SPACING.md,
  },
  envelope: {
    borderRadius: BORDER_RADIUS.md,
    marginTop: SPACING.sm,
  },
  monthHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  monthTitle: {
    fontSize: FONT_SIZE.base,
    fontWeight: '700',
  },
  remainderRow: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    marginTop: 2,
  },
  sectionAmount: {
    fontSize: FONT_SIZE.base,
    fontWeight: '700',
  },
  sectionHeader: {
    // No rule under the title. At the card's border colour it was barely visible
    // — enough to register as a stray line, not enough to separate anything the
    // uppercase title and the spacing above it don't already separate.
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: SPACING.xs,
    paddingTop: SPACING.xs,
  },
  sectionHeaderSpaced: {
    marginTop: SPACING.md,
  },
  sectionTitle: SECTION_HEADING,
  sectionTitleGroup: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  totalsHint: {
    fontSize: FONT_SIZE.sm,
  },
  totalsLabel: {
    flexShrink: 1,
    fontSize: FONT_SIZE.md,
  },
  totalsLabelRight: {
    textAlign: 'right',
  },
  totalsRemainder: {
    fontSize: FONT_SIZE.md,
    fontWeight: '700',
  },
  totalsRow: {
    borderTopWidth: 1,
    columnGap: SPACING.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: SPACING.sm,
    paddingTop: SPACING.sm,
  },
});
