import React, { memo, useMemo, useCallback, useEffect, useState, forwardRef, useRef, useImperativeHandle } from 'react';
import { View, Text, StyleSheet, SectionList, ActivityIndicator, RefreshControl } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import DateSeparator from './DateSeparator';
import OperationListItem from './OperationListItem';
import ArrivingRow from './ArrivingRow';
import { isArriving } from '../../hooks/useArrivalClock';
import OperationsListPlaceholder from './OperationsListPlaceholder';
import UpcomingOperations, { OPEN_ROW_STEP, upcomingRowOffset } from './UpcomingOperations';
import UpcomingPullArea from './UpcomingPullArea';
import { useUpcomingDrawer } from '../../hooks/useUpcomingDrawer';
import { useUpcomingTuck } from '../../hooks/useUpcomingTuck';
import * as Currency from '../../services/currency';
import { BORDER_RADIUS, FONT_SIZE, HEIGHTS, SPACING, scrollClearanceWithFab } from '../../styles/designTokens';
import EmptyState from '../EmptyState';
import { relativeDayLabel } from '../../utils/dateUtils';
import { DURATION_ENTER } from '../../utils/motion';
import { offerableCategoryIds, visibleDefaultOffer, visibleHintAlternatives } from '../../utils/categoryHintUtils';
import { CATEGORY_HINT_ROW_HEIGHT } from './CategoryHintRow';

// ── getItemLayout constants ────────────────────────────────────────────────
// The SectionList flattens to [sectionHeader, ...rows, sectionFooter] per
// section. getItemLayout lets scrollToLocation compute a target offset directly
// instead of measuring every cell on the way (which is slow and trips the
// onScrollToIndexFailed fallback). These cover the fixed-height pieces:
//
//   • Row height: OperationListItem's row uses minHeight HEIGHTS.listItem and
//     single-line content, so a row is exactly this tall in the common case.
//   • Separator: the 1px divider rendered INSIDE OperationListItem for every
//     row except the last in a section (see styles.separator there).
//   • Section footer: the cardBottom cap (height BORDER_RADIUS.md) plus its
//     marginBottom (SPACING.xs); the margin is folded in so the following
//     section header lands at the correct offset.
//
// The section header (DateSeparator + cardTop) contains text whose exact line
// height is font/platform dependent, and the list header (the QuickAdd form) is
// dynamic, so both are measured at runtime via onLayout rather than hardcoded.
const ITEM_ROW_HEIGHT = HEIGHTS.listItem;
const ITEM_SEPARATOR_HEIGHT = 1;
const SECTION_FOOTER_HEIGHT = BORDER_RADIUS.md + SPACING.xs;
// Used only until the first DateSeparator card reports its real height:
// paddingTop (SPACING.sm) + ~17px text line + paddingBottom (SPACING.xs) for the
// DateSeparator, plus the cardTop cap (BORDER_RADIUS.md).
const SECTION_HEADER_HEIGHT_FALLBACK = SPACING.sm + 17 + SPACING.xs + BORDER_RADIUS.md;

// How many screens before the end the next page of history is asked for: about a
// second of a hard fling. VirtualizedList also takes half of it as the distance from
// the last mounted row at which it stops waiting between batches.
const HISTORY_LEAD_SCREENS = 6;

// Hoisted so an omitted prop keeps a stable identity across renders. Inline
// `[]` / `() => {}` defaults would allocate anew on every render and, since
// several of these feed the renderItem useCallback deps, would churn its
// identity and defeat the list's row memoization.
const NOOP = () => {};
const NO_SUGGESTIONS = [];
const NO_SECTIONS = [];
const NO_OPERATIONS = [];
const NO_SUMS = {};

// The drawer has to be open before the list can scroll to a row far down in it.
const REVEAL_DELAY = DURATION_ENTER + 40;
const NO_HINTS = {};
const NO_HINT_ROWS = new Map();
const NO_OFFERS = {};
const NO_ARRIVALS = new Map();

// A row saved from a review card stays the same row when its operation gets its own id:
// mounted anew, it would lose its place in the arrival for a frame or two.
const rowKey = (item, arrival) => arrival?.rowKey ?? item.id;

// Shown where a reference cannot be resolved to a name. An em dash is
// language-neutral and reads as "not available", which is what it means.
const UNRESOLVED_PLACEHOLDER = '—';

// The gap under the floating search area. `extra`, when given, is a shared value
// added to `height` on the UI thread (the facet strip growing under the field), so
// the list slides with it. The static height is the end state a test or a first
// frame sees.
const TopInsetSpacer = ({ height, extra = null }) => {
  const animatedStyle = useAnimatedStyle(() => ({ height: height + (extra ? extra.value : 0) }), [height, extra]);
  return <Animated.View style={extra ? [{ height }, animatedStyle] : { height }} />;
};

TopInsetSpacer.propTypes = {
  height: PropTypes.number.isRequired,
  extra: PropTypes.shape({ value: PropTypes.number }),
};

/**
 * OperationsList Component
 *
 * Displays a list of financial operations grouped by date using SectionList so
 * that individual operation rows are properly virtualized. Each section
 * represents one date group; the section header is a DateSeparator and each
 * item is an OperationListItem rendered inside a shared card surface.
 *
 * `upcomingOperations`, dated after today, are not among the sections: they sit
 * in a drawer under a strip at the end of the list's header (UpcomingOperations),
 * which a tap or a pull from the top opens (UpcomingPullArea) and scrolling past
 * it closes (useUpcomingTuck).
 */
const OperationsList = forwardRef(({
  groupedOperations,
  accounts,
  categories,
  language,
  colors,
  t,
  initialLoading = false,
  referenceDataLoading = false,
  loadingMore = false,
  hasMoreOperations = false,
  onLoadMore,
  onEditOperation,
  onLongPressOperation = NOOP,
  onDateSeparatorPress,
  onScroll = NOOP,
  onScrollToIndexFailed = NOOP,
  onContentSizeChange = NOOP,
  refreshing = false,
  onRefresh = null,
  headerComponent = null,
  upcomingOperations = NO_OPERATIONS,
  upcomingSpendingSums = NO_SUMS,
  upcomingExpanded = false,
  onUpcomingExpandedChange = NOOP,
  upcomingPullEnabled = true,
  upcomingPulse = 0,
  topInset = 0,
  topInsetExtra = null,
  pendingSuggestionId = null,
  pendingSuggestions = NO_SUGGESTIONS,
  onApplySuggestion = NOOP,
  onDismissSuggestion = NOOP,
  categoryHints = NO_HINTS,
  onApplyCategoryHint = NOOP,
  onDismissCategoryHint = NOOP,
  defaultOffers = NO_OFFERS,
  onAcceptDefaultOffer = NOOP,
  onDeclineDefaultOffer = NOOP,
  firstRun = false,
  onAddFirstOperation = null,
  searchActive = false,
  arrivals = NO_ARRIVALS,
}, ref) => {

  // Format date label for the separator header. Shared with the quick-add date
  // chip — see relativeDayLabel for why the day comparison is string-to-string
  // and why the date is formatted in the app's language rather than the device's.
  const formatDate = useCallback(
    (dateString) => relativeDayLabel(dateString, { t, language }),
    [t, language],
  );

  // What the rows read of an account: its name and currency. Every save reloads
  // the accounts for their balances, which no row shows, so going by the array
  // itself would re-render every row on screen after each save. The text key
  // changes only when a name, a currency or the set of accounts does.
  const accountsKey = JSON.stringify(accounts.map(({ id, name, currency }) => [id, name, currency]));
  const accountsById = useMemo(
    () => new Map(JSON.parse(accountsKey).map(([id, name, currency]) => [id, { name, currency }])),
    [accountsKey],
  );

  // Format amount with currency symbol
  const formatCurrency = useCallback((accountId, amount) => {
    const account = accountsById.get(accountId);
    if (!account) return amount;
    if (isNaN(parseFloat(amount))) return amount;

    return Currency.formatMoney(amount, account.currency || 'USD', { language });
  }, [accountsById, language]);

  // Get category info (icon + name)
  const getCategoryInfo = useCallback((categoryId) => {
    const category = categories.find(cat => cat.id === categoryId);
    if (!category) return { name: t('unknown_category'), icon: 'help-circle' };

    const getCategoryDisplayName = (catId, cats, translate) => {
      const cat = cats.find(c => c.id === catId);
      if (!cat) return null;

      const name = cat.nameKey ? translate(cat.nameKey) : cat.name;

      if (cat.parentId) {
        const parent = cats.find(c => c.id === cat.parentId);
        if (parent) {
          const parentName = parent.nameKey ? translate(parent.nameKey) : parent.name;
          return `${parentName} / ${name}`;
        }
      }

      return name;
    };

    const categoryName = getCategoryDisplayName(categoryId, categories, t);

    return {
      name: categoryName || t('unknown_category'),
      icon: category.icon || 'help-circle',
    };
  }, [categories, t]);

  // Get account name. The fallback is a neutral dash rather than a word: a row
  // that cannot resolve its account should read as "nothing here yet", not as a
  // label the user might mistake for an account actually called "Unknown".
  const getAccountName = useCallback((accountId) => {
    const account = accountsById.get(accountId);
    return account ? account.name : UNRESOLVED_PLACEHOLDER;
  }, [accountsById]);

  // The list has nothing trustworthy to paint: either the operations query is
  // still running with no rows yet, or the reference data has not arrived (see
  // `sections` below, which withholds the rows for the latter).
  const showPlaceholder = initialLoading || referenceDataLoading;

  // The ledger is empty, not merely this search (see OperationsScreen). Only the
  // empty branch below ever reads it, so a stray `true` beside real rows is inert.
  const showFirstRun = firstRun && !showPlaceholder;

  // The end of the list can scroll clear of both the floating tab bar and the
  // screen's add button (see scrollClearanceWithFab).
  const insets = useSafeAreaInsets();
  const listContentStyle = useMemo(
    () => ({ paddingBottom: scrollClearanceWithFab(insets.bottom) }),
    [insets.bottom],
  );

  // Handle end reached for lazy loading.
  //
  // Suppressed while the placeholder is up: the skeleton means the list is
  // empty, so VirtualizedList reports the end reached immediately and would
  // prefetch further weeks before the first page has even been painted.
  //
  // The end is reported once per length of the list. Reported while there was no
  // more to load (a search has it all at once), it is kept for when there is: the
  // list that comes back may be just as long, and nothing would ask again.
  const endReportedRef = useRef(false);
  const handleEndReached = useCallback(() => {
    if (showPlaceholder) return;
    if (!hasMoreOperations) endReportedRef.current = true;
    else if (!loadingMore) onLoadMore();
  }, [showPlaceholder, loadingMore, hasMoreOperations, onLoadMore]);
  useEffect(() => {
    if (!hasMoreOperations || !endReportedRef.current) return;
    endReportedRef.current = false;
    onLoadMore();
  }, [hasMoreOperations, onLoadMore]);

  // Footer component showing loading indicator
  const renderFooter = useCallback(() => {
    if (!loadingMore) return null;
    return (
      <View style={styles.loadingMoreContainer}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={[styles.loadingMoreText, { color: colors.mutedText }]}>
          {t('loading_more')}
        </Text>
      </View>
    );
  }, [loadingMore, colors, t]);

  // ── Runtime-measured heights for getItemLayout ────────────────────────────
  // Read lazily inside getItemLayout (which RN calls fresh each time), so these
  // are plain refs — updating them needs no re-render and never churns mid-scroll.
  const listHeaderHeightRef = useRef(0);
  const sectionHeaderHeightRef = useRef(SECTION_HEADER_HEIGHT_FALLBACK);
  const sectionHeaderMeasuredRef = useRef(false);

  // The QuickAdd form (list header) grows/shrinks, so always track its latest height.
  const handleListHeaderLayout = useCallback((e) => {
    listHeaderHeightRef.current = e.nativeEvent.layout.height;
  }, []);

  // Section headers are uniform; capture the first real measurement, then keep the
  // tallest seen (expense days show a spending total, income-only days do not).
  const handleSectionHeaderLayout = useCallback((e) => {
    const h = e.nativeEvent.layout.height;
    if (h <= 0) return;
    if (!sectionHeaderMeasuredRef.current) {
      sectionHeaderHeightRef.current = h;
      sectionHeaderMeasuredRef.current = true;
    } else if (h > sectionHeaderHeightRef.current) {
      sectionHeaderHeightRef.current = h;
    }
  }, []);

  // Convert groupedOperations array into SectionList sections.
  //
  // While the reference data (accounts, categories) is still on its FIRST load,
  // the rows are deliberately withheld. Operations come from their own query and
  // routinely arrive first, and a row rendered against an empty categories array
  // resolves its title to t('unknown_category') and its icon to a question mark
  // — content that reads as data loss rather than as loading, and that the next
  // frame contradicts. The skeleton below stands in for that window instead.
  const sections = useMemo(() => (
    referenceDataLoading
      ? NO_SECTIONS
      : groupedOperations.map(group => ({
        title: group.date,
        spendingSums: group.spendingSums,
        data: group.operations,
      }))
  ), [groupedOperations, referenceDataLoading]);

  // Withheld with the sections, and for the same reason.
  const upcoming = referenceDataLoading ? NO_OPERATIONS : upcomingOperations;
  const hasUpcoming = upcoming.length > 0;

  // Every row that can carry a strip under it, wherever it is drawn.
  const hintableOperations = useMemo(
    () => [...sections.flatMap(section => section.data), ...upcoming],
    [sections, upcoming],
  );

  // The rows showing a category-hint strip, by operation id, with the
  // alternatives each offers. Computed once per change of the list, the hints or
  // the categories, so a row's `categoryHint` keeps its identity across renders
  // (OperationListItem is memoized) and the layout below sees the same rows the
  // list draws.
  const hintRows = useMemo(() => {
    if (!categoryHints || Object.keys(categoryHints).length === 0) return NO_HINT_ROWS;
    const offerable = offerableCategoryIds(categories);
    const rows = new Map();
    for (const op of hintableOperations) {
      const alternatives = visibleHintAlternatives(op, categoryHints[String(op.id)], offerable);
      if (alternatives) rows.set(op.id, alternatives);
    }
    return rows.size > 0 ? rows : NO_HINT_ROWS;
  }, [hintableOperations, categoryHints, categories]);

  // The rows offering to make their shop's new usual category its default, by
  // operation id, with that category. The same strip as a hint (a row never
  // shows both: a hint wants the booked category, an offer the one moved to),
  // so the layout below counts either the same way.
  const offerRows = useMemo(() => {
    if (!defaultOffers || Object.keys(defaultOffers).length === 0) return NO_HINT_ROWS;
    const offerable = offerableCategoryIds(categories);
    const rows = new Map();
    for (const op of hintableOperations) {
      const categoryId = visibleDefaultOffer(op, defaultOffers[String(op.id)], offerable);
      if (categoryId && !hintRows.has(op.id)) rows.set(op.id, categoryId);
    }
    return rows.size > 0 ? rows : NO_HINT_ROWS;
  }, [hintableOperations, defaultOffers, categories, hintRows]);

  // Cumulative geometry per section, recomputed only when the sections change.
  // Keeps getItemLayout to an O(log n) binary search instead of an O(items) walk.
  // Stores the parts that don't depend on the measured header heights; those are
  // added at lookup time so a header-height change never invalidates this cache.
  //
  // A row showing a category-hint (or default-offer) strip is that much taller.
  // Strips are few and short-lived, so a section without one carries no per-row
  // table: only a section with a strip gets `hintBefore` (strip heights above
  // each row).
  const layoutCache = useMemo(() => {
    const flatStarts = new Array(sections.length); // flattened index where each section starts
    const dataBefore = new Array(sections.length); // Σ(rows + footer) of all earlier sections
    const counts = new Array(sections.length);     // rows in each section
    const itemsHeights = new Array(sections.length); // total row height of each section
    // null, or for each row j the strip heights above it (entry n: the total)
    const hintBefore = new Array(sections.length);
    let flat = 0;
    let data = 0;
    for (let s = 0; s < sections.length; s++) {
      const rows = sections[s].data;
      const n = rows.length;
      flatStarts[s] = flat;
      dataBefore[s] = data;
      counts[s] = n;
      let hintsH = 0;
      hintBefore[s] = null;
      if (hintRows.size > 0 || offerRows.size > 0) {
        const before = new Array(n + 1);
        for (let j = 0; j < n; j++) {
          before[j] = hintsH;
          if (hintRows.has(rows[j].id) || offerRows.has(rows[j].id)) hintsH += CATEGORY_HINT_ROW_HEIGHT;
        }
        before[n] = hintsH;
        if (hintsH > 0) hintBefore[s] = before;
      }
      const itemsH = n > 0
        ? n * ITEM_ROW_HEIGHT + (n - 1) * ITEM_SEPARATOR_HEIGHT + hintsH
        : 0;
      itemsHeights[s] = itemsH;
      flat += n + 2; // section header + rows + section footer
      data += itemsH + SECTION_FOOTER_HEIGHT;
    }
    return { flatStarts, dataBefore, counts, itemsHeights, hintBefore, totalCount: flat };
  }, [sections, hintRows, offerRows]);

  // Exact offsets for the SectionList's flattened cells. Section header and list
  // header heights come from the measured refs; rows/separators/footers are fixed.
  const getItemLayout = useCallback((_data, index) => {
    const { flatStarts, dataBefore, counts, itemsHeights, hintBefore, totalCount } = layoutCache;
    const headerH = sectionHeaderHeightRef.current;
    const listHeaderH = listHeaderHeightRef.current;

    if (totalCount === 0 || index < 0 || index >= totalCount) {
      return { length: 0, offset: listHeaderH, index };
    }

    // Largest section s whose flattened start is <= index.
    let lo = 0;
    let hi = flatStarts.length - 1;
    let s = 0;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if (flatStarts[mid] <= index) { s = mid; lo = mid + 1; } else { hi = mid - 1; }
    }

    // Offset of section s's header: list header + earlier rows/footers + earlier headers.
    const base = listHeaderH + dataBefore[s] + s * headerH;
    const local = index - flatStarts[s];
    const n = counts[s];

    if (local === 0) {
      return { length: headerH, offset: base, index }; // section header
    }
    if (local <= n) {
      const j = local - 1; // row index within the section
      const before = hintBefore[s];
      const hintsAbove = before ? before[j] : 0;
      const ownHint = before ? before[j + 1] - before[j] : 0;
      const offset = base + headerH + j * (ITEM_ROW_HEIGHT + ITEM_SEPARATOR_HEIGHT) + hintsAbove;
      const isLast = j === n - 1; // last row has no trailing separator
      return {
        length: ITEM_ROW_HEIGHT + ownHint + (isLast ? 0 : ITEM_SEPARATOR_HEIGHT),
        offset,
        index,
      };
    }
    // section footer
    return { length: SECTION_FOOTER_HEIGHT, offset: base + headerH + itemsHeights[s], index };
  }, [layoutCache]);

  // Render the date separator as a section header
  const renderSectionHeader = useCallback(({ section }) => (
    <View style={styles.groupContainer} onLayout={handleSectionHeaderLayout}>
      <DateSeparator
        date={section.title}
        spendingSums={section.spendingSums}
        rolls={arrivals.size > 0 && section.data.some(({ id }) => isArriving(arrivals.get(String(id))))}
        formatDate={formatDate}
        colors={colors}
        language={language}
        t={t}
        onPress={onDateSeparatorPress}
      />
      {/* Top of the card surface — provides radius and background. No border:
          the fill against the page background is what sets the day apart. */}
      <View style={[styles.cardTop, { backgroundColor: colors.surface }]} />
    </View>
  ), [formatDate, colors, onDateSeparatorPress, handleSectionHeaderLayout, arrivals]);

  // Render a closing cap at the bottom of each section's card
  const renderSectionFooter = useCallback(({ section }) => (
    <View style={[styles.cardBottom, { backgroundColor: colors.surface }]} />
  ), [colors]);

  // The drawer of upcoming operations is one card for all its days, so each of its
  // rows names its own. Null for a row that stands under a day header.
  //
  // Read through a ref: `upcoming` is a new array with every page of history that
  // loads, and a callback that changed along with it would re-render every row of
  // the list in the middle of a scroll.
  const upcomingRef = useRef(upcoming);
  useEffect(() => { upcomingRef.current = upcoming; });
  const getUpcomingDateLabel = useCallback(
    (op) => relativeDayLabel(op.date, { t, language, withWeekday: false, markOtherYears: true }),
    [t, language],
  );

  // A static, non-interactive copy of a row, handed to the long-press action
  // menu so it can lift the pressed row above the blurred backdrop. Built here
  // because this is where the category/account/amount formatters live.
  const renderClonedRow = useCallback((op) => (
    <OperationListItem
      operation={op}
      colors={colors}
      t={t}
      categories={categories}
      getCategoryInfo={getCategoryInfo}
      getAccountName={getAccountName}
      formatCurrency={formatCurrency}
      language={language}
      isLast
      onEdit={NOOP}
      dateLabel={upcomingRef.current.includes(op) ? getUpcomingDateLabel(op) : null}
    />
  ), [colors, t, categories, getCategoryInfo, getAccountName, formatCurrency, language, getUpcomingDateLabel]);

  // Bridge OperationListItem's (operation, layout) long-press up to the screen,
  // attaching the lifted-row clone for the action menu.
  const handleItemLongPress = useCallback((op, layout) => {
    onLongPressOperation({ operation: op, layout, row: renderClonedRow(op) });
  }, [onLongPressOperation, renderClonedRow]);

  // One operation row, as the day cards and the upcoming drawer both draw it.
  // Its props are plain values and stable callbacks: OperationListItem is
  // memoized, and must stay so in either place.
  const renderRow = useCallback((item, { testID, isLast, dateLabel = null, arrival }) => (
    <OperationListItem
      key={rowKey(item, arrival)}
      testID={testID}
      operation={item}
      colors={colors}
      t={t}
      categories={categories}
      getCategoryInfo={getCategoryInfo}
      getAccountName={getAccountName}
      formatCurrency={formatCurrency}
      language={language}
      isLast={isLast}
      onEdit={onEditOperation}
      onLongPress={handleItemLongPress}
      suggestionChips={item.id === pendingSuggestionId ? pendingSuggestions : null}
      onApplySuggestion={onApplySuggestion}
      onDismissSuggestion={onDismissSuggestion}
      categoryHint={hintRows.get(item.id) || null}
      onApplyCategoryHint={onApplyCategoryHint}
      onDismissCategoryHint={onDismissCategoryHint}
      defaultOffer={offerRows.get(item.id) || null}
      onAcceptDefaultOffer={onAcceptDefaultOffer}
      onDeclineDefaultOffer={onDeclineDefaultOffer}
      dateLabel={dateLabel}
      arrival={arrival}
    />
  ), [colors, t, categories, getCategoryInfo, getAccountName, formatCurrency, language, onEditOperation, handleItemLongPress, pendingSuggestionId, pendingSuggestions, onApplySuggestion, onDismissSuggestion, hintRows, onApplyCategoryHint, onDismissCategoryHint, offerRows, onAcceptDefaultOffer, onDeclineDefaultOffer]);

  // Render an individual operation row inside the card
  const renderItem = useCallback(({ item, index, section }) => {
    const arrival = arrivals.get(String(item.id));
    const row = renderRow(item, {
      testID: `operation-item-${index}`,
      isLast: index === section.data.length - 1,
      arrival,
    });
    return (
      <View style={[styles.itemWrapper, { backgroundColor: colors.surface }]}>
        {arrival ? <ArrivingRow arrival={arrival} color={colors.primary}>{row}</ArrivingRow> : row}
      </View>
    );
  }, [colors, renderRow, arrivals]);

  const renderUpcomingRow = useCallback(
    (item, index, isLast) => renderRow(item, {
      testID: `upcoming-item-${index}`,
      isLast,
      dateLabel: getUpcomingDateLabel(item),
    }),
    [renderRow, getUpcomingDateLabel],
  );

  // ── Upcoming operations ───────────────────────────────────────────────────
  const upcomingDrawer = useUpcomingDrawer(upcomingExpanded);
  // A pull goes to the drawer while there is a closed one, and to the ordinary
  // refresh otherwise.
  const pullOpensDrawer = hasUpcoming && !upcomingExpanded && upcomingPullEnabled;
  const handleReveal = useCallback(() => onUpcomingExpandedChange(true), [onUpcomingExpandedChange]);
  // Grows by a portion at a time and starts over with the next opening.
  const [upcomingRowLimit, setUpcomingRowLimit] = useState(OPEN_ROW_STEP);
  useEffect(() => {
    if (!upcomingExpanded) setUpcomingRowLimit(OPEN_ROW_STEP);
  }, [upcomingExpanded]);
  const handleShowMoreUpcoming = useCallback(
    () => setUpcomingRowLimit(limit => limit + OPEN_ROW_STEP),
    [],
  );
  // Where the strip starts and the drawer under it ends, from the top of the list.
  const upcomingTopRef = useRef(0);
  const upcomingBottomRef = useRef(0);
  const handleUpcomingLayout = useCallback((event) => {
    const { y, height } = event.nativeEvent.layout;
    upcomingTopRef.current = y;
    upcomingBottomRef.current = y + height;
  }, []);
  const revealTimerRef = useRef(null);
  useEffect(() => () => clearTimeout(revealTimerRef.current), []);

  // A first page with no rows, or none but upcoming ones, leaves the list bare, and
  // its end is not always reported again after a reload: page back from here, or
  // the history before a quiet week would stay out of sight. A page none of whose
  // rows the search shows leaves it bare too: hence the deps. `loadingMore` is left
  // out of the deps on purpose: a load that fails must not start the next one.
  const listIsBare = sections.length === 0 && !showPlaceholder;
  useEffect(() => {
    if (listIsBare && hasMoreOperations) onLoadMore();
  }, [listIsBare, hasMoreOperations, groupedOperations, upcoming, onLoadMore]);

  const sectionListRef = useRef(null);
  const upcomingTuck = useUpcomingTuck(upcomingDrawer, {
    expanded: hasUpcoming && upcomingExpanded,
    refreshable: Boolean(onRefresh),
    getScrollView: useCallback(
      () => sectionListRef.current?.getScrollResponder()?.getNativeScrollRef?.(),
      [],
    ),
    // The floating search covers the first `topInset` of the list.
    getBounds: useCallback(() => ({
      shownUpTo: upcomingTopRef.current - topInset,
      hiddenFrom: upcomingBottomRef.current - topInset,
    }), [topInset]),
    onTuck: useCallback(() => onUpcomingExpandedChange(false), [onUpcomingExpandedChange]),
  });

  // An operation that has just joined is to be seen, whatever trip came before it.
  useEffect(upcomingTuck.forget, [upcomingPulse, upcomingTuck]);

  // VirtualizedList reports the end only once the last row is mounted, which on a fling
  // is when the finger is there. So the scroll itself asks for the next page, once per
  // length of the list: a page that fails is not asked for on every frame. The length
  // is counted in rows, since the event's content height includes the loading footer
  // and may be older than the page that has just landed.
  const askedAtCountRef = useRef(0);
  const askAhead = useCallback(({ contentOffset, layoutMeasurement }) => {
    const { totalCount } = layoutCache;
    const lastCell = getItemLayout(null, totalCount - 1);
    const left = lastCell.offset + lastCell.length - layoutMeasurement.height - contentOffset.y;
    if (left > HISTORY_LEAD_SCREENS * layoutMeasurement.height) {
      askedAtCountRef.current = 0;
    } else if (hasMoreOperations && !loadingMore && askedAtCountRef.current !== totalCount) {
      askedAtCountRef.current = totalCount;
      handleEndReached();
    }
  }, [layoutCache, getItemLayout, hasMoreOperations, loadingMore, handleEndReached]);

  const pullAreaRef = useRef(null);
  const handleScroll = useCallback((event) => {
    const offset = event.nativeEvent.contentOffset.y;
    pullAreaRef.current?.reportOffset(offset);
    upcomingTuck.onScroll(offset);
    askAhead(event.nativeEvent);
    onScroll(event);
  }, [onScroll, upcomingTuck, askAhead]);
  // Android reports the end of momentum after every lifted finger, fling or not.
  const handleScrollRest = useCallback(
    (event) => upcomingTuck.onRest(event.nativeEvent.contentOffset.y),
    [upcomingTuck],
  );

  const keyExtractor = useCallback((item) => rowKey(item, arrivals.get(String(item.id))), [arrivals]);

  // Stable identity for the SectionList's extraData. An inline array literal
  // allocates anew every render, so the list's shallow-compare bailout never
  // holds and rows re-render even when nothing they depend on changed.
  const listExtraData = useMemo(
    () => [accountsById, categories, pendingSuggestionId, hintRows, offerRows, arrivals],
    [accountsById, categories, pendingSuggestionId, hintRows, offerRows, arrivals],
  );

  // Expose FlatList-compatible scroll methods so OperationsScreen can call
  // scrollToOffset/scrollToIndex without knowing the underlying list type.
  useImperativeHandle(ref, () => ({
    scrollToOffset: ({ offset, animated }) => {
      sectionListRef.current?.getScrollResponder()?.scrollTo({ y: offset, animated });
    },
    scrollToIndex: ({ index, animated, viewPosition }) => {
      if (!sectionListRef.current || index < 0 || index >= sections.length) return;
      if (!sections[index] || sections[index].data.length === 0) return;
      sectionListRef.current.scrollToLocation({
        sectionIndex: index,
        itemIndex: 0,
        animated: animated ?? false,
        viewPosition: viewPosition ?? 0,
      });
    },
    // Opens the drawer at the first upcoming operation of `date` or later, or at
    // the last one there is.
    revealUpcoming: (date) => {
      if (upcoming.length === 0) return;
      const found = upcoming.findIndex(op => op.date >= date);
      const index = found === -1 ? upcoming.length - 1 : found;
      setUpcomingRowLimit(limit => Math.max(limit, index + 1));
      upcomingTuck.forget();
      onUpcomingExpandedChange(true);
      clearTimeout(revealTimerRef.current);
      revealTimerRef.current = setTimeout(() => {
        // The nearest row shows from the top of the list, strip and all.
        const rowTop = upcomingTopRef.current + upcomingRowOffset(index) - topInset;
        sectionListRef.current?.getScrollResponder()?.scrollTo({
          y: index === 0 ? 0 : Math.max(0, rowTop),
          animated: true,
        });
      }, REVEAL_DELAY);
    },
  }), [sections, upcoming, onUpcomingExpandedChange, topInset, upcomingTuck]);

  return (
    <UpcomingPullArea
      ref={pullAreaRef}
      drawer={upcomingDrawer}
      active={pullOpensDrawer}
      onReveal={handleReveal}
      onRefresh={onRefresh}
    >
      <SectionList
        ref={sectionListRef}
        contentInsetAdjustmentBehavior="automatic"
        sections={sections}
        renderItem={renderItem}
        renderSectionHeader={renderSectionHeader}
        renderSectionFooter={renderSectionFooter}
        keyExtractor={keyExtractor}
        extraData={listExtraData}
        getItemLayout={getItemLayout}
        ListHeaderComponent={
          (topInset > 0 || headerComponent || hasUpcoming)
            ? (
              <View onLayout={handleListHeaderLayout}>
                {/* Spacer so the first content sits below the floating search bar
                    and scrolls up behind it. Measured as part of the header, so
                    getItemLayout offsets stay correct. */}
                {topInset > 0 ? <TopInsetSpacer height={topInset} extra={topInsetExtra} /> : null}
                {headerComponent}
                {hasUpcoming ? (
                  <UpcomingOperations
                    operations={upcoming}
                    spendingSums={upcomingSpendingSums}
                    expanded={upcomingExpanded}
                    onToggle={onUpcomingExpandedChange}
                    drawer={upcomingDrawer}
                    renderRow={renderUpcomingRow}
                    rowLimit={upcomingRowLimit}
                    onShowMore={handleShowMoreUpcoming}
                    onLayout={handleUpcomingLayout}
                    pulse={upcomingPulse}
                    language={language}
                    colors={colors}
                    t={t}
                  />
                ) : null}
              </View>
            )
            : null
        }
        // Over the rows: a review card that is saved leaves the header for its row.
        // Never switched, as with removeClippedSubviews below.
        ListHeaderComponentStyle={styles.header}
        ListFooterComponent={renderFooter}
        ListEmptyComponent={
          showPlaceholder ? (
            <OperationsListPlaceholder colors={colors} t={t} />
          ) : showFirstRun ? (
            <EmptyState
              testID="operations-first-run"
              mascot
              title={t('operations_empty_title')}
              message={t('operations_empty_message')}
              action={onAddFirstOperation ? {
                label: t('operations_empty_action'),
                onPress: onAddFirstOperation,
                testID: 'operations-first-run-add',
              } : undefined}
            />
          ) : hasUpcoming ? null : (
            // "No operations" would contradict the strip above that counts some.
            //
            // The way out of a search that found nothing is the Reset on the card
            // above it (SearchInsightCard), so the message needs no button.
            <EmptyState
              icon={searchActive ? 'magnify-close' : 'cash-multiple'}
              iconSize={64}
              message={searchActive ? t('no_results') : t('no_operations')}
              // Under the card rather than centred: the search keyboard is usually up,
              // and the middle of the list is behind it.
              fill={!searchActive}
              style={searchActive ? styles.noResults : styles.emptyContainer}
            />
          )
        }
        contentContainerStyle={
          showPlaceholder
            ? listContentStyle
            : sections.length === 0
              ? (showFirstRun ? styles.firstRunList : styles.emptyList)
              : listContentStyle
        }
        onScroll={handleScroll}
        onScrollBeginDrag={upcomingTuck.onDragStart}
        onMomentumScrollEnd={handleScrollRest}
        scrollEventThrottle={16}
        // Swipe-down-to-update: re-runs the bank-notification ingestion and
        // reloads the suggested-operations stack. progressViewOffset drops the
        // spinner below the floating search pill that overlays the list top.
        refreshing={onRefresh ? refreshing : undefined}
        onRefresh={onRefresh || undefined}
        progressViewOffset={onRefresh ? topInset : undefined}
        // The control VirtualizedList would render itself, plus `enabled`: off
        // while a pull belongs to the drawer of upcoming operations, except that
        // a refresh already running keeps it (switching it off drops the spinner).
        refreshControl={onRefresh ? (
          <RefreshControl
            refreshing={refreshing}
            onRefresh={onRefresh}
            progressViewOffset={topInset}
            enabled={refreshing || !pullOpensDrawer}
          />
        ) : undefined}
        onEndReached={handleEndReached}
        onEndReachedThreshold={HISTORY_LEAD_SCREENS}
        onScrollToIndexFailed={onScrollToIndexFailed}
        onContentSizeChange={onContentSizeChange}
        stickySectionHeadersEnabled={false}
        windowSize={10}
        // Five at a time fell behind a hard fling, and the list ran into blank space.
        maxToRenderPerBatch={10}
        initialNumToRender={10}
        updateCellsBatchingPeriod={50}
        // NEVER toggle this at runtime. On Fabric (New Architecture, enabled for
        // this app) flipping removeClippedSubviews on a mounted list desyncs the
        // JS-side view list from SurfaceMountingManager's native one, crashing
        // with "IllegalStateException: addViewAt: failed to insert view ... at
        // index N" (IndexOutOfBoundsException) — see PENNY-16, caused by an
        // earlier attempt to gate this on the (now removed) inline undo bar. The
        // undo affordance now floats outside the list (OperationsScreen), so it is
        // immune to this clipping entirely.
        removeClippedSubviews={true}
      />
    </UpcomingPullArea>
  );
});

OperationsList.displayName = 'OperationsList';

OperationsList.propTypes = {
  language: PropTypes.string,
  groupedOperations: PropTypes.arrayOf(PropTypes.object).isRequired,
  accounts: PropTypes.arrayOf(PropTypes.object).isRequired,
  categories: PropTypes.arrayOf(PropTypes.object).isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  initialLoading: PropTypes.bool,
  referenceDataLoading: PropTypes.bool,
  loadingMore: PropTypes.bool,
  hasMoreOperations: PropTypes.bool,
  onLoadMore: PropTypes.func.isRequired,
  onEditOperation: PropTypes.func.isRequired,
  onLongPressOperation: PropTypes.func,
  onDateSeparatorPress: PropTypes.func.isRequired,
  onScroll: PropTypes.func,
  onScrollToIndexFailed: PropTypes.func,
  onContentSizeChange: PropTypes.func,
  refreshing: PropTypes.bool,
  onRefresh: PropTypes.func,
  headerComponent: PropTypes.element,
  // Dated after today, nearest day first; empty when there are none, and while a
  // search shows them among its results instead.
  upcomingOperations: PropTypes.arrayOf(PropTypes.object),
  upcomingSpendingSums: PropTypes.objectOf(PropTypes.string),
  upcomingExpanded: PropTypes.bool,
  onUpcomingExpandedChange: PropTypes.func,
  // False leaves the pull to what lies in the header (a card that scrolls).
  upcomingPullEnabled: PropTypes.bool,
  upcomingPulse: PropTypes.number,
  topInset: PropTypes.number,
  // A Reanimated shared value added to `topInset` on the UI thread, for a part of
  // the floating search area that grows and shrinks (the facet strip). The list
  // then follows it frame by frame without a state update in each one.
  topInsetExtra: PropTypes.shape({ value: PropTypes.number }),
  pendingSuggestionId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  pendingSuggestions: PropTypes.arrayOf(PropTypes.string),
  onApplySuggestion: PropTypes.func,
  onDismissSuggestion: PropTypes.func,
  categoryHints: PropTypes.objectOf(PropTypes.shape({
    categoryId: PropTypes.string,
    alternatives: PropTypes.arrayOf(PropTypes.string),
  })),
  onApplyCategoryHint: PropTypes.func,
  onDismissCategoryHint: PropTypes.func,
  defaultOffers: PropTypes.objectOf(PropTypes.shape({
    fromCategoryId: PropTypes.string,
    toCategoryId: PropTypes.string,
  })),
  onAcceptDefaultOffer: PropTypes.func,
  onDeclineDefaultOffer: PropTypes.func,
  // The user has no operations at all (as opposed to none matching a search):
  // the empty state is Penny's welcome instead of the plain message.
  firstRun: PropTypes.bool,
  // Present only while the welcome should offer a button; absent, it is text only.
  onAddFirstOperation: PropTypes.func,
  // A search or filter is active, so an empty list means "nothing matches", not
  // "no operations yet".
  searchActive: PropTypes.bool,
  // The rows new to the list, by operation id as a string (see ArrivingRow).
  arrivals: PropTypes.instanceOf(Map),
};

// Wrapped in memo so a parent re-render with unchanged props skips re-rendering
// the whole list. Paired with the stable extraData above, this keeps the
// SectionList from redoing work when nothing it depends on has changed.
const MemoizedOperationsList = memo(OperationsList);

MemoizedOperationsList.displayName = 'OperationsList';

const styles = StyleSheet.create({
  // The day card is drawn in three slices (cardTop, a wrapper per row,
  // cardBottom) and carries no border: its fill against the page background is
  // the separation, as with LIST_GROUP in componentStyles.
  cardBottom: {
    borderBottomLeftRadius: BORDER_RADIUS.md,
    borderBottomRightRadius: BORDER_RADIUS.md,
    height: BORDER_RADIUS.md,
    marginBottom: SPACING.xs,
    marginHorizontal: SPACING.lg,
  },
  cardTop: {
    borderTopLeftRadius: BORDER_RADIUS.md,
    borderTopRightRadius: BORDER_RADIUS.md,
    height: BORDER_RADIUS.md,
    marginHorizontal: SPACING.lg,
  },
  emptyContainer: {
    flex: 1,
    paddingTop: 80,
  },
  // flexGrow, never `flex: 1`: that kept the height of the rows a search had just
  // replaced, thousands of pixels, and centred the message far below the screen.
  emptyList: {
    flexGrow: 1,
  },
  // The welcome is taller than the plain message,
  // and beside the pinned quick-add form it can be taller than what the form
  // leaves, so the content has to be able to grow past the viewport and scroll.
  // The bottom padding keeps the button clear of the floating tab bar.
  firstRunList: {
    flexGrow: 1,
    paddingBottom: 180,
  },
  groupContainer: {},
  header: {
    zIndex: 1,
  },
  itemWrapper: {
    marginHorizontal: SPACING.lg,
    overflow: 'hidden',
  },
  loadingMoreContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.xl,
  },
  loadingMoreText: {
    fontSize: FONT_SIZE.md,
    marginTop: SPACING.sm,
  },
  noResults: {
    paddingTop: SPACING.xxl * 2,
  },
});

export default MemoizedOperationsList;
