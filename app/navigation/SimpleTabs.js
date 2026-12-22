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
} from 'react-native-reanimated';
import { Svg, Circle, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { SPRING_SETTLE, clampWithRubberband } from '../utils/motion';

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
import { useUpdateDownload } from '../contexts/UpdateDownloadContext';
import { SwipeNavigationGestureProvider } from '../contexts/SwipeNavigationContext';
import { TabBarControlProvider, TabSlotProvider } from '../contexts/TabBarContext';
import Header from '../components/Header';
import UpdateReadyButton from '../components/UpdateReadyButton';
import SettingsScreen from '../screens/SettingsScreen';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { recordNav, reportNavAnomaly } from '../services/navDiagnostics';
import * as haptics from '../services/haptics';
import { BORDER_RADIUS } from '../styles/designTokens';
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
const TabButton = memo(({ tab, isActive = false, colors, onPress = () => {}, onLongPress = () => {}, isUpdating = false, updatePhase = null, updateProgress = null }) => {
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

  const iconColor = isActive ? colors.primary : colors.mutedText;

  const labelStyle = useMemo(() => [
    styles.tabLabel,
    {
      color: isActive ? colors.primary : colors.mutedText,
      fontWeight: isActive ? '700' : '500',
    },
  ], [isActive, colors.primary, colors.mutedText]);

  // A plain Pressable, not a ripple. The ripple filled the tab's whole
  // rectangle and kept fading out while the rounded pill slid in, so every
  // switch flashed two selections at once. The pill is the press feedback.
  return (
    <Pressable
      style={styles.tab}
      onPress={handlePress}
      onLongPress={handleLongPress}
      // Long enough that a slow tap still switches tabs: the hold is a
      // deliberate "report this" (see handleTabButtonLongPress).
      delayLongPress={1500}
      testID={`tab-${tab.key}`}
      accessibilityRole="button"
      accessibilityState={{ selected: isActive }}
      accessibilityLabel={tab.label}
    >
      <View style={styles.tabContent}>
        {isUpdating ? (
          <UpdateProgressIcon phase={updatePhase} progress={updateProgress} color={iconColor} />
        ) : (
          <MaterialCommunityIcons
            name={TAB_ICONS[tab.key] || 'circle-outline'}
            size={22}
            color={iconColor}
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
    primary: PropTypes.string,
  }).isRequired,
  onPress: PropTypes.func,
  onLongPress: PropTypes.func,
  isUpdating: PropTypes.bool,
  updatePhase: PropTypes.string,
  updateProgress: PropTypes.number,
};

// Fade geometry. The fade tints toward the theme background (not black), so
// it dissolves the scrolling content into the surface behind the floating bar
// the same way in both themes — a black fade looked like a dark smudge on the
// light theme.
//
// The fade is anchored to the bar's top edge, not to the bottom of the screen:
// it ramps over FADE_ABOVE_BAR dp ending at the bar's top, then closes to fully
// opaque FADE_SOLID_BELOW_BAR_TOP dp lower and stays so down to the screen's
// edge, so nothing reads through beside or below the pill.
//
// The ramp is ONE SVG linear gradient. It used to be a stack of solid Views,
// one per step; Android lays each out on whole pixels, so at some densities two
// steps left a one-pixel row between them uncovered and the content showed
// through it at full brightness: a thin light line across the list just above
// the bar. The steps were also visible as stripes on bright text.
//
// Below the ramp, the opaque part is a plain View pinned to the overlay's
// bottom, not more SVG. react-native-svg on Android caches each shape's path
// and recomputes it only when the shape's own props change, not when the Svg
// view is resized. A gradient sized from the bar height therefore kept the
// size of its first frame, drawn with the fallback bar height before the
// bar reports its real one: it stopped a gesture-inset short of the screen's
// edge and the list showed through below the bar. A numeric height that
// changed with the bar cleared that cache, but its float height in pixels
// still came out a pixel or two short of the overlay's pixel-snapped bottom.
// So the SVG here never changes size with the bar (constant height, a viewBox
// stretched to the width), and the View, which Android lays out to the
// overlay's own edges, carries the fade to the bottom pixel.
const FADE_ABOVE_BAR = 64;
const FADE_SOLID_BELOW_BAR_TOP = 24;
const FADE_BAR_TOP_OPACITY = 0.92;
// Stops sampled along the smoothstep ramp; SVG interpolates linearly between
// them, which is smooth enough at this size.
const FADE_RAMP_STOPS = 8;
// Where the fade is fully opaque, from its top, and where the solid View
// starts. The SVG runs FADE_OVERLAP dp past it, opaque, so the two overlap
// and no pixel row between them can be left uncovered by rounding.
const FADE_SOLID_FROM = FADE_ABOVE_BAR + FADE_SOLID_BELOW_BAR_TOP;
const FADE_OVERLAP = 8;
const FADE_SVG_HEIGHT = FADE_SOLID_FROM + FADE_OVERLAP;
// Used for the first frame, before the bar wrapper reports its height: the bar
// (~62 dp) plus its 12 dp margin, without a gesture inset.
const FALLBACK_BAR_HEIGHT = 74;

const smoothstep = (t) => t * t * (3 - 2 * t);

// Gradient stops of the SVG part (offset 0..1 down its fixed height, opacity of
// the theme background): the smoothstep ramp to the bar's top, then up to fully
// opaque at FADE_SOLID_FROM, and opaque to the end of the overlap.
const FADE_STOPS = [
  ...Array.from({ length: FADE_RAMP_STOPS + 1 }, (_, i) => {
    const t = i / FADE_RAMP_STOPS;
    return { offset: (t * FADE_ABOVE_BAR) / FADE_SVG_HEIGHT, opacity: smoothstep(t) * FADE_BAR_TOP_OPACITY };
  }),
  { offset: FADE_SOLID_FROM / FADE_SVG_HEIGHT, opacity: 1 },
  { offset: 1, opacity: 1 },
];

// The fade's total height for the measured height of the bar wrapper
// (bar + margin + safe-area inset): the ramp above the bar plus the bar itself.
const buildFade = (barHeight) => ({
  height: FADE_ABOVE_BAR + (barHeight > 0 ? barHeight : FALLBACK_BAR_HEIGHT),
});

const FADE_GRADIENT_ID = 'tabBarFade';

// Fade behind and above the tab bar. Purely visual: it must not swallow touches,
// because it extends well above the bar and would make elements anchored just
// above the bar (undo bar, FABs) untappable. Touch blocking around the pill
// lives on floatingBarWrapper instead. `fade` is memoized by the parent on the
// bar height so the memo() stays stable across unrelated re-renders.
const TabGradient = memo(({ color, fade }) => (
  <View style={[styles.tabGradientOverlay, { height: fade.height }]} pointerEvents="none" testID="tab-gradient">
    <View style={[styles.tabGradientSolid, { backgroundColor: color }]} testID="tab-gradient-solid" />
    {/* viewBox in fixed units, stretched to the view: the shape's cached path
        never depends on the view's size, so a width change redraws it right. */}
    <Svg
      width="100%"
      height={FADE_SVG_HEIGHT}
      viewBox={`0 0 1 ${FADE_SVG_HEIGHT}`}
      preserveAspectRatio="none"
    >
      <Defs>
        <LinearGradient id={FADE_GRADIENT_ID} x1="0" y1="0" x2="0" y2="1">
          {FADE_STOPS.map((stop, i) => (
            <Stop key={i} offset={stop.offset} stopColor={color} stopOpacity={stop.opacity} />
          ))}
        </LinearGradient>
      </Defs>
      <Rect x="0" y="0" width="1" height={FADE_SVG_HEIGHT} fill={`url(#${FADE_GRADIENT_ID})`} />
    </Svg>
  </View>
));

TabGradient.displayName = 'TabGradient';

TabGradient.propTypes = {
  color: PropTypes.string.isRequired,
  fade: PropTypes.shape({
    height: PropTypes.number.isRequired,
  }).isRequired,
};

export default function SimpleTabs() {
  const { colors } = useThemeColors();
  const { t } = useLocalization();
  const { showAccountsTab, showBudgetTab } = useDisplaySettings();
  const { isDownloading, downloadProgress, downloadPhase } = useUpdateDownload();
  const [active, setActive] = React.useState('Operations');
  const [subPanelActive, setSubPanelActive] = React.useState(false);
  // Open hide requests per tab, from full-screen forms (see TabBarContext).
  // Counted, so two forms on one tab cannot release each other's request.
  const [tabBarHideRequests, setTabBarHideRequests] = React.useState({});
  const requestTabBarHide = useCallback((tabKey) => {
    setTabBarHideRequests((prev) => ({ ...prev, [tabKey]: (prev[tabKey] || 0) + 1 }));
    let released = false;
    return () => {
      if (released) return;
      released = true;
      setTabBarHideRequests((prev) => {
        const next = { ...prev };
        if ((prev[tabKey] || 0) > 1) next[tabKey] = prev[tabKey] - 1;
        else delete next[tabKey];
        return next;
      });
    };
  }, []);
  const tabBarControl = useMemo(() => ({ requestHide: requestTabBarHide }), [requestTabBarHide]);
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

  // Guard ref — updated synchronously so handleTabPress never reads stale state.
  const isTransitioningRef = useRef(false);
  // Which non-adjacent transition currently owns the strip. A spring completion
  // callback only undoes its own reposition/hide/guard trio: once something has
  // cut in (snapToTab, or a later transition), the older callback landing a frame
  // afterwards would restore opacities and zero the offset the *new* owner still
  // needs, and clear a guard that is no longer its own to clear.
  const transitionSeqRef = useRef(0);
  const transitionSeq = useSharedValue(0);
  // Shared value mirror — readable on the worklet thread inside panGesture
  // callbacks without making any React state a useMemo dep (which would
  // reinstall the native gesture recognizer mid-animation and cause jitter).
  const isTransitioningShared = useSharedValue(false);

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

  // ---- shared animation values ----
  const translateX = useSharedValue(0);
  const activeIndex = useSharedValue(0);
  const startTranslateX = useSharedValue(0);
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
  // there is no visible jump. All screens stay pre-mounted; no overlay needed.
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

  // Called on JS thread when a non-adjacent transition finishes.
  const clearTransitioningRef = useCallback(() => {
    isTransitioningRef.current = false;
  }, []);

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
      transitioning: isTransitioningRef.current,
      transitioningShared: isTransitioningShared.value,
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
    if (snap.transitioning || snap.transitioningShared || snap.swiping) return snap;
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
      if (a !== b) haptics.selection();
      break;
    case 'swipe-ignored':
      diag.recordNav('swipe-end-ignored', { reason: 'transitioning' });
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

  // Returns why it did nothing, or 'moved' — a deep link needs to know the
  // difference between "already there" (fine) and "dropped" (the destination
  // never came forward), which a silent early return cannot tell it.
  const handleTabPress = useCallback((tabKey) => {
    if (isTransitioningRef.current) return 'busy';
    const newIndex = TABS.findIndex(tab => tab.key === tabKey);
    const oldIndex = TABS.findIndex(tab => tab.key === active);
    if (newIndex === -1) return 'unknown';
    if (newIndex === oldIndex) return 'already-active';

    const distance = Math.abs(newIndex - oldIndex);
    markMotion();

    // ---- Start the animation FIRST, before the setActive React update ----
    // Writing shared values schedules the slide/pill animation directly on the
    // UI thread and does not depend on a React render, so it starts on the very
    // next frame instead of waiting for React to commit the tab-highlight change.
    activeIndex.value = newIndex;
    pillPosition.value = withSpring(newIndex, TAB_SPRING);

    if (distance === 1) {
      translateX.value = withSpring(-newIndex * pageWidth, TAB_SPRING);
    } else {
      // ---- Non-adjacent tab ----
      // Reposition the target screen to sit immediately adjacent to the source
      // on the worklet thread (zero React overhead). The strip then animates
      // exactly 1 screen width — identical feel to adjacent. On completion the
      // strip snaps to the real resting position and the per-screen offset is
      // zeroed simultaneously, both on the worklet thread — no visual jump.
      const direction = newIndex > oldIndex ? 1 : -1;
      // How far to shift the target so it appears one screen width past the source.
      const adjacentOffset = (oldIndex + direction - newIndex) * pageWidth;
      const adjSharedValues = [screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4];
      const opacityValues = [screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4];
      const targetAdjust = adjSharedValues[newIndex];

      isTransitioningShared.value = true;
      isTransitioningRef.current = true;
      transitionSeqRef.current += 1;
      const seq = transitionSeqRef.current;
      transitionSeq.value = seq;

      // Hide intermediate screens so they don't bleed through when the repositioned
      // target overlaps their strip position (all worklet-thread, no React render).
      for (let i = 0; i < TABS.length; i++) {
        if (i !== oldIndex && i !== newIndex) opacityValues[i].value = 0;
      }

      targetAdjust.value = adjacentOffset; // instant reposition on worklet thread
      translateX.value = withSpring(-(oldIndex + direction) * pageWidth, TAB_SPRING, (finished) => {
        'worklet';
        runOnJS(onNavWorkletEvent)('jump-done', newIndex, finished, transitionSeq.value !== seq);
        // Superseded: something else owns the strip now and has already put the
        // offsets, opacities and guard where they belong.
        if (transitionSeq.value !== seq) return;
        // Snap strip, zero offset, restore opacities — all on worklet thread, no flash.
        // The reposition/hide/guard trio is undone whether or not the spring
        // reached its target. An interrupted spring (the tab set toggling under
        // it writes translateX directly) used to return here early and leave
        // `isTransitioningRef` true for the rest of the session — after which
        // handleTabPress dropped every later switch on its first line, including
        // the one a tapped "transactions to review" notification asks for, and
        // the intermediate screens stayed at opacity 0. Only the strip position
        // is skipped on an interruption: whoever cut in owns it now.
        if (finished) translateX.value = -newIndex * pageWidthShared.value;
        targetAdjust.value = 0;
        opacityValues[0].value = 1;
        opacityValues[1].value = 1;
        opacityValues[2].value = 1;
        opacityValues[3].value = 1;
        opacityValues[4].value = 1;
        isTransitioningShared.value = false;
        runOnJS(clearTransitioningRef)();
      });
    }

    // ---- React state AFTER the animation is scheduled ----
    // Only the tab highlight changes; all screens are already mounted, so the
    // destination content is on-screen and slides in together with the strip.
    setActive(tabKey);
    return 'moved';
  }, [TABS, active, activeIndex, translateX, pillPosition, isTransitioningShared, transitionSeq,
    screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4,
    screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4,
    clearTransitioningRef, pageWidth, pageWidthShared, markMotion, onNavWorkletEvent]);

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

  // Land on a tab with no animation and no guard, undoing anything a
  // half-finished transition left behind (a repositioned target screen, hidden
  // intermediates, the in-flight flags). The transition guard exists to keep two
  // *user* switches from fighting; a deep link is not a second opinion, so when
  // the guard turns one away this puts the destination on screen regardless.
  const snapToTab = useCallback((tabKey) => {
    const idx = TABS.findIndex(tab => tab.key === tabKey);
    if (idx === -1) return false;
    markMotion();
    recordNav('snap', { to: tabKey, toIdx: idx, from: activeRef.current, fromStrip: activeIndex.value });
    transitionSeqRef.current += 1;
    transitionSeq.value = transitionSeqRef.current;
    isTransitioningShared.value = false;
    isTransitioningRef.current = false;
    activeIndex.value = idx;
    pillPosition.value = idx;
    translateX.value = -idx * pageWidth;
    [screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4]
      .forEach((value) => { value.value = 0; });
    [screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4]
      .forEach((value) => { value.value = 1; });
    setActive(tabKey);
    return true;
  }, [TABS, activeIndex, translateX, pillPosition, isTransitioningShared, transitionSeq,
    screenAdjust0, screenAdjust1, screenAdjust2, screenAdjust3, screenAdjust4,
    screenOpacity0, screenOpacity1, screenOpacity2, screenOpacity3, screenOpacity4,
    pageWidth, markMotion]);

  // Both notification deep links land on the Operations tab, and neither may be
  // turned away by the transition guard: that guard exists to keep two *user*
  // switches from fighting, and a deep link is not a second opinion. A switch it
  // drops is retried as a snap, and the outcome is logged — a deep link that
  // quietly went nowhere is exactly what "I pressed Select and no panel came up"
  // looks like, and the old log could not tell that apart from a panel that
  // arrived and was not seen.
  const openTabFromOutside = useCallback((tabKey, label) => {
    const outcome = handleTabPress(tabKey);
    // 'already-active' is read off `active`, which can lag the strip: the pan
    // gesture moves `activeIndex` the moment the finger lifts but only calls
    // setActive from the spring's completion, over a runOnJS hop. Mid-swipe the
    // two disagree, and trusting the stale one would open the deck on a tab the
    // user is not looking at — so the strip's own index gets the last word.
    const strayed = outcome === 'already-active'
      && activeIndex.value !== TABS.findIndex((tab) => tab.key === tabKey);
    const snapped = outcome === 'busy' || outcome === 'unknown' || strayed
      ? snapToTab(tabKey)
      : false;
    console.log(`[deck] ${label}: switching to ${tabKey}`, {
      from: activeRef.current, outcome, strayed, snapped,
    });
  }, [handleTabPress, snapToTab, activeIndex, TABS]);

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

  // Android hardware back button navigates to Operations from any other tab
  React.useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      // A form that hid the bar closes on back itself (its own listener, or the
      // Settings sub-panel's); leaving the tab under it is not what back means.
      // Returning false hands the press on, whichever listener came first.
      if (tabBarHiddenRef.current) return false;
      if (active !== 'Operations' && !isTransitioningRef.current) {
        const outcome = handleTabPress('Operations');
        recordNav('back-button', { from: active, fromStrip: activeIndex.value, outcome });
        return true;
      }
      return false;
    });
    return () => subscription.remove();
  }, [active, handleTabPress, activeIndex]);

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
        if (isTransitioningShared.value) return;
        startTranslateX.value = translateX.value;
      })
      .onUpdate((event) => {
        'worklet';
        if (isTransitioningShared.value) return;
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
        if (isTransitioningShared.value) {
          runOnJS(onNavWorkletEvent)('swipe-ignored');
          return;
        }
        const { translationX: gestureTranslationX, velocityX } = event;
        const SWIPE_THRESHOLD = 50;
        const VELOCITY_THRESHOLD = 500;

        const currentIndex = activeIndex.value;
        let newIndex = currentIndex;

        if (gestureTranslationX < -SWIPE_THRESHOLD || velocityX < -VELOCITY_THRESHOLD) {
          newIndex = Math.min(currentIndex + 1, TABS.length - 1);
        } else if (gestureTranslationX > SWIPE_THRESHOLD || velocityX > VELOCITY_THRESHOLD) {
          newIndex = Math.max(currentIndex - 1, 0);
        }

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
  }, [translateX, activeIndex, startTranslateX, TABS, setActive, subPanelActive, tabBarHidden, pillPosition,
    isTransitioningShared, pageWidthShared, onNavWorkletEvent]);

  // Taps and long presses on the tab bar, with the state they landed on.
  const handleTabButtonPress = useCallback((tabKey) => {
    const before = checkNav('tab-tap');
    const outcome = handleTabPress(tabKey);
    // Only a tab that actually changed ticks: re-tapping the active tab, or a
    // tap the transition guard turned away, did nothing the user could feel.
    if (outcome === 'moved') haptics.selection();
    recordNav('tab-tap', {
      to: tabKey, outcome, from: before.active, fromStrip: before.stripIdx, stripPos: before.stripPos,
    });
  }, [checkNav, handleTabPress]);

  // The snapshot is taken before switching, so it shows the state the user
  // flagged; the switch then happens as for a tap, so a hold never strands
  // the user on the wrong tab.
  const handleTabButtonLongPress = useCallback((tabKey) => {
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
      if (state === 'active') scheduleNavCheckRef.current('foreground');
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
      ? <SettingsScreen setSubPanelActive={setSubPanelActive} />
      : backgroundPlaceholder),
    [backgroundMounted, backgroundPlaceholder, setSubPanelActive],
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
            </TabSlotProvider>
          </Animated.View>
        ))}
      </>
    );
  }, [orderedScreens, pageWidth,
    screenAdjustedStyle0, screenAdjustedStyle1, screenAdjustedStyle2,
    screenAdjustedStyle3, screenAdjustedStyle4]);

  const displayedTab = active;

  // Recomputed only when the bar's height changes, not on every tab switch.
  const fade = useMemo(() => buildFade(tabBarHeight), [tabBarHeight]);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]} edges={['top', 'left', 'right']}>
      <Header />
      <View
        style={styles.content}
        onLayout={handleContentLayout}
        onTouchEnd={handlePagesTouch}
        testID="tab-pages-viewport"
      >
        <GestureDetector gesture={panGesture}>
          <Animated.View style={[styles.screensContainer, { width: pageWidth * TABS.length }, animatedStyle]}>
            {/* Expose the swipe Pan gesture so nested horizontal scrollables
                (e.g. label-suggestion chips) can take priority over screen
                swipes via blocksExternalGesture. */}
            <SwipeNavigationGestureProvider value={panGesture}>
              <TabBarControlProvider value={tabBarControl}>
                {renderScreens()}
              </TabBarControlProvider>
            </SwipeNavigationGestureProvider>
          </Animated.View>
        </GestureDetector>
      </View>
      {/* Both go while a full-screen form has the bar hidden: the form's footer
          sits where the bar was, and the fade would dim it. */}
      {!tabBarHidden && (
        <>
          {/* Visual gradient only — rendered before floatingBarWrapper so the tab
              buttons stay on top */}
          <TabGradient color={colors.background} fade={fade} />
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
              <View style={styles.tabsRow} onLayout={handleTabBarLayout}>
                {TABS.map(tab => (
                  <TabButton
                    key={tab.key}
                    tab={tab}
                    isActive={displayedTab === tab.key}
                    colors={colors}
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
    // Carries the same elevation the gradient overlay uses, so the empty space
    // beside the pill keeps absorbing taps even above an elevated subpanel
    // (e.g. the Settings sub-screens). No backgroundColor, so this only affects
    // z-ordering on Android and casts no shadow.
    elevation: 8,
    left: 0,
    position: 'absolute',
    right: 0,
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
  tabGradientOverlay: {
    bottom: 0,
    // Match the elevation of the floating bar and the Settings subpanel overlay
    // so the gradient fade renders above an elevated subpanel (e.g. the Settings
    // sub-screens) the same way it does over the operations list. With equal
    // elevation, draw order falls back to document order: screen content <
    // gradient < floating bar. The overlay has no backgroundColor, so this does
    // not cast a shadow on Android — it only affects z-ordering.
    elevation: 8,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  // The opaque part of the fade, from where the SVG ramp is already opaque
  // down to the overlay's (and the screen's) bottom edge. See FADE_SOLID_FROM.
  tabGradientSolid: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: FADE_SOLID_FROM,
  },
  tabLabel: {
    fontSize: 11,
    letterSpacing: 0.2,
  },
  tabsRow: {
    flexDirection: 'row',
  },
});
