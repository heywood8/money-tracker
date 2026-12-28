import React, { useMemo, useCallback, useRef, useEffect, memo } from 'react';
import PropTypes from 'prop-types';
// ToastAndroid is intentional: this is an Android-only app, so the platform-split
// lint rule doesn't apply here.
// eslint-disable-next-line react-native/split-platform-components
import { View, StyleSheet, Dimensions, Platform, BackHandler, Pressable, Linking, AppState, ToastAndroid } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Text } from 'react-native-paper';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  withRepeat,
  cancelAnimation,
  Easing,
  runOnJS,
  runOnUI,
} from 'react-native-reanimated';
import { Svg, Circle } from 'react-native-svg';
import { SPRING_SETTLE, clampWithRubberband, swipePageTarget } from '../utils/motion';
import { planJump } from './tabJump';
import { clearReturns, pushReturn, takeReturn } from './backTrail';

// One physics for a tab change, whichever way it was asked for.
//
// A tap used to animate the strip on a 300ms timing curve and the pill on a
// 200ms one, while a swipe released both into SPRING_SETTLE with the finger's
// velocity. Three consequences, all of them visible: the pill arrived a tenth of
// a second before the screen it belongs to, the same journey felt different
// depending on how it was started, and a tap landing on a still-settling swipe
// switched curves mid-flight. A spring is also the only form that re-targets
// cleanly when that happens — a timing restarts from its own zero.
//
// The response is shortened from SPRING_SETTLE's 350ms because switching tabs is
// something a user does dozens of times a day, and the ceiling for motion at
// that frequency is lower than for a sheet they open occasionally.
const TAB_SPRING = { ...SPRING_SETTLE, duration: 280 };
// How long after the strip last moved its state is expected to agree with
// itself (navigation diagnostics). Well past TAB_SPRING, which a fast flick's
// velocity can stretch.
const NAV_SETTLE_MS = 1000;
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import OperationsScreen from '../screens/OperationsScreen';
import AccountsScreen from '../screens/AccountsScreen';
import GraphsScreen from '../screens/GraphsScreen';
import BudgetScreen from '../screens/BudgetScreen';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { isGraphsDeepLink } from '../widgets/widgetConstants';
import useExchangeRateWidgetSync from '../widgets/useExchangeRateWidgetSync';
import useBalanceForecastWidgetSync from '../widgets/useBalanceForecastWidgetSync';
import { useLocalization } from '../contexts/LocalizationContext';
import { useDisplaySettings } from '../contexts/DisplaySettingsContext';
import { useSetActiveTab } from '../contexts/TabFocusContext';
import { useTourActions } from '../contexts/TourContext';
import { useYearReviewActions } from '../contexts/YearReviewContext';
import { useUpdateDownload } from '../contexts/UpdateDownloadContext';
import { SwipeNavigationGestureProvider } from '../contexts/SwipeNavigationContext';
import { TabBarControlProvider, TabBarStateProvider, TabSlotProvider } from '../contexts/TabBarContext';
import { TabFabProvider } from '../contexts/TabFabContext';
import Header from '../components/Header';
import { TabPageFade } from '../components/TabBarFade';
import TabFabHost from '../components/TabFabHost';
import UpdateReadyButton from '../components/UpdateReadyButton';
import SettingsScreen from '../screens/SettingsScreen';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { recordNav, reportNavAnomaly } from '../services/navDiagnostics';
import * as haptics from '../services/haptics';
import { traceNavigation } from '../services/sentry';
import { BORDER_RADIUS, FONT_SIZE } from '../styles/designTokens';
import { withAlpha } from '../utils/colorUtils';

const TAB_ICONS = {
  Operations: 'swap-horizontal',
  Accounts: 'wallet-outline',
  Graphs: 'chart-line',
  Budget: 'piggy-bank-outline',
  Settings: 'cog-outline',
};

const PROGRESS_RADIUS = 9;
const PROGRESS_CIRCUMFERENCE = 2 * Math.PI * PROGRESS_RADIUS;

// Phases with no percentage to show: the icon spins instead of filling.
const INDETERMINATE_PHASES = new Set(['verifying', 'installing']);

// Circular material progress indicator that replaces the Settings cog icon
// while an update is downloading, being verified or being installed.
const UpdateProgressIcon = memo(({ phase, progress, color }) => {
  const spinValue = useSharedValue(0);
  const indeterminate = INDETERMINATE_PHASES.has(phase);

  useEffect(() => {
    if (indeterminate) {
      spinValue.value = withRepeat(
        withTiming(1, { duration: 1000, easing: Easing.linear }),
        -1,
        false,
      );
    } else {
      cancelAnimation(spinValue);
      spinValue.value = 0;
    }
    return () => cancelAnimation(spinValue);
  }, [indeterminate, spinValue]);

  const spinStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${spinValue.value * 360 - 90}deg` }],
  }));

  const strokeOffset = PROGRESS_CIRCUMFERENCE * (1 - (progress ?? 0));

  if (indeterminate) {
    return (
      <Animated.View style={spinStyle}>
        <Svg width={22} height={22} viewBox="0 0 22 22">
          <Circle
            cx={11}
            cy={11}
            r={PROGRESS_RADIUS}
            stroke={color}
            strokeWidth={2.5}
            fill="none"
            strokeDasharray={`${PROGRESS_CIRCUMFERENCE * 0.75} ${PROGRESS_CIRCUMFERENCE * 0.25}`}
            strokeLinecap="round"
          />
        </Svg>
      </Animated.View>
    );
  }

  // Determinate circle: track + progress arc, rotated so fill starts at 12 o'clock
  return (
    <View style={{ transform: [{ rotate: '-90deg' }] }}>
      <Svg width={22} height={22} viewBox="0 0 22 22">
        <Circle
          cx={11}
          cy={11}
          r={PROGRESS_RADIUS}
          stroke={color}
          strokeWidth={2}
          fill="none"
          opacity={0.25}
        />
        <Circle
          cx={11}
          cy={11}
          r={PROGRESS_RADIUS}
          stroke={color}
          strokeWidth={2.5}
          fill="none"
          strokeDasharray={PROGRESS_CIRCUMFERENCE}
          strokeDashoffset={strokeOffset}
          strokeLinecap="round"
        />
      </Svg>
    </View>
  );
});

UpdateProgressIcon.displayName = 'UpdateProgressIcon';

UpdateProgressIcon.propTypes = {
  phase: PropTypes.string,
  progress: PropTypes.number,
  color: PropTypes.string.isRequired,
};

// Memoized tab button with icon + label, pill active state
const TabButton = memo(({ tab, isActive = false, colors, onPressIn = () => {}, onPress = () => {}, onLongPress = () => {}, isUpdating = false, updatePhase = null, updateProgress = null }) => {
  // `onPress`, not `onPressIn`. Switching on touch-DOWN felt instant, but it
  // broke the tab bar two ways: React Native routes an accessibility click to
  // `onPress` only, so a TalkBack double-tap announced the tab and then nothing
  // happened; and a swipe that merely *started* on the bar switched tabs before
  // the gesture could be recognised as a swipe.
  const handlePress = useCallback(() => {
    onPress(tab.key);
  }, [onPress, tab.key]);
  // A long press is the user's "the wrong page just showed up" marker: it
  // sends the navigator's state and recent trail to Sentry (navDiagnostics).
  const handleLongPress = useCallback(() => {
    onLongPress(tab.key);
  }, [onLongPress, tab.key]);

  // The accent as text: `primary` itself is too pale for an 11sp label.
  const tone = isActive ? colors.primaryStrong : colors.mutedText;

  const labelStyle = useMemo(() => [
    styles.tabLabel,
    {
      color: tone,
      fontWeight: isActive ? '700' : '500',
    },
  ], [isActive, tone]);

  // A plain Pressable, not a ripple. The ripple filled the tab's whole
  // rectangle and kept fading out while the rounded pill slid in, so every
  // switch flashed two selections at once. The pill is the press feedback.
  return (
    <Pressable
      style={styles.tab}
      onPressIn={onPressIn}
      onPress={handlePress}
      onLongPress={handleLongPress}
      // Long enough that a slow tap still switches tabs: the hold is a
      // deliberate "report this" (see handleTabButtonLongPress).
      delayLongPress={1500}
      testID={`tab-${tab.key}`}
      accessibilityRole="tab"
      accessibilityState={{ selected: isActive }}
      accessibilityLabel={tab.label}
    >
      <View style={styles.tabContent}>
        {isUpdating ? (
          <UpdateProgressIcon phase={updatePhase} progress={updateProgress} color={tone} />
        ) : (
          <MaterialCommunityIcons
            name={TAB_ICONS[tab.key] || 'circle-outline'}
            size={22}
            color={tone}
          />
        )}
        <Text
          variant="labelSmall"
          style={labelStyle}
          // Five labels share the bar's width; past this they truncate and touch.
          maxFontSizeMultiplier={1.15}
          numberOfLines={1}
        >
          {tab.label}
        </Text>
      </View>
    </Pressable>
  );
});

TabButton.displayName = 'TabButton';

TabButton.propTypes = {
  tab: PropTypes.shape({
    key: PropTypes.string.isRequired,
    label: PropTypes.string.isRequired,
    icon: PropTypes.string,
  }).isRequired,
  isActive: PropTypes.bool,
  colors: PropTypes.shape({
    mutedText: PropTypes.string,
    primaryStrong: PropTypes.string,
  }).isRequired,
  onPressIn: PropTypes.func,
  onPress: PropTypes.func,
  onLongPress: PropTypes.func,
  isUpdating: PropTypes.bool,
  updatePhase: PropTypes.string,
  updateProgress: PropTypes.number,
};

const NO_REQUESTS = {};

// Requests per tab, counted, so two forms on one tab cannot release each
// other's request. `request(tabKey)` returns its own release.
const useTabRequests = () => {
  const [requests, setRequests] = React.useState(NO_REQUESTS);
  const request = useCallback((tabKey) => {
    setRequests((prev) => ({ ...prev, [tabKey]: (prev[tabKey] || 0) + 1 }));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      setRequests((prev) => {
        const next = { ...prev };
        if ((prev[tabKey] || 0) > 1) next[tabKey] = prev[tabKey] - 1;
        else delete next[tabKey];
        return next;
      });
    };
  }, []);
  return [requests, request];
};

export default function SimpleTabs() {
  const { colors } = useThemeColors();
  const { t } = useLocalization();
  const { showAccountsTab, showBudgetTab } = useDisplaySettings();
  const { isDownloading, downloadProgress, downloadPhase } = useUpdateDownload();
  const [active, setActive] = React.useState('Operations');
  const [settingsPanelOpen, setSettingsPanelOpen] = React.useState(false);
  // A sub-panel can stay open while the user is on another tab (one with unsaved
  // input does), and there it must not hold the swipe.
  const subPanelActive = settingsPanelOpen && active === 'Settings';
  // Open hide requests per tab, from full-screen forms, and the tabs whose
  // screen places the bar's fade itself (see TabBarContext).
  const [tabBarHideRequests, requestTabBarHide] = useTabRequests();
  const [fadeClaims, claimFade] = useTabRequests();
  const tabBarControl = useMemo(
    () => ({ requestHide: requestTabBarHide, claimFade }),
    [requestTabBarHide, claimFade],
  );
  // The width of one page of the strip: the viewport the screens slide through.
  // It is measured from that viewport, never read once at module load. The
  // bundle also loads headless (a widget update, the bank-notification task),
  // and with the phone held sideways at that moment `Dimensions` reports the
  // landscape width. The portrait-locked app then opens into the same JS
  // runtime, so a module-level constant kept every page about twice the
  // screen's width for the rest of the process: the right half of each screen
  // (balances, the add button) sat past the edge, and rotating could not fix
  // it. The window width is only the first frame's guess; onLayout replaces it.
  const [pageWidth, setPageWidth] = React.useState(() => Dimensions.get('window').width);
  const [tabBarWidth, setTabBarWidth] = React.useState(pageWidth);
  // The tab bar's full height (pill, margin and bottom inset): the "Install update" button
  // floats just above it.
  const [tabBarHeight, setTabBarHeight] = React.useState(0);
  const handleTabBarWrapperLayout = useCallback((e) => {
    setTabBarHeight(e.nativeEvent.layout.height);
  }, []);
  const tabBarState = useMemo(
    () => ({ barHeight: tabBarHeight, hideRequests: tabBarHideRequests, fadeClaims }),
    [tabBarHeight, tabBarHideRequests, fadeClaims],
  );
  // A full-screen form on the tab on screen has the bar (and everything docked
  // to it) out of the way. Without the bar there is no way to another tab but
  // closing the form, so swiping between tabs is off as well, as it is over a
  // Settings sub-panel.
  const tabBarHidden = Boolean(tabBarHideRequests[active]);
  // Read by the hardware-back listener, which must not re-subscribe when the
  // flag flips: listeners run newest first, and re-subscribing as a form in a
  // Settings sub-panel closes would put this one ahead of the sub-panel's.
  const tabBarHiddenRef = useRef(tabBarHidden);
  tabBarHiddenRef.current = tabBarHidden;

  // Cold-start optimization: only the active Operations screen is real on the
  // first commit; the background tab slots render lightweight placeholders so
  // their (heavy) mount — GraphsScreen's chart-data pipeline in particular —
  // stays off the cold-start critical path. A single idle callback then flips
  // this true, mounting every screen for the rest of the session. This does NOT
  // reintroduce the blank/black-on-swipe bug that forced screens to stay
  // mounted: the flip fires one idle tick after the first interactive frame —
  // before a user could physically start a swipe — so by the time any tab can
  // be revealed every screen is already mounted. After the flip all screens
  // stay mounted permanently, exactly as before; only the initial mount is
  // delayed by a moment.
  const [backgroundMounted, setBackgroundMounted] = React.useState(false);
  React.useEffect(() => {
    // requestIdleCallback is the app's deferral primitive (see OperationsScreen /
    // OperationsActionsContext); InteractionManager is deprecated per jest.setup.
    const handle = requestIdleCallback(() => setBackgroundMounted(true));
    return () => cancelIdleCallback(handle);
  }, []);

  // Which tab is on screen, readable from an event listener that must not
  // re-subscribe on every switch. Diagnostics only.
  const activeRef = useRef(active);
  activeRef.current = active;

  // Publish the active tab so the data hooks of a hidden screen can hold off
  // until the user actually arrives — see TabFocusContext. Reported after the
  // switch commits, so this never adds work to the transition itself.
  const setActiveTab = useSetActiveTab();
  React.useEffect(() => { setActiveTab(active); }, [active, setActiveTab]);

  // Which jump (a switch over several tabs) currently owns the strip. A spring's
  // completion only undoes its own jump: once a later tap has cut in, the older
  // callback would restore opacities and zero the offsets the *new* owner still
  // needs.
  const transitionSeqRef = useRef(0);
  const transitionSeq = useSharedValue(0);
  // True while a jump is under way. A shared value, not React state: the swipe
  // reads it, and a dependency there would reinstall the native gesture
  // recognizer mid-animation and cause jitter.
  const isTransitioningShared = useSharedValue(false);
  // Where a jump has parked every page (see tabJump.js). Read only during one.
  const pageSlots = useSharedValue([]);
  // The jump's legs, { start, end, to } with positions in pages: one for the tap
  // that began it and one for every tap that sent it elsewhere. The shared add
  // button needs them all, see fabOnJump.
  const jumpLegs = useSharedValue([]);

  // The Accounts tab is optional — inserted just before Settings (second to last)
  // only when the "show accounts in main menu" preference is on.
  const TABS = useMemo(() => {
    const tabs = [{ key: 'Operations', label: t('operations') || 'Operations' }];
    tabs.push({ key: 'Graphs', label: t('graphs') || 'Graphs' });
    if (showBudgetTab) {
      tabs.push({ key: 'Budget', label: t('budget') || 'Budget' });
    }
    if (showAccountsTab) {
      tabs.push({ key: 'Accounts', label: t('accounts') || 'Accounts' });
    }
    tabs.push({ key: 'Settings', label: t('settings') || 'Settings' });
    return tabs;
  }, [t, showAccountsTab, showBudgetTab]);
  const tabKeys = useMemo(() => TABS.map((tab) => tab.key), [TABS]);

  // ---- shared animation values ----
  const translateX = useSharedValue(0);
  const activeIndex = useSharedValue(0);
  const startTranslateX = useSharedValue(0);
  // False for a swipe that began during a jump, or that a tap or a deep link has
  // cut into: its start position means nothing once the strip was sent elsewhere.
  const swipeOwnsStrip = useSharedValue(false);
  const tabBarWidthShared = useSharedValue(pageWidth);
  // pageWidth for the worklets (swipe, spring completions), which cannot read
  // React state. Written only by the snap effect below, never during render.
  const pageWidthShared = useSharedValue(pageWidth);
  // Dedicated pill position — animated independently so it works for swipe,
  // adjacent, and non-adjacent transitions.
  const pillPosition = useSharedValue(0);

  // Per-screen horizontal offset for non-adjacent transitions.
  // During a non-adjacent tap A→D we instantly reposition the target screen to
  // be adjacent to the source (worklet thread, no React render), animate the
  // strip exactly 1 screen width (same as adjacent), then snap strip to the
  // real resting position and zero the offset — both on the worklet thread so
  // there is no visible jump. A tap during the slide sends it on to another
  // screen from wherever it is. All screens stay pre-mounted; no overlay needed.
  // Five sets of animation values are allocated up front (hooks can't be
  // conditional); only the first TABS.length are used at any time. Five is the
  // current maximum tab count: Operations, Graphs, Budget?, Accounts?, Settings.
  const screenAdjust0 = useSharedValue(0);
  const screenAdjust1 = useSharedValue(0);
  const screenAdjust2 = useSharedValue(0);
  const screenAdjust3 = useSharedValue(0);
  const screenAdjust4 = useSharedValue(0);
  // Opacity per screen — intermediates are zeroed during non-adjacent transitions
  // so they don't bleed through when the target overlaps their strip position.
  const screenOpacity0 = useSharedValue(1);
  const screenOpacity1 = useSharedValue(1);
  const screenOpacity2 = useSharedValue(1);
  const screenOpacity3 = useSharedValue(1);
  const screenOpacity4 = useSharedValue(1);

  const screenAdjustedStyle0 = useAnimatedStyle(() => ({ opacity: screenOpacity0.value, transform: [{ translateX: screenAdjust0.value }] }));
  const screenAdjustedStyle1 = useAnimatedStyle(() => ({ opacity: screenOpacity1.value, transform: [{ translateX: screenAdjust1.value }] }));
  const screenAdjustedStyle2 = useAnimatedStyle(() => ({ opacity: screenOpacity2.value, transform: [{ translateX: screenAdjust2.value }] }));
  const screenAdjustedStyle3 = useAnimatedStyle(() => ({ opacity: screenOpacity3.value, transform: [{ translateX: screenAdjust3.value }] }));
  const screenAdjustedStyle4 = useAnimatedStyle(() => ({ opacity: screenOpacity4.value, transform: [{ translateX: screenAdjust4.value }] }));

  // Every page back in its own place and in view, no jump under way.
  const endJump = useCallback(() => {
    'worklet';
    [screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4]
      .forEach((value) => { value.value = 0; });
    [screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4]
      .forEach((value) => { value.value = 1; });
    isTransitioningShared.value = false;
    jumpLegs.value = [];
  }, [isTransitioningShared, jumpLegs,
    screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4,
    screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4]);

  // ---- Navigation diagnostics (see app/services/navDiagnostics.js) ----
  // When the strip last started moving (tap, swipe, snap). Consistency is only
  // checked once NAV_SETTLE_MS have passed since, so a spring in flight is not
  // mistaken for a stuck strip.
  const lastMotionAtRef = useRef(0);
  // True from a swipe's activation until its finalize reaches the JS thread.
  const swipingRef = useRef(false);
  const navCheckTimerRef = useRef(null);
  const markMotion = useCallback(() => { lastMotionAtRef.current = Date.now(); }, []);

  // Where the navigator thinks it is, three ways, plus anything a transition
  // can leave behind. Indices and rounded numbers only.
  const navSnapshot = useCallback(() => {
    const width = pageWidthShared.value || 1;
    const count = TABS.length;
    const adjust = [screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4].slice(0, count);
    const opacity = [screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4].slice(0, count);
    const pick = (values, test) => values
      .map((value, i) => (test(value.value) ? i : -1))
      .filter((i) => i >= 0)
      .join(',');
    return {
      active: activeRef.current,
      activeIdx: TABS.findIndex((tab) => tab.key === activeRef.current),
      stripIdx: activeIndex.value,
      // Where the strip sits, in hundredths of a page (100 = second page).
      stripPos: Math.round((-translateX.value / width) * 100),
      pillPos: Math.round(pillPosition.value * 100),
      tabs: TABS.map((tab) => tab.key).join(','),
      transitioning: isTransitioningShared.value,
      swiping: swipingRef.current,
      moved: pick(adjust, (v) => Math.abs(v) > 0.5),
      hidden: pick(opacity, (v) => v < 0.99),
      pageWidth: Math.round(width),
      sinceMotionMs: Date.now() - lastMotionAtRef.current,
    };
  }, [TABS, activeIndex, translateX, pillPosition, isTransitioningShared, pageWidthShared,
    screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4,
    screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4]);

  // Report when the strip has settled somewhere React does not think it is.
  const checkNav = useCallback((where, snap = navSnapshot()) => {
    if (snap.transitioning || snap.swiping) return snap;
    if (snap.sinceMotionMs < NAV_SETTLE_MS) return snap;
    const problems = [];
    if (snap.activeIdx !== snap.stripIdx) problems.push('active-vs-strip-index');
    if (Math.abs(snap.stripPos - snap.stripIdx * 100) > 5) problems.push('strip-off-page');
    if (Math.abs(snap.pillPos - snap.stripIdx * 100) > 5) problems.push('pill-off-tab');
    if (snap.moved) problems.push('page-left-moved');
    if (snap.hidden) problems.push('page-left-hidden');
    // Throttled by the first problem, so one stuck state whose secondary
    // symptoms come and go still sends one event a minute.
    if (problems.length) {
      reportNavAnomaly(problems.join('+'), { where, ...snap }, { throttleKey: problems[0] });
    }
    return snap;
  }, [navSnapshot]);

  const scheduleNavCheck = useCallback((where) => {
    clearTimeout(navCheckTimerRef.current);
    navCheckTimerRef.current = setTimeout(() => checkNav(where), NAV_SETTLE_MS + 100);
  }, [checkNav]);
  useEffect(() => () => clearTimeout(navCheckTimerRef.current), []);
  // Read through a ref by the effects below: it changes with TABS (a language
  // switch, a tab toggled), which must not look like a tab change or
  // re-subscribe the AppState listener.
  const scheduleNavCheckRef = useRef(scheduleNavCheck);
  scheduleNavCheckRef.current = scheduleNavCheck;

  // The worklets report through one stable function, so the pan gesture's
  // useMemo never re-creates the recognizer for a diagnostics change.
  const navDiagRef = useRef(null);
  navDiagRef.current = { recordNav, markMotion, scheduleNavCheck, swipingRef, TABS };
  const onNavWorkletEvent = useCallback((kind, a, b, c, d) => {
    const diag = navDiagRef.current;
    if (!diag) return;
    const key = (i) => diag.TABS[i]?.key ?? String(i);
    switch (kind) {
    case 'swipe-start':
      diag.swipingRef.current = true;
      diag.markMotion();
      diag.recordNav('swipe-start', { from: key(a), ignored: b }, { log: b });
      break;
    case 'swipe-end':
      diag.markMotion();
      diag.recordNav('swipe-end', { from: key(a), to: key(b), dx: c, vx: d });
      // A swipe that commits to another tab ticks on release, like a tap does;
      // one that falls short and springs back does not. Release, not settle:
      // the tick belongs to the finger's decision, and waiting for the spring
      // would put it a quarter second behind the touch. A second touch that
      // cuts the spring short still got its tick for the first decision.
      if (a !== b) {
        clearReturns();
        haptics.selection();
        traceNavigation(key(b));
      }
      break;
    case 'swipe-ignored':
      diag.recordNav('swipe-end-ignored', { reason: 'strip-sent-elsewhere' });
      break;
    case 'swipe-finalize':
      // Finalize also ends every plain tap that never became a swipe: only a
      // gesture that started counts as motion, or every tap on the pages would
      // look like "still moving" to the touch check.
      if (!diag.swipingRef.current) break;
      diag.swipingRef.current = false;
      diag.markMotion();
      diag.scheduleNavCheck('after-swipe');
      break;
    case 'swipe-settled':
      diag.markMotion();
      diag.recordNav('swipe-settled', { from: key(a), to: key(b), finished: c, changed: d }, { log: !c });
      diag.scheduleNavCheck('swipe-settled');
      break;
    case 'jump-done':
      diag.markMotion();
      diag.recordNav('jump-done', { to: key(a), finished: b, superseded: c }, { log: !b || c });
      diag.scheduleNavCheck('jump-done');
      break;
    default:
      break;
    }
  }, []);

  // Send the strip and the pill to a tab, from wherever they are now. Runs on
  // the UI thread as one piece: it decides by where the strip is and whether a
  // jump is under way, and read from JS those two can be a frame apart.
  const slideToTab = useCallback((newIndex, count, seq) => {
    'worklet';
    const width = pageWidthShared.value;
    const position = -translateX.value / width;
    const jumping = isTransitioningShared.value;
    const oldIndex = activeIndex.value;
    // A finger still on the pages must not pull the strip back.
    swipeOwnsStrip.value = false;
    activeIndex.value = newIndex;
    pillPosition.value = withSpring(newIndex, TAB_SPRING);

    if (!jumping && Math.abs(newIndex - oldIndex) <= 1) {
      translateX.value = withSpring(-newIndex * width, TAB_SPRING);
      return;
    }

    // ---- Non-adjacent tab, or any tab during a jump ----
    // Park the target right next to what is on screen and hide the pages in
    // between. The strip then travels one screen width, like an adjacent switch
    // (up to two when it is sent elsewhere halfway). On completion it snaps to
    // the target's own place and the offsets are zeroed in the same frame, so
    // there is no visual jump.
    const legs = jumping ? jumpLegs.value : [];
    const resting = Array.from({ length: count }, (_, i) => i);
    const heading = jumping ? legs[legs.length - 1].end : newIndex;
    const plan = planJump(position, jumping ? pageSlots.value : resting, newIndex, heading >= position);

    const adjustValues = [screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4];
    const opacityValues = [screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4];
    plan.slots.forEach((slot, i) => {
      opacityValues[i].value = slot === null ? 0 : 1;
      adjustValues[i].value = slot === null ? 0 : (slot - i) * width;
    });
    pageSlots.value = plan.slots;
    jumpLegs.value = [...legs, { start: position, end: plan.slot, to: newIndex }];
    isTransitioningShared.value = true;
    // Before the spring: starting it ends the previous jump's, whose completion
    // must already see that it no longer owns the strip.
    transitionSeq.value = seq;
    translateX.value = withSpring(-plan.slot * width, TAB_SPRING, (finished) => {
      'worklet';
      const superseded = transitionSeq.value !== seq;
      runOnJS(onNavWorkletEvent)('jump-done', newIndex, finished, superseded);
      if (superseded) return;
      // The pages are put back whether or not the spring reached its target: an
      // interrupted one (the tab set toggling under it writes translateX
      // directly) must not leave them moved and hidden for the rest of the
      // session. Only the strip's position is skipped then: whoever cut in owns
      // it now.
      if (finished) translateX.value = -newIndex * pageWidthShared.value;
      endJump();
    });
  }, [activeIndex, translateX, pillPosition, swipeOwnsStrip, isTransitioningShared, pageSlots, jumpLegs, transitionSeq,
    screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4,
    screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4,
    endJump, pageWidthShared, onNavWorkletEvent]);

  // Returns why it did nothing, or 'moved'. A switch still under way does not
  // turn a new one away: the strip changes course.
  const handleTabPress = useCallback((tabKey) => {
    const newIndex = TABS.findIndex(tab => tab.key === tabKey);
    if (newIndex === -1) return 'unknown';
    // Both, because `active` can lag the strip: a swipe moves `activeIndex` the
    // moment the finger lifts, but calls setActive only once the spring lands.
    // Going by `active` alone would drop a tap back to the tab just left.
    const isHeadingThere = activeIndex.value === newIndex;
    if (tabKey === active && isHeadingThere) return 'already-active';

    markMotion();
    // The animation starts on the UI thread before the React update below, so it
    // does not wait for React to commit the tab-highlight change.
    transitionSeqRef.current += 1;
    runOnUI(slideToTab)(newIndex, TABS.length, transitionSeqRef.current);

    // Only the tab highlight changes; all screens are already mounted, so the
    // destination content is on-screen and slides in together with the strip.
    setActive(tabKey);
    // A swipe was already bringing this tab: nothing new for the user to feel.
    if (isHeadingThere) return 'already-active';
    traceNavigation(tabKey);
    return 'moved';
  }, [TABS, active, activeIndex, slideToTab, markMotion]);

  // When the Accounts or Budget tab is toggled on/off the tab set changes size
  // and indices shift, and when the page width changes every resting position
  // moves, so snap the strip/pill to the current tab's position.
  // useLayoutEffect (not useEffect) runs before paint, so the strip is
  // repositioned in the same commit the tab set or width changes — otherwise a
  // wrong/blank screen flashes for one frame. If the active tab was removed
  // (e.g. Budget hidden while on it), fall back to Operations.
  React.useLayoutEffect(() => {
    const idx = TABS.findIndex(tab => tab.key === active);
    const safeIdx = idx === -1 ? 0 : idx;
    if (idx === -1) setActive(TABS[0].key);
    markMotion();
    recordNav('relayout-snap', {
      active: activeRef.current, toIdx: safeIdx, droppedActive: idx === -1,
      tabs: TABS.map((tab) => tab.key).join(','), pageWidth: Math.round(pageWidth),
    });
    pageWidthShared.value = pageWidth;
    activeIndex.value = safeIdx;
    pillPosition.value = safeIdx;
    translateX.value = -safeIdx * pageWidth;
    // Intentionally only re-run when the tab set or width changes — depending on
    // `active` would re-snap the strip mid-animation on every tab switch.
  }, [showAccountsTab, showBudgetTab, pageWidth]);

  // A deep link switches the tab like a tap does. The outcome is logged: a link
  // that quietly went nowhere is exactly what "I pressed Select and no panel came
  // up" looks like, and the log must tell that apart from a panel that arrived
  // and was not seen.
  const { leave: leaveYearReview } = useYearReviewActions();
  const { closeTour } = useTourActions();
  const openTabFromOutside = useCallback((tabKey, label, { keepReturns = false } = {}) => {
    const from = activeRef.current;
    // They cover every tab, so the one asked for would open unseen under them.
    leaveYearReview();
    closeTour();
    const outcome = handleTabPress(tabKey);
    if (!keepReturns) clearReturns();
    console.log(`[deck] ${label}: switching to ${tabKey}`, { from, outcome });
  }, [handleTabPress, leaveYearReview, closeTour]);

  const openOperationsForNotification = useCallback(
    (label) => openTabFromOutside('Operations', label),
    [openTabFromOutside],
  );

  // A tap on the exchange-rate home-screen widget opens the app through its
  // deep link and lands on the Graphs tab, where the full chart is. Read on a
  // cold start (the URL the app was launched with) and while running.
  //
  // Subscribed once, with the opener read through a ref. The opener changes on
  // every tab switch, and getInitialURL keeps answering with the launch URL for
  // the activity's whole life — re-running this on each switch would send a
  // user who came in from the widget back to Graphs every time they left it.
  const openTabFromOutsideRef = useRef(openTabFromOutside);
  openTabFromOutsideRef.current = openTabFromOutside;
  useEffect(() => {
    let mounted = true;
    const handleUrl = (url) => {
      if (mounted && isGraphsDeepLink(url)) openTabFromOutsideRef.current('Graphs', 'widget deep link');
    };
    Promise.resolve(Linking.getInitialURL?.())
      .then(handleUrl)
      .catch(() => {});
    const subscription = Linking.addEventListener?.('url', ({ url }) => handleUrl(url));
    return () => {
      mounted = false;
      subscription?.remove?.();
    };
  }, []);

  // The home-screen widgets draw the same rates and balances; the navigator
  // lives for the whole session, so it is what keeps them in step.
  useExchangeRateWidgetSync();
  useBalanceForecastWidgetSync();

  // A tapped "transactions to review" notification routes here: jump to the
  // Operations tab. OperationsScreen listens for the same event and surfaces the
  // suggestion deck over the quick-add form, so the two land together.
  React.useEffect(
    () => appEvents.on(
      EVENTS.OPEN_PENDING_OPERATIONS,
      () => openOperationsForNotification('open-pending event'),
    ),
    [openOperationsForNotification],
  );

  // A tapped "operations added" notification lands on the same tab, but nothing
  // else: those operations are already booked, so the list itself is the target.
  React.useEffect(
    () => appEvents.on(
      EVENTS.OPEN_ADDED_OPERATIONS,
      () => openOperationsForNotification('open-added event'),
    ),
    [openOperationsForNotification],
  );

  // That receipt's "Change category" button lands on the same tab too.
  // OperationsScreen listens for the same event and opens the named operation's
  // form on its category picker; the modal covers whatever is behind it, but the
  // tab underneath must still be the one the user is returned to on close.
  React.useEffect(
    () => appEvents.on(
      EVENTS.OPEN_OPERATION_CATEGORY,
      () => openOperationsForNotification('open-operation-category event'),
    ),
    [openOperationsForNotification],
  );

  // "Operations" in a budget line's editor: OperationsScreen listens for the same
  // event, runs the search it carries and leaves the way back to the line on the
  // trail, which may have happened by now: hence keepReturns.
  React.useEffect(
    () => appEvents.on(
      EVENTS.OPEN_FILTERED_OPERATIONS,
      () => openTabFromOutside('Operations', 'open-filtered event', { keepReturns: true }),
    ),
    [openTabFromOutside],
  );

  // "Open" after hiding the year in review: GraphsScreen listens for the same
  // event and shows that year.
  React.useEffect(
    () => appEvents.on(
      EVENTS.OPEN_GRAPHS_YEAR,
      () => openTabFromOutside('Graphs', 'open-graphs-year event'),
    ),
    [openTabFromOutside],
  );

  React.useEffect(
    () => appEvents.on(EVENTS.OPEN_BUDGET, () => openTabFromOutside('Budget', 'open-budget event')),
    [openTabFromOutside],
  );

  // The panel of the Settings tab something else has asked for. A new object for every
  // request, so that the same panel can be asked for twice.
  const [settingsPanelRequest, setSettingsPanelRequest] = React.useState(null);
  React.useEffect(
    () => appEvents.on(EVENTS.OPEN_SETTINGS_PANEL, ({ panel }) => {
      const from = activeRef.current;
      setSettingsPanelRequest({ panel });
      openTabFromOutside('Settings', `open-settings-panel event (${panel})`);
      if (from !== 'Settings') pushReturn({ tab: from });
    }),
    [openTabFromOutside],
  );

  // Undoes the last jump, if there was one: back to the budget line whose operations
  // these are, to the search before "Find by", to the tab that asked for a settings
  // panel. Returns whether there was.
  const returnFromJump = useCallback(() => {
    const step = takeReturn();
    if (!step) return false;
    const outcome = step.tab ? handleTabPress(step.tab) : 'same-tab';
    recordNav('return-from-jump', { from: activeRef.current, to: step.tab, outcome });
    return true;
  }, [handleTabPress]);
  // Settings is memoized, and must not render again on every tab switch to be given
  // the current one.
  const returnFromJumpRef = useRef(returnFromJump);
  returnFromJumpRef.current = returnFromJump;
  const handleRequestedPanelDismissed = useCallback(() => { returnFromJumpRef.current(); }, []);
  // The trail is about these tabs: a reset that leads through the first launch mounts
  // them anew.
  React.useEffect(() => clearReturns, []);

  // Android hardware back button undoes a jump, and otherwise navigates to Operations
  // from any other tab
  React.useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // A form that hid the bar closes on back itself (its own listener, or the
      // Settings sub-panel's); leaving the tab under it is not what back means.
      // Returning false hands the press on, whichever listener came first.
      if (tabBarHiddenRef.current) return false;
      if (returnFromJump()) return true;
      if (active !== 'Operations') {
        const outcome = handleTabPress('Operations');
        recordNav('back-button', { from: active, fromStrip: activeIndex.value, outcome });
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [active, handleTabPress, returnFromJump, activeIndex]);

  // Pan gesture for swipe navigation with real-time feedback.
  // isTransitioningShared guards against swipe during non-adjacent transitions
  // without being a useMemo dep — avoids reinstalling the native gesture
  // recognizer mid-animation which causes jitter.
  const panGesture = useMemo(() => {
    return Gesture.Pan()
      .enabled(!subPanelActive && !tabBarHidden)
      .activeOffsetX([-10, 10])
      .failOffsetY([-10, 10])
      .onStart(() => {
        'worklet';
        runOnJS(onNavWorkletEvent)('swipe-start', activeIndex.value, isTransitioningShared.value);
        swipeOwnsStrip.value = !isTransitioningShared.value;
        startTranslateX.value = translateX.value;
      })
      .onUpdate((event) => {
        'worklet';
        if (!swipeOwnsStrip.value) return;
        const newTranslateX = startTranslateX.value + event.translationX;
        const maxTranslateX = 0;
        const width = pageWidthShared.value;
        const minTranslateX = -(TABS.length - 1) * width;
        // Past the first / last tab the strip keeps following the finger with
        // progressive resistance rather than freezing against the clamp — a hard
        // stop at the edge reads as a broken touch, resistance reads as "this is
        // the end". The spring in onEnd pulls it home either way.
        translateX.value = clampWithRubberband(
          newTranslateX,
          minTranslateX,
          maxTranslateX,
          width,
        );
        // The pill has no rubber-band zone of its own (there is no tab slot past
        // either end to slide into), so keep it pinned to the real index range
        // while the strip overshoots.
        pillPosition.value = Math.min(
          TABS.length - 1,
          Math.max(0, -translateX.value / width),
        );
      })
      .onEnd((event) => {
        'worklet';
        if (!swipeOwnsStrip.value) {
          runOnJS(onNavWorkletEvent)('swipe-ignored');
          return;
        }
        const { translationX: gestureTranslationX, velocityX } = event;
        const currentIndex = activeIndex.value;
        const newIndex = swipePageTarget(currentIndex, gestureTranslationX, velocityX, TABS.length - 1);

        // Hand the finger's release speed to the spring so the strip keeps the
        // momentum of the flick instead of restarting from a standstill on a
        // fixed 300ms curve. The pill rides the same velocity, expressed in tab
        // indices (it moves opposite to the strip), so the two stay in step.
        // newIndex === currentIndex when the swipe fell short (or ran into a rubber-
        // banded edge), so the same two springs cover both "commit" and "snap back".
        const width = pageWidthShared.value;
        runOnJS(onNavWorkletEvent)(
          'swipe-end', currentIndex, newIndex, Math.round(gestureTranslationX), Math.round(velocityX),
        );
        activeIndex.value = newIndex;
        pillPosition.value = withSpring(newIndex, {
          ...TAB_SPRING,
          velocity: -velocityX / width,
        });
        translateX.value = withSpring(
          -newIndex * width,
          { ...TAB_SPRING, velocity: velocityX },
          (isFinished) => {
            runOnJS(onNavWorkletEvent)(
              'swipe-settled', currentIndex, newIndex, Boolean(isFinished), newIndex !== currentIndex,
            );
            // Every swipe that settles names its tab, a snap-back included.
            // Only setting it when the index changed left React behind for
            // good after two quick swipes: the first one's spring, cut short
            // by the second touch, never called setActive, and the second one
            // (falling short) started from the strip's new index, so it saw
            // no change either. The strip showed one page while `active`, the
            // tab highlight, the back button and TabFocusContext stayed on the
            // old one until the user switched away and back. React drops a
            // set to the same value, so a plain snap-back costs nothing.
            if (isFinished) {
              runOnJS(setActive)(TABS[newIndex].key);
            }
          },
        );
      })
      .onFinalize(() => {
        'worklet';
        // Runs for plain taps as well; the JS side ignores those.
        runOnJS(onNavWorkletEvent)('swipe-finalize');
      });
  }, [translateX, activeIndex, startTranslateX, swipeOwnsStrip, TABS, setActive, subPanelActive, tabBarHidden, pillPosition,
    isTransitioningShared, pageWidthShared, onNavWorkletEvent]);

  // Taps and long presses on the tab bar, with the state they landed on.
  const handleTabButtonPress = useCallback((tabKey) => {
    const before = checkNav('tab-tap');
    const outcome = handleTabPress(tabKey);
    // Only a tab that actually changed ticks: re-tapping the active tab did
    // nothing the user could feel.
    if (outcome === 'moved') {
      clearReturns();
      haptics.selection();
    }
    recordNav('tab-tap', {
      to: tabKey, outcome, from: before.active, fromStrip: before.stripIdx, stripPos: before.stripPos,
    });
  }, [checkNav, handleTabPress]);

  // Whether the app was left after the last touch on a tab button, or before that touch
  // got here. The swipe home can start on the bar, and Android stops an app's timers as
  // it goes. Once they ran again, in a background task or on the way back, that touch
  // counted as a hold with no finger on the screen, and the tab switched by itself.
  const leftSinceTabTouchRef = useRef(false);
  const isAwayRef = useRef(false);
  const handleTabButtonPressIn = useCallback(() => { leftSinceTabTouchRef.current = isAwayRef.current; }, []);

  // The snapshot is taken before switching, so it shows the state the user
  // flagged; the switch then happens as for a tap, so a hold never strands
  // the user on the wrong tab.
  const handleTabButtonLongPress = useCallback((tabKey) => {
    if (leftSinceTabTouchRef.current) {
      recordNav('hold-ignored', { tab: tabKey, reason: 'app-left' });
      return;
    }
    const sent = reportNavAnomaly(
      'user-flagged', { where: 'long-press', pressed: tabKey, ...navSnapshot() }, { force: true },
    );
    if (sent) {
      try {
        ToastAndroid.show(t('nav_report_sent'), ToastAndroid.SHORT);
      } catch {
        // No toast on this platform: the report itself is what matters.
      }
    }
    handleTabButtonPress(tabKey);
  }, [navSnapshot, t, handleTabButtonPress]);

  // Any touch on the pages. Kept in the trail only (no log line), then checked:
  // a touch while the strip sits on a page React does not think is active is
  // the reported symptom itself.
  const handlePagesTouch = useCallback(() => {
    // While the strip moves nothing is checked, so the shared values are not
    // read either: this runs on every touch on every page.
    if (swipingRef.current || Date.now() - lastMotionAtRef.current < NAV_SETTLE_MS) {
      recordNav('touch', { moving: true }, { log: false });
      return;
    }
    const snap = navSnapshot();
    recordNav('touch', { page: Math.round(snap.stripPos / 100), activeIdx: snap.activeIdx }, { log: false });
    checkNav('touch', snap);
  }, [navSnapshot, checkNav]);

  React.useEffect(() => {
    recordNav('active-changed', { active, stripIdx: activeIndex.value }, { log: false });
    scheduleNavCheckRef.current('active-changed');
  }, [active, activeIndex]);

  React.useEffect(() => {
    recordNav('swipe-enabled', { enabled: !subPanelActive && !tabBarHidden }, { log: false });
  }, [subPanelActive, tabBarHidden]);

  React.useEffect(() => {
    const subscription = AppState.addEventListener?.('change', (state) => {
      recordNav('app-state', { state, active: activeRef.current }, { log: false });
      isAwayRef.current = state !== 'active';
      if (isAwayRef.current) leftSinceTabTouchRef.current = true;
      else scheduleNavCheckRef.current('foreground');
    });
    return () => subscription?.remove?.();
  }, []);

  const animatedStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: translateX.value }],
  }));

  // A zero width is a viewport not laid out yet, not a real page size. A
  // sub-pixel difference is not a resize either: layout reports a float32
  // (411.42856 at density 2.625) against the window's double (411.42857), and
  // taking it would re-render every launch and re-snap a strip that a widget
  // deep link may already be sliding.
  const handleContentLayout = useCallback((event) => {
    const { width } = event.nativeEvent.layout;
    setPageWidth((prev) => (width > 0 && Math.abs(width - prev) >= 0.5 ? width : prev));
  }, []);

  const handleTabBarLayout = useCallback((event) => {
    const { width } = event.nativeEvent.layout;
    setTabBarWidth(width);
    tabBarWidthShared.value = width;
  }, [tabBarWidthShared]);

  const pillAnimatedStyle = useAnimatedStyle(() => {
    const tabWidth = tabBarWidthShared.value / TABS.length;
    const barPadding = 15;
    const position = pillPosition.value * tabWidth + barPadding;
    return {
      transform: [{ translateX: position }],
      width: tabWidth,
    };
  });

  // All screens stay mounted for the whole session once backgroundMounted flips
  // (one idle tick after the first interactive frame). Navigation only ever
  // moves the strip (swipe to a neighbour, tap to any tab), so every screen
  // must already be on-screen — lazy mounting ON reveal left a not-yet-mounted
  // screen blank/black when a swipe uncovered it before its mount committed.
  // The deferral below is not lazy-on-reveal: it mounts every background screen
  // proactively before any swipe is possible, so the invariant still holds.
  //
  // Each screen element is memoized so SimpleTabs re-renders (active-tab
  // highlight, tab-bar layout) don't re-render the heavy screen subtrees: a
  // stable element reference lets React skip reconciling them, which avoids a
  // frame drop / stutter as a switch animation settles.
  // Placeholder shown in a background tab slot until backgroundMounted flips.
  // It only ever occupies an off-screen strip position on the very first frame
  // (the Operations strip is the one on screen), so it is never actually seen;
  // the theme background keeps it from flashing if a strip edge peeks during a
  // fast first-frame swipe. Reused across every deferred slot — the keyed
  // Animated.View wrappers keep the instances distinct.
  const backgroundPlaceholder = useMemo(
    () => <View style={[styles.screenPlaceholder, { backgroundColor: colors.background }]} />,
    [colors.background],
  );

  const operationsScreen = useMemo(() => <OperationsScreen />, []);
  // The Accounts tab reuses the same accounts screen as a full-screen duplicate
  // (all accounts, no subpanel header). Mounted only when the tab is enabled.
  // Background screens render a placeholder until backgroundMounted flips true,
  // then swap to the real screen once and stay mounted for the session.
  const accountsScreen = useMemo(
    () => (backgroundMounted ? <AccountsScreen /> : backgroundPlaceholder),
    [backgroundMounted, backgroundPlaceholder],
  );
  const graphsScreen = useMemo(
    () => (backgroundMounted ? <GraphsScreen /> : backgroundPlaceholder),
    [backgroundMounted, backgroundPlaceholder],
  );
  const budgetScreen = useMemo(
    () => (backgroundMounted ? <BudgetScreen /> : backgroundPlaceholder),
    [backgroundMounted, backgroundPlaceholder],
  );
  const settingsScreen = useMemo(
    () => (backgroundMounted
      ? (
        <SettingsScreen
          setSubPanelActive={setSettingsPanelOpen}
          panelRequest={settingsPanelRequest}
          onRequestedPanelDismissed={handleRequestedPanelDismissed}
        />
      )
      : backgroundPlaceholder),
    [backgroundMounted, backgroundPlaceholder, settingsPanelRequest],
  );

  // Screens in strip order — matches TABS. Keyed by identity so instances are
  // preserved (not remounted) when the optional Accounts tab shifts positions.
  const orderedScreens = useMemo(() => {
    const list = [{ key: 'Operations', el: operationsScreen }];
    list.push({ key: 'Graphs', el: graphsScreen });
    if (showBudgetTab) list.push({ key: 'Budget', el: budgetScreen });
    if (showAccountsTab) list.push({ key: 'Accounts', el: accountsScreen });
    list.push({ key: 'Settings', el: settingsScreen });
    return list;
  }, [showAccountsTab, showBudgetTab, operationsScreen, accountsScreen, graphsScreen, budgetScreen, settingsScreen]);

  const renderScreens = useCallback(() => {
    const positionStyles = [
      screenAdjustedStyle0, screenAdjustedStyle1, screenAdjustedStyle2,
      screenAdjustedStyle3, screenAdjustedStyle4,
    ];
    return (
      <>
        {orderedScreens.map((item, i) => (
          <Animated.View key={item.key} style={[styles.screen, { width: pageWidth }, positionStyles[i]]}>
            <TabSlotProvider value={item.key}>
              {item.el}
              <TabPageFade />
            </TabSlotProvider>
          </Animated.View>
        ))}
      </>
    );
  }, [orderedScreens, pageWidth,
    screenAdjustedStyle0, screenAdjustedStyle1, screenAdjustedStyle2,
    screenAdjustedStyle3, screenAdjustedStyle4]);

  const displayedTab = active;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <Header />
      <View
        style={styles.content}
        onLayout={handleContentLayout}
        onTouchEnd={handlePagesTouch}
        testID="tab-pages-viewport"
      >
        <TabFabProvider>
          {/* The gesture sits on a still view around the strip, not on the strip,
              so that it also covers the add button: a swipe that starts on the
              button turns the page like one that starts beside it. */}
          <GestureDetector gesture={panGesture}>
            <View style={styles.pages} collapsable={false}>
              <Animated.View style={[styles.screensContainer, { width: pageWidth * TABS.length }, animatedStyle]}>
                {/* Expose the swipe Pan gesture so nested horizontal scrollables
                    (e.g. label-suggestion chips) can take priority over screen
                    swipes via blocksExternalGesture. */}
                <SwipeNavigationGestureProvider value={panGesture}>
                  <TabBarControlProvider value={tabBarControl}>
                    <TabBarStateProvider value={tabBarState}>
                      {renderScreens()}
                    </TabBarStateProvider>
                  </TabBarControlProvider>
                </SwipeNavigationGestureProvider>
              </Animated.View>
              {/* One add button for every tab that has one. Beside the strip, not
                  in it, so it stays put while the pages slide. */}
              <TabFabHost
                tabKeys={tabKeys}
                translateX={translateX}
                pageWidth={pageWidthShared}
                activeIndex={activeIndex}
                jumpLegs={jumpLegs}
              />
            </View>
          </GestureDetector>
        </TabFabProvider>
      </View>
      {/* Both go while a full-screen form has the bar hidden: the form's footer
          sits where the bar was, and the fade would dim it. */}
      {!tabBarHidden && (
        <>
          {/* Floating bar overlays content so screen shows through behind it.
              The wrapper is exactly as tall as the bar plus its bottom margin and
              safe-area inset, and it uses the default pointerEvents so the empty
              space beside and below the pill absorbs accidental taps — without
              reaching any higher than the bar itself. */}
          <SafeAreaView
            edges={['bottom']}
            style={styles.floatingBarWrapper}
            onLayout={handleTabBarWrapperLayout}
            testID="tab-bar-wrapper"
          >
            <View style={[
              styles.floatingBar,
              // Widen the bar for the extra tabs so labels don't get cramped. With the
              // Planned tab removed the max tab count dropped from 6 to 5, so the
              // thresholds shift down by one to keep each layout proportioned as before.
              TABS.length >= 4 && styles.floatingBarWide,
              TABS.length >= 5 && styles.floatingBarExtraWide,
              {
                backgroundColor: withAlpha(colors.surface, 0.87),
                borderColor: withAlpha(colors.border, 0.5),
              },
            ]}>
              <Animated.View
                style={[
                  styles.activePill,
                  { backgroundColor: colors.primary + '1A' },
                  pillAnimatedStyle,
                ]}
              />
              <View style={styles.tabsRow} onLayout={handleTabBarLayout} accessibilityRole="tablist">
                {TABS.map(tab => (
                  <TabButton
                    key={tab.key}
                    tab={tab}
                    isActive={displayedTab === tab.key}
                    colors={colors}
                    onPressIn={handleTabButtonPressIn}
                    onPress={handleTabButtonPress}
                    onLongPress={handleTabButtonLongPress}
                    isUpdating={tab.key === 'Settings' && isDownloading}
                    updatePhase={downloadPhase}
                    updateProgress={downloadProgress}
                  />
                ))}
              </View>
            </View>
          </SafeAreaView>
        </>
      )}
      {/* Not over a Settings sub-panel: the update panel has its own install buttons. */}
      <UpdateReadyButton bottom={tabBarHeight} hidden={subPanelActive || tabBarHidden} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  activePill: {
    borderRadius: 20,
    height: '78%',
    left: 0,
    position: 'absolute',
    top: '11%',
  },
  container: { flex: 1 },
  content: {
    flex: 1,
    overflow: 'hidden',
  },
  floatingBar: {
    alignSelf: 'center',
    borderRadius: BORDER_RADIUS.xl,
    borderWidth: 1,
    marginBottom: 12,
    overflow: 'hidden',
    paddingHorizontal: 15,
    position: 'relative',
    width: '70%',
    ...Platform.select({
      android: {
        elevation: 8,
      },
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
      },
    }),
  },
  floatingBarExtraWide: {
    width: '94%',
  },
  floatingBarWide: {
    width: '84%',
  },
  floatingBarWrapper: {
    bottom: 0,
    // Carries the same elevation the pages' fade uses, so the empty space
    // beside the pill keeps absorbing taps even above an elevated subpanel
    // (e.g. the Settings sub-screens). No backgroundColor, so this only affects
    // z-ordering on Android and casts no shadow.
    elevation: 8,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  pages: {
    flex: 1,
  },
  // Both widths are set inline from the measured pageWidth.
  screen: {
    height: '100%',
  },
  screenPlaceholder: {
    flex: 1,
  },
  screensContainer: {
    flex: 1,
    flexDirection: 'row',
  },
  tab: {
    flex: 1,
    minHeight: 60,
  },
  tabContent: {
    alignItems: 'center',
    flex: 1,
    gap: 3,
    justifyContent: 'center',
    paddingVertical: 8,
  },
  tabLabel: {
    fontSize: FONT_SIZE.caption,
    letterSpacing: 0.2,
  },
  tabsRow: {
    flexDirection: 'row',
  },
});
