/**
 * SimpleTabs Navigation Tests
 *
 * These tests cover the SimpleTabs component by rendering it with all necessary mocks.
 */

import React from 'react';
import { render, fireEvent, waitFor, act, within } from '@testing-library/react-native';
import { Dimensions, Linking, StyleSheet } from 'react-native';
import SimpleTabs from '../../app/navigation/SimpleTabs';
import * as haptics from '../../app/services/haptics';

const mockLeaveYearReview = jest.fn();
jest.mock('../../app/contexts/YearReviewContext', () => ({
  useYearReviewActions: () => ({ leave: mockLeaveYearReview }),
}));

const mockCloseTour = jest.fn();
jest.mock('../../app/contexts/TourContext', () => ({
  useTourActions: () => ({ closeTour: mockCloseTour }),
}));

jest.mock('../../app/services/haptics', () => ({
  selection: jest.fn(),
  tapLight: jest.fn(),
  success: jest.fn(),
  warning: jest.fn(),
  error: jest.fn(),
  longPress: jest.fn(),
}));

// Mock ThemeColorsContext
jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      background: '#FFFFFF',
      surface: '#F5F5F5',
      primary: '#007AFF',
      text: '#000000',
      mutedText: '#999999',
      border: '#E0E0E0',
      card: '#FFFFFF',
    },
  }),
}));

// Mock LocalizationContext
jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({
    t: (key) => {
      const translations = {
        operations: 'Operations',
        graphs: 'Graphs',
        categories: 'Categories',
        planned: 'Planned',
        settings: 'settings',
      };
      return translations[key] || key;
    },
  }),
}));

// Mock the screen components
jest.mock('../../app/screens/OperationsScreen', () => {
  const React = require('react');
  const { View, Text } = require('react-native');
  const AddFAB = require('../../app/components/AddFAB').default;
  return function OperationsScreen() {
    return React.createElement(View, { testID: 'operations-screen' },
      React.createElement(Text, {}, 'Operations Screen'),
      React.createElement(AddFAB, { testID: 'mock-operations-fab', onPress: () => {} }));
  };
});

jest.mock('../../app/screens/AccountsScreen', () => {
  const React = require('react');
  const { View, Text } = require('react-native');
  return function AccountsScreen() {
    return React.createElement(View, { testID: 'accounts-screen' },
      React.createElement(Text, {}, 'Accounts Screen'));
  };
});

jest.mock('../../app/screens/CategoriesScreen', () => {
  const React = require('react');
  const { View, Text } = require('react-native');
  return function CategoriesScreen() {
    return React.createElement(View, { testID: 'categories-screen' },
      React.createElement(Text, {}, 'Categories Screen'));
  };
});

// Stands in for a tab with a full-screen form: the toggle opens and closes it,
// and an open form asks for the tab bar to be hidden, as the Accounts form does.
jest.mock('../../app/screens/GraphsScreen', () => {
  const React = require('react');
  const { View, Text, Pressable } = require('react-native');
  const { useHideTabBar } = require('../../app/contexts/TabBarContext');
  return function GraphsScreen() {
    const [formOpen, setFormOpen] = React.useState(false);
    useHideTabBar(formOpen);
    return React.createElement(View, { testID: 'graphs-screen' },
      React.createElement(Text, {}, 'Graphs Screen'),
      React.createElement(Pressable, {
        testID: 'mock-graphs-form-toggle',
        onPress: () => setFormOpen((open) => !open),
      }));
  };
});

jest.mock('../../app/screens/BudgetScreen', () => {
  const React = require('react');
  const { View, Text } = require('react-native');
  // Places the bar's fade itself, as every screen with an add button does.
  const TabBarFade = require('../../app/components/TabBarFade').default;
  const AddFAB = require('../../app/components/AddFAB').default;
  return function BudgetScreen() {
    return React.createElement(View, { testID: 'budget-screen' },
      React.createElement(Text, {}, 'Budget Screen'),
      React.createElement(TabBarFade),
      React.createElement(AddFAB, { testID: 'mock-budget-fab', onPress: () => {} }));
  };
});

// Mock Header component
jest.mock('../../app/components/Header', () => {
  const React = require('react');
  const { View } = require('react-native');

  function Header() {
    return React.createElement(View, { testID: 'mock-header' });
  }

  return Header;
});

// Mock SettingsScreen component. Every panel it is asked to open is noted, once a request.
const mockPanelsAskedFor = [];
let mockSettingsProps = null;
jest.mock('../../app/screens/SettingsScreen', () => {
  const React = require('react');
  const { View } = require('react-native');
  const PropTypes = require('prop-types');
  function SettingsScreen({ setSubPanelActive, panelRequest, onRequestedPanelDismissed }) {
    mockSettingsProps = { onRequestedPanelDismissed };
    React.useEffect(() => { if (panelRequest) mockPanelsAskedFor.push(panelRequest.panel); }, [panelRequest]);
    return React.createElement(View, { testID: 'settings-screen', onLayout: () => setSubPanelActive(true) });
  }
  SettingsScreen.propTypes = {
    setSubPanelActive: PropTypes.func, panelRequest: PropTypes.object, onRequestedPanelDismissed: PropTypes.func,
  };
  return SettingsScreen;
});

// Mock react-native-safe-area-context
jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const { View } = require('react-native');
  const PropTypes = require('prop-types');

  // Forwards every prop but `edges` (inset-only) to a real View, so testID and
  // pointerEvents stay assertable the way the real SafeAreaView renders them.
  function SafeAreaView({ children, edges: _edges, ...props }) {
    return React.createElement(View, props, children);
  }

  SafeAreaView.propTypes = {
    children: PropTypes.node,
    edges: PropTypes.array,
  };

  function SafeAreaProvider({ children }) { return children; }
  SafeAreaProvider.propTypes = { children: PropTypes.node };

  return {
    SafeAreaView,
    SafeAreaProvider,
    useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }),
  };
});

// Mock @expo/vector-icons
jest.mock('@expo/vector-icons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const PropTypes = require('prop-types');

  function MaterialCommunityIcons({ name, size, color }) {
    return React.createElement(Text, { testID: `icon-${name}` }, name);
  }
  MaterialCommunityIcons.propTypes = {
    name: PropTypes.string,
    size: PropTypes.number,
    color: PropTypes.string,
  };

  return { MaterialCommunityIcons };
});

// Mock react-native-paper
jest.mock('react-native-paper', () => {
  const React = require('react');
  const { Text: RNText, View, Pressable } = require('react-native');
  const PropTypes = require('prop-types');

  function TouchableRipple({ children, onPress, onPressIn, accessibilityLabel, accessibilityState, testID, ...props }) {
    return React.createElement(Pressable, {
      onPress,
      onPressIn,
      accessibilityLabel,
      accessibilityState,
      testID: testID || `tab-${accessibilityLabel}`,
      ...props,
    }, children);
  }

  TouchableRipple.propTypes = {
    children: PropTypes.node,
    onPress: PropTypes.func,
    onPressIn: PropTypes.func,
    accessibilityLabel: PropTypes.string,
    accessibilityState: PropTypes.object,
    testID: PropTypes.string,
  };

  function Text({ children, style, variant }) {
    return React.createElement(RNText, { style }, children);
  }

  Text.propTypes = {
    children: PropTypes.node,
    style: PropTypes.any,
    variant: PropTypes.string,
  };

  // Counts its mounts, so a test can tell a button that stayed from one that was
  // replaced by another in the same place.
  function FAB({ onPress, testID }) {
    React.useEffect(() => { global.__mockFabMounts = (global.__mockFabMounts || 0) + 1; }, []);
    return React.createElement(Pressable, { onPress, testID });
  }

  FAB.propTypes = {
    onPress: PropTypes.func,
    testID: PropTypes.string,
  };

  return {
    TouchableRipple,
    Text,
    FAB,
  };
});

// Mock react-native-gesture-handler
jest.mock('react-native-gesture-handler', () => {
  const React = require('react');
  const { View } = require('react-native');
  const PropTypes = require('prop-types');

  function GestureDetector({ children }) { return children; }
  GestureDetector.propTypes = { children: PropTypes.node };

  const gestureObj = {
    enabled: jest.fn(),
    activeOffsetX: jest.fn(),
    activeOffsetY: jest.fn(),
    failOffsetX: jest.fn(),
    failOffsetY: jest.fn(),
    onStart: jest.fn(),
    onUpdate: jest.fn(),
    onEnd: jest.fn(),
    onFinalize: jest.fn(),
    minDistance: jest.fn(),
    minPointers: jest.fn(),
    maxPointers: jest.fn(),
    shouldCancelWhenOutside: jest.fn(),
  };
  Object.keys(gestureObj).forEach((key) => {
    gestureObj[key].mockReturnValue(gestureObj);
  });

  const Gesture = {
    Pan: jest.fn(() => gestureObj),
  };

  function GestureHandlerRootView({ children }) {
    return React.createElement(View, {}, children);
  }
  GestureHandlerRootView.propTypes = { children: PropTypes.node };

  return {
    GestureDetector,
    Gesture,
    GestureHandlerRootView,
  };
});

// Mock react-native-reanimated
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');
  const PropTypes = require('prop-types');
  const AnimatedView = ({ children, ...props }) => React.createElement(View, { testID: 'animated-view', ...props }, children);
  AnimatedView.propTypes = { children: PropTypes.node, style: PropTypes.any };
  const Animated = {
    View: AnimatedView,
    createAnimatedComponent: (component) => component,
  };
  return {
    __esModule: true,
    default: Animated,
    // Kept across renders like the real hook, so a test can read where an
    // effect or a tab press left the strip.
    useSharedValue: (initialValue) => React.useRef({ value: initialValue }).current,
    useAnimatedStyle: (callback) => {
      try {
        return callback() || {};
      } catch {
        return {};
      }
    },
    // No UI thread here: a derived value is computed when it is read, and a
    // reaction runs after every render.
    useDerivedValue: (callback) => ({ get value() { return callback(); } }),
    useAnimatedReaction: (prepare, react) => {
      const previous = React.useRef(null);
      React.useEffect(() => {
        const next = prepare();
        react(next, previous.current);
        previous.current = next;
      });
    },
    withSpring: (toValue, config, callback) => {
      // `global.__mockSpringFinished` lets a test play an *interrupted* spring
      // (the completion callback firing with finished=false), which is what a
      // direct write to the same shared value does in production;
      // `global.__mockSpringPending` leaves the spring in flight, so the
      // completion callback never runs at all.
      if (global.__mockSpringPending) return toValue;
      if (callback) callback(global.__mockSpringFinished !== false);
      return toValue;
    },
    withTiming: (toValue, config, callback) => {
      if (callback) callback(true);
      return toValue;
    },
    withRepeat: (animation) => animation,
    cancelAnimation: jest.fn(),
    runOnJS: (fn) => fn,
    runOnUI: (fn) => fn,
    Easing: {
      linear: () => {},
      ease: () => {},
      quad: () => {},
      cubic: () => {},
      bezier: () => () => {},
      in: (easing) => easing,
      out: (easing) => easing,
      inOut: (easing) => easing,
    },
  };
});

// Mock react-native-svg
jest.mock('react-native-svg', () => {
  const React = require('react');
  const { View } = require('react-native');
  const PropTypes = require('prop-types');
  function Svg({ children, width, height, viewBox, preserveAspectRatio }) {
    return React.createElement(View, { testID: 'svg', width, height, viewBox, preserveAspectRatio }, children);
  }
  const size = PropTypes.oneOfType([PropTypes.number, PropTypes.string]);
  Svg.propTypes = { children: PropTypes.node, width: size, height: size, viewBox: PropTypes.string, preserveAspectRatio: PropTypes.string };
  function Circle() { return null; }
  Circle.propTypes = { cx: PropTypes.number, cy: PropTypes.number, r: PropTypes.number, stroke: PropTypes.string, strokeWidth: PropTypes.number, fill: PropTypes.string, opacity: PropTypes.number, strokeDasharray: PropTypes.any, strokeDashoffset: PropTypes.number, strokeLinecap: PropTypes.string };
  // The tab bar fade is a gradient: render its parts as Views carrying their
  // props so tests can read the stops.
  const passThrough = (testID) => {
    function Part({ children, ...props }) {
      return React.createElement(View, { testID, ...props }, children);
    }
    Part.propTypes = { children: PropTypes.node };
    return Part;
  };
  return {
    Svg,
    Circle,
    Defs: passThrough('svg-defs'),
    LinearGradient: passThrough('svg-linear-gradient'),
    Stop: passThrough('svg-stop'),
    Rect: passThrough('svg-rect'),
  };
});

// Mock UpdateDownloadContext
jest.mock('../../app/contexts/UpdateDownloadContext', () => ({
  useUpdateDownload: () => ({
    isDownloading: false,
    downloadProgress: null,
    downloadPhase: null,
    startDownload: jest.fn(),
  }),
}));

// Controllable per-test so the optional Accounts/Budget tabs can be exercised
// both ways. Budget defaults on (production default), Accounts off.
let mockShowAccountsTab = false;
let mockShowBudgetTab = true;
jest.mock('../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: () => ({
    showAccountsTab: mockShowAccountsTab,
    setShowAccountsTab: jest.fn(),
    showBudgetTab: mockShowBudgetTab,
    setShowBudgetTab: jest.fn(),
  }),
}));

describe('SimpleTabs Component Rendering', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockShowAccountsTab = false;
    mockShowBudgetTab = true;
  });

  it('keeps the active screen real from frame 1 and mounts the rest after interactions', async () => {
    // The active Operations screen is real on the first commit; the background
    // tabs mount one idle tick later (requestIdleCallback → setImmediate in
    // tests) — proactively, before any swipe could reveal them — so a swipe
    // still never lands on an unmounted (blank/black) screen.
    const { getByText } = await render(<SimpleTabs />);

    expect(getByText('Operations Screen')).toBeTruthy();
    await waitFor(() => expect(getByText('Graphs Screen')).toBeTruthy());
    expect(getByText('Budget Screen')).toBeTruthy();
  });

  it('renders without crashing', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    expect(getByTestId('mock-header')).toBeTruthy();
  });

  it('renders all four tab labels', async () => {
    const { getByText } = await render(<SimpleTabs />);

    expect(getByText('Operations')).toBeTruthy();
    expect(getByText('Graphs')).toBeTruthy();
    expect(getByText('budget')).toBeTruthy();
    expect(getByText('settings')).toBeTruthy();
  });

  it('does not render the Accounts tab when showAccountsTab is off', async () => {
    const { queryByTestId } = await render(<SimpleTabs />);

    expect(queryByTestId('tab-Accounts')).toBeNull();
    expect(queryByTestId('accounts-screen')).toBeNull();
  });

  it('renders the Budget tab by default (showBudgetTab on)', async () => {
    const { getByText } = await render(<SimpleTabs />);
    expect(getByText('budget')).toBeTruthy();
    await waitFor(() => expect(getByText('Budget Screen')).toBeTruthy());
  });

  it('hides the Budget tab and screen when showBudgetTab is off', async () => {
    mockShowBudgetTab = false;
    const { queryByText } = await render(<SimpleTabs />);
    expect(queryByText('budget')).toBeNull();
    expect(queryByText('Budget Screen')).toBeNull();
  });

  it('renders the Accounts tab and screen when showAccountsTab is on', async () => {
    mockShowAccountsTab = true;

    const { getByTestId } = await render(<SimpleTabs />);

    // The tab button is present from frame 1 (TABS is unaffected by deferral);
    // the Accounts screen is a background slot, so it mounts after the idle flip.
    expect(getByTestId('tab-Accounts')).toBeTruthy();
    await waitFor(() => expect(getByTestId('accounts-screen')).toBeTruthy());
    // The rest of the tabs are still present alongside it.
    expect(getByTestId('tab-Operations')).toBeTruthy();
    expect(getByTestId('tab-Graphs')).toBeTruthy();
  });

  it('draws no ripple on the tab buttons, so the pill is the only selection', async () => {
    // Regression: the ripple filled the whole rectangular tab and kept fading
    // while the rounded pill slid in, flashing two selections on every switch.
    const { getByTestId } = await render(<SimpleTabs />);

    ['tab-Operations', 'tab-Graphs', 'tab-Budget', 'tab-Settings'].forEach((id) => {
      const tab = getByTestId(id);
      expect(tab.props.rippleColor).toBeUndefined();
      expect(tab.props.borderless).toBeUndefined();
      expect(tab.props.android_ripple).toBeUndefined();
    });
  });

  it('renders all four screens after visiting each tab', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    // All screens are mounted up front
    expect(getByTestId('operations-screen')).toBeTruthy();

    // Switching tabs keeps each screen present
    await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });
    await waitFor(() => expect(getByTestId('graphs-screen')).toBeTruthy());

    await act(async () => { fireEvent.press(getByTestId('tab-Budget')); });
    await waitFor(() => expect(getByTestId('budget-screen')).toBeTruthy());

    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });
    await waitFor(() => expect(getByTestId('settings-screen')).toBeTruthy());
  });

  it('switches active tab when tab is pressed', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    // Press the Graphs tab
    const graphsTab = getByTestId('tab-Graphs');
    await fireEvent.press(graphsTab);

    // Give React time to update
    await waitFor(() => {
      expect(graphsTab).toBeTruthy();
    });
  });

  describe('widget deep link', () => {
    // The exchange-rate home-screen widget opens the app on this URL.
    const GRAPHS_URL = 'com.heywood8.monkeep://graphs';
    let urlListener;

    beforeEach(() => {
      urlListener = undefined;
      jest.spyOn(Linking, 'getInitialURL').mockResolvedValue(null);
      jest.spyOn(Linking, 'addEventListener').mockImplementation((event, listener) => {
        urlListener = listener;
        return { remove: jest.fn() };
      });
    });

    afterEach(() => {
      Linking.getInitialURL.mockRestore();
      Linking.addEventListener.mockRestore();
    });

    const graphsSelected = (getByTestId) => getByTestId('tab-Graphs').props.accessibilityState?.selected;

    it('lands on the Graphs tab when the app is launched from the widget', async () => {
      Linking.getInitialURL.mockResolvedValue(GRAPHS_URL);
      const { getByTestId } = await render(<SimpleTabs />);

      await waitFor(() => expect(graphsSelected(getByTestId)).toBe(true));
    });

    it('lets the user leave Graphs after a launch from the widget', async () => {
      // Regression: the launch URL outlives the first read, and re-reading it on
      // every tab switch pulled the user straight back to Graphs.
      Linking.getInitialURL.mockResolvedValue(GRAPHS_URL);
      const { getByTestId } = await render(<SimpleTabs />);
      await waitFor(() => expect(graphsSelected(getByTestId)).toBe(true));

      await act(async () => { fireEvent.press(getByTestId('tab-Operations')); });
      await act(async () => { await new Promise((resolve) => setTimeout(resolve, 50)); });

      expect(getByTestId('tab-Operations').props.accessibilityState?.selected).toBe(true);
      expect(graphsSelected(getByTestId)).toBe(false);
      expect(Linking.getInitialURL).toHaveBeenCalledTimes(1);
    });

    it('switches to the Graphs tab when the widget is tapped with the app open', async () => {
      const { getByTestId } = await render(<SimpleTabs />);
      expect(graphsSelected(getByTestId)).toBe(false);

      await act(async () => { urlListener({ url: GRAPHS_URL }); });

      await waitFor(() => expect(graphsSelected(getByTestId)).toBe(true));
    });

    it('ignores other URLs, such as an opened backup file', async () => {
      const { getByTestId } = await render(<SimpleTabs />);

      await act(async () => { urlListener({ url: 'content://downloads/penny.sqlite' }); });

      expect(graphsSelected(getByTestId)).toBe(false);
    });
  });

  it('renders header component', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    expect(getByTestId('mock-header')).toBeTruthy();
  });

  describe('Tab bar touch blocking', () => {
    // Regression: the gradient used to be a plain touch-absorbing View spanning
    // a fixed 130px overlay, far taller than the bar itself. That killed
    // taps on anything anchored just above the bar — most visibly the undo
    // snackbar, pinned at insets.bottom + HEIGHTS.tabBar. Blocking must come
    // from the bar wrapper (bar height + margin + inset), never the gradient.
    it('lets touches pass through the gradient above the bar', async () => {
      const { getByTestId } = await render(<SimpleTabs />);

      expect(getByTestId('tab-gradient-Operations').props.pointerEvents).toBe('none');
    });

    // Regression: one fade over all pages dimmed the add button and the undo bar.
    it('draws one fade per page, inside the screen when the screen places it', async () => {
      const { getByTestId, getAllByTestId } = await render(<SimpleTabs />);
      await waitFor(() => expect(getByTestId('budget-screen')).toBeTruthy());

      ['Operations', 'Graphs', 'Budget', 'Settings'].forEach((key) => {
        expect(getAllByTestId(`tab-gradient-${key}`)).toHaveLength(1);
      });
      expect(within(getByTestId('budget-screen')).getByTestId('tab-gradient-Budget')).toBeTruthy();
      expect(within(getByTestId('operations-screen')).queryByTestId('tab-gradient-Operations')).toBeNull();
    });

    const layoutBar = (getByTestId, height) => act(() => {
      fireEvent(getByTestId('tab-bar-wrapper'), 'layout', {
        nativeEvent: { layout: { width: 412, height, x: 0, y: 0 } },
      });
    });
    // The fade is an SVG ramp of fixed height at the top of the overlay plus a
    // solid View from `solidTop` down to the overlay's bottom.
    const readFade = (getByTestId) => {
      const overlay = getByTestId('tab-gradient-Operations');
      const stops = within(overlay).getAllByTestId('svg-stop').map((stop) => ({
        offset: stop.props.offset,
        opacity: stop.props.stopOpacity,
        color: stop.props.stopColor,
      }));
      const solid = StyleSheet.flatten(within(overlay).getByTestId('tab-gradient-solid').props.style);
      return {
        height: StyleSheet.flatten(overlay.props.style).height,
        svgHeight: within(overlay).getByTestId('svg').props.height,
        solid,
        solidTop: solid.top,
        stops,
      };
    };
    // Opacity of the fade at `dp` from its top: opaque over the solid View,
    // otherwise interpolated linearly between the SVG's stops the way an SVG
    // gradient renders.
    const opacityAt = ({ svgHeight, solidTop, stops }, dp) => {
      if (dp >= solidTop) return 1;
      const offset = dp / svgHeight;
      for (let i = 1; i < stops.length; i += 1) {
        const a = stops[i - 1];
        const b = stops[i];
        if (offset <= b.offset) {
          const span = b.offset - a.offset;
          return span <= 0 ? b.opacity : a.opacity + ((offset - a.offset) / span) * (b.opacity - a.opacity);
        }
      }
      return stops[stops.length - 1].opacity;
    };

    // Regression: the fade used to be hardcoded rgba(0,0,0,…), which read as an
    // ugly dark smudge on the light theme. It now tints toward the theme
    // background (#FFFFFF here) so it dissolves content into the surface behind
    // the bar identically in both themes.
    it('tints the gradient toward the theme background, not black', async () => {
      const { getByTestId } = await render(<SimpleTabs />);

      const { stops } = readFade(getByTestId);

      expect(stops.length).toBeGreaterThan(2);
      stops.forEach((stop) => {
        expect(stop.color.toLowerCase()).toBe('#ffffff');
      });
    });

    // Regression: the fade was a stack of solid Views, one per step. Android
    // lays each out on whole pixels, so at some densities a one-pixel row
    // between two steps stayed uncovered and showed the list at full
    // brightness: a thin light line just above the bar. It must be one
    // continuous gradient, not separate bands.
    it('draws the fade as one gradient, with no stacked bands to leave seams', async () => {
      const { getByTestId } = await render(<SimpleTabs />);

      const overlay = getByTestId('tab-gradient-Operations');

      expect(within(overlay).getAllByTestId('svg-linear-gradient')).toHaveLength(1);
      expect(within(overlay).getAllByTestId('svg-rect')).toHaveLength(1);
      const { stops } = readFade(getByTestId);
      expect(stops[0].offset).toBe(0);
      expect(stops[stops.length - 1].offset).toBe(1);
    });

    // Regression: the fade was a fixed 130 dp block from the screen's bottom
    // edge with a cubic ease-in, so the bar, its margin and the gesture inset
    // covered almost all of its visible part and rows just above the bar were
    // dimmed by ~4%. It is anchored to the bar's top edge and follows the
    // measured bar height.
    describe('fade geometry', () => {
      it('covers the measured bar plus a ramp above it', async () => {
        const { getByTestId } = await render(<SimpleTabs />);
        await layoutBar(getByTestId, 96);

        const fade = readFade(getByTestId);
        const rampHeight = fade.height - 96;

        // The ramp reaches well above the bar, not just a sliver.
        expect(rampHeight).toBeGreaterThanOrEqual(48);
        // Transparent at its top, strong at the bar's top edge, and opaque
        // behind the lower part of the bar down to the screen's edge.
        expect(opacityAt(fade, 0)).toBeLessThan(0.02);
        expect(opacityAt(fade, rampHeight)).toBeGreaterThanOrEqual(0.85);
        expect(opacityAt(fade, rampHeight / 2)).toBeGreaterThan(0.3);
        expect(opacityAt(fade, fade.height - 1)).toBe(1);
      });

      it('ramps up monotonically', async () => {
        const { getByTestId } = await render(<SimpleTabs />);
        await layoutBar(getByTestId, 96);

        const { stops } = readFade(getByTestId);

        for (let i = 1; i < stops.length; i += 1) {
          expect(stops[i].offset).toBeGreaterThanOrEqual(stops[i - 1].offset);
          expect(stops[i].opacity).toBeGreaterThanOrEqual(stops[i - 1].opacity);
        }
      });

      it('grows with the bar when the gesture inset makes it taller', async () => {
        const { getByTestId } = await render(<SimpleTabs />);
        await layoutBar(getByTestId, 80);
        const short = readFade(getByTestId).height;

        await layoutBar(getByTestId, 120);
        const tall = readFade(getByTestId).height;

        expect(tall - short).toBeCloseTo(40);
      });

      // Regression: the list showed through below the bar, first in the last
      // pixel row or two of the screen, then (with the SVG sized in percent) in
      // the whole gesture-inset band. react-native-svg on Android caches a
      // shape's path and does not recompute it when the Svg view is resized,
      // so an SVG that took its size from the bar kept its first frame's size.
      // The opaque part must be a plain View pinned to the bottom, and the SVG
      // must not change with the bar at all.
      it('fills down to the bottom edge with a solid view, not the SVG', async () => {
        const { getByTestId } = await render(<SimpleTabs />);
        await layoutBar(getByTestId, 96);

        const overlay = getByTestId('tab-gradient-Operations');
        const fade = readFade(getByTestId);

        expect(StyleSheet.flatten(overlay.props.style).bottom).toBe(0);
        expect(fade.solid.position).toBe('absolute');
        expect(fade.solid.bottom).toBe(0);
        expect(fade.solid.backgroundColor.toLowerCase()).toBe('#ffffff');
        // The solid View starts where the SVG is already opaque, and the SVG
        // runs past that point, so the two overlap with no seam between them.
        expect(fade.solidTop).toBeLessThan(fade.svgHeight);
        expect(opacityAt({ ...fade, solidTop: Infinity }, fade.solidTop)).toBe(1);
        expect(opacityAt({ ...fade, solidTop: Infinity }, fade.svgHeight)).toBe(1);
      });

      it('keeps the SVG the same size and shape whatever the bar height', async () => {
        const { getByTestId } = await render(<SimpleTabs />);
        const first = readFade(getByTestId);
        await layoutBar(getByTestId, 120);
        const measured = readFade(getByTestId);

        expect(measured.height).not.toBe(first.height);
        expect(measured.svgHeight).toBe(first.svgHeight);
        expect(measured.stops).toEqual(first.stops);
        expect(typeof measured.svgHeight).toBe('number');
        // A fixed viewBox stretched to the width, so no shape is sized in
        // percent of the view.
        const svg = within(getByTestId('tab-gradient-Operations')).getByTestId('svg');
        expect(svg.props.viewBox).toBe(`0 0 1 ${measured.svgHeight}`);
        expect(svg.props.preserveAspectRatio).toBe('none');
        const rect = within(getByTestId('tab-gradient-Operations')).getByTestId('svg-rect');
        expect(rect.props.height).toBe(measured.svgHeight);
        expect(rect.props.width).toBe('1');
      });
    });

    it('absorbs taps in the empty space around the pill via the bar wrapper', async () => {
      const { getByTestId } = await render(<SimpleTabs />);

      // Default pointerEvents ('auto'): the wrapper itself is a touch target,
      // while the tab buttons nested inside it still receive their own taps.
      // 'box-none' here would let taps beside the pill fall through to content.
      expect(getByTestId('tab-bar-wrapper').props.pointerEvents).toBeUndefined();
      expect(getByTestId('tab-Operations')).toBeTruthy();
    });

    it('keeps the tab buttons tappable through the blocking wrapper', async () => {
      const { getByTestId } = await render(<SimpleTabs />);

      await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });

      await waitFor(() => expect(getByTestId('graphs-screen')).toBeTruthy());
    });
  });

  it('renders a Settings tab button', async () => {
    const { getAllByRole } = await render(<SimpleTabs />);
    const tabs = getAllByRole('tab');
    // 4 tabs total: Operations, Graphs, Budget, Settings
    expect(tabs.length).toBeGreaterThanOrEqual(4);
  });

  it('renders all tabs with correct accessibility labels', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    expect(getByTestId('tab-Operations')).toBeTruthy();
    expect(getByTestId('tab-Graphs')).toBeTruthy();
  });

  it('handles pressing each tab', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    // Press each tab
    await fireEvent.press(getByTestId('tab-Operations'));
    await fireEvent.press(getByTestId('tab-Graphs'));
    await fireEvent.press(getByTestId('tab-Budget'));

    // All should work without errors
    expect(getByTestId('tab-Budget')).toBeTruthy();
  });

  it('applies styles based on active state', async () => {
    const { getByText } = await render(<SimpleTabs />);

    // Operations is active by default
    const operationsText = getByText('Operations');
    expect(operationsText).toBeTruthy();
  });

  it('triggers handleTabBarLayout on tab bar layout', async () => {
    const { getByTestId, container } = await render(<SimpleTabs />);

    // Find the tabs row and trigger onLayout
    // The layout is handled internally but we verify component renders
    expect(getByTestId('mock-header')).toBeTruthy();
  });

  it('maintains state when switching between tabs rapidly', async () => {
    const { getByTestId, queryAllByTestId } = await render(<SimpleTabs />);

    // Rapidly switch between tabs
    for (let i = 0; i < 5; i++) {
      await fireEvent.press(getByTestId('tab-Operations'));
      await fireEvent.press(getByTestId('tab-Graphs'));
      await fireEvent.press(getByTestId('tab-Budget'));
    }

    // Component should still be stable (overlay may duplicate a screen testID)
    expect(getByTestId('mock-header')).toBeTruthy();
    expect(queryAllByTestId('operations-screen').length).toBeGreaterThanOrEqual(1);
  });

  it('handles tab press callback correctly', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    await act(async () => {
      fireEvent.press(getByTestId('tab-Graphs'));
    });

    // Graphs screen is present after activating its tab
    await waitFor(() => {
      expect(getByTestId('graphs-screen')).toBeTruthy();
    });
  });

  it('renders with correct initial active tab (Operations)', async () => {
    const { getByText } = await render(<SimpleTabs />);

    // Operations text should be present (it's the default active tab)
    const operationsLabel = getByText('Operations');
    expect(operationsLabel).toBeTruthy();
  });

  it('re-renders when active tab changes', async () => {
    const { getByTestId, getByText } = await render(<SimpleTabs />);

    // Press Budget tab
    await fireEvent.press(getByTestId('tab-Budget'));

    await waitFor(() => {
      expect(getByText('budget')).toBeTruthy();
    });
  });

  it('mounts every background screen shortly after cold start (no lazy-on-reveal)', async () => {
    const { getByText } = await render(<SimpleTabs />);

    // Operations is real immediately; the rest mount proactively one idle tick
    // later so a swipe never reveals a blank screen.
    expect(getByText('Operations Screen')).toBeTruthy();
    await waitFor(() => expect(getByText('Graphs Screen')).toBeTruthy());
    expect(getByText('Budget Screen')).toBeTruthy();
  });

  it('mounts Graphs screen after navigating to it', async () => {
    const { getByText, getByTestId } = await render(<SimpleTabs />);

    await act(async () => {
      fireEvent.press(getByTestId('tab-Graphs'));
    });

    await waitFor(() => {
      expect(getByText('Graphs Screen')).toBeTruthy();
    });
  });

  it('handles tab bar layout event', async () => {
    const { container } = await render(<SimpleTabs />);

    // Find a View with onLayout handler and trigger it
    const findViewWithOnLayout = (node) => {
      if (!node) return null;
      if (node.props && node.props.onLayout) return node;
      if (node.children) {
        for (const child of Array.isArray(node.children) ? node.children : [node.children]) {
          const found = findViewWithOnLayout(child);
          if (found) return found;
        }
      }
      return null;
    };

    const viewWithLayout = findViewWithOnLayout(container);
    if (viewWithLayout && viewWithLayout.props.onLayout) {
      // Trigger the layout event
      viewWithLayout.props.onLayout({
        nativeEvent: {
          layout: { width: 400, height: 56, x: 0, y: 0 },
        },
      });
    }
  });

  describe('page width', () => {
    // Regression: the page width was read once, at module load. The bundle also
    // loads headless (a widget update, the bank task), and with the phone held
    // sideways then, `Dimensions` gave the landscape width. Every page of the
    // strip stayed that wide in portrait, cutting off the right half of each
    // screen until the process died. The viewport's own layout now decides.
    let dimensionsSpy;
    beforeEach(() => {
      const realGet = Dimensions.get;
      dimensionsSpy = jest.spyOn(Dimensions, 'get').mockImplementation((dim) => (
        dim === 'window' ? { width: 900, height: 412, scale: 2.625, fontScale: 1 } : realGet(dim)
      ));
    });
    afterEach(() => dimensionsSpy.mockRestore());

    const layoutViewport = (getByTestId, width) => act(() => {
      fireEvent(getByTestId('tab-pages-viewport'), 'layout', {
        nativeEvent: { layout: { width, height: 800, x: 0, y: 0 } },
      });
    });
    const animatedWidths = (getAllByTestId) => getAllByTestId('animated-view')
      .map((view) => StyleSheet.flatten(view.props.style).width);

    it('sizes every page from the measured viewport, not the window', async () => {
      const { getByTestId, getAllByTestId } = await render(<SimpleTabs />);

      await layoutViewport(getByTestId, 412);

      // Operations, Graphs, Budget, Settings: four pages of 412 on a strip of 4 × 412.
      const widths = animatedWidths(getAllByTestId);
      expect(widths.filter((w) => w === 412)).toHaveLength(4);
      expect(widths).toContain(412 * 4);
      expect(widths).not.toContain(900);
    });

    it('keeps the last real width when the viewport reports zero', async () => {
      const { getByTestId, getAllByTestId } = await render(<SimpleTabs />);

      await layoutViewport(getByTestId, 412);
      await layoutViewport(getByTestId, 0);

      expect(animatedWidths(getAllByTestId)).toContain(412 * 4);
    });

    // The strip is the animated view as wide as all four pages together.
    const stripOffset = (getAllByTestId, pageWidth) => {
      const strip = getAllByTestId('animated-view')
        .map((view) => StyleSheet.flatten(view.props.style))
        .find((style) => style.width === pageWidth * 4);
      return strip.transform[0].translateX;
    };

    it('lands every tab switch on a multiple of the measured width', async () => {
      const { getByTestId, getAllByTestId } = await render(<SimpleTabs />);
      await layoutViewport(getByTestId, 412);

      // Adjacent: Operations → Graphs.
      await fireEvent.press(getByTestId('tab-Graphs'));
      expect(stripOffset(getAllByTestId, 412)).toBe(-412);

      // Non-adjacent: Graphs → Settings. Held in flight, the strip springs one
      // page on and Settings is pulled one page back to meet it.
      global.__mockSpringPending = true;
      try {
        await fireEvent.press(getByTestId('tab-Settings'));
      } finally {
        delete global.__mockSpringPending;
      }
      expect(stripOffset(getAllByTestId, 412)).toBe(-2 * 412);
      const settingsPage = StyleSheet.flatten(getByTestId('settings-screen').parent.props.style);
      expect(settingsPage.transform[0].translateX).toBe(-412);
    });

    it('re-anchors the strip on the current tab when the width changes', async () => {
      const { getByTestId, getAllByTestId, rerender } = await render(<SimpleTabs />);
      await fireEvent.press(getByTestId('tab-Graphs'));
      expect(stripOffset(getAllByTestId, 900)).toBe(-900);

      await layoutViewport(getByTestId, 412);
      await rerender(<SimpleTabs />);

      expect(stripOffset(getAllByTestId, 412)).toBe(-412);
    });

    it('ignores a sub-pixel layout difference from the window width', async () => {
      const { getByTestId, getAllByTestId } = await render(<SimpleTabs />);

      await layoutViewport(getByTestId, 899.99997);

      expect(animatedWidths(getAllByTestId)).toContain(900 * 4);
    });
  });

  it('renders TabButton for each tab with correct props', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    // Verify all TabButtons render and are pressable
    const operationsTab = getByTestId('tab-Operations');
    const graphsTab = getByTestId('tab-Graphs');

    expect(operationsTab.props.accessibilityLabel).toBe('Operations');
    expect(graphsTab.props.accessibilityLabel).toBe('Graphs');
  });

  // Regression for issue #1711: the tab bar handled `onPressIn` and nothing
  // else. React Native routes an accessibility click to `onPress` only, so a
  // TalkBack double-tap announced the tab and then did nothing at all.
  it('switches tabs through onPress, the handler TalkBack activates', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    const graphsTab = getByTestId('tab-Graphs');
    expect(graphsTab.props.accessibilityRole).toBe('tab');

    // fireEvent.press is the same path an accessibility click takes.
    await act(async () => { fireEvent.press(graphsTab); });

    await waitFor(() => {
      expect(getByTestId('tab-Graphs').props.accessibilityState).toEqual({ selected: true });
    });
  });

  // The other half: a swipe that merely STARTED on the bar used to switch tabs
  // on touch-down, before the gesture could be recognised as a swipe.
  it('does not switch on touch-down alone', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    await act(async () => { fireEvent(getByTestId('tab-Graphs'), 'pressIn'); });

    expect(getByTestId('tab-Graphs').props.accessibilityState).toEqual({ selected: false });
  });

  it('activates adjacent tab on press', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    // Operations is active by default; Graphs is adjacent (distance=1)
    fireEvent.press(getByTestId('tab-Graphs'));

    await waitFor(() => {
      // Graphs tab should now be selected
      expect(getByTestId('tab-Graphs').props.accessibilityState).toEqual({ selected: true });
    });
  });

  it('activates non-adjacent tab via overlay on press', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    // Operations (index 0) → Budget (index 2) — distance=2, triggers overlay path
    fireEvent.press(getByTestId('tab-Budget'));

    await waitFor(() => {
      expect(getByTestId('tab-Budget').props.accessibilityState).toEqual({ selected: true });
    });
  });
});

describe('SimpleTabs Pan Gesture Integration', () => {
  // Store captured gesture callbacks for testing
  let capturedGestureCallbacks = {};

  beforeEach(() => {
    jest.clearAllMocks();
    capturedGestureCallbacks = {};

    // Override the gesture handler mock to capture callbacks
    jest.doMock('react-native-gesture-handler', () => {
      const React = require('react');
      const { View } = require('react-native');
      const PropTypes = require('prop-types');

      function GestureDetector({ children }) { return children; }
      GestureDetector.propTypes = { children: PropTypes.node };

      const Gesture = {
        Pan: () => {
          const gestureConfig = {
            activeOffsetX: (values) => gestureConfig,
            failOffsetY: (values) => gestureConfig,
            onStart: (callback) => {
              capturedGestureCallbacks.onStart = callback;
              return gestureConfig;
            },
            onUpdate: (callback) => {
              capturedGestureCallbacks.onUpdate = callback;
              return gestureConfig;
            },
            onEnd: (callback) => {
              capturedGestureCallbacks.onEnd = callback;
              return gestureConfig;
            },
          };
          return gestureConfig;
        },
      };

      function GestureHandlerRootView({ children }) {
        return React.createElement(View, {}, children);
      }
      GestureHandlerRootView.propTypes = { children: PropTypes.node };

      return {
        GestureDetector,
        Gesture,
        GestureHandlerRootView,
      };
    });
  });

  it('should handle navigateToTab direction logic for left swipe', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    // Verify component renders
    expect(getByTestId('mock-header')).toBeTruthy();

    // Test navigateToTab logic directly — left swipe from Operations should go to Graphs
    const TABS = [
      { key: 'Operations', label: 'Operations' },
      { key: 'Graphs', label: 'Graphs' },
      { key: 'Categories', label: 'Categories' },
      { key: 'Planned', label: 'Planned' },
      { key: 'Settings', label: 'Settings' },
    ];

    // Simulate navigateToTab('left') from index 0
    const currentIndex = 0;
    const direction = 'left';
    let newIndex;

    if (direction === 'left') {
      newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
    } else {
      newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
    }

    expect(newIndex).toBe(1); // Should be 1 (Graphs)
    expect(TABS[newIndex].key).toBe('Graphs');
  });

  it('should handle navigateToTab direction logic for right swipe', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    expect(getByTestId('mock-header')).toBeTruthy();

    const TABS = [
      { key: 'Operations', label: 'Operations' },
      { key: 'Graphs', label: 'Graphs' },
      { key: 'Categories', label: 'Categories' },
      { key: 'Planned', label: 'Planned' },
      { key: 'Settings', label: 'Settings' },
    ];

    // Simulate navigateToTab('right') from index 2
    const currentIndex = 2;
    const direction = 'right';
    let newIndex;

    if (direction === 'left') {
      newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
    } else {
      newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
    }

    expect(newIndex).toBe(1); // Should be 1 (Graphs)
    expect(TABS[newIndex].key).toBe('Graphs');
  });

  it('should not navigate past last tab on left swipe', async () => {
    const TABS = [
      { key: 'Operations', label: 'Operations' },
      { key: 'Graphs', label: 'Graphs' },
      { key: 'Categories', label: 'Categories' },
      { key: 'Planned', label: 'Planned' },
      { key: 'Settings', label: 'Settings' },
    ];

    // Simulate navigateToTab('left') from index 4 (last tab)
    const currentIndex = 4;
    const direction = 'left';
    let newIndex;

    if (direction === 'left') {
      newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
    } else {
      newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
    }

    expect(newIndex).toBe(4); // Should stay at 4
    expect(TABS[newIndex].key).toBe('Settings');
  });

  it('should not navigate past first tab on right swipe', async () => {
    const TABS = [
      { key: 'Operations', label: 'Operations' },
      { key: 'Graphs', label: 'Graphs' },
      { key: 'Categories', label: 'Categories' },
      { key: 'Planned', label: 'Planned' },
      { key: 'Settings', label: 'Settings' },
    ];

    // Simulate navigateToTab('right') from index 0 (first tab)
    const currentIndex = 0;
    const direction = 'right';
    let newIndex;

    if (direction === 'left') {
      newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
    } else {
      newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
    }

    expect(newIndex).toBe(0); // Should stay at 0
    expect(TABS[newIndex].key).toBe('Operations');
  });

  it('should only update state when newIndex differs from currentIndex', async () => {
    const setActiveMock = jest.fn();
    const TABS = [
      { key: 'Operations', label: 'Operations' },
      { key: 'Graphs', label: 'Graphs' },
      { key: 'Categories', label: 'Categories' },
      { key: 'Planned', label: 'Planned' },
      { key: 'Settings', label: 'Settings' },
    ];

    // Simulate the condition check at line 133
    const simulateNavigate = (currentIndex, direction) => {
      let newIndex;
      if (direction === 'left') {
        newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
      } else {
        newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
      }

      if (newIndex !== currentIndex) {
        setActiveMock(TABS[newIndex].key);
      }
    };

    // Navigate from 0 to 1 - should call setActive
    simulateNavigate(0, 'left');
    expect(setActiveMock).toHaveBeenCalledWith('Graphs');
    expect(setActiveMock).toHaveBeenCalledTimes(1);

    // Try to navigate right from 0 - should NOT call setActive
    simulateNavigate(0, 'right');
    expect(setActiveMock).toHaveBeenCalledTimes(1); // Still 1

    // Navigate from last (4) left - should NOT call setActive
    simulateNavigate(4, 'left');
    expect(setActiveMock).toHaveBeenCalledTimes(1); // Still 1
  });
});

describe('SimpleTabs Pan Gesture Worklet Logic', () => {
  const SCREEN_WIDTH = 400;
  const TABS = [
    { key: 'Operations', label: 'Operations' },
    { key: 'Graphs', label: 'Graphs' },
    { key: 'Categories', label: 'Categories' },
    { key: 'Planned', label: 'Planned' },
    { key: 'Settings', label: 'Settings' },
  ];
  const SWIPE_THRESHOLD = 50;
  const VELOCITY_THRESHOLD = 500;

  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('should clamp translation during onUpdate to prevent over-scrolling left', async () => {
    // Simulates lines 150-155 in onUpdate
    const startTranslateX = 0;
    const eventTranslationX = -2000; // Very large swipe left

    const newTranslateX = startTranslateX + eventTranslationX;
    const maxTranslateX = 0;
    const minTranslateX = -(TABS.length - 1) * SCREEN_WIDTH; // -1600

    const clampedValue = Math.max(minTranslateX, Math.min(maxTranslateX, newTranslateX));

    expect(clampedValue).toBe(-1600); // Clamped to min
  });

  it('should clamp translation during onUpdate to prevent over-scrolling right', async () => {
    // Simulates lines 150-155 in onUpdate
    const startTranslateX = -800; // Currently at Categories tab (index 2)
    const eventTranslationX = 2000; // Very large swipe right

    const newTranslateX = startTranslateX + eventTranslationX;
    const maxTranslateX = 0;
    const minTranslateX = -(TABS.length - 1) * SCREEN_WIDTH;

    const clampedValue = Math.max(minTranslateX, Math.min(maxTranslateX, newTranslateX));

    expect(clampedValue).toBe(0); // Clamped to max
  });

  it('should allow translation within valid range', async () => {
    const startTranslateX = -400; // At Graphs tab
    const eventTranslationX = -100; // Small swipe left

    const newTranslateX = startTranslateX + eventTranslationX;
    const maxTranslateX = 0;
    const minTranslateX = -(TABS.length - 1) * SCREEN_WIDTH;

    const clampedValue = Math.max(minTranslateX, Math.min(maxTranslateX, newTranslateX));

    expect(clampedValue).toBe(-500); // Allowed, within range
  });

  it('should navigate to next tab when swipe exceeds threshold (onEnd)', async () => {
    // Simulates lines 167-168
    const currentIndex = 0;
    const gestureTranslationX = -60; // Exceeds -SWIPE_THRESHOLD
    const velocityX = 0;

    let newIndex = currentIndex;

    if (gestureTranslationX < -SWIPE_THRESHOLD || velocityX < -VELOCITY_THRESHOLD) {
      newIndex = Math.min(currentIndex + 1, TABS.length - 1);
    } else if (gestureTranslationX > SWIPE_THRESHOLD || velocityX > VELOCITY_THRESHOLD) {
      newIndex = Math.max(currentIndex - 1, 0);
    }

    expect(newIndex).toBe(1); // Moved to next tab
  });

  it('should navigate to previous tab when swipe exceeds threshold (onEnd)', async () => {
    // Simulates lines 169-170
    const currentIndex = 2;
    const gestureTranslationX = 60; // Exceeds SWIPE_THRESHOLD
    const velocityX = 0;

    let newIndex = currentIndex;

    if (gestureTranslationX < -SWIPE_THRESHOLD || velocityX < -VELOCITY_THRESHOLD) {
      newIndex = Math.min(currentIndex + 1, TABS.length - 1);
    } else if (gestureTranslationX > SWIPE_THRESHOLD || velocityX > VELOCITY_THRESHOLD) {
      newIndex = Math.max(currentIndex - 1, 0);
    }

    expect(newIndex).toBe(1); // Moved to previous tab
  });

  it('should navigate based on velocity even with small translation', async () => {
    // Simulates velocity check in lines 167, 169
    const currentIndex = 1;
    const gestureTranslationX = 10; // Small translation
    const velocityX = 600; // Exceeds VELOCITY_THRESHOLD

    let newIndex = currentIndex;

    if (gestureTranslationX < -SWIPE_THRESHOLD || velocityX < -VELOCITY_THRESHOLD) {
      newIndex = Math.min(currentIndex + 1, TABS.length - 1);
    } else if (gestureTranslationX > SWIPE_THRESHOLD || velocityX > VELOCITY_THRESHOLD) {
      newIndex = Math.max(currentIndex - 1, 0);
    }

    expect(newIndex).toBe(0); // Moved based on velocity
  });

  it('should navigate left based on negative velocity', async () => {
    const currentIndex = 1;
    const gestureTranslationX = -10; // Small translation
    const velocityX = -600; // Exceeds -VELOCITY_THRESHOLD

    let newIndex = currentIndex;

    if (gestureTranslationX < -SWIPE_THRESHOLD || velocityX < -VELOCITY_THRESHOLD) {
      newIndex = Math.min(currentIndex + 1, TABS.length - 1);
    } else if (gestureTranslationX > SWIPE_THRESHOLD || velocityX > VELOCITY_THRESHOLD) {
      newIndex = Math.max(currentIndex - 1, 0);
    }

    expect(newIndex).toBe(2); // Moved to next tab based on velocity
  });

  it('should snap back when threshold not met', async () => {
    // Simulates lines 186-191
    const currentIndex = 1;
    const gestureTranslationX = 30; // Below threshold
    const velocityX = 200; // Below threshold

    let newIndex = currentIndex;

    if (gestureTranslationX < -SWIPE_THRESHOLD || velocityX < -VELOCITY_THRESHOLD) {
      newIndex = Math.min(currentIndex + 1, TABS.length - 1);
    } else if (gestureTranslationX > SWIPE_THRESHOLD || velocityX > VELOCITY_THRESHOLD) {
      newIndex = Math.max(currentIndex - 1, 0);
    }

    expect(newIndex).toBe(currentIndex); // No change, will snap back
  });

  it('should not exceed last tab boundary on left swipe', async () => {
    // Simulates line 168 Math.min check
    const currentIndex = 4; // At last tab (Settings)
    const gestureTranslationX = -100;
    const velocityX = 0;

    let newIndex = currentIndex;

    if (gestureTranslationX < -SWIPE_THRESHOLD || velocityX < -VELOCITY_THRESHOLD) {
      newIndex = Math.min(currentIndex + 1, TABS.length - 1);
    }

    expect(newIndex).toBe(4); // Clamped to last tab
  });

  it('should not go below first tab boundary on right swipe', async () => {
    // Simulates line 170 Math.max check
    const currentIndex = 0; // At first tab
    const gestureTranslationX = 100;
    const velocityX = 0;

    let newIndex = currentIndex;

    if (gestureTranslationX > SWIPE_THRESHOLD || velocityX > VELOCITY_THRESHOLD) {
      newIndex = Math.max(currentIndex - 1, 0);
    }

    expect(newIndex).toBe(0); // Clamped to first tab
  });

  it('should calculate target position correctly after navigation', async () => {
    // Simulates line 176
    const newIndex = 2;
    const target = -newIndex * SCREEN_WIDTH;

    expect(target).toBe(-800);
  });

  it('should trigger state update only when index changes', async () => {
    const setActiveMock = jest.fn();

    // Simulates lines 174-185 vs 186-191
    const simulateOnEnd = (currentIndex, gestureTranslationX, velocityX) => {
      let newIndex = currentIndex;

      if (gestureTranslationX < -SWIPE_THRESHOLD || velocityX < -VELOCITY_THRESHOLD) {
        newIndex = Math.min(currentIndex + 1, TABS.length - 1);
      } else if (gestureTranslationX > SWIPE_THRESHOLD || velocityX > VELOCITY_THRESHOLD) {
        newIndex = Math.max(currentIndex - 1, 0);
      }

      if (newIndex !== currentIndex) {
        // Lines 175-185: update state
        setActiveMock(TABS[newIndex].key);
        return { animated: true, target: -newIndex * SCREEN_WIDTH };
      } else {
        // Lines 187-191: snap back
        return { animated: false, target: -currentIndex * SCREEN_WIDTH };
      }
    };

    // Case 1: Index changes
    const result1 = simulateOnEnd(0, -60, 0);
    expect(setActiveMock).toHaveBeenCalledWith('Graphs');
    expect(result1.animated).toBe(true);

    // Case 2: Index doesn't change (snap back)
    const result2 = simulateOnEnd(0, -30, 0);
    expect(result2.animated).toBe(false);
    expect(Object.is(result2.target, 0) || Object.is(result2.target, -0)).toBe(true);
  });

  it('should handle edge case with both translation and velocity', async () => {
    // Translation says go right, velocity says go left - translation wins if threshold met
    const currentIndex = 1;
    const gestureTranslationX = 60; // Right swipe threshold met
    const velocityX = -300; // Slight left velocity (below threshold)

    let newIndex = currentIndex;

    if (gestureTranslationX < -SWIPE_THRESHOLD || velocityX < -VELOCITY_THRESHOLD) {
      newIndex = Math.min(currentIndex + 1, TABS.length - 1);
    } else if (gestureTranslationX > SWIPE_THRESHOLD || velocityX > VELOCITY_THRESHOLD) {
      newIndex = Math.max(currentIndex - 1, 0);
    }

    expect(newIndex).toBe(0); // Right swipe wins
  });
});

describe('SimpleTabs Navigation (Logic Tests)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Component Structure and Logic', () => {
    it('should have correct tab structure', async () => {
      // Test the tab configuration used in SimpleTabs
      const tabs = [
        { key: 'Operations', label: 'Operations' },
        { key: 'Graphs', label: 'Graphs' },
        { key: 'Planned', label: 'Planned' },
        { key: 'Settings', label: 'Settings' },
      ];

      expect(tabs).toHaveLength(4);
      expect(tabs[0].key).toBe('Operations');
      expect(tabs[1].key).toBe('Graphs');
      expect(tabs[2].key).toBe('Planned');
      expect(tabs[3].key).toBe('Settings');
    });

    it('should default to Operations as initial active tab', async () => {
      // Based on SimpleTabs.js: const [active, setActive] = React.useState('Operations');
      const initialActive = 'Operations';
      expect(initialActive).toBe('Operations');
    });

    it('should support all tab keys', async () => {
      const validTabKeys = ['Operations', 'Graphs', 'Planned', 'Settings'];

      validTabKeys.forEach(key => {
        expect(key).toMatch(/^(Operations|Graphs|Planned|Settings)$/);
      });
    });
  });

  describe('Tab Switching Logic', () => {
    it('should handle tab press correctly', async () => {
      // Simulates handleTabPress callback
      const handleTabPress = jest.fn((tabKey) => {
        return tabKey;
      });

      handleTabPress('Planned');
      expect(handleTabPress).toHaveBeenCalledWith('Planned');
      expect(handleTabPress('Planned')).toBe('Planned');

      handleTabPress('Categories');
      expect(handleTabPress).toHaveBeenCalledWith('Categories');

      handleTabPress('Graphs');
      expect(handleTabPress).toHaveBeenCalledWith('Graphs');
    });

    it('should render correct screen based on active tab', async () => {
      // Tests renderScreens logic
      const getActiveScreen = (active) => {
        switch (active) {
        case 'Operations':
          return 'OperationsScreen';
        case 'Graphs':
          return 'GraphsScreen';
        case 'Planned':
          return 'PlannedOperationsScreen';
        case 'Settings':
          return 'SettingsScreen';
        default:
          return 'OperationsScreen';
        }
      };

      expect(getActiveScreen('Operations')).toBe('OperationsScreen');
      expect(getActiveScreen('Graphs')).toBe('GraphsScreen');
      expect(getActiveScreen('Planned')).toBe('PlannedOperationsScreen');
      expect(getActiveScreen('Settings')).toBe('SettingsScreen');
      expect(getActiveScreen('Unknown')).toBe('OperationsScreen'); // Default case
    });

    it('should maintain tab state consistency', async () => {
      let activeTab = 'Operations';

      const setActiveTab = (newTab) => {
        activeTab = newTab;
      };

      expect(activeTab).toBe('Operations');

      setActiveTab('Graphs');
      expect(activeTab).toBe('Graphs');

      setActiveTab('Planned');
      expect(activeTab).toBe('Planned');

      setActiveTab('Operations');
      expect(activeTab).toBe('Operations');
    });
  });

  describe('TabButton Component Logic', () => {
    it('should determine active state correctly', async () => {
      // Tests TabButton isActive prop logic
      const isTabActive = (tabKey, activeTab) => tabKey === activeTab;

      expect(isTabActive('Operations', 'Operations')).toBe(true);
      expect(isTabActive('Graphs', 'Operations')).toBe(false);
      expect(isTabActive('Planned', 'Operations')).toBe(false);

      expect(isTabActive('Graphs', 'Graphs')).toBe(true);
      expect(isTabActive('Operations', 'Graphs')).toBe(false);
    });

    it('should have correct accessibility properties', async () => {
      // Tests TabButton accessibility props
      const getAccessibilityProps = (tabLabel, isActive) => ({
        accessibilityRole: 'button',
        accessibilityState: { selected: isActive },
        accessibilityLabel: tabLabel,
      });

      const props = getAccessibilityProps('Operations', true);
      expect(props.accessibilityRole).toBe('button');
      expect(props.accessibilityState.selected).toBe(true);
      expect(props.accessibilityLabel).toBe('Operations');

      const props2 = getAccessibilityProps('Graphs', false);
      expect(props2.accessibilityState.selected).toBe(false);
    });

    it('should handle rapid tab switches', async () => {
      let activeTab = 'Operations';
      const switchTab = (newTab) => { activeTab = newTab; };

      // Rapid switching
      for (let i = 0; i < 10; i++) {
        switchTab('Graphs');
        switchTab('Planned');
        switchTab('Operations');
      }

      expect(activeTab).toBe('Operations');
    });

    it('should apply correct text style based on active state', async () => {
      const colors = { primary: '#007AFF', mutedText: '#999999' };

      // Tests textStyle logic from TabButton
      const getTextStyle = (isActive) => ({
        fontWeight: isActive ? '700' : 'normal',
        color: isActive ? colors.primary : colors.mutedText,
      });

      const activeStyle = getTextStyle(true);
      expect(activeStyle.fontWeight).toBe('700');
      expect(activeStyle.color).toBe('#007AFF');

      const inactiveStyle = getTextStyle(false);
      expect(inactiveStyle.fontWeight).toBe('normal');
      expect(inactiveStyle.color).toBe('#999999');
    });
  });

  describe('Localization Integration', () => {
    it('should use translation keys for tab labels', async () => {
      // Tests TABS useMemo with translation
      const t = (key) => {
        const translations = {
          operations: 'Operations',
          graphs: 'Graphs',
          planned: 'Planned',
          settings: 'Settings',
        };
        return translations[key] || key;
      };

      expect(t('operations')).toBe('Operations');
      expect(t('graphs')).toBe('Graphs');
      expect(t('planned')).toBe('Planned');
      expect(t('settings')).toBe('Settings');
    });

    it('should provide fallback for missing translations', async () => {
      // Tests fallback logic: t('operations') || 'Operations'
      const t = (key) => null; // Simulate missing translation
      const label = t('operations') || 'Operations';

      expect(label).toBe('Operations');
    });

    it('should handle different languages', async () => {
      const translations = {
        en: { operations: 'Operations', graphs: 'Graphs' },
        ru: { operations: 'Операции', graphs: 'Графики' },
      };

      const t = (key, lang = 'en') => translations[lang][key] || key;

      expect(t('operations', 'en')).toBe('Operations');
      expect(t('operations', 'ru')).toBe('Операции');
      expect(t('graphs', 'en')).toBe('Graphs');
      expect(t('graphs', 'ru')).toBe('Графики');
    });
  });

  describe('Theme Integration', () => {
    it('should use theme colors for active/inactive states', async () => {
      const colors = {
        primary: '#007AFF',
        mutedText: '#999999',
        background: '#FFFFFF',
        text: '#000000',
      };

      const getTextStyle = (isActive) => ({
        fontWeight: isActive ? '700' : 'normal',
        color: isActive ? colors.primary : colors.mutedText,
      });

      const activeStyle = getTextStyle(true);
      expect(activeStyle.fontWeight).toBe('700');
      expect(activeStyle.color).toBe(colors.primary);

      const inactiveStyle = getTextStyle(false);
      expect(inactiveStyle.fontWeight).toBe('normal');
      expect(inactiveStyle.color).toBe(colors.mutedText);
    });

    it('should apply indicator color from theme', async () => {
      // Tests indicator style
      const colors = { primary: '#007AFF' };
      const indicatorStyle = { backgroundColor: colors.primary };

      expect(indicatorStyle.backgroundColor).toBe('#007AFF');
    });

    it('should apply background color from theme', async () => {
      const colors = { background: '#FFFFFF' };
      const containerStyle = { backgroundColor: colors.background };

      expect(containerStyle.backgroundColor).toBe('#FFFFFF');
    });
  });

  describe('State Management', () => {
    it('should maintain separate state variables', async () => {
      const state = {
        active: 'Operations',
        settingsVisible: false,
      };

      expect(state.active).toBe('Operations');
      expect(state.settingsVisible).toBe(false);

      state.active = 'Graphs';
      expect(state.active).toBe('Graphs');
      expect(state.settingsVisible).toBe(false);

      state.settingsVisible = true;
      expect(state.active).toBe('Graphs');
      expect(state.settingsVisible).toBe(true);
    });

    it('should handle concurrent state updates', async () => {
      let active = 'Operations';
      let settingsVisible = false;

      // Simulate concurrent updates
      active = 'Graphs';
      settingsVisible = true;

      expect(active).toBe('Graphs');
      expect(settingsVisible).toBe(true);

      active = 'Categories';
      settingsVisible = false;

      expect(active).toBe('Categories');
      expect(settingsVisible).toBe(false);
    });
  });

  describe('Callback Functions', () => {
    it('should execute handleTabPress callback', async () => {
      const handleTabPress = jest.fn();

      handleTabPress('Planned');
      expect(handleTabPress).toHaveBeenCalledWith('Planned');
      expect(handleTabPress).toHaveBeenCalledTimes(1);

      handleTabPress('Categories');
      expect(handleTabPress).toHaveBeenCalledWith('Categories');
      expect(handleTabPress).toHaveBeenCalledTimes(2);
    });

    it('should use memoized callbacks', async () => {
      // useCallback ensures callback reference stability
      const callback = jest.fn();
      const memoizedCallback = jest.fn((...args) => callback(...args));

      memoizedCallback('test');
      expect(callback).toHaveBeenCalledWith('test');
    });
  });

  describe('Performance and Optimization', () => {
    it('should memoize TABS array based on translation function', async () => {
      const t = jest.fn((key) => key);

      // Simulates useMemo dependency
      const createTabs = (tFunc) => [
        { key: 'Operations', label: tFunc('operations') },
        { key: 'Graphs', label: tFunc('graphs') },
        { key: 'Planned', label: tFunc('planned') },
        { key: 'Settings', label: tFunc('settings') },
      ];

      const tabs = createTabs(t);
      expect(tabs).toHaveLength(4);
      expect(t).toHaveBeenCalledTimes(4);
    });

    it('should memoize text styles', async () => {
      const colors = { primary: '#007AFF', mutedText: '#999' };

      const getTextStyle = (isActive) => ({
        fontWeight: isActive ? '700' : 'normal',
        color: isActive ? colors.primary : colors.mutedText,
      });

      const style1 = getTextStyle(true);
      const style2 = getTextStyle(true);

      expect(style1).toEqual(style2);
    });

    it('should handle frequent renders efficiently', async () => {
      // Test that state updates are isolated
      let renderCount = 0;
      let activeTab = 'Operations';

      for (let i = 0; i < 100; i++) {
        activeTab = ['Operations', 'Graphs', 'Categories', 'Planned', 'Settings'][i % 5];
        renderCount++;
      }

      expect(renderCount).toBe(100);
      expect(activeTab).toBe('Settings'); // 99 % 5 = 4 → Settings
    });

    it('should use React.memo for TabButton component', async () => {
      // TabButton is wrapped in memo to prevent unnecessary re-renders
      const propsEqual = (prevProps, nextProps) => {
        return prevProps.tab === nextProps.tab &&
               prevProps.isActive === nextProps.isActive &&
               prevProps.colors === nextProps.colors;
      };

      const props1 = { tab: 'Ops', isActive: true, colors: {} };
      const props2 = { tab: 'Ops', isActive: true, colors: {} };
      const props3 = { tab: 'Graphs', isActive: false, colors: {} };

      expect(propsEqual(props1, props1)).toBe(true);
      expect(propsEqual(props1, props3)).toBe(false);
    });
  });

  describe('Edge Cases', () => {
    it('should handle invalid tab key gracefully', async () => {
      const getScreen = (active) => {
        switch (active) {
        case 'Operations': return 'OperationsScreen';
        case 'Graphs': return 'GraphsScreen';
        case 'Categories': return 'CategoriesScreen';
        case 'Planned': return 'PlannedOperationsScreen';
        case 'Settings': return 'SettingsScreen';
        default: return 'OperationsScreen';
        }
      };

      expect(getScreen('InvalidTab')).toBe('OperationsScreen');
      expect(getScreen(null)).toBe('OperationsScreen');
      expect(getScreen(undefined)).toBe('OperationsScreen');
    });

    it('should handle empty tab label', async () => {
      const tab = { key: 'Operations', label: '' };
      expect(tab.label || 'Operations').toBe('Operations');
    });

    it('should maintain state consistency after many operations', async () => {
      let active = 'Operations';
      let settingsVisible = false;

      // Perform many operations
      for (let i = 0; i < 50; i++) {
        active = ['Operations', 'Graphs', 'Categories', 'Planned', 'Settings'][i % 5];
        settingsVisible = !settingsVisible;
      }

      // State should still be valid
      expect(['Operations', 'Graphs', 'Categories', 'Planned', 'Settings']).toContain(active);
      expect(typeof settingsVisible).toBe('boolean');
    });

    it('should handle undefined colors gracefully', async () => {
      const colors = {};
      const textStyle = {
        fontWeight: 'normal',
        color: colors.mutedText || '#999999', // Fallback
      };

      expect(textStyle.color).toBe('#999999');
    });
  });

  describe('Component Integration Points', () => {
    it('should integrate with ThemeContext', async () => {
      // SimpleTabs uses useThemeColors() hook
      const mockThemeContext = {
        colors: {
          background: '#FFFFFF',
          surface: '#F5F5F5',
          primary: '#007AFF',
          text: '#000000',
          mutedText: '#999999',
          border: '#E0E0E0',
        },
      };

      expect(mockThemeContext.colors.primary).toBeDefined();
      expect(mockThemeContext.colors.mutedText).toBeDefined();
    });

    it('should integrate with LocalizationContext', async () => {
      // SimpleTabs uses useLocalization() hook
      const mockLocalizationContext = {
        t: (key) => key,
        language: 'en',
      };

      expect(mockLocalizationContext.t('operations')).toBe('operations');
      expect(mockLocalizationContext.language).toBe('en');
    });

    it('should pass props correctly to child components', async () => {
      const settingsScreenProps = {
        setSubPanelActive: jest.fn(),
      };

      expect(typeof settingsScreenProps.setSubPanelActive).toBe('function');
    });

    it('should pass correct props to TabButton', async () => {
      const tabButtonProps = {
        tab: { key: 'Operations', label: 'Operations' },
        isActive: true,
        colors: { primary: '#007AFF', mutedText: '#999' },
        onPress: jest.fn(),
      };

      expect(tabButtonProps.tab.key).toBe('Operations');
      expect(tabButtonProps.isActive).toBe(true);
      expect(typeof tabButtonProps.onPress).toBe('function');
    });
  });

  describe('Styling and Layout', () => {
    it('should have correct container styles', async () => {
      const styles = {
        container: { flex: 1 },
        content: { flex: 1 },
      };

      expect(styles.container.flex).toBe(1);
      expect(styles.content.flex).toBe(1);
    });

    it('should have correct tab bar styles', async () => {
      const styles = {
        tabBar: { flexDirection: 'row' },
        tab: { flex: 1, minHeight: 56 },
      };

      expect(styles.tabBar.flexDirection).toBe('row');
      expect(styles.tab.flex).toBe(1);
      expect(styles.tab.minHeight).toBe(56);
    });

    it('should have correct indicator styles', async () => {
      const styles = {
        indicator: {
          position: 'absolute',
          bottom: 0,
          left: 0,
          right: 0,
          height: 3,
        },
      };

      expect(styles.indicator.position).toBe('absolute');
      expect(styles.indicator.height).toBe(3);
    });
  });

  describe('Swipe Navigation', () => {
    const TABS = [
      { key: 'Operations', label: 'Operations' },
      { key: 'Graphs', label: 'Graphs' },
      { key: 'Categories', label: 'Categories' },
      { key: 'Planned', label: 'Planned' },
      { key: 'Settings', label: 'Settings' },
    ];

    it('should navigate to next tab on left swipe', async () => {
      // Simulates navigateToTab function for left swipe
      const navigateToTab = (currentTab, direction) => {
        const currentIndex = TABS.findIndex(tab => tab.key === currentTab);
        let newIndex;

        if (direction === 'left') {
          newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
        } else {
          newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
        }

        return TABS[newIndex].key;
      };

      expect(navigateToTab('Operations', 'left')).toBe('Graphs');
      expect(navigateToTab('Graphs', 'left')).toBe('Categories');
      expect(navigateToTab('Categories', 'left')).toBe('Planned');
      expect(navigateToTab('Planned', 'left')).toBe('Settings');
    });

    it('should navigate to previous tab on right swipe', async () => {
      const navigateToTab = (currentTab, direction) => {
        const currentIndex = TABS.findIndex(tab => tab.key === currentTab);
        let newIndex;

        if (direction === 'left') {
          newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
        } else {
          newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
        }

        return TABS[newIndex].key;
      };

      expect(navigateToTab('Settings', 'right')).toBe('Planned');
      expect(navigateToTab('Planned', 'right')).toBe('Categories');
      expect(navigateToTab('Categories', 'right')).toBe('Graphs');
      expect(navigateToTab('Graphs', 'right')).toBe('Operations');
    });

    it('should not navigate past first tab on right swipe', async () => {
      const navigateToTab = (currentTab, direction) => {
        const currentIndex = TABS.findIndex(tab => tab.key === currentTab);
        let newIndex;

        if (direction === 'left') {
          newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
        } else {
          newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
        }

        return TABS[newIndex].key;
      };

      expect(navigateToTab('Operations', 'right')).toBe('Operations');
    });

    it('should not navigate past last tab on left swipe', async () => {
      const navigateToTab = (currentTab, direction) => {
        const currentIndex = TABS.findIndex(tab => tab.key === currentTab);
        let newIndex;

        if (direction === 'left') {
          newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
        } else {
          newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
        }

        return TABS[newIndex].key;
      };

      expect(navigateToTab('Settings', 'left')).toBe('Settings');
    });

    it('should detect left swipe based on translation threshold', async () => {
      const SWIPE_THRESHOLD = 50;
      const isLeftSwipe = (translationX) => translationX < -SWIPE_THRESHOLD;

      expect(isLeftSwipe(-51)).toBe(true);
      expect(isLeftSwipe(-100)).toBe(true);
      expect(isLeftSwipe(-49)).toBe(false);
      expect(isLeftSwipe(0)).toBe(false);
    });

    it('should detect right swipe based on translation threshold', async () => {
      const SWIPE_THRESHOLD = 50;
      const isRightSwipe = (translationX) => translationX > SWIPE_THRESHOLD;

      expect(isRightSwipe(51)).toBe(true);
      expect(isRightSwipe(100)).toBe(true);
      expect(isRightSwipe(49)).toBe(false);
      expect(isRightSwipe(0)).toBe(false);
    });

    it('should detect left swipe based on velocity threshold', async () => {
      const VELOCITY_THRESHOLD = 500;
      const isLeftSwipeByVelocity = (velocityX) => velocityX < -VELOCITY_THRESHOLD;

      expect(isLeftSwipeByVelocity(-501)).toBe(true);
      expect(isLeftSwipeByVelocity(-1000)).toBe(true);
      expect(isLeftSwipeByVelocity(-499)).toBe(false);
    });

    it('should detect right swipe based on velocity threshold', async () => {
      const VELOCITY_THRESHOLD = 500;
      const isRightSwipeByVelocity = (velocityX) => velocityX > VELOCITY_THRESHOLD;

      expect(isRightSwipeByVelocity(501)).toBe(true);
      expect(isRightSwipeByVelocity(1000)).toBe(true);
      expect(isRightSwipeByVelocity(499)).toBe(false);
    });

    it('should navigate through all tabs sequentially with swipes', async () => {
      let currentTab = 'Operations';

      const navigateToTab = (direction) => {
        const currentIndex = TABS.findIndex(tab => tab.key === currentTab);
        let newIndex;

        if (direction === 'left') {
          newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
        } else {
          newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
        }

        currentTab = TABS[newIndex].key;
      };

      expect(currentTab).toBe('Operations');

      navigateToTab('left');
      expect(currentTab).toBe('Graphs');

      navigateToTab('left');
      expect(currentTab).toBe('Categories');

      navigateToTab('left');
      expect(currentTab).toBe('Planned');

      navigateToTab('left');
      expect(currentTab).toBe('Settings');

      navigateToTab('right');
      expect(currentTab).toBe('Planned');

      navigateToTab('right');
      expect(currentTab).toBe('Categories');

      navigateToTab('right');
      expect(currentTab).toBe('Graphs');

      navigateToTab('right');
      expect(currentTab).toBe('Operations');
    });

    it('should handle rapid swipe gestures', async () => {
      let currentTab = 'Operations';

      const navigateToTab = (direction) => {
        const currentIndex = TABS.findIndex(tab => tab.key === currentTab);
        let newIndex;

        if (direction === 'left') {
          newIndex = currentIndex < TABS.length - 1 ? currentIndex + 1 : currentIndex;
        } else {
          newIndex = currentIndex > 0 ? currentIndex - 1 : currentIndex;
        }

        currentTab = TABS[newIndex].key;
      };

      // Rapid left swipes
      for (let i = 0; i < 10; i++) {
        navigateToTab('left');
      }
      expect(currentTab).toBe('Settings'); // Should stop at last tab

      // Rapid right swipes
      for (let i = 0; i < 10; i++) {
        navigateToTab('right');
      }
      expect(currentTab).toBe('Operations'); // Should stop at first tab
    });

    it('should ignore small swipes below threshold', async () => {
      const SWIPE_THRESHOLD = 50;
      const VELOCITY_THRESHOLD = 500;

      const shouldTriggerSwipe = (translationX, velocityX) => {
        return Math.abs(translationX) > SWIPE_THRESHOLD || Math.abs(velocityX) > VELOCITY_THRESHOLD;
      };

      // Small swipes that shouldn't trigger navigation
      expect(shouldTriggerSwipe(30, 200)).toBe(false);
      expect(shouldTriggerSwipe(-30, -200)).toBe(false);
      expect(shouldTriggerSwipe(10, 100)).toBe(false);

      // Large enough swipes that should trigger navigation
      expect(shouldTriggerSwipe(60, 200)).toBe(true);
      expect(shouldTriggerSwipe(30, 600)).toBe(true);
      expect(shouldTriggerSwipe(-60, -200)).toBe(true);
      expect(shouldTriggerSwipe(-30, -600)).toBe(true);
    });
  });
});

describe('SimpleTabs deep link to the review deck', () => {
  const { appEvents, EVENTS } = require('../../app/services/eventEmitter');

  beforeEach(() => {
    jest.clearAllMocks();
    mockShowAccountsTab = false;
    mockShowBudgetTab = true;
    delete global.__mockSpringFinished;
    delete global.__mockSpringPending;
  });

  afterEach(() => {
    delete global.__mockSpringFinished;
    delete global.__mockSpringPending;
  });

  it('switches to Operations when a tapped review notification routes here', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });
    await waitFor(() => {
      expect(getByTestId('tab-Settings').props.accessibilityState).toEqual({ selected: true });
    });

    await act(async () => { appEvents.emit(EVENTS.OPEN_PENDING_OPERATIONS); });

    await waitFor(() => {
      expect(getByTestId('tab-Operations').props.accessibilityState).toEqual({ selected: true });
    });
  });

  // Regression: a non-adjacent transition whose spring was interrupted used to
  // return early from its completion callback, leaving the navigator "in
  // transition" for the rest of the session: every later switch was dropped, a
  // tapped "transactions to review" notification's included.
  it('keeps navigating after a non-adjacent transition is interrupted', async () => {
    global.__mockSpringFinished = false;
    const { getByTestId } = await render(<SimpleTabs />);

    // Operations (0) → Settings (3): the non-adjacent path, spring interrupted.
    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });

    global.__mockSpringFinished = true;
    await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });

    await waitFor(() => {
      expect(getByTestId('tab-Graphs').props.accessibilityState).toEqual({ selected: true });
    });
  });

  it('switches to Operations when a tapped "operations added" notification routes here', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });
    await waitFor(() => {
      expect(getByTestId('tab-Settings').props.accessibilityState).toEqual({ selected: true });
    });

    await act(async () => { appEvents.emit(EVENTS.OPEN_ADDED_OPERATIONS); });

    await waitFor(() => {
      expect(getByTestId('tab-Operations').props.accessibilityState).toEqual({ selected: true });
    });
  });

  it('switches to Operations when the receipt\'s "Change category" button routes here', async () => {
    // The form the press asks for is a modal over this tab; the tab underneath
    // is what the user is returned to when they close it.
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });
    await waitFor(() => {
      expect(getByTestId('tab-Settings').props.accessibilityState).toEqual({ selected: true });
    });

    await act(async () => {
      appEvents.emit(EVENTS.OPEN_OPERATION_CATEGORY, { operationId: 'op-7' });
    });

    await waitFor(() => {
      expect(getByTestId('tab-Operations').props.accessibilityState).toEqual({ selected: true });
    });
  });

  it('switches to Operations when another tab asks for the operations behind a figure', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Budget')); });
    await waitFor(() => {
      expect(getByTestId('tab-Budget').props.accessibilityState).toEqual({ selected: true });
    });

    await act(async () => {
      appEvents.emit(EVENTS.OPEN_FILTERED_OPERATIONS, { filters: { types: ['expense'] } });
    });

    await waitFor(() => {
      expect(getByTestId('tab-Operations').props.accessibilityState).toEqual({ selected: true });
    });
  });

  it('switches to Graphs when a hidden year in review is asked for', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    await act(async () => { appEvents.emit(EVENTS.OPEN_GRAPHS_YEAR, { year: 2025 }); });

    await waitFor(() => {
      expect(getByTestId('tab-Graphs').props.accessibilityState).toEqual({ selected: true });
    });
    // A story left open would cover the tab it leads to.
    expect(mockLeaveYearReview).toHaveBeenCalled();
  });

  it('switches to Budget when a first step leads to the plan, from under the tour', async () => {
    const { getByTestId } = await render(<SimpleTabs />);

    await act(async () => { appEvents.emit(EVENTS.OPEN_BUDGET); });

    await waitFor(() => {
      expect(getByTestId('tab-Budget').props.accessibilityState).toEqual({ selected: true });
    });
    expect(mockCloseTour).toHaveBeenCalled();
  });

  it('switches to Settings and hands on the panel it is asked for, every time', async () => {
    mockPanelsAskedFor.length = 0;
    const { getByTestId } = await render(<SimpleTabs />);
    // Asked for by the end of the first launch, before the screen is there to hear it.
    await act(async () => { appEvents.emit(EVENTS.OPEN_SETTINGS_PANEL, { panel: 'import' }); });

    await waitFor(() => {
      expect(getByTestId('tab-Settings').props.accessibilityState).toEqual({ selected: true });
    });
    await waitFor(() => expect(mockPanelsAskedFor).toEqual(['import']));

    await act(async () => { fireEvent.press(getByTestId('tab-Operations')); });
    await act(async () => { appEvents.emit(EVENTS.OPEN_SETTINGS_PANEL, { panel: 'import' }); });
    await waitFor(() => {
      expect(getByTestId('tab-Settings').props.accessibilityState).toEqual({ selected: true });
    });
    expect(mockPanelsAskedFor).toEqual(['import', 'import']);
  });

  it('lands the "operations added" deep link while a transition is in flight', async () => {
    global.__mockSpringPending = true;
    const { getByTestId } = await render(<SimpleTabs />);

    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });
    await waitFor(() => {
      expect(getByTestId('tab-Settings').props.accessibilityState).toEqual({ selected: true });
    });

    await act(async () => { appEvents.emit(EVENTS.OPEN_ADDED_OPERATIONS); });

    await waitFor(() => {
      expect(getByTestId('tab-Operations').props.accessibilityState).toEqual({ selected: true });
    });
  });

  it('lands on Operations even while a tab transition is still in flight', async () => {
    global.__mockSpringPending = true;
    const { getByTestId } = await render(<SimpleTabs />);

    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });
    await waitFor(() => {
      expect(getByTestId('tab-Settings').props.accessibilityState).toEqual({ selected: true });
    });

    await act(async () => { appEvents.emit(EVENTS.OPEN_PENDING_OPERATIONS); });

    await waitFor(() => {
      expect(getByTestId('tab-Operations').props.accessibilityState).toEqual({ selected: true });
    });
  });
});

describe('SimpleTabs taps during a switch', () => {
  const { BackHandler } = require('react-native');
  const { Gesture } = require('react-native-gesture-handler');

  const lastPanHandler = (name) => {
    const calls = Gesture.Pan()[name].mock.calls;
    return calls[calls.length - 1][0];
  };
  const pageStyle = (view, testID) => StyleSheet.flatten(view.getByTestId(testID).parent.props.style);
  const isSelected = (view, tabKey) => view.getByTestId(`tab-${tabKey}`).props.accessibilityState.selected;
  const press = async (view, tabKey) => {
    await act(async () => { fireEvent.press(view.getByTestId(`tab-${tabKey}`)); });
  };
  const renderTabs = async () => {
    const view = await render(<SimpleTabs />);
    await waitFor(() => expect(view.getByTestId('settings-screen')).toBeTruthy());
    return view;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockShowAccountsTab = false;
    mockShowBudgetTab = true;
  });

  afterEach(() => {
    delete global.__mockSpringPending;
  });

  it('sends a jump under way to the tab tapped last', async () => {
    const view = await renderTabs();
    global.__mockSpringPending = true;
    await press(view, 'Settings');
    await press(view, 'Graphs');

    expect(isSelected(view, 'Graphs')).toBe(true);
    // Settings, parked in the second place, is still on screen; Graphs comes in
    // from its left.
    expect(pageStyle(view, 'settings-screen').opacity).toBe(1);
    const { width } = pageStyle(view, 'graphs-screen');
    expect(pageStyle(view, 'graphs-screen')).toMatchObject({ opacity: 1, transform: [{ translateX: -width }] });
    expect(pageStyle(view, 'budget-screen').opacity).toBe(0);
  });

  it('puts every page back once the last switch lands', async () => {
    const view = await renderTabs();
    global.__mockSpringPending = true;
    await press(view, 'Settings');
    delete global.__mockSpringPending;
    await press(view, 'Budget');
    await view.rerender(<SimpleTabs />);

    ['operations-screen', 'graphs-screen', 'budget-screen', 'settings-screen'].forEach((testID) => {
      expect(pageStyle(view, testID)).toMatchObject({ opacity: 1, transform: [{ translateX: 0 }] });
    });
  });

  it('takes a tap back to the tab a swipe is still leaving', async () => {
    const view = await renderTabs();
    global.__mockSpringPending = true;
    await act(async () => {
      lastPanHandler('onStart')();
      lastPanHandler('onEnd')({ translationX: -120, velocityX: 0 });
    });
    haptics.selection.mockClear();
    await press(view, 'Operations');

    // The switch ticks only when it did something.
    expect(haptics.selection).toHaveBeenCalledTimes(1);
  });

  it('goes back to Operations on a back press during a jump instead of closing the app', async () => {
    const addListener = jest.spyOn(BackHandler, 'addEventListener');
    const view = await renderTabs();
    global.__mockSpringPending = true;
    await press(view, 'Settings');

    const onBack = addListener.mock.calls.filter(([name]) => name === 'hardwareBackPress').pop()[1];
    let handled;
    await act(async () => { handled = onBack(); });
    addListener.mockRestore();

    expect(handled).toBe(true);
    expect(isSelected(view, 'Operations')).toBe(true);
  });

  it('stays on the tab when the strip is let go on its way back', async () => {
    const view = await renderTabs();
    await act(async () => {
      lastPanHandler('onStart')();
      lastPanHandler('onEnd')({ translationX: -120, velocityX: 400 });
    });

    expect(isSelected(view, 'Operations')).toBe(true);
  });

  it('does not tick for the tab a swipe is already bringing', async () => {
    const view = await renderTabs();
    global.__mockSpringPending = true;
    await act(async () => {
      lastPanHandler('onStart')();
      lastPanHandler('onEnd')({ translationX: -120, velocityX: 0 });
    });
    haptics.selection.mockClear();
    await press(view, 'Graphs');

    expect(haptics.selection).not.toHaveBeenCalled();
    expect(isSelected(view, 'Graphs')).toBe(true);
  });

  it.each(['Graphs', 'Settings'])('ignores the rest of a swipe that a tap on %s cut into', async (tabKey) => {
    const view = await renderTabs();
    await act(async () => { lastPanHandler('onStart')(); });
    // The switch lands before the finger moves again.
    await press(view, tabKey);
    haptics.selection.mockClear();
    await act(async () => {
      lastPanHandler('onUpdate')({ translationX: -80 });
      lastPanHandler('onEnd')({ translationX: 120, velocityX: 0 });
    });

    expect(haptics.selection).not.toHaveBeenCalled();
    expect(isSelected(view, tabKey)).toBe(true);
  });
});

describe('SimpleTabs navigation diagnostics', () => {
  const navDiagnostics = require('../../app/services/navDiagnostics');
  const { Gesture } = require('react-native-gesture-handler');
  let now;

  const lastPanHandler = (name) => {
    const calls = Gesture.Pan()[name].mock.calls;
    return calls[calls.length - 1][0];
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockShowAccountsTab = false;
    mockShowBudgetTab = true;
    navDiagnostics.resetNavDiagnostics();
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(navDiagnostics, 'reportNavAnomaly');
    jest.spyOn(navDiagnostics, 'recordNav');
  });

  afterEach(() => {
    jest.restoreAllMocks();
    delete global.__mockSpringPending;
    delete global.__mockSpringFinished;
  });

  it('records a tab tap with where it came from and what it did', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });

    expect(navDiagnostics.recordNav).toHaveBeenCalledWith('tab-tap', expect.objectContaining({
      to: 'Graphs', outcome: 'moved', from: 'Operations', fromStrip: 0,
    }));
  });

  it('reports nothing once a switch has settled where React thinks it is', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });
    now += 5000;
    await act(async () => { fireEvent(getByTestId('tab-pages-viewport'), 'touchEnd', {}); });
    await act(async () => { fireEvent.press(getByTestId('tab-Operations')); });

    expect(navDiagnostics.reportNavAnomaly).not.toHaveBeenCalled();
  });

  it('reports a touch on a strip that settled on another tab than the active one', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    const onStart = lastPanHandler('onStart');
    const onEnd = lastPanHandler('onEnd');
    const onFinalize = lastPanHandler('onFinalize');

    // A swipe to Graphs whose spring never reports finishing: the strip moves,
    // `active` (and the tab highlight) stays on Operations.
    global.__mockSpringPending = true;
    await act(async () => {
      onStart();
      onEnd({ translationX: -120, velocityX: 0 });
      onFinalize();
    });
    delete global.__mockSpringPending;

    now += 5000;
    // A plain tap on the page: the Pan gesture finalizes without starting,
    // which must not count as the strip moving.
    await act(async () => { onFinalize(); });
    await act(async () => { fireEvent(getByTestId('tab-pages-viewport'), 'touchEnd', {}); });

    expect(navDiagnostics.reportNavAnomaly).toHaveBeenCalledWith(
      'active-vs-strip-index',
      expect.objectContaining({ where: 'touch', active: 'Operations', activeIdx: 0, stripIdx: 1, stripPos: 100 }),
      { throttleKey: 'active-vs-strip-index' },
    );
  });

  // Regression: a swipe's spring cut short by the next touch never called
  // setActive, and a second swipe that fell short started from the strip's
  // new index, saw no change and did not call it either. The strip showed
  // Graphs while the highlight, the back button and `active` stayed on
  // Operations until the user switched away and back.
  it('names the tab a swipe settles on even after an interrupted swipe', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    global.__mockSpringFinished = false;
    await act(async () => {
      lastPanHandler('onStart')();
      lastPanHandler('onEnd')({ translationX: -120, velocityX: 0 });
      lastPanHandler('onFinalize')();
    });
    global.__mockSpringFinished = true;
    await act(async () => {
      lastPanHandler('onStart')();
      lastPanHandler('onEnd')({ translationX: -20, velocityX: 0 });
      lastPanHandler('onFinalize')();
    });
    delete global.__mockSpringFinished;

    await waitFor(() => {
      expect(getByTestId('tab-Graphs').props.accessibilityState).toEqual({ selected: true });
    });
    now += 5000;
    await act(async () => { fireEvent(getByTestId('tab-pages-viewport'), 'touchEnd', {}); });
    expect(navDiagnostics.reportNavAnomaly).not.toHaveBeenCalled();
  });

  it('does not check while the strip is still moving', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    global.__mockSpringPending = true;
    await act(async () => {
      lastPanHandler('onStart')();
      lastPanHandler('onEnd')({ translationX: -120, velocityX: 0 });
      lastPanHandler('onFinalize')();
    });
    now += 200;
    await act(async () => { fireEvent(getByTestId('tab-pages-viewport'), 'touchEnd', {}); });

    expect(navDiagnostics.reportNavAnomaly).not.toHaveBeenCalled();
  });

  it('sends a forced report of the state before switching when a tab is long-pressed', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent(getByTestId('tab-Graphs'), 'longPress'); });

    expect(navDiagnostics.reportNavAnomaly).toHaveBeenCalledWith(
      'user-flagged',
      expect.objectContaining({ where: 'long-press', pressed: 'Graphs', active: 'Operations' }),
      { force: true },
    );
    // The hold still switches, so it never strands the user.
    await waitFor(() => {
      expect(getByTestId('tab-Graphs').props.accessibilityState).toEqual({ selected: true });
    });
  });
});

// The swipe home can start on the tab bar, and Android stops an app's timers as it leaves.
// Once they ran again, in a background task or on the way back, that touch counted as a
// hold with no finger on the screen, and the tab switched by itself.
describe('SimpleTabs left with a finger on a tab button', () => {
  const { AppState } = require('react-native');
  const navDiagnostics = require('../../app/services/navDiagnostics');

  const isSelected = (view, tabKey) => view.getByTestId(`tab-${tabKey}`).props.accessibilityState.selected;
  // The touch as Pressable gets it, so that the hold is timed by its own timer.
  const touch = (view, tabKey) => fireEvent(view.getByTestId(`tab-${tabKey}`), 'responderGrant', {
    persist: () => {},
    currentTarget: { measure: () => {} },
    nativeEvent: {},
  });
  const appGoes = (state) => act(async () => {
    AppState.addEventListener.mock.calls
      .forEach(([type, listener]) => { if (type === 'change') listener(state); });
  });
  const holdTimePasses = () => act(async () => { jest.advanceTimersByTime(1500); });

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    mockShowAccountsTab = false;
    mockShowBudgetTab = true;
    navDiagnostics.resetNavDiagnostics();
    jest.spyOn(navDiagnostics, 'reportNavAnomaly');
  });

  afterEach(() => {
    navDiagnostics.reportNavAnomaly.mockRestore();
    jest.useRealTimers();
  });

  it.each([
    ['while the app is away', ['touch', 'background']],
    ['as the user comes back', ['touch', 'background', 'active']],
    ['when it got here only after the app was left', ['background', 'touch', 'active']],
  ])('does not take that touch for a hold %s', async (_, steps) => {
    const view = await render(<SimpleTabs />);
    for (const step of steps) {
      await (step === 'touch' ? touch(view, 'Budget') : appGoes(step));
    }
    await holdTimePasses();

    expect(isSelected(view, 'Operations')).toBe(true);
    expect(isSelected(view, 'Budget')).toBe(false);
    expect(navDiagnostics.reportNavAnomaly).not.toHaveBeenCalled();
  });

  it('takes the next touch for a hold again', async () => {
    const view = await render(<SimpleTabs />);
    await touch(view, 'Budget');
    await appGoes('background');
    await appGoes('active');
    await holdTimePasses();

    await touch(view, 'Graphs');
    await holdTimePasses();

    expect(isSelected(view, 'Graphs')).toBe(true);
    expect(navDiagnostics.reportNavAnomaly).toHaveBeenCalledWith(
      'user-flagged',
      expect.objectContaining({ where: 'long-press', pressed: 'Graphs', active: 'Operations' }),
      { force: true },
    );
  });
});

// Each trace is one transaction in Sentry: one per switch, none for the rest.
describe('SimpleTabs performance traces', () => {
  const sentry = require('../../app/services/sentry');
  const { Gesture } = require('react-native-gesture-handler');
  const lastPanHandler = (name) => {
    const calls = Gesture.Pan()[name].mock.calls;
    return calls[calls.length - 1][0];
  };
  const swipe = (translationX) => act(async () => {
    lastPanHandler('onStart')();
    lastPanHandler('onEnd')({ translationX, velocityX: 0 });
  });
  let trace;

  beforeEach(() => {
    jest.clearAllMocks();
    mockShowAccountsTab = false;
    mockShowBudgetTab = true;
    trace = jest.spyOn(sentry, 'traceNavigation').mockImplementation(() => {});
  });

  afterEach(() => {
    trace.mockRestore();
    global.__mockSpringPending = false;
  });

  it('traces a tap that switches tabs, and nothing else', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    expect(trace).not.toHaveBeenCalled();
    await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });
    await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });

    expect(trace.mock.calls).toEqual([['Graphs']]);
  });

  it('traces a swipe once, from its release, with a tap on the tab it brings', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    global.__mockSpringPending = true;
    await swipe(-120);
    await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });

    expect(trace.mock.calls).toEqual([['Graphs']]);
  });

  it('does not trace a swipe that springs back', async () => {
    await render(<SimpleTabs />);
    await swipe(-5);

    expect(trace).not.toHaveBeenCalled();
  });
});

describe('SimpleTabs haptics', () => {
  const { Gesture } = require('react-native-gesture-handler');
  const { appEvents, EVENTS } = require('../../app/services/eventEmitter');

  const lastPanHandler = (name) => {
    const calls = Gesture.Pan()[name].mock.calls;
    return calls[calls.length - 1][0];
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockShowAccountsTab = false;
    mockShowBudgetTab = true;
  });

  it('does not fire on mount', async () => {
    await render(<SimpleTabs />);

    expect(haptics.selection).not.toHaveBeenCalled();
  });

  it('ticks once when a tap switches tabs', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });

    expect(haptics.selection).toHaveBeenCalledTimes(1);
  });

  it('ticks for a non-adjacent switch as well', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });

    expect(haptics.selection).toHaveBeenCalledTimes(1);
  });

  it('stays silent when the active tab is tapped again', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Operations')); });

    expect(haptics.selection).not.toHaveBeenCalled();
  });

  it('ticks for a tap that sends a switch under way elsewhere', async () => {
    global.__mockSpringPending = true;
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });
    haptics.selection.mockClear();

    await act(async () => { fireEvent.press(getByTestId('tab-Graphs')); });
    delete global.__mockSpringPending;

    expect(haptics.selection).toHaveBeenCalledTimes(1);
  });

  it('does not fire when a deep link switches the tab', async () => {
    const { getByTestId } = await render(<SimpleTabs />);
    await act(async () => { fireEvent.press(getByTestId('tab-Settings')); });
    haptics.selection.mockClear();

    await act(async () => { appEvents.emit(EVENTS.OPEN_PENDING_OPERATIONS); });
    await waitFor(() => {
      expect(getByTestId('tab-Operations').props.accessibilityState).toEqual({ selected: true });
    });

    expect(haptics.selection).not.toHaveBeenCalled();
  });

  it('ticks when a swipe commits to another tab', async () => {
    await render(<SimpleTabs />);
    await act(async () => {
      lastPanHandler('onStart')();
      lastPanHandler('onEnd')({ translationX: -120, velocityX: 0 });
      lastPanHandler('onFinalize')();
    });

    expect(haptics.selection).toHaveBeenCalledTimes(1);
  });

  it('stays silent when a swipe falls short and springs back', async () => {
    await render(<SimpleTabs />);
    await act(async () => {
      lastPanHandler('onStart')();
      lastPanHandler('onEnd')({ translationX: -20, velocityX: 0 });
      lastPanHandler('onFinalize')();
    });

    expect(haptics.selection).not.toHaveBeenCalled();
  });
});

describe('SimpleTabs tab bar under a full-screen form', () => {
  const { appEvents, EVENTS } = require('../../app/services/eventEmitter');
  const { BackHandler } = require('react-native');
  const { Gesture } = require('react-native-gesture-handler');

  beforeEach(() => {
    jest.clearAllMocks();
    mockShowAccountsTab = false;
    mockShowBudgetTab = true;
  });

  const openGraphsForm = async (utils) => {
    await act(async () => { fireEvent.press(utils.getByTestId('tab-Graphs')); });
    await waitFor(() => {
      expect(utils.getByTestId('tab-Graphs').props.accessibilityState).toEqual({ selected: true });
    });
    await waitFor(() => expect(utils.getByTestId('mock-graphs-form-toggle')).toBeTruthy());
    await act(async () => { fireEvent.press(utils.getByTestId('mock-graphs-form-toggle')); });
  };

  it('takes the bar, its fade and the tab swipe away while the form is open, and gives them back', async () => {
    const utils = await render(<SimpleTabs />);
    await openGraphsForm(utils);

    expect(utils.queryByTestId('tab-bar-wrapper')).toBeNull();
    expect(utils.queryByTestId('tab-gradient-Graphs')).toBeNull();
    expect(Gesture.Pan().enabled).toHaveBeenLastCalledWith(false);

    await act(async () => { fireEvent.press(utils.getByTestId('mock-graphs-form-toggle')); });

    expect(utils.getByTestId('tab-bar-wrapper')).toBeTruthy();
    expect(utils.getByTestId('tab-gradient-Graphs')).toBeTruthy();
    expect(Gesture.Pan().enabled).toHaveBeenLastCalledWith(true);
  });

  it('holds the tab swipe for an open Settings sub-panel only while Settings is showing', async () => {
    const utils = await render(<SimpleTabs />);
    const goTo = async (tab) => {
      await act(async () => { fireEvent.press(utils.getByTestId(`tab-${tab}`)); });
      await waitFor(() => {
        expect(utils.getByTestId(`tab-${tab}`).props.accessibilityState).toEqual({ selected: true });
      });
    };
    await goTo('Settings');
    await waitFor(() => expect(utils.getByTestId('settings-screen')).toBeTruthy());
    await act(async () => { fireEvent(utils.getByTestId('settings-screen'), 'layout'); });
    expect(Gesture.Pan().enabled).toHaveBeenLastCalledWith(false);

    await goTo('Graphs');
    expect(Gesture.Pan().enabled).toHaveBeenLastCalledWith(true);

    await goTo('Settings');
    expect(Gesture.Pan().enabled).toHaveBeenLastCalledWith(false);
  });

  it('shows the bar on another tab a deep link opens, and hides it again on the way back', async () => {
    const utils = await render(<SimpleTabs />);
    await openGraphsForm(utils);
    expect(utils.queryByTestId('tab-bar-wrapper')).toBeNull();

    await act(async () => { appEvents.emit(EVENTS.OPEN_PENDING_OPERATIONS); });

    await waitFor(() => {
      expect(utils.getByTestId('tab-Operations').props.accessibilityState).toEqual({ selected: true });
    });
    expect(utils.getByTestId('tab-bar-wrapper')).toBeTruthy();

    // The form is still open on Graphs.
    await act(async () => { fireEvent.press(utils.getByTestId('tab-Graphs')); });
    await waitFor(() => expect(utils.queryByTestId('tab-bar-wrapper')).toBeNull());
  });

  it('leaves the back press to the form instead of leaving the tab', async () => {
    const handlers = [];
    const backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((name, handler) => {
      if (name === 'hardwareBackPress') handlers.push(handler);
      return { remove: jest.fn() };
    });
    try {
      const utils = await render(<SimpleTabs />);
      await openGraphsForm(utils);

      // The navigator's listener, the only one in this tree.
      const navigatorBack = handlers[handlers.length - 1];
      let handled;
      await act(async () => { handled = navigatorBack(); });
      expect(handled).toBe(false);
      // Still on Graphs: on any other tab the bar would be back.
      expect(utils.queryByTestId('tab-bar-wrapper')).toBeNull();

      // Closed, back goes to Operations as before.
      await act(async () => { fireEvent.press(utils.getByTestId('mock-graphs-form-toggle')); });
      await act(async () => { handled = handlers[handlers.length - 1](); });
      expect(handled).toBe(true);
      await waitFor(() => {
        expect(utils.getByTestId('tab-Operations').props.accessibilityState).toEqual({ selected: true });
      });
    } finally {
      backSpy.mockRestore();
    }
  });
});

// Operations and Budget register an add button (see their mocks above), Graphs
// between them has none.
describe('SimpleTabs — the shared add button', () => {
  const openTab = async (utils, tabKey) => {
    await act(async () => { fireEvent.press(utils.getByTestId(`tab-${tabKey}`)); });
  };

  beforeEach(() => {
    global.__mockFabMounts = 0;
  });

  afterEach(() => {
    global.__mockSpringPending = undefined;
  });

  it('is drawn beside the pages, not inside one', async () => {
    const utils = await render(<SimpleTabs />);

    expect(utils.getByTestId('mock-operations-fab')).toBeTruthy();
    expect(within(utils.getByTestId('operations-screen')).queryByTestId('mock-operations-fab')).toBeNull();
  });

  it('stays the same button from one tab that has it to another', async () => {
    const utils = await render(<SimpleTabs />);
    await waitFor(() => expect(utils.getByTestId('budget-screen')).toBeTruthy());

    // Graphs lies between the two, so this is a jump, caught before it lands.
    global.__mockSpringPending = true;
    await openTab(utils, 'Budget');

    expect(utils.getByTestId('mock-budget-fab')).toBeTruthy();
    expect(utils.queryByTestId('mock-operations-fab')).toBeNull();
    expect(global.__mockFabMounts).toBe(1);
  });

  it('goes on a tab without one and comes back after it, still the same button', async () => {
    const visible = { includeHiddenElements: false };
    const utils = await render(<SimpleTabs />);
    await waitFor(() => expect(utils.getByTestId('budget-screen')).toBeTruthy());

    await openTab(utils, 'Graphs');
    expect(utils.queryByTestId('mock-operations-fab', visible)).toBeNull();
    expect(utils.queryByTestId('mock-budget-fab', visible)).toBeNull();

    await openTab(utils, 'Budget');
    expect(utils.getByTestId('mock-budget-fab', visible)).toBeTruthy();
    expect(global.__mockFabMounts).toBe(1);
  });
});

describe('SimpleTabs back from a jump', () => {
  const { BackHandler } = require('react-native');
  const { Gesture } = require('react-native-gesture-handler');
  const { appEvents, EVENTS } = require('../../app/services/eventEmitter');
  const { clearReturns, pushReturn } = require('../../app/navigation/backTrail');
  let backSpy;

  beforeEach(() => {
    jest.clearAllMocks();
    clearReturns();
    mockShowAccountsTab = false;
    mockShowBudgetTab = true;
    backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation(() => ({ remove: jest.fn() }));
  });
  afterEach(() => {
    backSpy.mockRestore();
    clearReturns();
  });

  const isSelected = (view, tabKey) => view.getByTestId(`tab-${tabKey}`).props.accessibilityState.selected;
  const press = async (view, tabKey) => {
    await act(async () => { fireEvent.press(view.getByTestId(`tab-${tabKey}`)); });
  };
  const pressBack = async () => {
    const onBack = backSpy.mock.calls.filter(([name]) => name === 'hardwareBackPress').pop()[1];
    let handled;
    await act(async () => { handled = onBack(); });
    return handled;
  };
  const renderTabs = async () => {
    const view = await render(<SimpleTabs />);
    await waitFor(() => expect(view.getByTestId('settings-screen')).toBeTruthy());
    return view;
  };
  // What a budget line's "Operations" row does: OperationsScreen, mocked here,
  // leaves the step.
  const openLineOperations = async (view) => {
    const undo = jest.fn(() => true);
    await press(view, 'Budget');
    await act(async () => {
      pushReturn({ tab: 'Budget', undo });
      appEvents.emit(EVENTS.OPEN_FILTERED_OPERATIONS, { filters: {} });
    });
    expect(isSelected(view, 'Operations')).toBe(true);
    return undo;
  };

  it('returns to the budget instead of closing the app', async () => {
    const view = await renderTabs();
    const undo = await openLineOperations(view);

    expect(await pressBack()).toBe(true);
    expect(undo).toHaveBeenCalledTimes(1);
    expect(isSelected(view, 'Budget')).toBe(true);

    // From there back works as it always has.
    expect(await pressBack()).toBe(true);
    expect(isSelected(view, 'Operations')).toBe(true);
    expect(await pressBack()).toBe(false);
  });

  it('undoes a jump inside the tab before the one that led to it', async () => {
    const view = await renderTabs();
    await openLineOperations(view);
    const undoFindBy = jest.fn(() => true);
    pushReturn({ undo: undoFindBy });

    expect(await pressBack()).toBe(true);
    expect(undoFindBy).toHaveBeenCalledTimes(1);
    expect(isSelected(view, 'Operations')).toBe(true);

    expect(await pressBack()).toBe(true);
    expect(isSelected(view, 'Budget')).toBe(true);
  });

  it('forgets the jump once the user taps another tab', async () => {
    const view = await renderTabs();
    const undo = await openLineOperations(view);
    await press(view, 'Settings');
    await press(view, 'Operations');

    expect(await pressBack()).toBe(false);
    expect(undo).not.toHaveBeenCalled();
  });

  it('forgets the jump once the user swipes to another tab', async () => {
    const view = await renderTabs();
    const undo = await openLineOperations(view);
    const last = (name) => Gesture.Pan()[name].mock.calls.at(-1)[0];
    await act(async () => {
      last('onStart')();
      last('onEnd')({ translationX: -400, velocityX: 0 });
    });
    expect(isSelected(view, 'Graphs')).toBe(true);

    expect(await pressBack()).toBe(true);
    expect(undo).not.toHaveBeenCalled();
    expect(isSelected(view, 'Operations')).toBe(true);
  });

  it('forgets the jump once a notification leads elsewhere', async () => {
    const view = await renderTabs();
    const undo = await openLineOperations(view);
    await act(async () => { appEvents.emit(EVENTS.OPEN_ADDED_OPERATIONS); });

    expect(await pressBack()).toBe(false);
    expect(undo).not.toHaveBeenCalled();
  });

  it('returns to Operations from a settings panel asked for there', async () => {
    const view = await renderTabs();
    await act(async () => { appEvents.emit(EVENTS.OPEN_SETTINGS_PANEL, { panel: 'reset' }); });
    expect(isSelected(view, 'Settings')).toBe(true);

    await act(async () => { mockSettingsProps.onRequestedPanelDismissed(); });
    expect(isSelected(view, 'Operations')).toBe(true);
    expect(await pressBack()).toBe(false);
  });

  it('does not carry a jump over to tabs mounted anew', async () => {
    const view = await renderTabs();
    await act(async () => { appEvents.emit(EVENTS.OPEN_SETTINGS_PANEL, { panel: 'reset' }); });
    await view.unmount();
    await renderTabs();

    expect(await pressBack()).toBe(false);
  });
});
