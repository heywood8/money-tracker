import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { View, StyleSheet, FlatList } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated, { useSharedValue, useAnimatedStyle, withTiming } from 'react-native-reanimated';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { useBudgetsData } from '../contexts/BudgetsDataContext';
import { useCategories } from '../contexts/CategoriesContext';
import { useAccountsData } from '../contexts/AccountsDataContext';
import MonthlyPlanSection from '../components/budgets/MonthlyPlanSection';
import MonthSummaryCard from '../components/budgets/MonthSummaryCard';
import MonthPickerSheet from '../components/budgets/MonthPickerSheet';
import CurrencySheet from '../components/CurrencySheet';
import PeriodHeader from '../components/PeriodHeader';
import AddFAB from '../components/AddFAB';
import TabBarFade from '../components/TabBarFade';
import LoadingView from '../components/LoadingView';
import { HORIZONTAL_PADDING, SPACING, scrollClearanceWithFab } from '../styles/designTokens';
import { currentMonthKey, addMonths, formatMonthLabel } from '../utils/monthUtils';
import { TIMING_ENTER } from '../utils/motion';

// The Budgets screen is a single month-scoped list rendered by
// MonthlyPlanSection (Budgets v3: the per-category budgets list, the monthly plan
// and the Planned tab all collapsed into it). The FlatList here exists purely to
// host that section as a scrollable header, so its own data is always empty.
// Module-level so the reference never changes.
const EMPTY_LIST = [];
const renderNothing = () => null;

// How far the plan travels when the month changes, and for how long.
//
// A few dp, not a screen width. The tab strip already owns full-bleed horizontal
// travel (SimpleTabs swipes between tabs), so a plan that slid the whole way
// would claim to be a second pager on the same axis. This is a directional hint:
// enough to say "later" or "earlier", not enough to be mistaken for navigation.
//
// Nothing animates out. The two months would have to be mounted at once for
// that, and they stack vertically inside the FlatList header — the exiting copy
// would push the incoming one down the screen. The graph panel resolved the same
// problem the same way (chartTransitions.js): a fade through, not a cross-fade.
//
// The plan dims rather than disappears, and settles quickly: starting from
// nothing, a run of taps through the months kept the screen blank throughout.
const MONTH_SHIFT = 8;
const MONTH_TRANSITION_DURATION = 150;
const MONTH_START_OPACITY = 0.55;

const BudgetScreen = () => {
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const { t, language } = useLocalization();
  // convertAllBudgets/setConvertAllBudgets is the shared multi-currency toggle:
  // owned here (BudgetsDataContext) and consumed by BudgetPlansDataContext, so
  // the whole merged screen converts consistently. `loading` is a proxy for "DB
  // ready" (BudgetsDataContext still loads the legacy `budgets` table on mount).
  // selectedCurrency lives in the context rather than in this screen's state:
  // BudgetPlansDataContext has to recompute its plan statuses in the very
  // currency the chip names, or the card prints converted rows above totals
  // still computed in each plan's stored currency.
  const {
    loading, convertAllBudgets, setConvertAllBudgets,
    displayCurrency: selectedCurrency, setDisplayCurrency: setSelectedCurrency,
  } = useBudgetsData();
  const { categories } = useCategories();
  const { accounts } = useAccountsData();

  // The whole screen is scoped to one month via a single shared ‹ Month › header;
  // MonthlyPlanSection is controlled from here.
  //
  // The direction of travel rides along with the key rather than living in its
  // own state: it is only ever meaningful for the render that the new month
  // causes, and two separate setState calls could be batched into an order where
  // the plan animates the wrong way. `dir` is null on the first render, which is
  // what keeps the screen from animating on mount.
  const [monthState, setMonthState] = useState(() => ({ key: currentMonthKey(), dir: null }));
  const month = monthState.key;
  const isCurrentMonth = month === currentMonthKey();

  // Reported by the header as it lays out; the list pads its top by this so the
  // plan starts below the glass and scrolls under it.
  const [headerHeight, setHeaderHeight] = useState(0);

  // Lets the FAB open the "add allocation" flow without lifting that section's
  // modal state up into this screen.
  const monthlyPlanRef = useRef(null);
  const handleOpenAddAllocation = useCallback(() => monthlyPlanRef.current?.openAddLine(), []);

  // The month's remainder, reported up from the plan section so the header can
  // print it. Replaced only when a field actually differs: the section re-reports
  // on every recompute, and swapping in an equal-but-new object each time would
  // re-render this screen (and the whole plan below it) for nothing.
  const [planTotals, setPlanTotals] = useState(null);
  const handleTotalsChange = useCallback((next) => {
    setPlanTotals(prev => (
      prev
        && prev.remainder === next.remainder
        && prev.hasIncomeBasis === next.hasIncomeBasis
        && prev.currency === next.currency
        && prev.allocated === next.allocated
        && prev.actual === next.actual
        && prev.expectedIncome === next.expectedIncome
        && prev.isBlank === next.isBlank
        ? prev
        : next
    ));
  }, []);

  const handlePrevMonth = useCallback(() => setMonthState(s => ({ key: addMonths(s.key, -1), dir: -1 })), []);
  const handleNextMonth = useCallback(() => setMonthState(s => ({ key: addMonths(s.key, 1), dir: 1 })), []);
  // The screen stays mounted across tab switches, so a user who navigates away
  // from the current month and comes back later would otherwise land on a stale
  // month with no obvious way back. Surface a visible "jump to current month"
  // control instead of silently auto-resetting the month on focus.
  //
  // The jump can go either way, so the direction is read off the keys. They are
  // 'YYYY-MM', so a plain string compare orders them. Returning the same object
  // when the user is already on the current month keeps the plan from re-rendering
  // (and from animating) for a tap that changes nothing.
  const handleJumpToCurrentMonth = useCallback(() => setMonthState(s => {
    const key = currentMonthKey();
    return key === s.key ? s : { key, dir: key > s.key ? 1 : -1 };
  }), []);

  // The arrows are a stepper, which is the right shape for the neighbouring
  // month and the wrong one for a month half a year off — eight taps, each
  // re-rendering and re-animating the whole plan on the way past. Tapping the
  // month name itself opens a grid of the year's twelve; it was the only thing
  // in that header that did nothing when pressed, and it is what a person
  // reaches for when they want a different month.
  //
  // Direction is read off the keys exactly as the jump does ('YYYY-MM' string
  // compare orders them), and picking the month already on screen returns the
  // same state object so the plan neither re-renders nor animates for it.
  const [monthPickerVisible, setMonthPickerVisible] = useState(false);
  const handleOpenMonthPicker = useCallback(() => setMonthPickerVisible(true), []);
  const handleCloseMonthPicker = useCallback(() => setMonthPickerVisible(false), []);
  const handlePickMonth = useCallback((key) => setMonthState(s => (
    key === s.key ? s : { key, dir: key > s.key ? 1 : -1 }
  )), []);

  // Month navigation is the Budgets tab's primary axis, and it was the only
  // navigation in the app with no spatial story: the sticky header said a new
  // month and the entire plan under it was simply replaced, mid-scroll, with no
  // indication of which way through the year the user had moved.
  //
  // Driven by a shared value rather than by Reanimated's `entering` on a keyed
  // view, because remounting the FlatList's header on every month would reset the
  // scroll position — the plan would jump to the top as well as change.
  // One value drives both the fade and the travel: they are the same 0→1
  // arrival, so a second animation with an identical config would only be a
  // second thing that can fall out of sync. `monthDir` is set, never animated —
  // it is which way this particular arrival comes from.
  const monthProgress = useSharedValue(1);
  const monthDir = useSharedValue(0);
  useEffect(() => {
    if (monthState.dir === null) return;
    monthDir.value = monthState.dir;
    monthProgress.value = 0;
    monthProgress.value = withTiming(1, { ...TIMING_ENTER, duration: MONTH_TRANSITION_DURATION });
  }, [monthState, monthProgress, monthDir]);

  const monthTransitionStyle = useAnimatedStyle(() => ({
    opacity: MONTH_START_OPACITY + (1 - MONTH_START_OPACITY) * monthProgress.value,
    transform: [{ translateX: (1 - monthProgress.value) * monthDir.value * MONTH_SHIFT }],
  }));

  // Memoize unique currencies from accounts
  const currencies = useMemo(() =>
    [...new Set(accounts.map(acc => acc.currency))],
  [accounts],
  );

  // Picking the display currency used to be a floating wheel parked over the
  // plan card's bottom rows, with a convert-all badge tucked into its corner —
  // an always-on overlay for a setting changed once in a while, which also
  // forced 260dp of dead scroll padding so the card's own totals could be
  // scrolled out from under it. It is a header control now: a bottom sheet,
  // like every other whole-screen choice in the app.
  //
  // The sheet replaced a `showDialog` whose *buttons* were the currencies. It
  // read as an action row because that is what it was: seven bare codes wrapping
  // right-aligned across two lines with Cancel among them, no names, and nothing
  // marking the one currently in force. See CurrencySheet.
  const [currencySheetVisible, setCurrencySheetVisible] = useState(false);
  const handleOpenCurrencyPicker = useCallback(() => setCurrencySheetVisible(true), []);
  const handleCloseCurrencyPicker = useCallback(() => setCurrencySheetVisible(false), []);

  // Seed the currency from the first account, and re-seed whenever the selected
  // one stops existing (its last account was deleted). The membership check is not
  // cosmetic: the picker is only rendered while currencyItems.length > 1, so a
  // stale selection could otherwise survive with no UI left to change it, and it
  // is the currency the whole tab is read in (and the one any plan it creates is
  // stored in).
  useEffect(() => {
    if (accounts.length === 0) {
      if (selectedCurrency) setSelectedCurrency('');
      return;
    }
    if (!selectedCurrency || !currencies.includes(selectedCurrency)) {
      setSelectedCurrency(accounts[0].currency);
    }
  }, [accounts, currencies, selectedCurrency]);

  const expenseCategories = useMemo(() =>
    categories.filter(cat => cat.categoryType === 'expense'),
  [categories],
  );

  const incomeCategories = useMemo(() =>
    categories.filter(cat => cat.categoryType === 'income'),
  [categories],
  );

  const handleToggleConvert = useCallback(() => setConvertAllBudgets(prev => !prev), [setConvertAllBudgets]);

  // The month header is a glass overlay (components/PeriodHeader) rather than a
  // band the list starts below: the plan scrolls under it and shows through.
  // That means this screen has to know how tall it is, which the header reports
  // as it lays out — see listContentStyle.
  const monthHeader = useMemo(() => (
    <PeriodHeader
      label={formatMonthLabel(month, language)}
      onPrev={handlePrevMonth}
      onNext={handleNextMonth}
      prevLabel={t('previous_month')}
      nextLabel={t('next_month')}
      onPressTitle={handleOpenMonthPicker}
      titleLabel={`${t('select_month')}: ${formatMonthLabel(month, language)}`}
      titleActive={monthPickerVisible}
      showJumpToCurrent={!isCurrentMonth}
      onJumpToCurrent={handleJumpToCurrentMonth}
      jumpLabel={t('jump_to_current_period')}
      currencies={currencies}
      selectedCurrency={selectedCurrency}
      onPressCurrency={handleOpenCurrencyPicker}
      currencyActive={currencySheetVisible}
      currencyLabel={`${t('currency')}: ${selectedCurrency}`}
      colors={colors}
      onHeightChange={setHeaderHeight}
      testIDPrefix="budget-month"
    />
  ), [colors, month, isCurrentMonth, t, language,
    currencies, selectedCurrency, currencySheetVisible,
    monthPickerVisible, handleOpenMonthPicker,
    handleOpenCurrencyPicker, handlePrevMonth, handleNextMonth, handleJumpToCurrentMonth]);

  // The shape of the month: what is spent, what the plan still has ahead of it,
  // and what is not committed at all. It is the first thing in the body rather
  // than in the header, so it scrolls under the glass with everything it
  // belongs to and the two tabs' headers stay the same height.
  //
  // The card had a headline figure of its own — the remainder, over a pill
  // holding the plan's fill. That remainder is the free entry of its own legend
  // to the digit, so the card opened by printing its last column twice at four
  // times the size. See MonthSummaryCard.
  //
  // Left out for a month with no plan and no lines: an empty bar over an empty
  // state says "nothing here" twice.
  const summaryCard = useMemo(() => !planTotals?.isBlank && (
    <MonthSummaryCard
      totals={planTotals}
      month={month}
      colors={colors}
      t={t}
    />
  ), [planTotals, month, colors, t]);

  const listHeader = useMemo(() => (
    <>
      {summaryCard}
      <MonthlyPlanSection
        ref={monthlyPlanRef}
        currency={selectedCurrency}
        expenseCategories={expenseCategories}
        incomeCategories={incomeCategories}
        accounts={accounts}
        month={month}
        convertAll={convertAllBudgets}
        onTotalsChange={handleTotalsChange}
        onShowMonth={handlePickMonth}
      />
    </>
  ), [summaryCard, selectedCurrency, expenseCategories, incomeCategories, accounts, month,
    convertAllBudgets, handleTotalsChange, handlePickMonth]);

  // The list starts one gap below the header's solid part and scrolls under it
  // from there. Measured rather than assumed: the header is one line whatever
  // it holds, but that line is taller at a large font scale. At the other end
  // the plan can scroll clear of both the tab bar and the FAB.
  const listContentStyle = useMemo(
    () => [styles.listContent, {
      paddingTop: headerHeight + SPACING.md,
      paddingBottom: scrollClearanceWithFab(insets.bottom),
    }],
    [headerHeight, insets.bottom],
  );

  if (loading) {
    return <LoadingView testID="budget-screen-loading" />;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]} testID="budget-screen">
      {/* The scrolling layer as a whole is what belongs to the month, so it is
          what moves — wrapping the memoized header instead would have put an
          animated style into that memo's dependencies, and a style object that
          ever stopped being referentially stable would rebuild the entire plan
          on every render of this screen. It is rendered before the header
          because the header is an overlay the plan passes under. */}
      <Animated.View style={[styles.planLayer, monthTransitionStyle]} testID="budget-plan-transition">
        {/* The plan's forms are rendered inside this list, and touches in them go
            through it, their own window or not: without "handled" it takes the
            first tap on Save for itself, to put the keyboard away. */}
        <FlatList
          keyboardShouldPersistTaps="handled"
          testID="budget-plan-list"
          data={EMPTY_LIST}
          keyExtractor={(item) => item.id}
          renderItem={renderNothing}
          ListHeaderComponent={listHeader}
          contentContainerStyle={listContentStyle}
        />
      </Animated.View>
      <TabBarFade />
      {monthHeader}

      <MonthPickerSheet
        visible={monthPickerVisible}
        monthKey={month}
        onSelect={handlePickMonth}
        onClose={handleCloseMonthPicker}
        colors={colors}
        t={t}
        language={language}
        testIDPrefix="budget-month-picker"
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
        convertAll={convertAllBudgets}
        onToggleConvert={handleToggleConvert}
        testIDPrefix="budget-currency"
      />

      <AddFAB
        onPress={handleOpenAddAllocation}
        testID="budget-add-fab"
        accessibilityLabel={t('add_allocation')}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  listContent: {
    flexGrow: 1,
    // paddingBottom is set inline from the bottom inset (scrollClearanceWithFab).
    // It was once 260 to also clear the floating currency wheel, which left
    // roughly a quarter of the screen as dead space at the end of the list; the
    // wheel moved into the header.
    paddingHorizontal: HORIZONTAL_PADDING,
  },
  // The animated wrapper sits between the screen's column and the FlatList, so
  // it has to pass the remaining height through or the list collapses to nothing.
  planLayer: {
    flex: 1,
  },
});

export default BudgetScreen;
