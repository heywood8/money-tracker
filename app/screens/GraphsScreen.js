import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { BackHandler, View, Text, StyleSheet, ScrollView } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, withDelay, interpolate, Easing, LinearTransition } from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { useAccountsData } from '../contexts/AccountsDataContext';
import { useCategories } from '../contexts/CategoriesContext';
import { useDisplaySettings } from '../contexts/DisplaySettingsContext';
import { useTabFocused } from '../contexts/TabFocusContext';
import { BORDER_RADIUS, FONT_SIZE, HORIZONTAL_PADDING, SPACING, TAB_BAR_CLEARANCE, TOP_CONTENT_SPACING } from '../styles/designTokens';
import { getUnconvertibleCurrencies } from '../services/OperationsDB';
import { formatMoney } from '../services/currency';
import EmptyState from '../components/EmptyState';
import FormScrollView from '../components/FormScrollView';
import KeyboardAvoider from '../components/KeyboardAvoider';
import MonthPickerSheet from '../components/budgets/MonthPickerSheet';
import PeriodHeader from '../components/PeriodHeader';
import CurrencySheet from '../components/CurrencySheet';
import {
  currentMonthKey, addMonths, formatMonthLabel, yearOf, monthIndexOf,
  fullYearKeyOf, isFullYearKey,
} from '../utils/monthUtils';
import { todayLocalDate } from '../utils/dateUtils';
import { TIMING_ENTER } from '../utils/motion';
import { accountRateRounding, computeSpendingPrediction } from '../utils/spendingPrediction';
import BalanceHistoryCard from '../components/graphs/BalanceHistoryCard';
import CategoryBackChip from '../components/graphs/CategoryBackChip';
import DrillSlide from '../components/graphs/DrillSlide';
import { chartTransition, CHART_DROP } from '../components/graphs/chartTransitions';
import TrendsCard from '../components/graphs/TrendsCard';
import ExchangeRateCard from '../components/graphs/ExchangeRateCard';
import ExpenseSummaryCard from '../components/graphs/ExpenseSummaryCard';
import IncomeSummaryCard from '../components/graphs/IncomeSummaryCard';
import IncomePieChart from '../components/graphs/IncomePieChart';
import ExpensePieChart from '../components/graphs/ExpensePieChart';
import useExpenseData from '../hooks/useExpenseData';
import useIncomeData from '../hooks/useIncomeData';
import usePeriodComparison from '../hooks/usePeriodComparison';
import useCategoryOperations from '../hooks/useCategoryOperations';
import useBalanceHistory from '../hooks/useBalanceHistory';
import useExchangeRateCharts from '../hooks/useExchangeRateCharts';
import { NET_WORTH_ACCOUNT_ID, isNetWorthSelection } from '../services/BalanceHistorySource';
import OperationModal from '../modals/OperationModal';
import { CARD_SURFACE } from '../styles/componentStyles';
import YearReviewCard from '../components/yearReview/YearReviewCard';
import { appEvents, EVENTS } from '../services/eventEmitter';

const CARD_HEADER_HEIGHT = 56;
const MAX_CHART_HEIGHT = 500;
// The panel's own change of height, whichever chart is in it, and the cards under it
// along with it. A layout transition, not an animated `height`: that one lays the whole
// app out anew on every frame, this one lays it out once and moves the two views.
const PANEL_MOVE = LinearTransition.duration(280).easing(Easing.out(Easing.cubic));

// A tab's chart at the top level, and nothing sliding.
const TOP_LEVEL = { category: 'all', dir: 'none', settled: true };
const drillTo = (dir, category) => (drill) => (
  drill.category === category ? drill : { category, dir, settled: false }
);
const settle = (drill) => (drill.settled ? drill : { ...drill, settled: true });

/**
 * A tab's total, held at its last figure while a level of the drill-down slides in.
 * The new figure rolls or is laid out from scratch, digit by digit, and either would
 * take frames from the slide; it follows a moment later instead.
 */
const useTotalAtRest = (amount, currency, isAtRest) => {
  const shown = useRef({ amount, currency });
  if (isAtRest) shown.current = { amount, currency };
  return shown.current;
};

// How far the charts travel when the period changes, and for how long. Same
// values and the same reasoning as the Budgets screen's month transition
// (BudgetScreen.js): a 20dp directional hint, not a page-width slide that would
// read as a second pager on the axis the tab strip already swipes along.
const PERIOD_SHIFT = 20;
const PERIOD_TRANSITION_DURATION = 280;

/**
 * One row of the Balance card's account picker.
 *
 * "Hide balances" masks every balance elsewhere, so with it on the row names
 * the account's currency instead of printing its balance.
 *
 * @param {{ id: *, name: string, balance: string, currency: string }} account
 * @param {boolean} hideBalances
 * @param {string} [language] the app's language, for digit grouping
 * @returns {{ label: string, value: *, subLabel: string }}
 */
export const accountPickerItem = (account, hideBalances, language) => {
  return {
    label: account.name,
    value: account.id,
    subLabel: hideBalances ? account.currency : formatMoney(account.balance, account.currency, { language }),
  };
};

const GraphsScreen = () => {
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const { t, language } = useLocalization();
  const { accounts } = useAccountsData();
  const { categories } = useCategories();

  // The screen is scoped to one period by the ‹ Period › header, which is the
  // Budgets tab's month header with one addition: a period here may be a whole
  // year ("YYYY-full") as well as a month ("YYYY-MM", the shared month-key
  // format from monthUtils).
  //
  // The direction of travel rides along with the key rather than living in its
  // own state, exactly as on Budgets: it is only meaningful for the render the
  // new period causes, and two separate setState calls could batch into an order
  // that animates the wrong way. `dir` is null on the first render, which is what
  // keeps the screen from animating on mount.
  const [periodState, setPeriodState] = useState(() => ({ key: currentMonthKey(), dir: null }));
  const selectedPeriod = periodState.key;
  const isCurrentPeriod = selectedPeriod === currentMonthKey();
  // Reported by the header as it lays out; the scroll content pads its top by
  // this so the charts start below the glass and scroll under it.
  const [headerHeight, setHeaderHeight] = useState(0);
  const [selectedCurrency, setSelectedCurrency] = useState('');
  // When on, operations in other currencies are converted to selectedCurrency at
  // the current rate and folded into the expense/income pie charts and the
  // spending trend, instead of showing only same-currency operations. On by
  // default so multi-currency totals are complete out of the box.
  const [convertAllCurrencies, setConvertAllCurrencies] = useState(true);
  // Account currencies that have no rate (offline or live) to selectedCurrency —
  // their operations are silently excluded from converted totals, so warn.
  const [unconvertedCurrencies, setUnconvertedCurrencies] = useState([]);
  // Each tab's place in its drill-down: the category, which way the last step went, and
  // whether the slide of it is over (see DrillSlide).
  const [expenseDrill, setExpenseDrill] = useState(TOP_LEVEL);
  const [incomeDrill, setIncomeDrill] = useState(TOP_LEVEL);
  const selectedCategory = expenseDrill.category;
  const selectedIncomeCategory = incomeDrill.category;
  // null lets the trends card fall back to its own default pair (income vs
  // expenses). Lifted so the pick survives the card unmounting with the panel.
  const [trendSeries, setTrendSeries] = useState(null);
  // Exchange-rate charts set up in Settings → Graphs, drawn at the foot of the
  // screen. Empty until the user adds one, in which case nothing is drawn.
  const { charts: rateCharts } = useExchangeRateCharts();


  // Account selection state
  const [selectedAccount, setSelectedAccount] = useState(null);

  // Income/expense live in one panel with two tabs. Collapsed, the panel is just
  // the tab strip; tapping a tab drops its chart down underneath it.
  // null = collapsed, 'income' | 'expense' = that tab is open
  const [expandedCard, setExpandedCard] = useState(null);
  // 0=hidden, 1=visible; drives each chart's opacity, drop and scale. Both
  // charts stay mounted and overlap absolutely, so switching tabs is a fade
  // through: one progress runs to 0 before the other starts climbing to 1.
  const incomeChartProgress = useSharedValue(0);
  const expenseChartProgress = useSharedValue(0);
  // Where each chart sits at progress 0. Opening drops it down from under the
  // strip at full size; switching tabs holds it in place and scales it instead.
  const incomeChartOffset = useSharedValue({ y: CHART_DROP, scale: 1 });
  const expenseChartOffset = useSharedValue({ y: CHART_DROP, scale: 1 });
  // Bumped every time a tab is opened so the donut replays its intro — the
  // charts are always mounted, so mounting alone can't drive that animation.
  // The delay travels with it: on a fade through the donut must not spin up
  // while the chart it is replacing is still on screen.
  const [chartIntro, setChartIntro] = useState({ key: 0, delay: 0 });
  // What each chart measures. The panel is the strip when collapsed, the strip and the
  // open chart otherwise.
  const [chartHeights, setChartHeights] = useState({ income: 0, expense: 0 });
  const panelHeight = CARD_HEADER_HEIGHT + (expandedCard ? chartHeights[expandedCard] : 0);

  // Derive selectedYear and the 0-based selectedMonth (null for a whole year)
  // from the period key. This must be defined before the hooks that use them.
  const { selectedYear, selectedMonth } = useMemo(() => ({
    selectedYear: yearOf(selectedPeriod),
    selectedMonth: isFullYearKey(selectedPeriod) ? null : monthIndexOf(selectedPeriod),
  }), [selectedPeriod]);

  // Custom hooks for data management
  const {
    chartData,
    loading,
    loadExpenseData,
    currency: expenseCurrency = selectedCurrency,
    totalExpenses,
  } = useExpenseData(selectedYear, selectedMonth, selectedCurrency, selectedCategory, categories, colors, t, convertAllCurrencies);

  const {
    incomeChartData,
    loadingIncome,
    loadIncomeData,
    currency: incomeCurrency = selectedCurrency,
    totalIncome,
  } = useIncomeData(selectedYear, selectedMonth, selectedCurrency, selectedIncomeCategory, categories, colors, t, convertAllCurrencies);

  const {
    balanceHistoryData,
    loadingBalanceHistory,
    loadBalanceHistory,
    balanceHistoryTableData,
    loadBalanceHistoryTable,
    editingBalanceValue,
    setEditingBalanceValue,
    handleEditBalance,
    handleCancelEdit,
    handleSaveBalance,
    handleDeleteBalance,
  } = useBalanceHistory(selectedAccount, selectedYear, selectedMonth, {
    accounts,
    targetCurrency: selectedCurrency,
  });

  // The balance card draws the selection its data belongs to, which trails the
  // screen's own for as long as the next one is loading (see useBalanceHistory).
  const {
    accountId: shownAccount,
    year: shownYear,
    month: shownMonth,
    targetCurrency: shownNetWorthCurrency,
  } = balanceHistoryData.shownFor ?? {
    accountId: selectedAccount,
    year: selectedYear,
    month: selectedMonth,
    targetCurrency: selectedCurrency,
  };
  const balanceTrails = shownAccount !== selectedAccount
    || shownYear !== selectedYear || shownMonth !== selectedMonth;

  const shownExpenses = useTotalAtRest(totalExpenses, expenseCurrency, expenseDrill.settled);
  const shownIncome = useTotalAtRest(totalIncome, incomeCurrency, incomeDrill.settled);

  // Handlers for legend item clicks
  const handleExpenseLegendItemPress = useCallback((categoryId) => {
    setExpenseDrill(drillTo('in', categoryId));
  }, []);

  const handleIncomeLegendItemPress = useCallback((categoryId) => {
    setIncomeDrill(drillTo('in', categoryId));
  }, []);

  const handleExpenseDrillSettled = useCallback(() => setExpenseDrill(settle), []);
  const handleIncomeDrillSettled = useCallback(() => setIncomeDrill(settle), []);

  const handleShowCalendar = useCallback(async () => {
    await loadBalanceHistoryTable();
  }, [loadBalanceHistoryTable]);

  // Stepping the period. A month steps by a month (crossing the year boundary
  // as it must), a whole year steps by a year — the arrows always move by the
  // unit the header currently names, which is the only reading under which
  // "next" means the same thing to the user in both scopes.
  const stepPeriod = useCallback((delta) => setPeriodState(s => ({
    key: isFullYearKey(s.key) ? fullYearKeyOf(yearOf(s.key) + delta) : addMonths(s.key, delta),
    dir: delta,
  })), []);
  const handlePrevPeriod = useCallback(() => stepPeriod(-1), [stepPeriod]);
  const handleNextPeriod = useCallback(() => stepPeriod(1), [stepPeriod]);

  // The screen stays mounted across tab switches, so a user who wanders
  // off-period and comes back later needs a visible way home rather than a
  // silent auto-reset. Direction is read off the keys — they sort as strings,
  // and returning the same object for a tap that changes nothing keeps the
  // charts from re-rendering and re-animating for it.
  const handleJumpToCurrentPeriod = useCallback(() => setPeriodState(s => {
    const key = currentMonthKey();
    return key === s.key ? s : { key, dir: key > s.key ? 1 : -1 };
  }), []);

  const [periodPickerVisible, setPeriodPickerVisible] = useState(false);
  const handleOpenPeriodPicker = useCallback(() => setPeriodPickerVisible(true), []);
  const handleClosePeriodPicker = useCallback(() => setPeriodPickerVisible(false), []);
  const handlePickPeriod = useCallback((key) => setPeriodState(s => (
    key === s.key ? s : { key, dir: key > s.key ? 1 : -1 }
  )), []);

  // "Open" on the Operations tab, after the year in review was hidden there.
  // SimpleTabs switches to this tab on the same event.
  useEffect(
    () => appEvents.on(EVENTS.OPEN_GRAPHS_YEAR, ({ year }) => handlePickPeriod(fullYearKeyOf(year))),
    [handlePickPeriod],
  );

  // Initialize default currency from first account
  useEffect(() => {
    if (accounts.length > 0 && !selectedCurrency) {
      setSelectedCurrency(accounts[0].currency);
    } else if (accounts.length === 0 && selectedCurrency) {
      setSelectedCurrency('');
    }
  }, [accounts, selectedCurrency]);

  // Whether the balance card offers the net-worth line at all. With a single
  // account it would just redraw that account, so it only appears once there is
  // more than one thing to add up.
  const netWorthAvailable = accounts.length > 1;

  // Initialize default account (display_order=0, non-hidden)
  useEffect(() => {
    const visibleAccounts = accounts.filter(acc => !acc.hidden);
    if (isNetWorthSelection(selectedAccount)) {
      // Deleting accounts down to one takes the option away; fall back to a real
      // account rather than leaving the card charting a selection that is gone.
      if (!netWorthAvailable) {
        setSelectedAccount(visibleAccounts[0]?.id ?? null);
      }
      return;
    }
    if (visibleAccounts.length > 0 && !selectedAccount) {
      const defaultAccount = visibleAccounts.find(acc => acc.displayOrder === 0) || visibleAccounts[0];
      setSelectedAccount(defaultAccount.id);
    } else if (visibleAccounts.length === 0 && selectedAccount) {
      setSelectedAccount(null);
    }
  }, [accounts, selectedAccount, netWorthAvailable]);

  // Categories are owned by CategoriesContext so edits made in Settings reach
  // the graph's chart data and legend immediately, without waiting for a
  // RELOAD_ALL event or remounting the screen.
  useEffect(() => {
    if (categories.length === 0) {
      setExpenseDrill(TOP_LEVEL);
      setIncomeDrill(TOP_LEVEL);
    }
  }, [categories.length]);

  // Reload data when filters change
  useEffect(() => {
    if (categories.length > 0) {
      loadExpenseData();
      loadIncomeData();
    }
  }, [loadExpenseData, loadIncomeData, categories.length]);

  // Load balance history when account or month changes
  useEffect(() => {
    loadBalanceHistory();
  }, [loadBalanceHistory]);

  // Memoize unique currencies from accounts
  const currencies = useMemo(() =>
    [...new Set(accounts.map(acc => acc.currency))],
  [accounts],
  );

  // When converting, detect account currencies that cannot be expressed in the
  // selected currency (no offline and no live rate) so the UI can flag that some
  // operations are excluded rather than silently dropping them.
  // Functional guards keep the empty state referentially stable: setting a fresh
  // `[]` on every run would re-render, and since `currencies` gets a new identity
  // whenever `accounts` does, that render would re-fire this effect — an infinite
  // loop. Returning `prev` when already empty lets React bail out.
  // The net-worth line converts every account into the display currency whether
  // or not the pie charts are set to convert, so it needs the same warning.
  const conversionInUse = convertAllCurrencies || isNetWorthSelection(selectedAccount);
  useEffect(() => {
    if (!conversionInUse || !selectedCurrency) {
      setUnconvertedCurrencies(prev => (prev.length === 0 ? prev : []));
      return;
    }
    let cancelled = false;
    getUnconvertibleCurrencies(currencies, selectedCurrency)
      .then(list => { if (!cancelled) setUnconvertedCurrencies(list); })
      .catch(() => { if (!cancelled) setUnconvertedCurrencies(prev => (prev.length === 0 ? prev : [])); });
    return () => { cancelled = true; };
  }, [conversionInUse, selectedCurrency, currencies]);

  const [currencySheetVisible, setCurrencySheetVisible] = useState(false);
  const handleOpenCurrencyPicker = useCallback(() => setCurrencySheetVisible(true), []);
  const handleCloseCurrencyPicker = useCallback(() => setCurrencySheetVisible(false), []);
  const handleToggleConvert = useCallback(() => setConvertAllCurrencies(v => !v), []);

  const { hideBalances } = useDisplaySettings();
  const accountItems = useMemo(() => {
    const items = accounts
      .filter(acc => !acc.hidden)
      .map(acc => accountPickerItem(acc, hideBalances, language));
    // First in the list, above the individual accounts: everything at once, as a
    // single line in the display currency.
    if (netWorthAvailable) {
      items.unshift({
        label: t('net_worth'),
        value: NET_WORTH_ACCOUNT_ID,
        subLabel: `${t('all_accounts')} · ${selectedCurrency}`,
      });
    }
    return items;
  }, [accounts, netWorthAvailable, selectedCurrency, t, hideBalances, language]);

  // Human-readable name of the selected period, the header's title.
  const selectedPeriodLabel = useMemo(() => (
    isFullYearKey(selectedPeriod)
      ? `${t('full_year')} ${selectedYear}`
      : formatMonthLabel(selectedPeriod, language)
  ), [selectedPeriod, selectedYear, t, language]);

  // Use account-specific expenses from balance history for the prediction.
  // totalExpenses from useExpenseData covers all accounts in the currency (by design),
  // but the forecast line on the balance history chart must reflect only the selected account.
  const accountTotalExpenses = parseFloat(balanceHistoryData.currentMonthTotalExpenses ?? 0) || 0;
  // The forecast's daily rate: the account's spending over the last 30 days
  // (see utils/spendingPrediction). Absent outside the running month.
  const accountRecentExpenses = balanceHistoryData.recentTotalExpenses == null
    ? null
    : parseFloat(balanceHistoryData.recentTotalExpenses) || 0;
  const accountRecentDays = balanceHistoryData.recentExpenseDays ?? null;
  // Its spending day by day, and how far back it was tracked: what lets the
  // forecast follow the days of the past months.
  const accountDailyExpenses = balanceHistoryData.dailyExpenses ?? null;
  const accountFirstOperationDate = balanceHistoryData.firstOperationDate ?? null;

  // The rate is rounded the way the account rounds its operations (none for net
  // worth), so the chart's End matches the home-screen forecast widget.
  const rateRounding = useMemo(() => {
    if (isNetWorthSelection(shownAccount)) return null;
    return accountRateRounding(accounts.find(acc => String(acc.id) === String(shownAccount)));
  }, [accounts, shownAccount]);
  const rateStep = rateRounding?.step ?? null;
  const rateMode = rateRounding?.mode ?? null;

  const spendingPrediction = useMemo(() => computeSpendingPrediction({
    monthToDateExpenses: accountTotalExpenses,
    recentExpenses: accountRecentExpenses,
    recentDays: accountRecentDays,
    dailyExpenses: accountDailyExpenses,
    firstActivityDate: accountFirstOperationDate,
    selectedYear: shownYear,
    selectedMonth: shownMonth,
    rounding: rateStep ? { step: rateStep, mode: rateMode } : null,
  }), [accountTotalExpenses, accountRecentExpenses, accountRecentDays, accountDailyExpenses, accountFirstOperationDate, shownYear, shownMonth, rateStep, rateMode]);

  // Whether the balance card shows the current month
  const isCurrentMonth = useMemo(() => {
    const now = new Date();
    return shownYear === now.getFullYear() && shownMonth === now.getMonth();
  }, [shownYear, shownMonth]);

  // Derive display name for selected category (null when 'all')
  const selectedCategoryName = useMemo(() => {
    if (selectedCategory === 'all') return null;
    const cat = categories.find(c => c.id === selectedCategory);
    return cat ? cat.name : null;
  }, [selectedCategory, categories]);

  const selectedIncomeCategoryName = useMemo(() => {
    if (selectedIncomeCategory === 'all') return null;
    const cat = categories.find(c => c.id === selectedIncomeCategory);
    return cat ? cat.name : null;
  }, [selectedIncomeCategory, categories]);

  // A selected category with no sub-categories is a "leaf": the drill-down has
  // bottomed out, so the pie chart shows its operations instead of a breakdown.
  const expenseCategoryIsLeaf = useMemo(() => {
    if (selectedCategory === 'all') return false;
    return !categories.some(c => c.parentId === selectedCategory);
  }, [selectedCategory, categories]);

  const incomeCategoryIsLeaf = useMemo(() => {
    if (selectedIncomeCategory === 'all') return false;
    return !categories.some(c => c.parentId === selectedIncomeCategory);
  }, [selectedIncomeCategory, categories]);

  // What the middle of each donut says while nothing is picked on it: in the
  // currency the donut is drawn in, which trails the one selected while it loads.
  // A leaf has no donut.
  const comparisonOf = {
    year: selectedYear, month: selectedMonth, categories, convertAll: convertAllCurrencies, language,
  };
  const expenseComparison = usePeriodComparison({
    ...comparisonOf,
    type: 'expense',
    currency: expenseCurrency,
    categoryId: selectedCategory,
    enabled: expandedCard === 'expense' && !expenseCategoryIsLeaf,
  });
  const incomeComparison = usePeriodComparison({
    ...comparisonOf,
    type: 'income',
    currency: incomeCurrency,
    categoryId: selectedIncomeCategory,
    enabled: expandedCard === 'income' && !incomeCategoryIsLeaf,
  });

  const {
    operations: expenseOperations,
    loadingOperations: loadingExpenseOperations,
    currency: expenseOperationsCurrency = selectedCurrency,
  } = useCategoryOperations(
    selectedYear,
    selectedMonth,
    selectedCurrency,
    expenseCategoryIsLeaf ? selectedCategory : null,
    'expense',
    convertAllCurrencies,
  );

  const {
    operations: incomeOperations,
    loadingOperations: loadingIncomeOperations,
    currency: incomeOperationsCurrency = selectedCurrency,
  } = useCategoryOperations(
    selectedYear,
    selectedMonth,
    selectedCurrency,
    incomeCategoryIsLeaf ? selectedIncomeCategory : null,
    'income',
    convertAllCurrencies,
  );

  // Icon of the drilled-into category — every row of the leaf list draws it, the
  // way the Operations tab draws each operation's category icon.
  const expenseCategoryIcon = useMemo(() => {
    const cat = categories.find(c => c.id === selectedCategory);
    return cat?.icon || 'shape-outline';
  }, [selectedCategory, categories]);

  const incomeCategoryIcon = useMemo(() => {
    const cat = categories.find(c => c.id === selectedIncomeCategory);
    return cat?.icon || 'shape-outline';
  }, [selectedIncomeCategory, categories]);

  // Resolve an account id to its name for the leaf operations list. In converted
  // mode that list mixes accounts, and without a name a row cannot say which
  // wallet the money actually left.
  const getAccountName = useCallback((accountId) => {
    const account = accounts.find(acc => String(acc.id) === String(accountId));
    return account ? account.name : '';
  }, [accounts]);

  // Tapping an operation in the drill-down opens it for editing, the same way
  // the Operations tab does — spotting a wrong figure in a chart and having no
  // way through to it was the drill-down's dead end. useCategoryOperations and
  // both data hooks listen for OPERATION_CHANGED, so a save refreshes the list
  // and the donut behind it without any wiring here.
  const [editingOperation, setEditingOperation] = useState(null);

  const handleOperationPress = useCallback((operation) => {
    setEditingOperation(operation);
  }, []);

  const handleCloseOperationModal = useCallback(() => {
    setEditingOperation(null);
  }, []);

  // Shared category parent lookup
  const getParentCategoryId = useCallback((categoryId) => {
    if (categoryId === 'all') return 'all';
    const category = categories.find(cat => cat.id === categoryId);
    if (!category) return 'all';
    if (category.parentId === null) return 'all';
    return category.parentId;
  }, [categories]);

  const handleBackToIncomeParent = useCallback(() => {
    setIncomeDrill(drillTo('back', getParentCategoryId(selectedIncomeCategory)));
  }, [getParentCategoryId, selectedIncomeCategory]);

  const handleBackToExpenseParent = useCallback(() => {
    setExpenseDrill(drillTo('back', getParentCategoryId(selectedCategory)));
  }, [getParentCategoryId, selectedCategory]);

  // Android back walks out of the open chart's drill-down, a level at a time like
  // its chip, before it leaves the tab.
  const tabFocused = useTabFocused('Graphs');
  const drilledCard = (expandedCard === 'expense' && selectedCategory !== 'all')
    || (expandedCard === 'income' && selectedIncomeCategory !== 'all') ? expandedCard : null;
  useEffect(() => {
    if (!drilledCard || !tabFocused) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (drilledCard === 'income') handleBackToIncomeParent();
      else handleBackToExpenseParent();
      return true;
    });
    return () => subscription.remove();
  }, [drilledCard, tabFocused, handleBackToIncomeParent, handleBackToExpenseParent]);

  const toggleCard = useCallback((card) => {
    const progressOf = (tab) => (tab === 'income' ? incomeChartProgress : expenseChartProgress);
    const offsetOf = (tab) => (tab === 'income' ? incomeChartOffset : expenseChartOffset);

    const closing = expandedCard === card;
    const nextTab = closing ? null : card;
    const { enter, exit } = chartTransition(expandedCard, nextTab);

    // Leaving a tab always drops its drill-down so it reopens at the top level
    if (expandedCard) {
      (expandedCard === 'expense' ? setExpenseDrill : setIncomeDrill)(TOP_LEVEL);
      offsetOf(expandedCard).value = { y: exit.y, scale: exit.scale };
      progressOf(expandedCard).value = withTiming(0, { duration: exit.duration, easing: Easing.in(Easing.quad) });
    }

    setExpandedCard(nextTab);

    if (closing) return;

    offsetOf(card).value = { y: enter.y, scale: enter.scale };
    setChartIntro(prev => ({ key: prev.key + 1, delay: enter.delay }));
    // withDelay, not Animated.delay: this is a reanimated shared value, so the
    // whole chain stays on the UI thread.
    progressOf(card).value = withDelay(
      enter.delay,
      withTiming(1, { duration: enter.duration, easing: Easing.out(Easing.cubic) }),
    );
  }, [expandedCard, incomeChartProgress, expenseChartProgress, incomeChartOffset, expenseChartOffset]);

  const handleToggleIncome = useCallback(() => toggleCard('income'), [toggleCard]);
  const handleToggleExpense = useCallback(() => toggleCard('expense'), [toggleCard]);

  // Changing the period replaces every figure on the screen at once, and until
  // now it did so with no indication of which way through the calendar the user
  // had moved. Driven by a shared value rather than a keyed `entering` view, so
  // the scroll position and the measured chart heights survive the change —
  // remounting the content would reset both. One value drives the fade and the
  // travel; `periodDir` is set, never animated, and is which way this arrival
  // comes from.
  //
  // The income/expense panel stands still: it shows the change itself, its slices,
  // rows and totals moving from the old period's figures to the new one's.
  const periodProgress = useSharedValue(1);
  const periodDir = useSharedValue(0);
  useEffect(() => {
    if (periodState.dir === null) return;
    periodDir.value = periodState.dir;
    periodProgress.value = 0;
    periodProgress.value = withTiming(1, { ...TIMING_ENTER, duration: PERIOD_TRANSITION_DURATION });
  }, [periodState, periodProgress, periodDir]);

  const periodTransitionStyle = useAnimatedStyle(() => ({
    opacity: periodProgress.value,
    transform: [{ translateX: (1 - periodProgress.value) * periodDir.value * PERIOD_SHIFT }],
  }));

  // The charts start one gap below the header's solid part and scroll under it
  // from there. Measured rather than assumed: the header is one line whatever
  // it holds, but that line is taller at a large font scale.
  const scrollContentStyle = useMemo(
    () => [styles.content, { paddingTop: headerHeight + SPACING.md }],
    [headerHeight],
  );

  // And the matching clearance at the bottom, where the floating tab bar overlays
  // the content the same way the header does. Only the bar: this tab renders no
  // AddFAB, so the FAB clearance it used to copy from the tabs that do (a flat
  // 180) was ~80px of scroll with nothing floating over it — the last card
  // stopped well short of the bar and the screen kept scrolling into blank
  // space. The inset is added here rather than baked into the constant because
  // it is 0 with the navigation bar hidden and ~48px with three-button
  // navigation.
  const scrollContentBottomStyle = useMemo(
    () => ({ paddingBottom: insets.bottom + TAB_BAR_CLEARANCE }),
    [insets.bottom],
  );

  const incomeChartAnimStyle = useAnimatedStyle(() => {
    const p = incomeChartProgress.value;
    const { y, scale } = incomeChartOffset.value;
    return {
      opacity: p,
      transform: [
        { translateY: interpolate(p, [0, 1], [y, 0]) },
        { scale: interpolate(p, [0, 1], [scale, 1]) },
      ],
    };
  });

  const expenseChartAnimStyle = useAnimatedStyle(() => {
    const p = expenseChartProgress.value;
    const { y, scale } = expenseChartOffset.value;
    return {
      opacity: p,
      transform: [
        { translateY: interpolate(p, [0, 1], [y, 0]) },
        { scale: interpolate(p, [0, 1], [scale, 1]) },
      ],
    };
  });

  // Keeps the panel sized to whatever the visible chart currently measures:
  // re-reported whenever its content or the available width changes.
  const handleChartMeasured = useCallback((card, contentHeight) => {
    const target = Math.min(contentHeight, MAX_CHART_HEIGHT);
    setChartHeights(prev => (prev[card] === target ? prev : { ...prev, [card]: target }));
  }, []);

  // The drill-down chips live inside their chart (under the donut), not over the
  // tab strip where they used to cover the tab's own title. They stay outside the
  // tab button regardless — a button nested in a button reads as two controls to
  // a screen reader. Each chart decides where to place the node it is handed.
  const incomeCategoryChip = useMemo(() => (selectedIncomeCategoryName ? (
    <CategoryBackChip
      testID="income-category-chip"
      colors={colors}
      label={selectedIncomeCategoryName}
      backLabel={t('back')}
      onPress={handleBackToIncomeParent}
    />
  ) : null), [selectedIncomeCategoryName, colors, t, handleBackToIncomeParent]);

  const expenseCategoryChip = useMemo(() => (selectedCategoryName ? (
    <CategoryBackChip
      testID="expense-category-chip"
      colors={colors}
      label={selectedCategoryName}
      backLabel={t('back')}
      onPress={handleBackToExpenseParent}
    />
  ) : null), [selectedCategoryName, colors, t, handleBackToExpenseParent]);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* The balance calendar in here takes a day's balance by hand. */}
      <KeyboardAvoider enabled={tabFocused}><FormScrollView style={styles.scrollView} contentContainerStyle={scrollContentBottomStyle} testID="graphs-scroll">
        <View style={scrollContentStyle} testID="graphs-content">
          {/* Warn when some account currencies can't be converted to the selected one */}
          {conversionInUse && unconvertedCurrencies.length > 0 && (
            <View style={[styles.convertWarning, { backgroundColor: colors.altRow, borderColor: colors.border }]}>
              <Icon name="alert-outline" size={16} color={colors.mutedText} />
              <Text style={[styles.convertWarningText, { color: colors.mutedText }]}>
                {`${t('graphs_currencies_not_converted')}: ${unconvertedCurrencies.join(', ')}`}
              </Text>
            </View>
          )}

          {selectedMonth === null && selectedCurrency ? (
            <YearReviewCard year={selectedYear} currency={selectedCurrency} />
          ) : null}

          {/* Expense/income summary — one panel, two tabs (expense left, income
                right). Collapsed by default: only the tab strip shows, each tab
                tappable across its full width. */}
          <Animated.View
            testID="graphs-summary-panel"
            layout={PANEL_MOVE}
            style={[
              styles.summaryPanel,
              { height: panelHeight, backgroundColor: colors.surface, borderColor: colors.border },
            ]}
          >
            <View style={styles.tabsRow}>
              <ExpenseSummaryCard
                colors={colors}
                t={t}
                loading={loading}
                totalExpenses={shownExpenses.amount}
                selectedCurrency={shownExpenses.currency}
                language={language}
                onPress={handleToggleExpense}
                expanded={expandedCard === 'expense'}
              />
              <View style={[styles.tabDivider, { backgroundColor: colors.border }]} />
              <IncomeSummaryCard
                colors={colors}
                t={t}
                loadingIncome={loadingIncome}
                totalIncome={shownIncome.amount}
                selectedCurrency={shownIncome.currency}
                language={language}
                onPress={handleToggleIncome}
                expanded={expandedCard === 'income'}
              />
            </View>

            {/* Both charts stay mounted and overlap, so they stay measured and
                  switching tabs fades through instead of remounting. The closed one is
                  pulled out of the accessibility tree too — opacity 0 alone still
                  lets TalkBack read its legend. */}
            <Animated.View
              testID="income-chart-content"
              pointerEvents={expandedCard === 'income' ? 'auto' : 'none'}
              accessibilityElementsHidden={expandedCard !== 'income'}
              importantForAccessibility={expandedCard === 'income' ? 'auto' : 'no-hide-descendants'}
              style={[styles.chartContent, { transformOrigin: ['50%', chartHeights.income / 2, 0] }, incomeChartAnimStyle]}
            >
              <ScrollView
                style={styles.chartScrollView}
                contentContainerStyle={styles.chartScrollContent}
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
                onContentSizeChange={(_, h) => handleChartMeasured('income', h)}
              >
                <DrillSlide
                  level={selectedIncomeCategory}
                  direction={incomeDrill.dir}
                  onSettled={handleIncomeDrillSettled}
                  testID="income-chart-drilldown"
                >
                  <IncomePieChart
                    colors={colors}
                    t={t}
                    language={language}
                    loadingIncome={loadingIncome}
                    incomeChartData={incomeChartData}
                    selectedCurrency={incomeCategoryIsLeaf ? incomeOperationsCurrency : incomeCurrency}
                    onLegendItemPress={handleIncomeLegendItemPress}
                    isLeafCategory={incomeCategoryIsLeaf}
                    operations={incomeOperations}
                    loadingOperations={loadingIncomeOperations}
                    introKey={chartIntro.key}
                    introDelay={chartIntro.delay}
                    periodKey={selectedPeriod}
                    comparison={incomeComparison}
                    categoryChip={incomeCategoryChip}
                    getAccountName={getAccountName}
                    onOperationPress={handleOperationPress}
                    categoryName={selectedIncomeCategoryName}
                    categoryIcon={incomeCategoryIcon}
                  />
                </DrillSlide>
              </ScrollView>
            </Animated.View>

            <Animated.View
              testID="expense-chart-content"
              pointerEvents={expandedCard === 'expense' ? 'auto' : 'none'}
              accessibilityElementsHidden={expandedCard !== 'expense'}
              importantForAccessibility={expandedCard === 'expense' ? 'auto' : 'no-hide-descendants'}
              style={[styles.chartContent, { transformOrigin: ['50%', chartHeights.expense / 2, 0] }, expenseChartAnimStyle]}
            >
              <ScrollView
                style={styles.chartScrollView}
                contentContainerStyle={styles.chartScrollContent}
                nestedScrollEnabled
                showsVerticalScrollIndicator={false}
                onContentSizeChange={(_, h) => handleChartMeasured('expense', h)}
              >
                <DrillSlide
                  level={selectedCategory}
                  direction={expenseDrill.dir}
                  onSettled={handleExpenseDrillSettled}
                  testID="expense-chart-drilldown"
                >
                  <ExpensePieChart
                    colors={colors}
                    t={t}
                    language={language}
                    loading={loading}
                    chartData={chartData}
                    selectedCurrency={expenseCategoryIsLeaf ? expenseOperationsCurrency : expenseCurrency}
                    onLegendItemPress={handleExpenseLegendItemPress}
                    isLeafCategory={expenseCategoryIsLeaf}
                    operations={expenseOperations}
                    loadingOperations={loadingExpenseOperations}
                    introKey={chartIntro.key}
                    introDelay={chartIntro.delay}
                    periodKey={selectedPeriod}
                    comparison={expenseComparison}
                    categoryChip={expenseCategoryChip}
                    getAccountName={getAccountName}
                    onOperationPress={handleOperationPress}
                    categoryName={selectedCategoryName}
                    categoryIcon={expenseCategoryIcon}
                  />
                </DrillSlide>
              </ScrollView>
            </Animated.View>
          </Animated.View>

          {/* Moves with the panel's height. A view of its own around the period's
              transition: a layout transition sends its view's other props along with
              every frame, and would undo that one's. */}
          <Animated.View layout={PANEL_MOVE} testID="graphs-below-panel">
            <Animated.View style={periodTransitionStyle} testID="graphs-period-transition">
              {/* Balance History Card. A specific month draws the daily line with its
                  burndown norm; a full-year selection draws the same card in its year
                  form (weekly samples, month ticks, no norm — the card derives that
                  from selectedMonth === null). When no account is available, render an
                  explicit empty state instead of silently dropping the card, so the
                  user sees an explanation rather than a blank gap (QoL-11). */}
              {selectedAccount ? (
                <BalanceHistoryCard
                  today={todayLocalDate()}
                  colors={colors}
                  t={t}
                  language={language}
                  selectedAccount={selectedAccount}
                  onAccountChange={setSelectedAccount}
                  accountItems={accountItems}
                  loadingBalanceHistory={loadingBalanceHistory}
                  balanceHistoryData={balanceHistoryData}
                  shownAccount={shownAccount}
                  trailing={balanceTrails}
                  selectedYear={shownYear}
                  selectedMonth={shownMonth}
                  accounts={accounts}
                  netWorthCurrency={shownNetWorthCurrency}
                  spendingPrediction={spendingPrediction}
                  isCurrentMonth={isCurrentMonth}
                  closeLabel={t('close')}
                  onShowCalendar={handleShowCalendar}
                  onRetry={loadBalanceHistory}
                  balanceHistoryTableData={balanceHistoryTableData}
                  editingBalanceValue={editingBalanceValue}
                  onEditingBalanceValueChange={setEditingBalanceValue}
                  onEditBalance={handleEditBalance}
                  onCancelEdit={handleCancelEdit}
                  onSaveBalance={handleSaveBalance}
                  onDeleteBalance={handleDeleteBalance}
                />
              ) : (
                <EmptyState
                  icon="chart-line-variant"
                  message={selectedMonth === null ? t('no_balance_history_year') : t('no_balance_history')}
                  testID="balance-history-empty"
                />
              )}

              {/* Income/expense trends over the ledger's whole history */}
              <TrendsCard
                colors={colors}
                t={t}
                language={language}
                selectedCurrency={selectedCurrency}
                selectedSeries={trendSeries}
                onSeriesChange={setTrendSeries}
                categories={categories}
                convertAllCurrencies={convertAllCurrencies}
              />

              {/* Exchange rates. Not scoped by the period header: each chart picks
                  its own range from the chip row under its line. */}
              {rateCharts.map((chart) => (
                <ExchangeRateCard
                  key={chart.id}
                  chart={chart}
                  colors={colors}
                  t={t}
                  language={language}
                />
              ))}
            </Animated.View>
          </Animated.View>
        </View>
      </FormScrollView></KeyboardAvoider>
      {/* Sticky period header — the same one the Budgets tab wears
          (components/PeriodHeader), with the whole year added to what a period
          can be. A glass overlay outside the ScrollView, so the scope of
          everything below stays on screen while the charts scroll under it. It
          replaced the two floating wheels that used to state that scope: those
          sat over the content permanently, obscured the bottom of the last card,
          and put the screen's two most consequential controls in the corner
          farthest from where their effect was read. Rendered after the scroll
          layer because it draws over it. */}
      <PeriodHeader
        label={selectedPeriodLabel}
        onPrev={handlePrevPeriod}
        onNext={handleNextPeriod}
        prevLabel={t('previous_period')}
        nextLabel={t('next_period')}
        onPressTitle={handleOpenPeriodPicker}
        titleLabel={`${t('select_period')}: ${selectedPeriodLabel}`}
        titleActive={periodPickerVisible}
        showJumpToCurrent={!isCurrentPeriod}
        onJumpToCurrent={handleJumpToCurrentPeriod}
        jumpLabel={t('jump_to_current_period')}
        currencies={currencies}
        selectedCurrency={selectedCurrency}
        onPressCurrency={handleOpenCurrencyPicker}
        currencyActive={currencySheetVisible}
        currencyLabel={`${t('currency')}: ${selectedCurrency}`}
        colors={colors}
        onHeightChange={setHeaderHeight}
        testIDPrefix="graphs-period"
      />

      <MonthPickerSheet
        visible={periodPickerVisible}
        monthKey={selectedPeriod}
        onSelect={handlePickPeriod}
        onClose={handleClosePeriodPicker}
        colors={colors}
        t={t}
        language={language}
        allowFullYear
        testIDPrefix="graphs-period-picker"
      />

      <CurrencySheet
        visible={currencySheetVisible}
        codes={currencies}
        selectedCurrency={selectedCurrency}
        onSelect={setSelectedCurrency}
        onClose={handleCloseCurrencyPicker}
        colors={colors}
        t={t}
        title={t('currency')}
        convertAll={convertAllCurrencies}
        onToggleConvert={handleToggleConvert}
        testIDPrefix="graphs-currency"
      />

      {/* Opened from a row of the pie-chart drill-down list. The modal reads its
          own contexts, so it needs nothing here beyond the operation itself; it
          is never used to create one, hence no isNew / onDelete.

          Mounted only while an operation is open, unlike the Operations tab's
          permanently-mounted one: this tab mounts eagerly at startup and editing
          from a chart is a rare path, so it should not carry the form's hooks and
          autocomplete queries the rest of the time. Nothing is lost by unmounting
          — ModalShell finishes its slide-out before it calls onClose. */}
      {editingOperation ? (
        <OperationModal
          visible
          onClose={handleCloseOperationModal}
          operation={editingOperation}
        />
      ) : null}

    </View>
  );
};

const styles = StyleSheet.create({
  // As tall as a chart can be, not as the panel is: the panel clips it, and a change of
  // the panel's height neither cuts the chart that leaves nor lays either one out again.
  chartContent: {
    height: MAX_CHART_HEIGHT,
    left: 0,
    position: 'absolute',
    right: 0,
    top: CARD_HEADER_HEIGHT,
  },
  chartScrollContent: {
    paddingBottom: 24,
    paddingLeft: 3,
    paddingRight: 9,
    paddingTop: 4,
  },
  chartScrollView: {
    flex: 1,
  },
  container: {
    flex: 1,
  },
  content: {
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: TOP_CONTENT_SPACING,
  },
  convertWarning: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  convertWarningText: {
    flex: 1,
    fontSize: FONT_SIZE.sm,
  },
  scrollView: {
    flex: 1,
  },
  summaryPanel: {
    ...CARD_SURFACE,
    marginBottom: SPACING.lg,
    overflow: 'hidden',
  },
  tabDivider: {
    marginVertical: 10,
    width: StyleSheet.hairlineWidth,
  },
  tabsRow: {
    flexDirection: 'row',
    height: CARD_HEADER_HEIGHT,
  },
});

export default GraphsScreen;
