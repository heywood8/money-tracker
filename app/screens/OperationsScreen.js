import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { View, StyleSheet, FlatList, TextInput, Modal, Keyboard, BackHandler, AppState, Dimensions } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, withSpring, runOnJS } from 'react-native-reanimated';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { TOP_CONTENT_SPACING, HORIZONTAL_PADDING, SPACING, BORDER_RADIUS, HEIGHTS, SEARCH_BAR_HEIGHT, Z_INDEX } from '../styles/designTokens';
import { useLocalization } from '../contexts/LocalizationContext';
import { useDialog } from '../contexts/DialogContext';
import { useOperationsData } from '../contexts/OperationsDataContext';
import { useOperationsActions } from '../contexts/OperationsActionsContext';
import { useAccountsData } from '../contexts/AccountsDataContext';
import { useCategories } from '../contexts/CategoriesContext';
import { useTabFocused } from '../contexts/TabFocusContext';
import { useTourActions } from '../contexts/TourContext';
import { useYearReviewActions } from '../contexts/YearReviewContext';
import { setLastAccessedAccount } from '../services/LastAccount';
import { appEvents, EVENTS } from '../services/eventEmitter';
import * as haptics from '../services/haptics';
import { formatDate as toDateString } from '../services/BalanceHistoryDB';
import { getDistinctLabels, getOperationById } from '../services/OperationsDB';
import {
  parseLabels, serializeLabels, addLabel, hasLabel, normalizeMerchantLabel, prependPrimaryLabel,
} from '../utils/labelUtils';
import { buildRepeatedOperation } from '../utils/operationUtils';
import { getDriveBackupStatusLabel } from '../utils/driveBackupStatus';
import OperationModal from '../modals/OperationModal';
import Calculator from '../components/Calculator';
import IconButton from '../components/IconButton';
import ListCard from '../components/ListCard';
import OperationsList from '../components/operations/OperationsList';
import OperationActionMenu from '../components/operations/OperationActionMenu';
import QuickAddForm from '../components/operations/QuickAddForm';
import QuickAddRateSync from '../components/operations/QuickAddRateSync';
import NotificationBindingStack from '../components/operations/NotificationBindingStack';
import { FoldGap } from '../components/operations/CardFold';
import PickerModal from '../components/operations/PickerModal';
import UndoSnackbar, { UNDO_DURATION_MS } from '../components/operations/UndoSnackbar';
import StatusSnackbar from '../components/operations/StatusSnackbar';
import { SUGGESTION_TIMEOUT_MS } from '../components/operations/DescriptionSuggestionRow';
import SearchBar, { PILL_CONTENT } from '../components/search/SearchBar';
import FacetStrip from '../components/search/FacetStrip';
import FacetStripReveal from '../components/search/FacetStripReveal';
import SearchBacking from '../components/search/SearchBacking';
import FacetSheet from '../components/search/FacetSheet';
import SearchInsightCard from '../components/operations/SearchInsightCard';
import GettingStartedCard from '../components/operations/GettingStartedCard';
import YearReviewOffer from '../components/yearReview/YearReviewOffer';
import {
  buildSearchInsight, getSearchChartType, operationsOfMonth, sumOperations,
} from '../utils/searchInsight';
import { splitUpcoming, sumSpending } from '../utils/upcomingOperations';
import { groupByDay } from '../utils/operationDays';
import { buildAppliedFilterLabel } from '../utils/appliedFilters';
import { FACET_CLEARS } from '../utils/searchFacets';
import { getCategoryNames } from '../utils/categoryUtils';
import * as Currency from '../services/currency';
import { hasOperation, evaluateExpression } from '../utils/calculatorUtils';
import useMultiCurrencyTransfer from '../hooks/useMultiCurrencyTransfer';
import useOperationPicker from '../hooks/useOperationPicker';
import useQuickAddForm from '../hooks/useQuickAddForm';
import usePendingOperationSuggestions from '../hooks/usePendingOperationSuggestions';
import useArrivals from '../hooks/useArrivals';
import useAutoBookedArrivals from '../hooks/useAutoBookedArrivals';
import useCategoryHints from '../hooks/useCategoryHints';
import useUpcomingPulse from '../hooks/useUpcomingPulse';
import useOnForeground from '../hooks/useOnForeground';
import useGettingStarted, { TOUR_OFFER } from '../hooks/useGettingStarted';
import useYearReviewOffer from '../hooks/useYearReviewOffer';
import { useSearch } from '../contexts/SearchContext';
import { pushReturn } from '../navigation/backTrail';
import { useDriveBackup } from '../contexts/DriveBackupContext';
import { useDisplaySettings } from '../contexts/DisplaySettingsContext';
import { TIMING_ENTER, TIMING_EXIT, DURATION_ENTER, DURATION_EXIT, SPRING_SETTLE, recommitSharedValue } from '../utils/motion';
import AddFAB, { FAB_BOTTOM_OFFSET } from '../components/AddFAB';
import TabBarFade from '../components/TabBarFade';

// Note: dynamic createStyles removed to keep linting stable.

// Ceiling for the quick-add clip, not a size: at rest the clip must not
// constrain the form, because the form's height changes underneath it (transfer
// fields appear, a suggestion deck stacks over it) and pinning it to whatever it
// measured last would slice those off. The collapse animation never travels from
// here — it starts at the block's measured height (see the searchMode effect).
//
// Exported so a test can tell an open clip from a collapsed one by the value the
// shared value holds, rather than by repeating the number.
export const QUICK_ADD_UNCLIPPED = 1000;

// How long after a deck arrives its landing is inspected — long enough for the
// clip, the card entrance and the layout pass that measures them to settle.
const DECK_SETTLE_MS = 600;

// The list counts as at its top until it is scrolled past about the calculator: no
// button to go back up, and no far history kept for its sake on a reload.
const LIST_TOP_OFFSET = 250;

// How long after a saved quick-add a tap with no amount is the rest of a double tap.
const DOUBLE_TAP_MS = 500;

// The diagnostic log is a 500-entry ring buffer (LogService's MAX_ENTRIES), and
// the quick-add wrapper is the noisiest thing on this screen: a LayoutAnimation
// walks it down a pixel per frame (450, 449, 448 …) and every step used to take
// a line. The 2026-09-18 export spent 180 of its 500 entries on those frames and
// had evicted the deck's arrival — the only part of the file anyone needed to
// read — before it was ever uploaded. So a run of layout passes takes two lines
// whatever distance it covers: the pass that starts it, and the value it settles
// on once it has stopped moving. A move below the epsilon does not even start a
// line of its own — measured against the last LOGGED height, so a frame-by-frame
// walk cannot accumulate its way into one line per 8dp travelled.
const LAYOUT_LOG_EPSILON = 8;
const LAYOUT_SETTLE_LOG_MS = 250;

// Every search field at rest. A "Find by" chip from the long-press menu merges
// its one filter over this, so the search it starts is that one thing alone.
// Module-level so the arrays keep their identity from one chip to the next: the
// reload effect compares filters by reference.
const BLANK_SEARCH = {
  text: '',
  types: [],
  accountIds: [],
  categoryIds: [],
  labels: [],
  dateRange: { startDate: null, endDate: null },
  amountRange: { min: null, max: null },
};

// Map a QuickAdd validation failure to the form field that should flash red,
// so single-field omissions get the same lightweight inline treatment the
// missing-category case already had (instead of a blocking OK dialog). The
// order mirrors validateOperation; returns null for anything not tied to a
// single visible field (e.g. missing type/date), which falls back to a dialog.
export const getQuickAddFlashField = (op) => {
  if (!op.amount || isNaN(parseFloat(op.amount)) || parseFloat(op.amount) <= 0) return 'amount';
  if (!op.accountId) return 'account';
  if (op.type === 'transfer') {
    if (!op.toAccountId || op.accountId === op.toAccountId) return 'toAccount';
  } else if (!op.categoryId) {
    return 'category';
  }
  return null;
};

const OperationsScreen = () => {
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();

  const { t, language } = useLocalization();
  const { showDialog } = useDialog();
  const {
    operations,
    loading: operationsLoading,
    loadingMore,
    hasMoreOperations,
    searchState,
    hasActiveSearch,
    activeFilters,
    resultsFilters,
  } = useOperationsData();
  const {
    deleteOperation,
    addOperation,
    addOptimisticOperation,
    removeOptimisticOperation,
    replaceOptimisticOperation,
    updateOperation,
    validateOperation,
    loadMoreOperations,
    jumpToDate,
    reportListAtTop,
    setSearchText,
    updateSearchFilters,
    clearAllSearch,
    loadInitialOperations,
  } = useOperationsActions();
  // Other categories an automatically booked purchase from a shop that spans
  // several may belong to, offered under its row (see categoryHints.js), and,
  // once one of them has become the shop's usual category, the offer to make it
  // the default (defaultCategoryOffers.js).
  const {
    categoryHints, defaultOffers, applyHint, dismissHint, acceptDefaultOffer, declineDefaultOffer,
  } = useCategoryHints({ updateOperation });
  const { accounts, visibleAccounts, loading: accountsLoading } = useAccountsData();
  const { categories, loading: categoriesLoading } = useCategories();

  // Accounts and categories are fetched by their own providers, independently of
  // the operations query, and routinely settle after it. A row rendered in that
  // window resolves its category to "Unknown" with a question-mark icon and its
  // per-day totals to nothing — the list looks broken rather than busy. Treat
  // the window as part of the list's loading state and let the skeleton hold it.
  //
  // Gated on the array still being EMPTY, not on `loading` alone. Both providers
  // now route background reloads (RELOAD_ALL after an import, a language switch)
  // through a separate flag precisely because those keep the previously loaded
  // data on hand — but the length check is what makes this gate say "there is
  // nothing to render yet" rather than "a fetch is in flight", so it stays.
  const referenceDataLoading = Boolean(
    (categoriesLoading && categories.length === 0)
    || (accountsLoading && accounts.length === 0),
  );

  // What the list can actually paint. Everything that waits for "the list has
  // real rows" keys off this rather than off operationsLoading alone, so a
  // pending scroll target is not consumed against a skeleton.
  const listLoading = operationsLoading || referenceDataLoading;

  // Display preferences. Read defensively: the context has no default value, so
  // a missing provider (e.g. in unit tests) yields undefined.
  const displaySettings = useDisplaySettings();
  // Whether the quick-add panel is pinned open at the top of the list. Only an
  // explicit `false` collapses it, so an absent provider keeps the historical
  // always-open behaviour.
  const showQuickAddPanel = !(displaySettings && displaySettings.showQuickAddPanel === false);

  const [modalVisible, setModalVisible] = useState(false);
  const [editingOperation, setEditingOperation] = useState(null);
  const [isNew, setIsNew] = useState(false);
  // Whether the operation form should come up with its category picker already
  // open. Only the "Change category" notification button sets it (see
  // handleOpenOperationCategory); every other way into the form opens the form.
  const [openCategoryPicker, setOpenCategoryPicker] = useState(false);
  const [showScrollToTop, setShowScrollToTop] = useState(false);
  const [showDatePicker, setShowDatePicker] = useState(false);
  const [selectedDate, setSelectedDate] = useState(new Date());
  const [scrollToDateString, setScrollToDateString] = useState(null);
  const [pendingScroll, setPendingScroll] = useState(false);
  const [pendingSuggestionId, setPendingSuggestionId] = useState(null);
  const [pendingSuggestions, setPendingSuggestions] = useState([]);
  // Latest known description for the operation the suggestion row targets. Kept in
  // a ref so applying a label does not depend on the freshly-created operation
  // having already been re-loaded into `operations` (which is async).
  const pendingOpDescRef = useRef('');
  // Which quick-add the label suggestions are being looked up for.
  const suggestionLookupRef = useRef(0);
  // When the last quick-add was saved.
  const lastQuickAddAtRef = useRef(0);
  // Undo bar for the last reversible action — a just-added operation, a
  // just-deleted one, or a search reset (which carries the `searchState` it
  // cleared, and no id). `token` bumps on every action so the snackbar remounts
  // (restarting its countdown/animation) when actions land back-to-back within
  // the 5-second window; a newer bar replaces the pending one.
  // null | { kind: 'add' | 'delete', id, token } | { kind: 'search-reset', id: null, token, searchState }
  const [undoInfo, setUndoInfo] = useState(null);
  const undoTokenRef = useRef(0);
  // Operations hidden from the list because a delete is in flight for them. An
  // id goes in the moment Delete is tapped and comes out either on Undo (the
  // row returns untouched) or once the committed delete has actually dropped it
  // from `operations` — never in between, or the row would flash back for the
  // frames between commit and reload.
  const [hiddenOperationIds, setHiddenOperationIds] = useState(() => new Set());
  // The single id whose deletion is still deferred (its undo window is open).
  // A ref, not state: the commit path has to read it synchronously from an
  // unmount cleanup and from a second delete landing in the same frame.
  const pendingDeleteRef = useRef(null);
  // Long-press quick-action menu on a row: null | { operation, layout, row }
  const [actionMenu, setActionMenu] = useState(null);
  // Which facet's sheet is open: null | 'period' | 'category' | 'type' | 'account' | 'amount'
  const [activeFacet, setActiveFacet] = useState(null);
  // The search field, for flushing its debounced text before search is left.
  const searchBarRef = useRef(null);
  // Starts at the bar's real height, not at an estimate for onLayout to put right.
  // The list takes the height through an animated style, and Reanimated drops a value
  // set while the JS thread is blocked for over two seconds, as a start with a lot to
  // load can do: the list then stood 2 dp low until search was opened.
  const [searchBarAreaHeight, setSearchBarAreaHeight] = useState(SEARCH_BAR_HEIGHT);
  // How tall the facet strip is right now, 0 while search is closed. FacetStripReveal
  // tweens it; the list adds it to its top inset and the scroll-to-top button rides
  // on it, all on the UI thread, so the content slides with the strip instead of
  // jumping when the strip mounts.
  const facetStripHeight = useSharedValue(0);
  const scrollToTopShift = useAnimatedStyle(() => ({ transform: [{ translateY: facetStripHeight.value }] }));
  // 1 while the list is scrolled at all, so rows are passing under the search
  // area; shows the soft lower edge of its backing (see SearchBacking). Written
  // only when the answer changes, not on every scroll event.
  const scrolledUnderSearch = useSharedValue(0);
  const scrolledUnderSearchRef = useRef(false);
  // Which QuickAdd field failed validation, if any, or 'start' to point out where a
  // record begins. `token` bumps on every flash so that the same field flashes again.
  const [quickAddFlash, setQuickAddFlash] = useState(null);
  const quickAddFlashTokenRef = useRef(0);
  const flashQuickAdd = useCallback((field) => {
    quickAddFlashTokenRef.current += 1;
    setQuickAddFlash({ field, token: quickAddFlashTokenRef.current });
  }, []);
  // True while a quick-add save is in flight. The ref is the actual guard (it flips
  // synchronously, so two taps in the same frame cannot both get through); the state
  // only drives the button's disabled/busy appearance.
  const quickAddSavingRef = useRef(false);
  // The save quickAddSavingRef is guarding, for a shortcut waiting its turn.
  const quickAddInFlightRef = useRef(null);
  const [quickAddSaving, setQuickAddSaving] = useState(false);

  const { searchMode, openSearch, closeSearch, setSearchMode } = useSearch();
  const isSearchOpen = searchMode === 'open';

  // The Drive backup reports itself through the resting search pill rather than a
  // second bar floating above it: two stacked pills at the top of the screen for
  // something that happens once a day was one pill too many, and the pill is idle
  // exactly when the backup has something to say.
  //
  // The pill is also the only way into search, so the cancel button hands it back
  // the moment it is tapped rather than holding it through a "Cancelling…" that
  // can outlast a multi-megabyte upload: the service only notices a cancel
  // between files, and nothing gives a stalled Drive request a deadline. The run
  // unwinds on its own, and the settings panel is where its dying breath is
  // reported.
  const {
    isRunning: driveBackupRunning,
    progress: driveBackupProgress,
    cancelling: driveBackupCancelling,
    cancelBackup: cancelDriveBackup,
  } = useDriveBackup();
  const driveBackupLabel = useMemo(
    () => (driveBackupRunning && !driveBackupCancelling
      ? getDriveBackupStatusLabel(driveBackupProgress, t)
      : null),
    [driveBackupRunning, driveBackupCancelling, driveBackupProgress, t],
  );
  // With the panel setting off, the form lives behind the + button: it is
  // summoned for one entry and folds itself away again once that entry lands.
  // Meaningless while the setting is on, where the panel never leaves.
  const [quickAddExpanded, setQuickAddExpanded] = useState(false);
  // A summoned form belongs to the entry the user is making; search replaces
  // that whole context, so what was open behind it should not reappear when
  // search closes.
  useEffect(() => {
    if (isSearchOpen) setQuickAddExpanded(false);
  }, [isSearchOpen]);
  const scrollOffsetRef = useRef(0);
  const prevSearchModeRef = useRef(searchMode);
  const quickAddMaxHeight = useSharedValue(QUICK_ADD_UNCLIPPED);
  const quickAddTranslateY = useSharedValue(0);
  // Whether the clip has finished folding shut. While it has, the clip is also
  // held at `height: 0` by a plain React style, not by Reanimated alone.
  //
  // The animated `maxHeight` is a layout prop: Reanimated has to commit it into
  // the shadow tree, while the slide's `translateY` is applied to the view
  // directly. When the first commit is lost (an app start, or a fold that ran
  // behind a stopped activity) the slide still lands: the form moves up out of
  // a clip that kept its full height, and the list opens under an empty block
  // the size of the form. Opening and closing the form with + was the only
  // cure, because only a new animation commits `maxHeight` again. A React
  // style is committed by React on every render, so a folded clip is shut
  // whatever Reanimated managed to write.
  //
  // Starts true: the first collapse is instant, and an open panel ignores it.
  const [quickAddCollapseSettled, setQuickAddCollapseSettled] = useState(true);
  // Bumped by every motion, so a fold's completion that arrives after the user
  // reopened the form (or after another fold took over) settles nothing.
  const quickAddMotionTokenRef = useRef(0);
  const settleQuickAddCollapse = useCallback((token) => {
    if (token !== quickAddMotionTokenRef.current) return;
    if (!quickAddCollapsedRef.current) return;
    setQuickAddCollapseSettled(true);
  }, []);
  // Live height of the block being clipped, measured on the slide container.
  // A ref, not state: nothing renders from it, and onLayout fires often enough
  // that a state write here would re-render the whole screen for nothing.
  const quickAddClipHeightRef = useRef(0);
  const handleQuickAddClipLayout = useCallback((event) => {
    const measured = Math.round(event.nativeEvent.layout.height);
    // A zero from an OPEN block is never the truth, for the same reason it is
    // not on the wrapper below (see handleQuickAddLayout): the form is always
    // laid out there, so a 0 is a transient pass — a card-leave LayoutAnimation
    // reports several in a row. Keeping it poisoned this ref, which is how the
    // 2026-09-18 log came to report `slide: 0` on a block that measured 444 a
    // frame later, and left every collapse animating from the fallback height
    // instead of from the height the eye can see. A deck now holds the block
    // collapsed rather than open, so its card-leave zeros arrive on exactly that
    // path — hence the second half of the test, matching the wrapper's guard.
    if (measured === 0
      && (!quickAddCollapsedRef.current || suggestionsCountRef.current > 0)) return;
    quickAddClipHeightRef.current = measured;
  }, []);

  // Read by the layout handler below, which must not be re-created on every
  // collapse (its identity is a dep of the memoized header).
  const quickAddCollapsedRef = useRef(true);
  // Whether the run of zero-height layout passes currently being dropped has
  // already been logged.
  const droppedZeroRef = useRef(false);
  // Mirror of the height state, so the handler can report the height it kept.
  const quickAddHeightRef = useRef(0);
  // The frame the deck container actually got. `clipHeight` says the block was
  // open; this says the cards inside it had somewhere to draw.
  const deckHostHeightRef = useRef(0);
  const deckHostRef = useRef(null);
  const handleDeckHostLayout = useCallback((event) => {
    deckHostHeightRef.current = Math.round(event.nativeEvent.layout.height);
  }, []);

  // Drive the clip to `collapsed`. Three motions, because three different things
  // ask for this move and they do not feel the same:
  //   'timing'  — search opening or closing. The panel is one element of a
  //               transition that also moves the search pill and the list, so it
  //               keeps time with them on the app's shared enter/exit curves.
  //   'spring'  — the + button, and the fold-away after an entry lands. A direct
  //               manipulation of this one surface: it travels on the iOS-derived
  //               spring, arriving at its own pace rather than on a stopwatch.
  //   'instant' — first paint, and a change of the setting itself (made from the
  //               settings screen, with this one not in front of the user).
  //               Nothing to watch, so nothing to animate.
  const applyQuickAddCollapse = useCallback((collapsed, mode) => {
    // Collapse from the block's REAL height rather than from the 1000 ceiling.
    // Animating 1000 → 0 spends ~93% of its time above the form's ~200dp, where
    // the clip touches nothing: the list below sat still for 300ms and then
    // jumped as the last 20ms cut through the actual content. Starting at the
    // measured height makes every frame of the collapse a frame the eye can see.
    // The deck used to reserve a frame in here as well, so the clip had to open
    // to at least that or the cards sat clipped inside it. They are no longer in
    // the clip, so this is the form's own height and nothing else.
    const measured = quickAddClipHeightRef.current || QUICK_ADD_UNCLIPPED;
    // The slide's travel: exactly the block's own height, so the content clears
    // the boundary as the boundary closes. Before the first layout there is no
    // height to travel — the clip alone hides it, and the first expansion then
    // reads as an uncover rather than as a slide from far above the screen.
    const slide = quickAddClipHeightRef.current || 0;
    console.log('[deck] clip', { collapsed, mode, measured, slide });
    quickAddMotionTokenRef.current += 1;
    const token = quickAddMotionTokenRef.current;
    // Opening lifts the pin in the same pass that starts the motion; a fold
    // pins it only once the motion is over, or the pin would cut it short.
    setQuickAddCollapseSettled(collapsed && mode === 'instant');

    if (mode === 'instant') {
      quickAddMaxHeight.value = collapsed ? 0 : QUICK_ADD_UNCLIPPED;
      quickAddTranslateY.value = collapsed ? -slide : 0;
      return;
    }

    const collapseTo = (value, config) => (mode === 'spring'
      ? withSpring(value, SPRING_SETTLE)
      : withTiming(value, config));

    if (collapsed) {
      // Outer clip collapses; inner content slides upward within it.
      quickAddMaxHeight.value = measured;
      quickAddMaxHeight.value = collapseTo(0, { ...TIMING_EXIT, duration: DURATION_EXIT });
      quickAddTranslateY.value = mode === 'spring'
        ? withSpring(-slide, SPRING_SETTLE, (finished) => {
          'worklet';
          if (finished) runOnJS(settleQuickAddCollapse)(token);
        })
        : withTiming(-slide, { ...TIMING_EXIT, duration: DURATION_EXIT }, (finished) => {
          'worklet';
          if (finished) runOnJS(settleQuickAddCollapse)(token);
        });
      return;
    }

    // Slide back down — content descends into view as the clip opens.
    quickAddTranslateY.value = collapseTo(0, { ...TIMING_ENTER, duration: DURATION_ENTER });
    // Hand the ceiling back once the form is fully open, so it can grow
    // (transfer fields, suggestion deck) without being clipped at the height it
    // happened to have when it was last closed.
    const release = (finished) => {
      'worklet';
      if (finished) quickAddMaxHeight.value = QUICK_ADD_UNCLIPPED;
    };
    quickAddMaxHeight.value = mode === 'spring'
      ? withSpring(measured, SPRING_SETTLE, release)
      : withTiming(measured, { ...TIMING_ENTER, duration: DURATION_ENTER }, release);
  }, [quickAddMaxHeight, quickAddTranslateY, settleQuickAddCollapse]);

  // Put the clip's current geometry back on the screen, without moving it.
  //
  // applyQuickAddCollapse only runs on a CHANGE of the collapsed state, and a
  // change written while the app is in the background never reaches the view
  // (see recommitSharedValue): the value is right, the pixels are the ones from
  // before the app was paused. That is a deck's normal arrival — a bank
  // notification queues a suggestion while the user is away, the block opens for
  // it behind a stopped activity, and when the tapped alert brings the app
  // forward the panel is still collapsed. Nothing repairs it on its own either:
  // the deck holds `quickAddCollapsed` false on its own, so the deep link's
  // setQuickAddExpanded(true) changes nothing and the motion effect has nothing
  // to play. On 2026-09-12 that left the review deck invisible (with the +
  // button already stood down for it) until the user opened and closed search.
  //
  // So the two moments where this screen comes back into view re-commit what
  // they find: the return to the foreground, and the deep link itself.
  const reassertQuickAddClip = useCallback((reason) => {
    const collapsed = quickAddCollapsedRef.current;
    const slide = quickAddClipHeightRef.current || 0;
    console.log('[deck] clip re-assert', { reason, collapsed, slide });
    // Open re-commits the ceiling rather than the measured height, which is
    // where an uninterrupted open animation hands it back anyway.
    recommitSharedValue(quickAddMaxHeight, collapsed ? 0 : QUICK_ADD_UNCLIPPED);
    recommitSharedValue(quickAddTranslateY, collapsed ? -slide : 0);
    // A fold that was still running when the app went away may never report
    // its end; the values just re-committed are its end, so pin the clip now.
    if (collapsed) {
      quickAddMotionTokenRef.current += 1;
      setQuickAddCollapseSettled(true);
    }
  }, [quickAddMaxHeight, quickAddTranslateY]);

  useOnForeground(useCallback(() => {
    reassertQuickAddClip('foreground');
  }, [reassertQuickAddClip]));

  // Outer view: clips the content as height collapses
  const animatedQuickAddClipStyle = useAnimatedStyle(() => ({
    maxHeight: quickAddMaxHeight.value,
    overflow: 'hidden',
  }));

  // Inner view: slides the content upward within the fixed clip boundary
  const animatedQuickAddSlideStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: quickAddTranslateY.value }],
  }));

  // Ref for FlatList to enable scrolling to top
  const flatListRef = useRef(null);
  // Synchronous guard: prevents multiple handleContentSizeChange firings from
  // each scheduling their own scroll before React re-renders with pendingScroll=false.
  const scrollScheduledRef = useRef(false);

  // Custom hooks for form and picker management
  const {
    // Structural fields only (type / accounts / category / currency). The typed
    // fields live in quickAddValuesStore so a keystroke does not re-render this
    // screen — see useQuickAddValuesStore.
    quickAddValues,
    quickAddValuesStore,
    setQuickAddValues,
    getAccountName,
    getAccountBalance,
    getCategoryInfo,
    getCategoryName,
    filteredCategories,
    topCategoriesForType,
    topTransferAccountsForForm,
    resetForm,
    clearDate: clearQuickAddDate,
    foreignRateSource,
    foreignExchangeRate,
  } = useQuickAddForm(visibleAccounts, accounts, categories, t, language);

  const {
    pickerState,
    openPicker,
    closePicker,
  } = useOperationPicker();

  // Insert a placeholder row for a just-accepted notification suggestion so the
  // binding card can leave the deck immediately while its write runs in the
  // background. The amount is an offline-rate estimate in the account currency;
  // the persisted row (arriving via RELOAD_ALL) replaces it with the exact value.
  const insertOptimisticSuggestion = useCallback((item, choice) => {
    const account = accounts.find((a) => a.id === choice.accountId);
    const accountCurrency = account?.currency;
    let amount = item.amount;
    if (account && item.currency && accountCurrency && accountCurrency !== item.currency) {
      const converted = Currency.convertAmount(item.amount, item.currency, accountCurrency);
      if (converted) amount = converted;
    }
    amount = Currency.formatAmount(amount, accountCurrency ?? 2);
    const trimmedLabel = typeof choice.labelOverride === 'string' ? choice.labelOverride.trim() : '';
    // With no name typed, show the tidied shop name ("GURMAN" -> "Gurman") the
    // resolver books for an unnamed merchant, not the raw ALL-CAPS string.
    const label = trimmedLabel || normalizeMerchantLabel(item.merchant) || '';
    const type = choice.type || item.type;
    const isTransfer = type === 'transfer';
    // The secondary labels follow the name, as the resolver books them (a
    // transfer has none: it carries no merchant binding).
    const description = isTransfer
      ? serializeLabels(label ? [label] : [])
      : prependPrimaryLabel(label, choice.secondaryLabels);
    const opId = `_pending_notif_${item.id}`;
    addOptimisticOperation({
      id: opId,
      type,
      accountId: choice.accountId,
      toAccountId: isTransfer ? (choice.toAccountId ?? null) : null,
      categoryId: isTransfer ? null : (choice.categoryId ?? null),
      amount: String(amount),
      date: item.date || (item.createdAt ? item.createdAt.slice(0, 10) : toDateString(new Date())),
      description: description || null,
      fromNotification: 'confirmed',
    });
    return opId;
  }, [accounts, addOptimisticOperation]);

  const { arrivals, arrive, passArrival, folding, foldCard, finishFold, cancelFold } = useArrivals();
  const settleOptimisticSuggestion = useCallback((placeholderId, created) => {
    passArrival(placeholderId, String(created.id));
    replaceOptimisticOperation(placeholderId, created);
  }, [passArrival, replaceOptimisticOperation]);
  // The save failed: the row goes and the card is back in the deck.
  const dropOptimisticSuggestion = useCallback((placeholderId) => {
    cancelFold(placeholderId);
    removeOptimisticOperation(placeholderId);
  }, [cancelFold, removeOptimisticOperation]);
  // The saved card folds into its row, whether the next card takes its place, the form
  // opens there, or the list closes up. A form that has never been laid out has no height
  // to reckon with: then the card just leaves.
  const foldSavedCard = useCallback((item, choice, placeholderId) => {
    const isLast = suggestionsCountRef.current === 1;
    const formOpens = isLast && (showQuickAddPanel || quickAddExpanded);
    const formHeight = formOpens ? quickAddClipHeightRef.current : 0;
    if (placeholderId === null || (formOpens && formHeight === 0)) return;
    // The next card is as tall as this one, give or take its own fields.
    const gap = isLast ? deckHostHeightRef.current - formHeight : 0;
    foldCard({ item, choice, rowId: placeholderId, formHeight, gap });
  }, [foldCard, showQuickAddPanel, quickAddExpanded]);

  // Suggested operations parsed from bank notifications (the same pending queue
  // the settings review panel manages), surfaced as a deck of full binding
  // cards laid over the quick-add form so nothing requires a trip to settings.
  // Accepting is non-blocking: the card leaves the deck at once (revealing the
  // next suggestion or the quick-add form) and the operation lands in the list
  // with an in-flight spinner via the optimistic add/remove pair.
  const {
    suggestions: operationSuggestions,
    saveErrors: suggestionSaveErrors,
    choices: suggestionChoices,
    setChoice: setSuggestionChoice,
    refresh: refreshSuggestions,
    accept: acceptSuggestion,
    dismiss: dismissSuggestion,
  } = usePendingOperationSuggestions({
    onOptimisticAdd: insertOptimisticSuggestion,
    onOptimisticSettle: settleOptimisticSuggestion,
    onOptimisticRemove: dropOptimisticSuggestion,
    onCardSaved: foldSavedCard,
  });

  const hasSuggestions = operationSuggestions.length > 0;

  // The single source of truth for the clip. Search always wins: it takes the
  // top of the screen, and the form (with any suggestion deck over it) has to be
  // out of the way whether it was pinned or summoned. A deck of pending bank
  // notifications holds the panel open on its own — the cards are laid over the
  // form and clipped with it, and nothing else on this screen announces them, so
  // a collapsed panel would hide the very thing that needs answering.
  //
  // A deck now REPLACES the form rather than being laid over it: the cards are
  // rendered outside this clip, so leaving the form open underneath them would
  // stack two blocks down the page instead of one. The form comes back when the
  // queue empties.
  const quickAddCollapsed = isSearchOpen
    || hasSuggestions
    || (!showQuickAddPanel && !quickAddExpanded);
  // Whether the review deck is on screen. It is rendered OUTSIDE the quick-add
  // clip (see the JSX below), which is the whole point of this flag.
  //
  // Six repairs were made inside that clip, and the 2026-09-20 export finally
  // says why every one of them was unreachable. At each arrival the log carries
  // the same impossible pair: `clipHeight: 0` next to `deckHostHeight: 444` —
  // the clip's content view measuring nothing while its own child measures the
  // full card frame. That is a shut clip with its content overflowing it
  // invisibly, and `measureInWindow` cannot see it, which is why the rect the
  // previous round added reported a perfectly healthy 444 at y=46 on a screen
  // showing no cards at all.
  //
  // Nothing React renders can reopen that clip. `useAnimatedStyle` hands React
  // an opaque object, so React never renders a literal `maxHeight` — Reanimated
  // writes that prop into the shadow tree itself. A static style with no
  // `maxHeight` therefore diffs to no change at all, and the `maxHeight: 0`
  // Reanimated left behind (written while the activity was stopped, with no
  // frame to commit into) stays on the view. Only Reanimated can clear it, which
  // is exactly what opening and closing search does, and why that stayed the
  // only cure through six attempts.
  //
  // So the cards stop living in the clip. Their container is a plain View, a
  // sibling of the clip rather than a child, sized by the front card's content,
  // and no shared value, ceiling, transform or overflow stands between them and
  // the screen.
  const deckUp = hasSuggestions && !isSearchOpen;
  // Mirrors for the layout handler and the diagnostic snapshot, which both run
  // outside a render and must read the block as it stands, not as it stood when
  // their callback was created.
  quickAddCollapsedRef.current = quickAddCollapsed;
  const suggestionsCountRef = useRef(0);
  suggestionsCountRef.current = operationSuggestions.length;

  // The quick-add date chip is sticky *within a sitting*: back-filling yesterday
  // is rarely one entry, so the chosen day survives an add (see `resetForm`).
  // What it must not survive is the user leaving the form — a "Yesterday" still
  // armed on the next visit would silently mis-date an entry, and after a night
  // in the background it would mis-date it by two days.
  //
  // Each way of leaving clears at its own source rather than through the derived
  // `quickAddCollapsed`: that flag is also raised by the summoned form folding
  // itself away after every add, which is the one collapse that must NOT end the
  // sitting (it is what back-filling six entries looks like). The sources are
  // search taking the screen, another tab taking it (here), the app going to the
  // background (below) and the + button dismissing the form
  // (`handleToggleQuickAddPanel`).
  const operationsTabFocused = useTabFocused('Operations');
  useEffect(() => {
    if (operationsTabFocused && !isSearchOpen) return;
    clearQuickAddDate();
  }, [operationsTabFocused, isSearchOpen, clearQuickAddDate]);

  const clearQuickAddDateRef = useRef(clearQuickAddDate);
  useEffect(() => { clearQuickAddDateRef.current = clearQuickAddDate; });
  const loggedAppStateRef = useRef(null);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      // The transition itself, so a deck that filled behind a stopped activity
      // can be told from one that arrived in front of the user. That is the case
      // every repair so far has been aimed at, and no export has ever carried
      // the transition next to the arrival. Deduped: Android re-announces the
      // state it is already in, and two lines per app switch is the whole budget
      // this is worth.
      if (loggedAppStateRef.current !== nextState) {
        loggedAppStateRef.current = nextState;
        console.log('[deck] appstate', { to: nextState, suggestions: suggestionsCountRef.current });
      }
      if (nextState === 'background' || nextState === 'inactive') clearQuickAddDateRef.current();
    });
    // A stubbed AppState (unit environments) hands back nothing to remove.
    return () => subscription?.remove?.();
  }, []);

  // Measured height of the quick-add wrapper — the binding cards never get
  // shorter than it, so the list does not jump when the deck gives way to the
  // form. Rounded, and only committed on a real change, so onLayout can't
  // ping-pong re-renders. The deck does not wait for it: a panel collapsed behind
  // the + button has no reason to have been measured yet, and the cards size to
  // their own content regardless (deckCardMinHeight is only their floor).
  const [quickAddHeight, setQuickAddHeight] = useState(0);
  const loggedQuickAddHeightRef = useRef(null);
  const quickAddHeightLogTimerRef = useRef(null);
  useEffect(() => () => {
    if (quickAddHeightLogTimerRef.current) clearTimeout(quickAddHeightLogTimerRef.current);
  }, []);
  const handleQuickAddLayout = useCallback((event) => {
    const measured = Math.round(event.nativeEvent.layout.height);
    // A zero from an *open* block is never the truth: the form is always there,
    // so 0 means a transient pass — the card-leave LayoutAnimation reports one
    // every time a suggestion is accepted. Keeping it dropped the cards' minimum
    // to the MIN_CARD_HEIGHT floor, so a card shorter than the form shrank for a
    // frame and jumped back once the form measured again. While the block is
    // collapsed 0 *is* the truth (nothing is laid out behind the + button), and
    // the deck floors its minimum for exactly that case — except while a deck is
    // UP, because a deck now collapses the form itself and the cards take their
    // minimum from the height it last had. Reading that collapse as "the form is
    // 0 tall" would drop every card's minimum to the floor the moment it appeared.
    if (measured === 0 && (!quickAddCollapsedRef.current || suggestionsCountRef.current > 0)) {
      // Once per run of them: a LayoutAnimation reports several zero passes in a
      // row, and this handler runs on every frame of one.
      if (!droppedZeroRef.current) {
        droppedZeroRef.current = true;
        console.log('[deck] quick-add measured 0 while open, keeping', { height: quickAddHeightRef.current });
      }
      return;
    }
    droppedZeroRef.current = false;
    quickAddHeightRef.current = measured;
    // The pass that starts a run, then the value it settles on — not the 180
    // frames between them (see LAYOUT_LOG_EPSILON). A pending settle timer is
    // what says a run is still going: while one is armed nothing is logged at
    // once, however far the run travels, so a 450 → 300 collapse cannot spend a
    // line per 8dp of it.
    const lastLogged = loggedQuickAddHeightRef.current;
    const runInFlight = quickAddHeightLogTimerRef.current !== null;
    if (!runInFlight
      && (lastLogged === null || Math.abs(measured - lastLogged) >= LAYOUT_LOG_EPSILON)) {
      loggedQuickAddHeightRef.current = measured;
      console.log('[deck] quick-add measured', { height: measured });
    }
    if (measured !== loggedQuickAddHeightRef.current) {
      if (quickAddHeightLogTimerRef.current) clearTimeout(quickAddHeightLogTimerRef.current);
      quickAddHeightLogTimerRef.current = setTimeout(() => {
        quickAddHeightLogTimerRef.current = null;
        const settled = quickAddHeightRef.current;
        if (settled === loggedQuickAddHeightRef.current) return;
        loggedQuickAddHeightRef.current = settled;
        console.log('[deck] quick-add settled', { height: settled });
      }, LAYOUT_SETTLE_LOG_MS);
    }
    setQuickAddHeight((prev) => (prev === measured ? prev : measured));
  }, []);
  // Which input moved decides the motion, so the previous values are kept rather
  // than just the previous collapsed state.
  const quickAddMotionRef = useRef(null);
  useEffect(() => {
    const prev = quickAddMotionRef.current;
    quickAddMotionRef.current = {
      collapsed: quickAddCollapsed,
      search: isSearchOpen,
      setting: showQuickAddPanel,
    };
    // A change that leaves the panel where it is (e.g. the + button pressed with
    // search open, or a deck landing on a block already open or opening) has
    // nothing to play.
    if (prev && prev.collapsed === quickAddCollapsed) return;

    let mode = 'spring';
    if (!prev || prev.setting !== showQuickAddPanel) mode = 'instant';
    else if (prev.search !== isSearchOpen) mode = 'timing';
    // A deck arriving now CLOSES this block rather than opening it — the cards
    // took the panel's place instead of being laid over the form inside it — so
    // a queue landing is a plain collapse and the deck's own entrance is the
    // only motion the arrival plays.
    // And under the last card, on its way into its row, the form is simply there: the
    // card uncovers it, and the list does not go up and down again around it.
    else if (hasSuggestions || folding !== null) mode = 'instant';
    applyQuickAddCollapse(quickAddCollapsed, mode);
  }, [quickAddCollapsed, isSearchOpen, showQuickAddPanel, hasSuggestions, folding, applyQuickAddCollapse]);

  // Pull-to-refresh: reload the transactions the list shows AND re-run the
  // notification ingestion pipeline + reload the suggestion stack. Reloading the
  // operations is what a user pulling down on a transaction list expects; the
  // ingestion run only reloads operations on its own when it books/queues
  // something (via RELOAD_ALL), so the explicit reload covers the common
  // "nothing new arrived" case. loadInitialOperations() with no args reloads
  // under the current search/filter (via the actions' internal ref); showLoading
  // is false so the native pull spinner isn't doubled by the list placeholder.
  const [pullRefreshing, setPullRefreshing] = useState(false);
  const pullRefreshMountedRef = useRef(true);
  useEffect(() => () => { pullRefreshMountedRef.current = false; }, []);
  const handlePullRefresh = useCallback(async () => {
    setPullRefreshing(true);
    try {
      await Promise.all([loadInitialOperations(undefined, false), refreshSuggestions('pull')]);
    } finally {
      if (pullRefreshMountedRef.current) setPullRefreshing(false);
    }
  }, [loadInitialOperations, refreshSuggestions]);

  const {
    sourceAccount,
    destinationAccount,
    isMultiCurrencyTransfer,
    lastEditedField,
    setLastEditedField,
    rateSource,
    setRateSource,
  } = useMultiCurrencyTransfer(quickAddValues, accounts);

  // Group operations by date into date-group objects for the list.
  // Declared here (not after the unrelated effects below) because several hooks
  // reference it in their dependency arrays; declaring later would put it in
  // the Temporal Dead Zone when those arrays are evaluated during render.
  // Rows whose delete is in flight are dropped before anything is summed rather
  // than at the list: the day headers and the search card total these rows, and
  // filtering further down would leave a deleted row's amount in their figures.
  const visibleOperations = useMemo(() => (
    hiddenOperationIds.size === 0
      ? operations
      : operations.filter(operation => !hiddenOperationIds.has(operation.id))
  ), [operations, hiddenOperationIds]);

  const currencyByAccountId = useMemo(
    () => new Map(accounts.map(account => [account.id, account.currency || 'USD'])),
    [accounts],
  );

  // Read on every render, so a screen left open past midnight moves on to the new
  // day the next time anything renders (coming back to the app does).
  const todayKey = toDateString(new Date());

  // Operations dated after today wait in a drawer above the list instead of
  // heading it. A search hides nothing: it lists them among its results.
  const { current: listedOperations, upcoming: upcomingOperations } = useMemo(() => (
    splitUpcoming(visibleOperations, hasActiveSearch ? null : todayKey)
  ), [visibleOperations, hasActiveSearch, todayKey]);
  const upcomingSpendingSums = useMemo(
    () => sumSpending(upcomingOperations, currencyByAccountId),
    [upcomingOperations, currencyByAccountId],
  );
  const [upcomingExpanded, setUpcomingExpanded] = useState(false);
  const hasUpcoming = upcomingOperations.length > 0;
  // An emptied drawer is a closed one: the next operation to come does not find
  // it standing open.
  useEffect(() => {
    if (!hasUpcoming) setUpcomingExpanded(false);
  }, [hasUpcoming]);
  const upcomingPulse = useUpcomingPulse(
    upcomingOperations,
    !listLoading && !hasActiveSearch && resultsFilters === activeFilters,
  );

  // Without the ones Penny has just booked on its own, for the moment before they come in.
  const arrivedOperations = useAutoBookedArrivals(listedOperations, {
    holds: !showScrollToTop && !isSearchOpen && !modalVisible,
    canPlay: operationsTabFocused && !listLoading,
    searching: hasActiveSearch,
    onArrive: arrive,
  });

  // Which side the card's month bars draw: set when exactly one category (or,
  // with none, one label) is selected and no Period is applied, however it was
  // chosen (the Category facet's sheet or "Find by"). Null means no bars; see
  // getSearchChartType.
  const searchChartType = useMemo(
    () => getSearchChartType(searchState, categories),
    [searchState, categories],
  );

  // The chart's months end with the current one.
  const currentMonthKey = todayKey.slice(0, 7);

  // Figures only over the whole, current answer:
  //  - the rows must be the ones loaded FOR these filters: changing a filter
  //    first narrows the old rows in memory, and a total over those would be
  //    the old search's answer under the new search's name;
  //  - and all of them: a filtered load fetches every match at once
  //    (hasMoreOperations false); anything still paging (a jump to a date under
  //    a search) holds part of the answer.
  const liveSearchInsight = useMemo(() => {
    if (!hasActiveSearch || operationsLoading || hasMoreOperations) return null;
    if (resultsFilters !== activeFilters) return null;
    const [year, month] = currentMonthKey.split('-').map(Number);
    return buildSearchInsight(visibleOperations, currencyByAccountId, {
      chartType: searchChartType,
      now: new Date(year, month - 1, 1),
    });
  }, [hasActiveSearch, operationsLoading, hasMoreOperations, resultsFilters, activeFilters, currentMonthKey, visibleOperations, currencyByAccountId, searchChartType]);

  // While a new answer loads, the card keeps showing the last whole one rather
  // than vanishing: a card that left and came back on every
  // filter change would bounce the list under the user's thumb. It goes the
  // moment the search ends.
  //
  // Held in a ref, not state: it is derived from this render's inputs alone, so
  // writing it here is idempotent, and with no setState there is no way for an
  // input whose identity churns to turn into a render loop.
  const lastSearchInsightRef = useRef(null);
  if (!hasActiveSearch) {
    lastSearchInsightRef.current = null;
  } else if (liveSearchInsight) {
    lastSearchInsightRef.current = liveSearchInsight;
  }
  const searchInsight = lastSearchInsightRef.current;

  // The month picked on the card's bars, narrowing the list below them. It is not
  // the Period filter, which would take the bars away: every match stays loaded and
  // the bars go on covering all of it. It holds for the filters it was picked under,
  // and only while its bar is there with anything behind it.
  const [pickedMonth, setPickedMonth] = useState(null);
  const insightMonth = pickedMonth !== null && pickedMonth.filters === activeFilters
    && searchInsight?.chart?.months.some(({ key, count }) => key === pickedMonth.key && count > 0)
    ? pickedMonth.key
    : null;
  const handlePickMonth = useCallback((key) => {
    haptics.selection();
    setPickedMonth(key === null || key === insightMonth ? null : { key, filters: activeFilters });
  }, [insightMonth, activeFilters]);

  const shownOperations = useMemo(() => (
    insightMonth === null ? arrivedOperations : operationsOfMonth(arrivedOperations, insightMonth)
  ), [arrivedOperations, insightMonth]);
  const shownInsight = useMemo(() => (
    insightMonth === null
      ? searchInsight
      : { ...searchInsight, ...sumOperations(shownOperations, currencyByAccountId) }
  ), [searchInsight, insightMonth, shownOperations, currencyByAccountId]);

  const lastDaysRef = useRef(null);
  const groupedOperations = useMemo(() => {
    const days = groupByDay(shownOperations, currencyByAccountId, lastDaysRef.current);
    lastDaysRef.current = { days, currencyByAccountId };
    return days;
  }, [shownOperations, currencyByAccountId]);

  // A search started while a jump is still loading takes its place: the results
  // open at their top, not at the day the jump was after.
  useEffect(() => {
    setScrollToDateString(null);
    setPendingScroll(false);
  }, [activeFilters]);

  // Scroll to date after operations are loaded
  useEffect(() => {
    if (scrollToDateString && !listLoading) {
      const separatorIndex = groupedOperations.findIndex(
        item => item.type === 'dateGroup' && item.date === scrollToDateString,
      );

      if (separatorIndex !== -1) {
        // Mark that we have a pending scroll
        setPendingScroll(true);
      } else {
        // Date not found (no operations on that date or empty result) — clear scroll target
        scrollScheduledRef.current = false;
        setScrollToDateString(null);
        setPendingScroll(false);
        // The scroll the jump had announced is not coming.
        reportListAtTop(scrollOffsetRef.current <= LIST_TOP_OFFSET);
      }
    }
  }, [scrollToDateString, listLoading, groupedOperations, reportListAtTop]);

  // Handle content size change - this fires after FlatList has laid out content
  // Wait for interactions/layout to finish, then perform a fast, graceful scroll to the target
  const handleContentSizeChange = useCallback((width, height) => {
    // scrollScheduledRef gates re-entrant calls: between the first scheduling and the
    // next React re-render (where pendingScroll becomes false), this callback can fire
    // many times. Without the ref, each firing would queue another idle-callback
    // scroll and cause snap-back whenever the user tries to scroll away.
    if (scrollScheduledRef.current) return;

    if (pendingScroll && scrollToDateString && !listLoading) {
      const separatorIndex = groupedOperations.findIndex(
        item => item.type === 'dateGroup' && item.date === scrollToDateString,
      );

      if (separatorIndex !== -1) {
        // Synchronously mark as handled before the async scroll so subsequent firings bail out
        scrollScheduledRef.current = true;

        // Defer scroll until the JS thread is idle (after interactions/layout
        // have settled). The timeout guarantees it still fires under load.
        requestIdleCallback(() => {
          try {
            // Use animated: false for instant, graceful jump to distant dates
            flatListRef.current?.scrollToIndex({
              index: separatorIndex,
              animated: false,
              viewPosition: 0,
            });
          } catch (error) {
            // Fallback to estimated offset if scrollToIndex fails
            const estimatedItemHeight = 75;
            const estimatedOffset = separatorIndex * estimatedItemHeight;
            flatListRef.current?.scrollToOffset({
              offset: estimatedOffset,
              animated: false,
            });
          } finally {
            setScrollToDateString(null);
            setPendingScroll(false);
          }
        }, { timeout: 500 });
      } else {
        setScrollToDateString(null);
        setPendingScroll(false);
      }
    }
  }, [pendingScroll, scrollToDateString, listLoading, groupedOperations]);

  // The three effects that keep a cross-currency transfer's rate and destination
  // amount in step with the typed amount now live in <QuickAddRateSync />, a
  // headless component mounted inside the quick-add subtree. They depended on
  // the typed fields, so keeping them here made every keystroke re-render this
  // whole screen.

  const handleEditOperation = useCallback((operation) => {
    setEditingOperation(operation);
    setIsNew(false);
    setOpenCategoryPicker(false);
    setModalVisible(true);
  }, []);

  // Drop any label suggestions aimed at an operation that is going away, so the
  // suggestion row never points at a row the user can no longer see.
  const dropSuggestionsFor = useCallback((operationId) => {
    setPendingSuggestionId((prev) => {
      if (prev === operationId) {
        setPendingSuggestions([]);
        return null;
      }
      return prev;
    });
  }, []);

  const unhideOperation = useCallback((operationId) => {
    setHiddenOperationIds((prev) => {
      if (!prev.has(operationId)) return prev;
      const next = new Set(prev);
      next.delete(operationId);
      return next;
    });
  }, []);

  // Run the deferred delete for real. Every path that closes an undo window
  // funnels through here, and the ref flips before the call so a timeout racing
  // an unmount (or a second delete) can only commit once.
  const commitPendingDelete = useCallback(() => {
    const id = pendingDeleteRef.current;
    if (!id) return;
    pendingDeleteRef.current = null;
    // The id deliberately stays in `hiddenOperationIds` until the delete lands
    // and drops it from `operations`; clearing it here would flash the row back
    // for the frames between the two.
    dropSuggestionsFor(id);
    // deleteOperation reports its own failures via dialog and then rethrows, so
    // catch here: an uncaught rejection from this fire-and-forget call would be
    // noise, and a row that is still in the ledger has to become visible again.
    Promise.resolve(deleteOperation(id)).catch(() => unhideOperation(id));
  }, [deleteOperation, dropSuggestionsFor, unhideOperation]);

  // A single bar serves every undoable action, so raising a new one closes the
  // previous one's window — a deferred delete losing its bar must be committed
  // here, not silently dropped.
  const showUndo = useCallback((kind, id, extra) => {
    commitPendingDelete();
    undoTokenRef.current += 1;
    setUndoInfo({ kind, id, token: undoTokenRef.current, ...extra });
  }, [commitPendingDelete]);

  // Delete is optimistic: the row leaves the list at once and the real delete
  // waits out the undo window, so the common case costs one tap instead of a
  // blocking confirmation. Nothing has touched the database yet, which is why
  // Undo restores the row, the balance and the balance-history point exactly.
  const handleDeleteOperation = useCallback((operation) => {
    const id = operation?.id;
    if (!id) return;
    // Commits any delete still pending (showUndo) before this one takes the bar.
    showUndo('delete', id);
    // The undo bar has just been raised, which is the moment the user can tell
    // the row is gone.
    haptics.warning();
    pendingDeleteRef.current = id;
    setHiddenOperationIds((prev) => {
      if (prev.has(id)) return prev;
      const next = new Set(prev);
      next.add(id);
      return next;
    });
  }, [showUndo]);

  // Undo a deferred delete: the operation was never touched, so un-hiding the
  // row is the whole restore — balance and balance-history point included.
  const handleUndoDelete = useCallback((operationId) => {
    if (pendingDeleteRef.current === operationId) pendingDeleteRef.current = null;
    unhideOperation(operationId);
  }, [unhideOperation]);

  // Stop hiding ids the committed delete has actually removed from `operations`.
  // The pending id is exempt: it is still in the list on purpose.
  useEffect(() => {
    setHiddenOperationIds((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set();
      prev.forEach((id) => {
        if (id === pendingDeleteRef.current || operations.some(op => op.id === id)) next.add(id);
      });
      return next.size === prev.size ? prev : next;
    });
  }, [operations]);

  // Close the window for good: commit whatever delete was deferred and retire the
  // bar. The token bump invalidates the outgoing bar's pending `onClosed` so it
  // cannot reopen or re-commit anything.
  const endUndoWindow = useCallback(() => {
    commitPendingDelete();
    undoTokenRef.current += 1;
    setUndoInfo(null);
  }, [commitPendingDelete]);

  // The undo window does not outlive the app being put away. SimpleTabs keeps
  // this screen mounted for the whole session, so backgrounding — not unmounting
  // — is what normally ends it, and Android freezes JS timers on pause: a bar
  // left standing would return still counting down, with an Undo that silently
  // does nothing (the delete is committed) or, for an add, deletes an operation
  // the user logged minutes ago. So commit and dismiss on the way out. The ref
  // keeps the subscription mount-scoped instead of re-subscribing on every
  // deleteOperation identity.
  const endUndoWindowRef = useRef(endUndoWindow);
  useEffect(() => { endUndoWindowRef.current = endUndoWindow; });
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background' || nextState === 'inactive') endUndoWindowRef.current();
    });
    return () => {
      // A stubbed AppState (unit environments) hands back nothing to remove.
      subscription?.remove?.();
      endUndoWindowRef.current();
    };
  }, []);

  // Duplicate an existing operation onto today — a one-tap "log this again" for
  // recurring daily entries. All money-bearing fields (amount, accounts,
  // exchange-rate metadata, exclude-from-average flag) are copied verbatim; only
  // the date is re-stamped to today and location is dropped (a repeat happens
  // here-and-now, so stale coordinates would be misleading). Reuses the same undo
  // affordance as a normal quick-add.
  const handleRepeatOperation = useCallback(async (operation) => {
    const duplicate = buildRepeatedOperation(operation, toDateString(new Date()));

    try {
      const createdOperation = await addOperation(duplicate);
      if (createdOperation?.id) {
        showUndo('add', createdOperation.id);
      }
    } catch (error) {
      // addOperation already surfaces failures via dialog.
    }
  }, [addOperation, showUndo]);

  // Long-press on a row lifts it above a blurred backdrop and floats an icon
  // action bar over it (OperationActionMenu). Edit repeats the tap behaviour;
  // Repeat and Delete are the QoL-7 shortcuts. OperationsList hands us the
  // measured row layout plus a static clone to lift.
  const handleLongPressOperation = useCallback((menu) => {
    setActionMenu(menu);
  }, []);

  const closeActionMenu = useCallback(() => setActionMenu(null), []);

  // The menu dismisses itself before running an action (see RowActionMenu), so
  // these only have to act. They read the pressed operation from the menu state
  // this render closed over, which is still the open menu's.
  const handleMenuEdit = useCallback(() => {
    const op = actionMenu?.operation;
    if (op) handleEditOperation(op);
  }, [actionMenu, handleEditOperation]);

  const handleMenuRepeat = useCallback(() => {
    const op = actionMenu?.operation;
    if (op) handleRepeatOperation(op);
  }, [actionMenu, handleRepeatOperation]);

  // Hide an operation from (or return it to) every chart. Applied immediately —
  // there is no form to save afterwards, and for a balance adjustment there is no
  // form at all: its OperationModal is read-only, so this menu is the only way to
  // keep a correction out of the donut and the spending trend.
  const handleMenuToggleCharts = useCallback(async () => {
    const op = actionMenu?.operation;
    if (!op) return;
    // updateOperation surfaces its own failures via dialog (OperationsActionsContext).
    await updateOperation(op.id, { excludeFromCharts: !op.excludeFromCharts });
  }, [actionMenu, updateOperation]);

  const handleMenuDelete = useCallback(() => {
    const op = actionMenu?.operation;
    if (op) handleDeleteOperation(op);
  }, [actionMenu, handleDeleteOperation]);

  // "Find by" chips in the long-press menu. One tap asks one question, so the
  // chip REPLACES the search rather than narrowing it: a second label replaces
  // the first, a category replaces a label, and any text or other filter goes.
  // The search is left collapsed, not opened: opening focuses the text field,
  // and the keyboard would cover the very list that was just narrowed. The
  // card at the top of the list (SearchInsightCard) says what is shown and
  // clears it. A search the user already has open stays open.
  //
  // System back undoes it (see backTrail.js): the search before it returns, unless
  // the user has changed this one since, which makes it their own. `returnTo` is
  // for a jump from another tab: back leads there in any case.
  const latestSearchRef = useRef(null);
  latestSearchRef.current = { state: searchState || BLANK_SEARCH, mode: searchMode, isActive: hasActiveSearch };
  const runFindBy = useCallback((filters, returnTo = null) => {
    const { state: before, isActive: wasActive } = latestSearchRef.current;
    const next = { ...BLANK_SEARCH, ...filters };
    // The row that was long-pressed may sit far down the old list; the answer
    // starts at the top.
    const showTop = () => requestAnimationFrame(() => {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
    });
    const keys = Object.keys(next);
    const isNew = keys.some((key) => JSON.stringify(before[key]) !== JSON.stringify(next[key]));
    if (isNew || returnTo) {
      pushReturn({
        tab: returnTo?.tab,
        undo: () => {
          const { state, mode } = latestSearchRef.current;
          // By reference: every change of a facet makes a new value for it.
          const isUntouched = keys.every((key) => state[key] === next[key]);
          if (isUntouched) {
            updateSearchFilters(before);
            if (mode !== 'open') closeSearch(wasActive);
            showTop();
          }
          returnTo?.restore?.();
          return isUntouched || returnTo !== null;
        },
      });
    }
    updateSearchFilters(next);
    if (searchMode !== 'open') setSearchMode('collapsed');
    showTop();
  }, [updateSearchFilters, searchMode, setSearchMode, closeSearch]);

  const handleFindByLabel = useCallback((label) => {
    runFindBy({ labels: [label] });
  }, [runFindBy]);

  const handleFindByCategory = useCallback((categoryId) => {
    runFindBy({ categoryIds: [categoryId] });
  }, [runFindBy]);

  // Another tab asking for the operations behind a figure (a budget line's
  // actual). SimpleTabs switches to this tab on the same event.
  useEffect(
    () => appEvents.on(EVENTS.OPEN_FILTERED_OPERATIONS, (payload) => {
      if (payload?.filters) runFindBy(payload.filters, payload.returnTo);
    }),
    [runFindBy],
  );

  const handleDateSeparatorPress = useCallback((dateString) => {
    // Parse the date and set it as the selected date (T00:00:00 anchors the bare
    // YYYY-MM-DD string to local midnight; bare strings parse as UTC and open the
    // picker on the previous day west of Greenwich)
    const date = new Date(`${dateString}T00:00:00`);
    setSelectedDate(date);
    setShowDatePicker(true);
  }, []);

  const handleDatePickerChange = useCallback(async (event, date) => {
    setShowDatePicker(false);
    // A cancelled picker still calls onChange on Android, with the date it opened
    // on; jumping there would scroll or reload the list the user just declined.
    if (event?.type === 'dismissed') return;
    if (date) {
      const dateString = toDateString(date);

      // A day ahead is in the drawer at the top, not among the list's days.
      if (dateString > todayKey && hasUpcoming) {
        flatListRef.current?.revealUpcoming(dateString);
        return;
      }

      // Find the index of the date separator for this date in current list
      const separatorIndex = groupedOperations.findIndex(
        item => item.type === 'dateGroup' && item.date === dateString,
      );

      if (separatorIndex !== -1) {
        // Date is in the current list - scroll to it immediately
        reportListAtTop(false);
        flatListRef.current?.scrollToIndex({
          index: separatorIndex,
          animated: true,
          viewPosition: 0, // Position at the top of the viewport
        });
      } else {
        // Date is not in current list - load everything from that date on, unless it is
        // only outside the month the results are narrowed to: letting that go is enough.
        // Set the target date for scrolling after load completes
        setPickedMonth(null);
        scrollScheduledRef.current = false;
        setScrollToDateString(dateString);
        setPendingScroll(true);
        if (!listedOperations.some(operation => operation.date === dateString)) await jumpToDate(dateString);
      }
    }
  }, [groupedOperations, listedOperations, jumpToDate, reportListAtTop, todayKey, hasUpcoming]);

  // Offer quick label tagging for a freshly-created operation. Suggestions are
  // distinct labels (category-first), minus any already present on the operation.
  // Runs after the save, not as part of it: the Add button is free meanwhile, and
  // the next operation's suggestions take over from these.
  const offerLabels = useCallback(async (createdOperation, categoryId) => {
    const lookup = ++suggestionLookupRef.current;
    try {
      const suggestions = await getDistinctLabels(8, categoryId || null);
      if (lookup !== suggestionLookupRef.current) return;
      const existing = parseLabels(createdOperation.description);
      const filtered = suggestions.filter(label => !hasLabel(existing, label));
      if (filtered.length > 0) {
        pendingOpDescRef.current = createdOperation.description || '';
        setPendingSuggestionId(createdOperation.id);
        setPendingSuggestions(filtered);
        // The chips hang under the new row, and one dated ahead is in the drawer.
        if (createdOperation.date > toDateString(new Date())) setUpcomingExpanded(true);
      }
    } catch (error) {
      // Not critical: the suggestion row simply won't appear.
    }
  }, []);

  // Quick add handlers.
  //
  // `capturedValues` is the form's values as of the moment the add was
  // requested. The auto-add shortcuts clear the form before calling, so they
  // capture first and pass them in; everything else reads the current snapshot.
  // This used to work by accident: the values were `useState` on this screen, so
  // a caller that reset the form still held the pre-reset render's values. They
  // are an external store now, where a write is visible immediately, so the
  // ordering is spelled out instead of inferred.
  const performQuickAdd = useCallback(async (overrideCategoryId, overrideToAccountId, capturedValues) => {
    const formValues = capturedValues ?? quickAddValuesStore.getSnapshot();

    // Automatically evaluate any pending math operation before saving
    let finalAmount = formValues.amount;

    if (hasOperation(finalAmount)) {
      // A non-transfer amount is typed in the operation currency when a foreign
      // one is picked: evaluate with THAT currency's decimals, as the modal does,
      // or "12.50+3.25" USD on a RUB account (0 decimals) is booked as $16.
      const amountCurrency = (formValues.type !== 'transfer' && formValues.operationCurrency)
        || sourceAccount?.currency;
      const evaluated = evaluateExpression(finalAmount, Currency.getDecimalPlaces(amountCurrency));
      if (evaluated !== null) {
        finalAmount = evaluated;
      }
    }

    const operationData = {
      ...formValues,
      amount: finalAmount, // Use the evaluated amount
      // Use override categoryId if provided (for auto-add from category selection)
      categoryId: overrideCategoryId !== undefined ? overrideCategoryId : formValues.categoryId,
      // Use override toAccountId if provided (for auto-add from transfer target shortcuts)
      toAccountId: overrideToAccountId !== undefined ? overrideToAccountId : formValues.toAccountId,
      // The quick-add date chip parks a back-dated entry in `formValues.date`;
      // null (the usual case) means today, resolved here rather than when the
      // form was opened, so a session left open across midnight still books the
      // day the user is actually in.
      date: formValues.date || toDateString(new Date()),
    };

    // Determine multi-currency status using effective account IDs (including overrides)
    const effectiveSourceAccount = accounts.find(acc => acc.id === operationData.accountId);
    const effectiveDestAccount = accounts.find(acc => acc.id === operationData.toAccountId);

    // The form's rate and destination amount were synced (QuickAddRateSync) for
    // ITS target account. A target chip books to another one: if that target's
    // currency differs, those values belong to the old pair. Kept, a USD → EUR
    // rate of 0.92 booked a 100 USD transfer to an AMD account as 92 AMD, and a
    // same-currency target was credited the old EUR figure.
    const formDestAccount = accounts.find(acc => acc.id === formValues.toAccountId);
    if (
      overrideToAccountId !== undefined
      && overrideToAccountId !== formValues.toAccountId
      && formDestAccount?.currency !== effectiveDestAccount?.currency
    ) {
      operationData.exchangeRate = '';
      operationData.destinationAmount = '';
    }
    const effectiveIsMultiCurrency = operationData.type === 'transfer'
      && effectiveSourceAccount
      && effectiveDestAccount
      && effectiveSourceAccount.currency !== effectiveDestAccount.currency;

    // Add currency information for multi-currency transfers
    if (effectiveIsMultiCurrency) {
      operationData.sourceCurrency = effectiveSourceAccount.currency;
      operationData.destinationCurrency = effectiveDestAccount.currency;
      // Format amounts based on currency decimal places
      operationData.amount = Currency.formatAmount(operationData.amount, effectiveSourceAccount.currency);

      // If no exchange rate set (e.g., quick add via account button), fetch one
      if (!operationData.exchangeRate) {
        try {
          const { rate } = await Currency.fetchLiveExchangeRate(
            effectiveSourceAccount.currency,
            effectiveDestAccount.currency,
          );
          if (rate) {
            operationData.exchangeRate = rate;
          }
        } catch {
          // Fallback to offline rate
          const rate = Currency.getExchangeRate(effectiveSourceAccount.currency, effectiveDestAccount.currency);
          if (rate) {
            operationData.exchangeRate = rate;
          }
        }
      }

      // Calculate destination amount from the (already expression-evaluated) amount.
      // Recompute unless the user explicitly typed the destination amount — the form
      // state may hold a destination derived from a partial expression (e.g. "10+"
      // coerced to "0.00"), which must not be trusted at save time.
      if (operationData.exchangeRate && (!operationData.destinationAmount || lastEditedField !== 'destinationAmount')) {
        const converted = Currency.convertAmount(
          operationData.amount,
          effectiveSourceAccount.currency,
          effectiveDestAccount.currency,
          operationData.exchangeRate,
        );
        if (converted) {
          operationData.destinationAmount = converted;
        }
      }

      if (operationData.destinationAmount) {
        operationData.destinationAmount = Currency.formatAmount(operationData.destinationAmount, effectiveDestAccount.currency);
      }
    } else {
      // Check if this is a foreign currency expense/income. A transfer is never
      // one: the currency chip is hidden for transfers, but a foreign currency
      // picked in Expense mode survives the switch to Transfer, and without this
      // guard a same-currency transfer was booked as a conversion (100 AMD typed,
      // 39,000 AMD debited as "100 USD").
      const opCurrency = operationData.operationCurrency;
      const isForeignCurrencyOp = operationData.type !== 'transfer'
        && opCurrency
        && effectiveSourceAccount
        && opCurrency !== effectiveSourceAccount.currency;

      if (isForeignCurrencyOp) {
        const foreignCurrency = opCurrency;
        const homeCurrency = effectiveSourceAccount.currency;
        const foreignAmount = Currency.formatAmount(operationData.amount, foreignCurrency);

        // Fetch live rate with offline fallback
        let rateToUse = null;
        try {
          const { rate } = await Currency.fetchLiveExchangeRate(foreignCurrency, homeCurrency);
          rateToUse = rate;
        } catch {
          // fall through to offline
        }
        if (!rateToUse) {
          const offlineRate = Currency.getExchangeRate(foreignCurrency, homeCurrency);
          if (offlineRate) rateToUse = String(offlineRate);
        }

        if (!rateToUse) {
          haptics.error();
          showDialog(t('error'), t('exchange_rate_unavailable'), [{ text: t('ok') }]);
          return;
        }

        const homeAmount = Currency.convertAmount(foreignAmount, foreignCurrency, homeCurrency, rateToUse);
        if (!homeAmount) {
          haptics.error();
          showDialog(t('error'), t('exchange_rate_unavailable'), [{ text: t('ok') }]);
          return;
        }

        // The fetched rate is foreign→home, but the column holds account→foreign
        // (amount × rate = destinationAmount), as the edit form and the
        // bank-notification importer write it. Stored uninverted, re-opening the
        // operation read 30 TRY at 11.76 as 30 × 0.085 = 3 AMD and saving rewrote
        // the account deduction to that.
        const accountToForeignRate = Currency.invertRate(rateToUse);
        if (!accountToForeignRate) {
          haptics.error();
          showDialog(t('error'), t('exchange_rate_unavailable'), [{ text: t('ok') }]);
          return;
        }

        // Store home-currency amount as the account deduction; foreign amount as destinationAmount
        operationData.amount = Currency.formatAmount(homeAmount, homeCurrency);
        operationData.sourceCurrency = foreignCurrency;
        operationData.destinationCurrency = homeCurrency;
        operationData.exchangeRate = accountToForeignRate;
        operationData.destinationAmount = foreignAmount;
      } else if (effectiveSourceAccount) {
        // Format amount for same-currency operations
        operationData.amount = Currency.formatAmount(operationData.amount, effectiveSourceAccount.currency);
        // A same-currency operation carries no conversion. The form can still
        // hold one computed for another target (see above), and a leftover
        // destinationAmount is what the balance layer credits the target with.
        operationData.exchangeRate = '';
        operationData.destinationAmount = '';
      }
    }

    // Strip operationCurrency — not a DB field
    delete operationData.operationCurrency;

    const error = validateOperation(operationData, t);
    if (error) {
      // Felt whichever way the refusal is shown (inline flash or dialog).
      haptics.error();
      // Prefer the lightweight inline flash over a blocking dialog for the common
      // one-field omissions (zero amount / missing account / missing or duplicate
      // target account / missing category). The order mirrors validateOperation so
      // the flashed field matches the error that would have been shown.
      const flashField = getQuickAddFlashField(operationData);
      if (flashField) {
        flashQuickAdd(flashField);
        return;
      }
      showDialog(t('error'), error, [{ text: t('ok') }]);
      return;
    }

    try {
      // Clear any previous suggestion before saving
      suggestionLookupRef.current += 1;
      setPendingSuggestionId(null);
      setPendingSuggestions([]);

      const createdOperation = await addOperation(operationData);

      // Only once the write has resolved: a failed save throws past this line.
      haptics.success();

      // Offer a brief window to undo the just-created operation.
      if (createdOperation?.id) {
        showUndo('add', createdOperation.id);
      }

      // Save last accessed account
      if (formValues.accountId) {
        setLastAccessedAccount(formValues.accountId);
      }

      // Reset form but keep account and type. An auto-add shortcut already
      // cleared it when the tap came in (capturedValues); whatever the form
      // holds now is the next entry, typed while this save ran.
      if (!capturedValues) {
        resetForm();
      }

      // The summoned form has done its job — fold it away. A no-op when the
      // panel is pinned open by the setting, which is why it is unconditional.
      // Deliberately does NOT retire a parked date: the reset above kept it, and
      // this fold is the middle of a back-fill, not the end of one.
      setQuickAddExpanded(false);

      Keyboard.dismiss();

      lastQuickAddAtRef.current = Date.now();
      if (createdOperation?.id) offerLabels(createdOperation, operationData.categoryId);
    } catch (error) {
      // Errors from addOperation are already shown via dialog.
    }
  }, [quickAddValuesStore, sourceAccount, validateOperation, addOperation, t, showDialog, accounts, resetForm, lastEditedField, showUndo, offerLabels, flashQuickAdd]);

  // A second tap on Add while the first save is still pending used to book the same
  // operation twice — the DB write is async, and a cross-currency entry awaits a live
  // exchange-rate fetch before it even reaches the write. Guard every entry point
  // (the Add button and both auto-add shortcuts route through here).
  const handleQuickAdd = useCallback(async (overrideCategoryId, overrideToAccountId, capturedValues) => {
    if (quickAddSavingRef.current) return;
    // The second half of a double tap may come after a quick save has ended, onto a
    // form that save has emptied: that is no attempt to add nothing.
    const { amount } = capturedValues ?? quickAddValuesStore.getSnapshot();
    if (!amount && Date.now() - lastQuickAddAtRef.current < DOUBLE_TAP_MS) return;
    quickAddSavingRef.current = true;
    setQuickAddSaving(true);
    const save = (async () => {
      try {
        await performQuickAdd(overrideCategoryId, overrideToAccountId, capturedValues);
      } finally {
        quickAddSavingRef.current = false;
        setQuickAddSaving(false);
      }
    })();
    quickAddInFlightRef.current = save;
    await save;
  }, [performQuickAdd, quickAddValuesStore]);

  // The auto-add shortcuts (a category chip, a transfer-target chip) stay
  // tappable while an earlier save runs, and handleQuickAdd refuses a second
  // save. Clearing the form first and then being refused lost the entry the
  // user had just typed, so a shortcut tapped mid-save waits its turn instead.
  // A tap with nothing typed during a save is the same chip tapped twice.
  const autoAddWhenIdle = useCallback(async (overrideCategoryId, overrideToAccountId) => {
    const capturedValues = quickAddValuesStore.getSnapshot();
    const saveRunning = quickAddSavingRef.current;
    if (saveRunning && !capturedValues.amount) return;
    // Capture BEFORE clearing: the form is cleared immediately so the user never
    // sees stale values during the save, and the store makes that clear visible
    // at once.
    resetForm();
    closePicker();
    while (quickAddSavingRef.current) {
      try {
        await quickAddInFlightRef.current;
      } catch {
        // That save reports its own failure.
      }
    }
    await handleQuickAdd(overrideCategoryId, overrideToAccountId, capturedValues);
  }, [quickAddValuesStore, resetForm, closePicker, handleQuickAdd]);

  // Handler for auto-add with category (from picker)
  const handleAutoAddWithCategory = useCallback(async (categoryId) => {
    // Pass the selected categoryId directly to avoid race conditions
    await autoAddWhenIdle(categoryId, undefined);
  }, [autoAddWhenIdle]);

  // Handler for auto-add with target account (from transfer target shortcuts)
  const handleAutoAddWithAccount = useCallback(async (toAccountId) => {
    // Pass undefined for categoryId override, pass toAccountId override
    await autoAddWhenIdle(undefined, toAccountId);
  }, [autoAddWhenIdle]);

  // Apply a suggested label by APPENDING it to the operation's existing labels.
  // The row stays open so the user can add several labels in a row; the applied
  // chip is removed from the suggestion list, and the row auto-dismisses once no
  // suggestions remain.
  const handleApplySuggestion = useCallback(async (label) => {
    if (!pendingSuggestionId) return;
    const idToUpdate = pendingSuggestionId;

    // Append against the latest known description from the ref rather than looking
    // the operation up in `operations` — the freshly-created op may not have been
    // re-loaded into that list yet, which previously made the first tap a no-op.
    const merged = serializeLabels(addLabel(parseLabels(pendingOpDescRef.current), label));
    pendingOpDescRef.current = merged;

    // Remove the chip optimistically before the await. If updateOperation fails,
    // its error surfaces via the dialog in OperationsActionsContext; the chip stays
    // dismissed rather than re-appearing, which avoids a confusing retry loop.
    setPendingSuggestions((prev) => {
      const remaining = prev.filter(l => l.toLowerCase() !== label.toLowerCase());
      if (remaining.length === 0) {
        setPendingSuggestionId(null);
      }
      return remaining;
    });

    await updateOperation(idToUpdate, { description: merged });
  }, [pendingSuggestionId, updateOperation]);

  const handleDismissSuggestion = useCallback(() => {
    setPendingSuggestionId(null);
    setPendingSuggestions([]);
  }, []);

  // Retire the suggestion row on its own after SUGGESTION_TIMEOUT_MS. The window
  // starts when the suggestions are set (a beat before the row renders), and
  // tapping a chip does not extend it — only a new operation (a new
  // `pendingSuggestionId`) restarts the clock.
  useEffect(() => {
    if (!pendingSuggestionId) return undefined;
    const timer = setTimeout(handleDismissSuggestion, SUGGESTION_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [pendingSuggestionId, handleDismissSuggestion]);

  // Undo a just-added operation: delete it and drop any label suggestions that
  // targeted it (otherwise the suggestion row would point at a deleted op).
  const handleUndoAdd = useCallback((operationId) => {
    // deleteOperation reports its own failure via dialog and then rethrows; the
    // catch keeps this fire-and-forget call from raising an unhandled rejection.
    Promise.resolve(deleteOperation(operationId)).catch(() => {});
    dropSuggestionsFor(operationId);
  }, [deleteOperation, dropSuggestionsFor]);

  // Keyed on the bar's token — `undoTokenRef` always holds the newest one — so a
  // previous bar finishing its exit fade neither clears nor commits the window a
  // newer bar now owns. The operation id cannot do this job: deleting a row,
  // undoing, and deleting it again all inside one 200ms fade produces two bars
  // for the same id, and the outgoing one would close the incoming one's window.
  const handleUndoClosed = useCallback((token) => {
    if (token !== undoTokenRef.current) return;
    // The window closed without an Undo tap, so the deferred delete is final.
    // (Undo clears the ref first, so this is a no-op on that path.)
    commitPendingDelete();
    setUndoInfo(null);
  }, [commitPendingDelete]);

  // One closure per bar, so the memoized snackbar is not handed a new callback
  // on every parent render while its countdown is running.
  const handleBarClosed = useMemo(() => {
    const token = undoInfo?.token;
    return () => handleUndoClosed(token);
  }, [undoInfo?.token, handleUndoClosed]);

  // Fallback cleanup: the snackbar's onClosed is the normal path, but it won't
  // fire if the exit animation drops its completion callback. Without this, a
  // leaked undoInfo would keep offering an undo action for an operation whose
  // window has long since passed.
  useEffect(() => {
    if (!undoInfo) return undefined;
    const timer = setTimeout(() => handleUndoClosed(undoInfo.token), UNDO_DURATION_MS + 1500);
    return () => clearTimeout(timer);
  }, [undoInfo, handleUndoClosed]);

  // Keep the suggestion row in sync with the operation's current labels. When the
  // op is (re)loaded, refresh the ref and drop any suggestions already applied —
  // whether via this row or the edit modal — so the row reflects reality and
  // auto-dismisses once nothing is left to add. We intentionally do NOT clear the
  // row merely because the op is absent: right after creation it may not be in
  // `operations` yet, and clearing then would hide the row before the user sees it.
  useEffect(() => {
    if (!pendingSuggestionId) return;
    const op = operations.find(o => o.id === pendingSuggestionId);
    if (!op) return;
    pendingOpDescRef.current = op.description || '';
    const opLabels = parseLabels(op.description);
    setPendingSuggestions((prev) => {
      const remaining = prev.filter(s => !hasLabel(opLabels, s));
      if (remaining.length === prev.length) return prev;
      if (remaining.length === 0) setPendingSuggestionId(null);
      return remaining;
    });
  }, [operations, pendingSuggestionId]);

  const TYPES = useMemo(() => [
    { key: 'expense', label: t('expense'), icon: 'minus-circle' },
    { key: 'income', label: t('income'), icon: 'plus-circle' },
    { key: 'transfer', label: t('transfer'), icon: 'swap-horizontal' },
  ], [t]);

  // Callbacks for multi-currency fields. Normalize a locale decimal comma to a
  // dot — Android decimal-pad keyboards emit "," in many locales, and downstream
  // Decimal parsing coerces comma strings to 0 (silently crediting nothing).
  const handleExchangeRateChange = useCallback((text) => {
    const normalized = text.replace(',', '.');
    setQuickAddValues(v => ({ ...v, exchangeRate: normalized }));
    setLastEditedField('exchangeRate');
    setRateSource('manual');
  }, [setRateSource]);

  const handleDestinationAmountChange = useCallback((text) => {
    const normalized = text.replace(',', '.');
    setQuickAddValues(v => ({ ...v, destinationAmount: normalized }));
    setLastEditedField('destinationAmount');
    setRateSource('manual');
  }, [setRateSource]);

  const handleOperationCurrencyChange = useCallback((currencyCode) => {
    setQuickAddValues(v => ({ ...v, operationCurrency: currencyCode }));
  }, []);

  const handleAmountChange = useCallback((text) => {
    setQuickAddValues(v => ({ ...v, amount: text }));
    setLastEditedField('amount');
  }, []);

  // Handlers for picker modal selections
  const handleSelectAccount = useCallback((id) => {
    setQuickAddValues(v => ({ ...v, accountId: id }));
  }, []);

  const handleSelectToAccount = useCallback((id) => {
    setQuickAddValues(v => ({ ...v, toAccountId: id }));
  }, []);

  const handleSelectCategory = useCallback((id) => {
    setQuickAddValues(v => ({ ...v, categoryId: id }));
  }, []);

  // Handlers for modal visibility
  const handleCloseOperationModal = useCallback(() => {
    setModalVisible(false);
    // The picker request belongs to the press that opened this form, not to the
    // form: leaving it set would greet the next edit with a picker nobody asked
    // for.
    setOpenCategoryPicker(false);
  }, []);

  // Search handlers
  // Whether any facet (anything but the text) is applied.
  const hasFacetFilters =
    (searchState?.types?.length > 0) ||
    (searchState?.accountIds?.length > 0) ||
    (searchState?.categoryIds?.length > 0) ||
    (searchState?.labels?.length > 0) ||
    !!searchState?.dateRange?.startDate ||
    !!searchState?.dateRange?.endDate ||
    (searchState?.amountRange?.min !== null && searchState?.amountRange?.min !== undefined) ||
    (searchState?.amountRange?.max !== null && searchState?.amountRange?.max !== undefined);

  // Leaves search; the filters stay and the resting pill lists them. The field
  // sends its text to the state 300 ms after the last keystroke, so leaving inside
  // that window would decide "is anything applied" over a state that has not seen
  // the text yet, and the pill would show plain, then jump to applied once the
  // text lands. The field's text is flushed first and counted here. The arrow
  // passes the text it flushed; system back has no field in hand, so it flushes
  // through the ref.
  const handleCloseSearch = useCallback((pendingText) => {
    const text = typeof pendingText === 'string'
      ? pendingText
      : (searchBarRef.current?.flush() ?? searchState?.text ?? '');
    closeSearch(text !== '' || hasFacetFilters);
  }, [closeSearch, hasFacetFilters, searchState?.text]);

  const handleOpenFacet = useCallback((facet) => {
    Keyboard.dismiss();
    setActiveFacet(facet);
  }, []);

  const handleCloseFacet = useCallback(() => setActiveFacet(null), []);

  // The X on a chip erases that facet and nothing else.
  const handleClearFacet = useCallback((facet) => {
    updateSearchFilters(FACET_CLEARS[facet]);
  }, [updateSearchFilters]);

  // A facet sheet belongs to the open search: it does not outlive it.
  useEffect(() => {
    if (!isSearchOpen) setActiveFacet(null);
  }, [isSearchOpen]);

  // System back with a facet sheet up closes that sheet and nothing else (the
  // sheet's own modal normally answers first; this covers the gap while it is
  // mounting). With no sheet it leaves search, the same as the arrow in the
  // field: the filters are kept and the collapsed pill lists them.
  useEffect(() => {
    if (!isSearchOpen) return;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (activeFacet) {
        setActiveFacet(null);
        return true;
      }
      handleCloseSearch();
      return true;
    });
    return () => sub.remove();
  }, [isSearchOpen, activeFacet, handleCloseSearch]);

  const quickAddFormComponent = useMemo(() => (
    <>
      {/* The review deck: a plain container, a SIBLING of the clip rather than a
          child of it. Nothing here is animated, has a ceiling, or is clipped —
          because the clip is precisely what six repairs could not reopen once
          Reanimated had written a `maxHeight: 0` into it behind a stopped
          activity (see `deckUp`). It sets no height either: the deck lays its
          front card out in normal flow and pads its own top for the peeking
          edges, so the container takes its height from the card's content. A
          height pinned here from the form clipped the card whenever the form
          had not been measured yet. */}
      {(deckUp || folding !== null) && (
        <View
          ref={deckHostRef}
          // Over the form that opens in its place while the last card folds.
          style={styles.deckHost}
          onLayout={handleDeckHostLayout}
        >
          <NotificationBindingStack
            suggestions={operationSuggestions}
            choices={suggestionChoices}
            saveErrors={suggestionSaveErrors}
            quickAddHeight={quickAddHeight}
            colors={colors}
            t={t}
            accounts={accounts}
            categories={categories}
            onChoiceChange={setSuggestionChoice}
            onSave={acceptSuggestion}
            onDismiss={dismissSuggestion}
            folding={folding}
            onFolded={finishFold}
          />
        </View>
      )}
      <Animated.View
        testID="quick-add-clip"
        style={[
          animatedQuickAddClipStyle,
          quickAddCollapsed && quickAddCollapseSettled ? styles.quickAddClipShut : null,
          // Open in the very pass that takes the last card off: the animated height
          // comes a frame later, and the list would jump up for that frame.
          !quickAddCollapsed && folding !== null ? { minHeight: folding.formHeight } : null,
        ]}
        // A zero-height clip drops touches on Android, but not TalkBack: without
        // this the whole form stays reachable by screen reader while invisible.
        importantForAccessibility={quickAddCollapsed ? 'no-hide-descendants' : 'auto'}
      >
        <Animated.View
          testID="quick-add-slide"
          style={animatedQuickAddSlideStyle}
          onLayout={handleQuickAddClipLayout}
        >
          <View
            testID="quick-add-measure"
            onLayout={handleQuickAddLayout}
          >
            <QuickAddForm
              colors={colors}
              t={t}
              valuesStore={quickAddValuesStore}
              setQuickAddValues={setQuickAddValues}
              accounts={visibleAccounts}
              filteredCategories={filteredCategories}
              topCategoriesForType={topCategoriesForType}
              getCategoryInfo={getCategoryInfo}
              getAccountName={getAccountName}
              getAccountBalance={getAccountBalance}
              getCategoryName={getCategoryName}
              openPicker={openPicker}
              handleQuickAdd={handleQuickAdd}
              handleAmountChange={handleAmountChange}
              handleExchangeRateChange={handleExchangeRateChange}
              handleDestinationAmountChange={handleDestinationAmountChange}
              onAutoAddWithCategory={handleAutoAddWithCategory}
              topTransferAccounts={topTransferAccountsForForm}
              onAutoAddWithAccount={handleAutoAddWithAccount}
              TYPES={TYPES}
              rateSource={rateSource}
              onOperationCurrencyChange={handleOperationCurrencyChange}
              foreignRateSource={foreignRateSource}
              foreignExchangeRate={foreignExchangeRate}
              flashError={quickAddFlash}
              saving={quickAddSaving}
            />
            <QuickAddRateSync
              valuesStore={quickAddValuesStore}
              setValues={setQuickAddValues}
              isMultiCurrencyTransfer={isMultiCurrencyTransfer}
              sourceAccount={sourceAccount}
              destinationAccount={destinationAccount}
              lastEditedField={lastEditedField}
              setLastEditedField={setLastEditedField}
              setRateSource={setRateSource}
            />
          </View>
        </Animated.View>
      </Animated.View>
      {folding !== null && <FoldGap arrival={folding.arrival} height={folding.gap} />}
    </>
  ), [animatedQuickAddClipStyle, animatedQuickAddSlideStyle, handleQuickAddClipLayout, quickAddCollapsed, quickAddCollapseSettled, deckUp, colors, t, quickAddValuesStore, setQuickAddValues, isMultiCurrencyTransfer, sourceAccount, destinationAccount, lastEditedField, setLastEditedField, setRateSource, visibleAccounts, filteredCategories, topCategoriesForType, getCategoryInfo, getAccountName, getAccountBalance, getCategoryName, openPicker, handleQuickAdd, handleAmountChange, handleExchangeRateChange, handleDestinationAmountChange, handleAutoAddWithCategory, topTransferAccountsForForm, handleAutoAddWithAccount, TYPES, rateSource, handleOperationCurrencyChange, foreignRateSource, foreignExchangeRate, quickAddFlash, quickAddSaving, operationSuggestions, hasSuggestions, quickAddHeight, handleQuickAddLayout, handleDeckHostLayout, accounts, categories, suggestionSaveErrors, suggestionChoices, setSuggestionChoice, acceptSuggestion, dismissSuggestion, folding, finishFold]);

  // The card's Reset ends the search outright, the way the menu chip started it:
  // every filter goes and a bar that was not open returns to rest. An open bar
  // stays open, so the user keeps their keyboard and field. The snapshot taken
  // first rides on the undo bar, so Undo can put back exactly what was cleared.
  const handleResetSearch = useCallback(() => {
    if (!hasActiveSearch) return;
    showUndo('search-reset', null, { searchState });
    clearAllSearch();
    if (searchMode !== 'open') closeSearch(false);
  }, [hasActiveSearch, showUndo, searchState, clearAllSearch, searchMode, closeSearch]);

  // The snapshot is a whole search state, so applying it over the cleared one
  // restores every facet and the text. A bar that went back to rest comes back
  // as the collapsed pill listing the restored filters.
  const handleUndoSearchReset = useCallback(() => {
    const snapshot = undoInfo?.searchState;
    if (!snapshot) return;
    updateSearchFilters(snapshot);
    if (searchMode === 'closed') setSearchMode('collapsed');
  }, [undoInfo?.searchState, updateSearchFilters, searchMode, setSearchMode]);

  // The offer to restore a reset search ends the moment a search is started
  // again: Undo would write the old state over whatever the user has typed since.
  // (The reset itself clears the search in the same batch that raises the bar, so
  // this never sees the bar alongside the search it is offering to bring back.)
  useEffect(() => {
    if (undoInfo?.kind === 'search-reset' && hasActiveSearch) {
      undoTokenRef.current += 1;
      setUndoInfo(null);
    }
  }, [undoInfo?.kind, hasActiveSearch]);

  // In the last days of December the year in review is offered here. Hiding the
  // card says where it went, and the bar's action leads there.
  const { year: offeredYear, dismiss: dismissYearOffer } = useYearReviewOffer();
  const { openStory } = useYearReviewActions();
  const mainCurrency = accounts[0]?.currency;
  const handleOpenYear = useCallback(
    () => openStory({ year: offeredYear, currency: mainCurrency }),
    [openStory, offeredYear, mainCurrency],
  );
  const [isYearPutAway, setIsYearPutAway] = useState(false);
  const handleDismissYear = useCallback(() => {
    showUndo('year-review', null, { year: offeredYear });
    dismissYearOffer();
    setIsYearPutAway(true);
  }, [showUndo, offeredYear, dismissYearOffer]);
  const hiddenYear = undoInfo?.year;
  const handleOpenYearInGraphs = useCallback(
    () => appEvents.emit(EVENTS.OPEN_GRAPHS_YEAR, { year: hiddenYear }),
    [hiddenYear],
  );

  // What the one undo bar says and does, by the kind of action it is offering to
  // take back.
  const undoSnackbarProps = useMemo(() => {
    if (undoInfo?.kind === 'delete') {
      return { message: t('operation_deleted'), icon: 'trash-can-outline', onUndo: handleUndoDelete };
    }
    if (undoInfo?.kind === 'search-reset') {
      return { message: t('search_reset'), icon: 'filter-remove-outline', onUndo: handleUndoSearchReset };
    }
    if (undoInfo?.kind === 'year-review') {
      return {
        message: t('year_review_offer_dismissed'),
        icon: 'chart-bar',
        actionLabel: t('year_review_open'),
        actionIcon: null,
        onUndo: handleOpenYearInGraphs,
      };
    }
    return { message: t('operation_added'), icon: 'check-circle', onUndo: handleUndoAdd };
  }, [undoInfo?.kind, t, handleUndoDelete, handleUndoAdd, handleUndoSearchReset, handleOpenYearInGraphs]);

  const searchInsightCard = useMemo(() => (
    shownInsight ? (
      <SearchInsightCard
        insight={shownInsight}
        month={insightMonth}
        onPickMonth={handlePickMonth}
        colors={colors}
        t={t}
        language={language}
        onReset={handleResetSearch}
      />
    ) : null
  ), [shownInsight, insightMonth, handlePickMonth, colors, t, language, handleResetSearch]);

  // The card sits under the quick-add block, so it lands directly above the first
  // result. One shape whether or not the card
  // is up (it is simply null when not): wrapping the quick-add block only while
  // the card shows would make React see a different tree each time it came or
  // went, and remount the form, its clip and its measured heights with it.
  const showYearOffer = offeredYear !== null && Boolean(mainCurrency) && !isSearchOpen && !hasActiveSearch;
  const yearOffer = useMemo(() => (
    showYearOffer ? (
      <YearReviewOffer year={offeredYear} t={t} onOpen={handleOpenYear} onDismiss={handleDismissYear} />
    ) : null
  ), [showYearOffer, offeredYear, t, handleOpenYear, handleDismissYear]);

  const scrollToTop = useCallback(() => {
    flatListRef.current?.scrollToOffset({ offset: 0, animated: true });
  }, []);

  // Someone who has just been through the tour finds their first steps here, and someone
  // who had the app before it finds the tour. The year's offer goes first: it is only
  // there for two weeks. So does the review deck: it is in the place of the form the first
  // step points to, and answering it is that step.
  const { card: gettingStarted, dismiss: dismissGettingStarted } = useGettingStarted();
  const isTourOffered = gettingStarted?.mode === TOUR_OFFER;
  const showGettingStarted = gettingStarted !== null && !showYearOffer && !deckUp && !isSearchOpen && !hasActiveSearch
    // One card put away is not answered with another: the tour is for the next launch.
    && !(isTourOffered && isYearPutAway);
  const handleFirstStep = useCallback((id) => {
    if (id === 'bank') {
      appEvents.emit(EVENTS.OPEN_SETTINGS_PANEL, { panel: 'notificationProcessing' });
    } else if (id === 'plan') {
      appEvents.emit(EVENTS.OPEN_BUDGET);
    } else {
      // The form is right above, open already unless the setting is off.
      scrollToTop();
      setQuickAddExpanded(true);
      flashQuickAdd('start');
    }
  }, [scrollToTop, flashQuickAdd]);
  // Books of one's own take the place of these, so it is the reset that is asked for,
  // with its warning.
  const handleStartOwn = useCallback(() => appEvents.emit(EVENTS.OPEN_SETTINGS_PANEL, { panel: 'reset' }), []);
  const { openTour } = useTourActions();
  const gettingStartedCard = useMemo(() => (
    showGettingStarted ? (
      <GettingStartedCard
        mode={gettingStarted.mode}
        steps={gettingStarted.steps}
        t={t}
        onStep={handleFirstStep}
        onOffer={isTourOffered ? openTour : handleStartOwn}
        onDismiss={dismissGettingStarted}
      />
    ) : null
  ), [
    showGettingStarted, gettingStarted, isTourOffered, t, handleFirstStep, openTour, handleStartOwn, dismissGettingStarted,
  ]);

  const listHeaderComponent = useMemo(() => (
    <>
      {quickAddFormComponent}
      {searchInsightCard}
      {yearOffer}
      {gettingStartedCard}
    </>
  ), [quickAddFormComponent, searchInsightCard, yearOffer, gettingStartedCard]);

  const getFilterCategoryName = useCallback((categoryId) => {
    if (!categories.some(category => category.id === categoryId)) return null;
    // With its folder, as the row's subtitle names it: two folders can each hold
    // an "Other", and the chip and the pill are the only places saying which one
    // the search is about (the result card no longer carries a title).
    const { categoryName, parentName } = getCategoryNames(categoryId, categories, t);
    return parentName ? `${parentName} › ${categoryName}` : categoryName;
  }, [categories, t]);

  const getFilterAccountName = useCallback((accountId) => {
    const account = accounts.find(acc => acc.id === accountId);
    return account ? account.name : null;
  }, [accounts]);

  // What the collapsed pill lists: the applied text and facet values, joined. The
  // period reads against today, so the day is a dependency: past midnight a
  // "This month" that has become last month is worded as the range it is.
  const appliedFilterLabel = useMemo(() => buildAppliedFilterLabel(searchState, {
    t,
    language,
    getCategoryName: getFilterCategoryName,
    getAccountName: getFilterAccountName,
  }), [searchState, t, language, getFilterCategoryName, getFilterAccountName, todayKey]);

  // One router for the pill and the snackbar slot. The Drive status takes the
  // resting pill only while that pill is plain: search closed and nothing applied.
  // Anywhere else (search open, or the pill busy listing filters) it goes to a
  // snackbar with the same text and cancel action, which waits for the undo bar
  // to be gone — the undo is the more urgent of the two and expires on its own.
  // Keyed on the label, not on `hasActiveSearch`: text of only spaces counts as a
  // search there but has nothing to list, and an empty accent pill would be worse
  // than a plain one.
  const pillListsFilters = appliedFilterLabel !== '';
  const pillIsPlain = !isSearchOpen && !pillListsFilters;
  let pillContent = PILL_CONTENT.plain;
  if (!isSearchOpen) {
    if (driveBackupLabel && pillIsPlain) pillContent = PILL_CONTENT.status;
    else if (pillListsFilters) pillContent = PILL_CONTENT.applied;
  }
  const showStatusSnackbar = Boolean(driveBackupLabel) && !pillIsPlain && !undoInfo;
  const bottomBarShown = Boolean(undoInfo) || showStatusSnackbar;

  // Auto-scroll to top when search closes (open → closed/collapsed).
  // The user is returning to the normal view and should land on the QuickAdd form.
  // Deferred via requestAnimationFrame so the scroll runs after the close animation settles.
  useEffect(() => {
    const wasOpen = prevSearchModeRef.current === 'open';
    prevSearchModeRef.current = searchMode;

    if (wasOpen && searchMode !== 'open') {
      // Defer one animation frame so FlatList layout has settled after the
      // React commit, then scroll to the top before the QuickAdd form
      // finishes re-expanding.
      requestAnimationFrame(() => {
        flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
      });
    }
  }, [searchMode]);

  // Handle scroll event to show/hide scroll-to-top button
  const handleScroll = useCallback((event) => {
    const offsetY = event.nativeEvent.contentOffset.y;
    const movesUp = offsetY < scrollOffsetRef.current;
    scrollOffsetRef.current = offsetY;
    const under = offsetY > 0;
    if (under !== scrolledUnderSearchRef.current) {
      scrolledUnderSearchRef.current = under;
      scrolledUnderSearch.value = withTiming(under ? 1 : 0, { ...TIMING_ENTER, duration: DURATION_EXIT });
    }
    setShowScrollToTop(offsetY > LIST_TOP_OFFSET);
    // On its way down it is leaving, from the first frame: the scroll to a day far
    // below starts here too, and must not find the list cut short.
    reportListAtTop(offsetY <= 0 || (movesUp && offsetY <= LIST_TOP_OFFSET));
  }, [scrolledUnderSearch, reportListAtTop]);

  // The undo bar floats over the same bottom-right corner as the + button, and
  // it appears on every add — which, with the panel collapsed, is exactly when
  // the button is on screen. So the button steps up over the bar for as long as
  // it is there and settles back down after, the way a FAB does on Android.
  // Measured rather than assumed: the bar's height follows the text it holds.
  // Seeded with the bar's usual single-line height rather than 0: the first add
  // of a session shows the bar and measures it in the same frame, and a 0 here
  // would compute "no overlap" and leave the button sitting on the bar until
  // onLayout arrived.
  const [undoAreaHeight, setUndoAreaHeight] = useState(HEIGHTS.listItem);
  const handleUndoAreaLayout = useCallback((event) => {
    const measured = Math.round(event.nativeEvent.layout.height);
    setUndoAreaHeight((prev) => (prev === measured ? prev : measured));
  }, []);
  const fabLift = useSharedValue(0);
  useEffect(() => {
    const barTop = insets.bottom + HEIGHTS.tabBar + undoAreaHeight + SPACING.sm;
    const overlap = bottomBarShown ? Math.max(0, barTop - FAB_BOTTOM_OFFSET) : 0;
    fabLift.value = withSpring(-overlap, SPRING_SETTLE);
  }, [bottomBarShown, undoAreaHeight, insets.bottom, fabLift]);

  // The + button, shown only while the panel setting is off. Opening also brings
  // the list back to the top: the form is the list's header, so summoning it
  // from halfway down a month of operations would otherwise open it off-screen.
  const handleToggleQuickAddPanel = useCallback(() => {
    if (quickAddExpanded) {
      Keyboard.dismiss();
      // Dismissing the form by hand ends the sitting, so a parked back-date goes
      // with it — unlike the automatic fold after an add.
      clearQuickAddDate();
      setQuickAddExpanded(false);
      return;
    }
    scrollToTop();
    setQuickAddExpanded(true);
  }, [quickAddExpanded, scrollToTop, clearQuickAddDate]);

  // The user has no operations at all — not "none match this search". Everything
  // that decides between the first-run welcome and the plain empty message reads
  // this one value, so the welcome and the + button can never both be missing.
  //
  // `hasMoreOperations` is part of it on purpose. The unfiltered list opens on
  // the current week, so an empty first page only means "nothing this week" until
  // the list has paged back and found the ledger's start; a returning user whose
  // last entry is a fortnight old would otherwise be welcomed as a newcomer for
  // the length of one query. It reads the rows the list shows (visibleOperations),
  // so the last row of a delete still inside its undo window already counts as
  // gone, and Undo takes the welcome away again.
  //
  // The rows must also be the ones loaded for the filters now in force
  // (`resultsFilters`). Clearing a search that found nothing flips
  // `hasActiveSearch` at once, while the rows and `hasMoreOperations` are still
  // the empty, fully-loaded answer to the old search until the reload lands; read
  // alone, that moment would welcome a user with years of history as a newcomer.
  const ledgerEmpty = !hasActiveSearch
    && !listLoading
    && !hasMoreOperations
    && resultsFilters === activeFilters
    && visibleOperations.length === 0;

  // The + button exists only with the panel setting off, and not while search or
  // a review deck owns the panel. Where it exists, the welcome's own button takes
  // its place: two buttons for the same form, one tap apart, are one too many.
  // Once the form is open the welcome's button has nothing left to open, and the
  // + button comes back as the way to close it.
  const fabAvailable = !showQuickAddPanel && !isSearchOpen && !hasSuggestions;
  // The first steps, and the tour that is offered instead of them, say what the welcome
  // does and more, also when they are only waiting for their turn.
  const showsWelcome = ledgerEmpty && gettingStarted === null;
  const welcomeButtonVisible = fabAvailable && showsWelcome && !quickAddExpanded;
  const fabVisible = fabAvailable && !welcomeButtonVisible;

  // Opens the same form the + button does, but never closes it: a button that
  // says "Add operation" must not do the opposite on the second tap.
  const handleAddFirstOperation = useCallback(() => {
    scrollToTop();
    setQuickAddExpanded(true);
  }, [scrollToTop]);

  // A tapped "transactions to review" notification lands here (SimpleTabs switches
  // to this tab on the same event): put the suggestion deck in front of the user
  // instead of sending them to settings. Search is closed first — the quick-add
  // block, and the deck laid over it, is collapsed while search is open — and its
  // close effect already scrolls the list to the top, so only the non-search case
  // scrolls here. The queue is refreshed so a notification that arrived while the
  // app was backgrounded is ingested rather than showing a stale (or empty) deck.
  const handleOpenPendingSuggestions = useCallback(() => {
    console.log('[deck] open-pending event', {
      isSearchOpen, showQuickAddPanel, quickAddExpanded, suggestions: operationSuggestions.length,
    });
    if (isSearchOpen) handleCloseSearch();
    else scrollToTop();
    // Nothing to open: the cards are no longer laid over the quick-add form, so
    // the form stays folded and the deck below renders on its own. Expanding it
    // here used to be how the cards were uncovered; now it would only leave the
    // form pinned open, with the + button reading "close", once the user has
    // answered the queue. The clip is still re-committed for the form's own
    // sake — a pinned panel opened behind a stopped activity has the same lost
    // commit, and with a deck up this commits the collapse it should be in.
    reassertQuickAddClip('open-pending');
    refreshSuggestions('open-pending');
    // Past the clip, the scroll and the layout pass that follow this event: the
    // geometry the cards actually ended up with on the screen the user is
    // looking at while reporting that they cannot see them.
    setTimeout(() => deckOnScreenRef.current?.('open-pending'), DECK_SETTLE_MS);
  }, [
    isSearchOpen, handleCloseSearch, scrollToTop, refreshSuggestions,
    showQuickAddPanel, quickAddExpanded, operationSuggestions.length,
    reassertQuickAddClip,
  ]);

  useEffect(
    () => appEvents.on(EVENTS.OPEN_PENDING_OPERATIONS, handleOpenPendingSuggestions),
    [handleOpenPendingSuggestions],
  );

  // The "operations added" receipt's "Change category" button lands here: the
  // operation was booked automatically and its category was guessed, so the form
  // opens straight onto the category picker.
  //
  // The row is read from the database rather than from the loaded list — the
  // list holds one window of dates, and an operation booked for an older date
  // (or on a screen the user has since scrolled away from) is simply not in it.
  const handleOpenOperationCategory = useCallback(async (payload) => {
    const operationId = payload?.operationId;
    if (operationId == null) return;
    try {
      const operation = await getOperationById(operationId);
      if (!operation) {
        console.log('[notif-route] change category: operation is gone', { operationId });
        return;
      }
      setEditingOperation(operation);
      setIsNew(false);
      setOpenCategoryPicker(true);
      setModalVisible(true);
    } catch (error) {
      // A failed read is not worth a dialog: the user pressed a notification
      // button, and the operations list they land on is still the right place.
      console.warn('[notif-route] change category: failed to load the operation', error);
    }
  }, []);

  useEffect(
    () => appEvents.on(EVENTS.OPEN_OPERATION_CATEGORY, handleOpenOperationCategory),
    [handleOpenOperationCategory],
  );

  // A deck that arrives on its own — the foreground resync, a pull-to-refresh, a
  // reload after the settings queue changed, or a tapped alert whose event was
  // lost — needs the same landing as a handled tap: the cards sit in the list
  // header and nothing else on this screen announces them (the + button stands
  // down while they are up), so a list scrolled into last month would hold them
  // out of sight indefinitely. Search keeps the block clipped, and its close
  // effect already scrolls to the top, so only the non-search case scrolls here.
  const deckWasUpRef = useRef(hasSuggestions);
  useEffect(() => {
    const wasUp = deckWasUpRef.current;
    deckWasUpRef.current = hasSuggestions;
    if (!wasUp && hasSuggestions && !isSearchOpen) scrollToTop();
  }, [hasSuggestions, isSearchOpen, scrollToTop]);

  // The state the deck lands in, and — a moment later — what the clip actually
  // did with it. The second line is the one that tells a deck that is in the
  // tree but clipped or off screen from one that never reached the tree.
  //
  // It reads through a ref refreshed on every render rather than through the
  // effect's own closure. The effect only re-runs when the deck size changes, so
  // a closure froze the panel state as it stood at that instant — which is how
  // the log ended up carrying impossible pairs (a stack rendered at
  // quickAddHeight 437 and, a minute later, a "clip after arrival" reporting 0
  // for the same deck). Every field below is now read at the moment it is
  // printed.
  const deckSnapshotRef = useRef(null);
  deckSnapshotRef.current = {
    showQuickAddPanel, quickAddExpanded, isSearchOpen, quickAddCollapsed, quickAddHeight,
  };
  const deckSnapshot = useCallback(() => ({
    ...deckSnapshotRef.current,
    suggestions: suggestionsCountRef.current,
    clipHeight: quickAddClipHeightRef.current,
    deckHostHeight: deckHostHeightRef.current,
    maxHeight: Math.round(quickAddMaxHeight.value),
    translateY: Math.round(quickAddTranslateY.value),
    scrollOffset: Math.round(scrollOffsetRef.current),
  }), [quickAddMaxHeight, quickAddTranslateY]);
  // The deck container's rect in WINDOW coordinates.
  //
  // Read it WITH `clipHeight` and `deckHostHeight` from the same line, never on
  // its own: measureInWindow reports a LAYOUT frame and cannot see `overflow:
  // hidden`, so a container overflowing a shut clip reports a perfectly healthy
  // rect while painting nothing. That is what the 2026-09-20 export showed —
  // `x: 0, y: 46, height: 444` on a screen with no cards on it — and reading the
  // rect alone cost a round. The pair that gave it away in the same lines was
  // `clipHeight: 0` beside `deckHostHeight: 444`: a content view measuring
  // nothing while its own child measures the full frame.
  //
  // The container is no longer inside the clip, so the rect now means what it
  // says: a y above the viewport is the list scrolled past the header, and a
  // sane rect with nothing on screen would leave only paint.
  const deckOnScreen = useCallback((reason) => {
    const node = deckHostRef.current;
    if (!node || typeof node.measureInWindow !== 'function') return;
    node.measureInWindow((x, y, width, height) => {
      console.log('[deck] on screen', {
        reason,
        x: Math.round(x || 0),
        y: Math.round(y || 0),
        width: Math.round(width || 0),
        height: Math.round(height || 0),
        screen: Math.round(Dimensions.get('window').height),
        ...deckSnapshot(),
      });
    });
  }, [deckSnapshot]);
  // Read by the deep-link handler, which is declared above this and would hit
  // the temporal dead zone if it listed `deckOnScreen` as a dependency.
  const deckOnScreenRef = useRef(null);
  deckOnScreenRef.current = deckOnScreen;

  // The deck's landing when the app comes back with cards already queued.
  //
  // A deck that filled behind a stopped activity had its arrival scroll dropped
  // along with everything else that needed a frame, so the list can still be
  // sitting where the user left it — with the header, and the cards in it, above
  // the viewport. Unanimated: an animated scroll requested on the way back from
  // the background is the kind of thing that gets dropped too.
  useOnForeground(useCallback(() => {
    if (suggestionsCountRef.current === 0) return;
    // Search owns the screen and keeps the panel clipped, so the place the user
    // had scrolled their results to is not the deck's to take. Closing search
    // scrolls to the top on its own, which is where the deck lands anyway.
    if (isSearchOpen) return;
    if (scrollOffsetRef.current > 0) {
      console.log('[deck] foreground scroll re-assert', {
        offset: Math.round(scrollOffsetRef.current),
      });
      flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
    }
    deckOnScreen('foreground');
  }, [deckOnScreen, isSearchOpen]));

  useEffect(() => {
    console.log('[deck] suggestions changed', deckSnapshot());
    if (!hasSuggestions) return undefined;
    // Not a plain 600ms report: JS timers are held back while the app sits in
    // the background, so this one has fired 73 seconds — and once 14 minutes —
    // after the deck arrived, and was read as if it described the frame right
    // after. `lateBy` says how long it actually waited, and a wait that ran long
    // is labelled rather than passed off as a settled clip.
    const scheduledAt = Date.now();
    const timer = setTimeout(() => {
      const lateBy = Date.now() - scheduledAt - DECK_SETTLE_MS;
      console.log('[deck] clip after arrival', {
        ...deckSnapshot(),
        lateBy,
        stale: lateBy > DECK_SETTLE_MS,
      });
      deckOnScreen('arrival');
    }, DECK_SETTLE_MS);
    return () => clearTimeout(timer);
    // Logged on deck changes only; the snapshot reads live state when it prints.
  }, [hasSuggestions, operationSuggestions.length, deckSnapshot, deckOnScreen]);

  // Safety net for scrollToIndex failures. The list now provides getItemLayout,
  // so scrollToLocation resolves offsets directly and this should not fire in
  // practice. If it ever does, jump straight to an estimated offset — no retry,
  // no timeout dance (RN supplies averageItemLength from its measured cells).
  const handleScrollToIndexFailed = useCallback((info) => {
    const averageItemHeight = info?.averageItemLength || HEIGHTS.listItem;
    flatListRef.current?.scrollToOffset({
      offset: averageItemHeight * (info?.index || 0),
      animated: false,
    });
  }, []);

  const handleSearchBarAreaLayout = useCallback((event) => {
    setSearchBarAreaHeight(event.nativeEvent.layout.height);
  }, []);

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <OperationsList
        ref={flatListRef}
        topInset={searchBarAreaHeight}
        topInsetExtra={facetStripHeight}
        groupedOperations={groupedOperations}
        accounts={accounts}
        categories={categories}
        language={language}
        colors={colors}
        t={t}
        initialLoading={operationsLoading}
        referenceDataLoading={referenceDataLoading}
        loadingMore={loadingMore}
        hasMoreOperations={hasMoreOperations}
        onLoadMore={loadMoreOperations}
        onEditOperation={handleEditOperation}
        onLongPressOperation={handleLongPressOperation}
        onDateSeparatorPress={handleDateSeparatorPress}
        onScroll={handleScroll}
        onScrollToIndexFailed={handleScrollToIndexFailed}
        onContentSizeChange={handleContentSizeChange}
        refreshing={pullRefreshing}
        // Not while search is open: the spinner is offset by the bar alone, so it
        // would land under the facet strip, and a pull there has nothing to refresh.
        onRefresh={isSearchOpen ? undefined : handlePullRefresh}
        headerComponent={listHeaderComponent}
        upcomingOperations={upcomingOperations}
        upcomingSpendingSums={upcomingSpendingSums}
        upcomingExpanded={upcomingExpanded}
        onUpcomingExpandedChange={setUpcomingExpanded}
        // A review card scrolls inside itself, and the pull would take that drag.
        upcomingPullEnabled={!deckUp}
        upcomingPulse={upcomingPulse}
        pendingSuggestionId={pendingSuggestionId}
        pendingSuggestions={pendingSuggestions}
        onApplySuggestion={handleApplySuggestion}
        onDismissSuggestion={handleDismissSuggestion}
        categoryHints={categoryHints}
        onApplyCategoryHint={applyHint}
        onDismissCategoryHint={dismissHint}
        defaultOffers={defaultOffers}
        onAcceptDefaultOffer={acceptDefaultOffer}
        onDeclineDefaultOffer={declineDefaultOffer}
        firstRun={showsWelcome}
        onAddFirstOperation={welcomeButtonVisible ? handleAddFirstOperation : undefined}
        searchActive={hasActiveSearch}
        arrivals={arrivals}
      />

      <TabBarFade />

      {/* Floating undo snackbar — pinned above the tab bar, OUTSIDE the list, so
          virtualization / removeClippedSubviews can't clip it (see UndoSnackbar
          docblock and PENNY-16). The token key restarts its countdown whenever a
          newer operation replaces the one being offered for undo. */}
      {bottomBarShown && (
        <View
          style={[styles.floatingUndoArea, { bottom: insets.bottom + HEIGHTS.tabBar }]}
          pointerEvents="box-none"
          onLayout={handleUndoAreaLayout}
        >
          {undoInfo ? (
            <UndoSnackbar
              key={undoInfo.token}
              operationId={undoInfo.id}
              message={undoSnackbarProps.message}
              icon={undoSnackbarProps.icon}
              actionLabel={undoSnackbarProps.actionLabel ?? t('undo')}
              actionIcon={undoSnackbarProps.actionIcon}
              colors={colors}
              onUndo={undoSnackbarProps.onUndo}
              onClosed={handleBarClosed}
            />
          ) : (
            // The Drive status when the pill cannot carry it. It shares this slot
            // with the undo bar and waits its turn; it lasts as long as the job.
            <StatusSnackbar
              message={driveBackupLabel}
              cancelLabel={t('cancel')}
              colors={colors}
              onCancel={cancelDriveBackup}
            />
          )}
        </View>
      )}

      {/* Floating search area — overlays the list, which scrolls up behind it.
          The matching topInset on the list above keeps content from starting
          underneath the pill; the backing hides the rows once they go under it,
          so they no longer read through the translucent pill. */}
      <View
        style={styles.floatingSearchArea}
        pointerEvents="box-none"
      >
        <SearchBacking color={colors.background} scrolledUnder={scrolledUnderSearch} />
        {/* The bar alone is measured (the strip under it changes height in every
            frame of its tween and reaches the list through facetStripHeight). */}
        <View onLayout={handleSearchBarAreaLayout} pointerEvents="box-none">
          <SearchBar
            ref={searchBarRef}
            searchText={searchState?.text || ''}
            onSearchTextChange={setSearchText}
            onClose={handleCloseSearch}
            colors={colors}
            t={t}
            collapsed={!isSearchOpen}
            onCollapsedPress={openSearch}
            pillContent={pillContent}
            appliedLabel={appliedFilterLabel}
            onReset={handleResetSearch}
            statusLabel={driveBackupLabel}
            onCancelStatus={cancelDriveBackup}
          />
        </View>
        <FacetStripReveal open={isSearchOpen} height={facetStripHeight}>
          <FacetStrip
            searchState={searchState || BLANK_SEARCH}
            onOpenFacet={handleOpenFacet}
            onClearFacet={handleClearFacet}
            colors={colors}
            t={t}
            language={language}
            getCategoryName={getFilterCategoryName}
            getAccountName={getFilterAccountName}
          />
        </FacetStripReveal>
      </View>

      {/* Picker Modal for Account/Category selection */}
      <PickerModal
        visible={pickerState.visible}
        pickerType={pickerState.type}
        pickerData={pickerState.data}
        colors={colors}
        t={t}
        onClose={closePicker}
        onSelectAccount={handleSelectAccount}
        onSelectToAccount={handleSelectToAccount}
        categoryType={quickAddValues.type === 'income' ? 'income' : 'expense'}
        quickAddValues={quickAddValues}
        valuesStore={quickAddValuesStore}
        onSelectCategory={handleSelectCategory}
        onAutoAddWithCategory={handleAutoAddWithCategory}
        onAutoAddWithAccount={handleAutoAddWithAccount}
      />

      {/* Long-press quick-action menu for a single operation row */}
      <OperationActionMenu
        menu={actionMenu}
        colors={colors}
        t={t}
        categories={categories}
        onClose={closeActionMenu}
        onEdit={handleMenuEdit}
        onRepeat={handleMenuRepeat}
        onToggleCharts={handleMenuToggleCharts}
        onDelete={handleMenuDelete}
        onFindByCategory={handleFindByCategory}
        onFindByLabel={handleFindByLabel}
      />

      {/* Scroll to Top Button - only show when scrolled down */}
      {showScrollToTop && !listLoading && (
        // The shell takes the shift that keeps the button under the facet strip
        // while it grows; the touchable inside fills it.
        <Animated.View
          style={[
            styles.scrollToTopButton,
            {
              top: searchBarAreaHeight + SPACING.sm,
              backgroundColor: colors.surface,
              borderColor: colors.border,
            },
            scrollToTopShift,
          ]}
        >
          <IconButton
            name="chevron-up"
            size={24}
            box={38}
            label={t('scroll_to_top')}
            color={colors.text}
            onPress={scrollToTop}
            accessibilityHint={t('scroll_to_top_hint')}
          />
        </Animated.View>
      )}

      {/* Summon/dismiss the quick-add form. Only exists while the panel setting
          is off — with the panel pinned there is nothing for it to do — and it
          steps aside while search or a suggestion deck owns the panel (the deck
          covers the form even when the panel is pinned open, so there is nothing
          to summon underneath it), and for the first-run welcome's own button
          (see fabVisible). The icon states what the next tap does rather than
          what the button is. */}
      {fabVisible && (
        <AddFAB
          testID="quick-add-fab"
          icon={quickAddExpanded ? 'close' : 'plus'}
          onPress={handleToggleQuickAddPanel}
          accessibilityLabel={quickAddExpanded ? (t('close') || 'Close') : (t('add_operation') || 'Add Operation')}
          accessibilityHint={quickAddExpanded ? undefined : (t('add_operation_hint') || undefined)}
          lift={fabLift}
        />
      )}

      {/* Keyed on the operation so a form already on screen is rebuilt for a new
          one rather than kept. useOperationForm loads its values once per open
          and then guards against re-running, so swapping only the prop — which
          the "Change category" deep link can do over an open form — would leave
          the previous operation's amount, account and date sitting under the new
          operation's id, and Save would write them onto it. */}
      <OperationModal
        key={editingOperation ? String(editingOperation.id) : 'new'}
        visible={modalVisible}
        onClose={handleCloseOperationModal}
        operation={editingOperation}
        isNew={isNew}
        onDelete={handleDeleteOperation}
        openCategoryPicker={openCategoryPicker}
      />

      {/* Date Picker for jumping to a specific date */}
      {showDatePicker && (
        <DateTimePicker
          value={selectedDate}
          mode="date"
          display="default"
          onChange={handleDatePickerChange}
        />
      )}

      {/* One sheet for whichever facet chip is open; its changes apply to the
          list as they are made. */}
      <FacetSheet
        facet={isSearchOpen ? activeFacet : null}
        onClose={handleCloseFacet}
        searchState={searchState || BLANK_SEARCH}
        onChange={updateSearchFilters}
        resultCount={visibleOperations.length}
        // A count only over the whole, current answer (the card's rule): while the
        // reload for a change is in flight the rows are the old ones narrowed in
        // memory, and the button would announce a number that is about to change.
        hasActiveSearch={hasActiveSearch && !operationsLoading && !hasMoreOperations && resultsFilters === activeFilters}
        accounts={visibleAccounts}
        categories={categories}
        colors={colors}
        t={t}
        language={language}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  deckHost: {
    zIndex: 1,
  },
  floatingSearchArea: {
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: Z_INDEX.toast,
  },
  floatingUndoArea: {
    // `bottom` is applied inline (safe-area inset + tab bar height) so the
    // snackbar floats just above the floating tab bar instead of behind it.
    left: SPACING.lg,
    position: 'absolute',
    right: SPACING.lg,
    zIndex: Z_INDEX.popover,
  },
  // The folded quick-add clip, held shut by React (see quickAddCollapseSettled).
  quickAddClipShut: {
    height: 0,
  },
  scrollToTopButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.lg + 8,
    borderWidth: 1,
    elevation: 8,
    height: 40,
    justifyContent: 'center',
    position: 'absolute',
    right: SPACING.lg,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
    width: 40,
    zIndex: Z_INDEX.dropdown,
  },
});

export default OperationsScreen;
