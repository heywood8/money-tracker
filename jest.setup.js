// --- Expo SDK 56 "winter" runtime compatibility (Jest 30) ---
// jest-expo's preset eagerly loads `expo/src/winter`, which installs WinterCG
// globals (URL, URLSearchParams, TextDecoder, structuredClone, DOMException, ...)
// as *lazy* getters that `require()` their implementation only on first access.
// Jest 30's stricter `throwIfBetweenTests` guard throws when such a `require()`
// fires asynchronously after a test's scope has closed, which otherwise crashes
// nearly every suite at import time ("trying to require a file outside of the
// scope of the test code"). Force each lazy winter global to resolve now, during
// setup (a valid require scope), so later accesses read a concrete value instead
// of triggering a between-tests `require()`.
for (const name of [
  'TextDecoder',
  'TextDecoderStream',
  'TextEncoderStream',
  'URL',
  'URLSearchParams',
  'DOMException',
  'structuredClone',
  '__ExpoImportMetaRegistry',
  'fetch',
]) {
  try {
    // Reading the property triggers the lazy getter -> require() within scope.
    // If it throws, the global is permanently set to `undefined` with no getter,
    // which is also fine: no between-tests require can fire afterwards.
    void global[name];
  } catch {
    // intentionally ignored
  }
}

// Provide a deterministic structuredClone fallback when the runtime lacks one.
if (typeof global.structuredClone === 'undefined') {
  global.structuredClone = (obj) => JSON.parse(JSON.stringify(obj));
}

// React Native provides requestIdleCallback/cancelIdleCallback globally, but the
// jest-expo test environment does not. Polyfill them so code that schedules idle
// work (replacing the deprecated InteractionManager) runs in tests.
// setImmediate matches how the now-replaced InteractionManager.runAfterInteractions
// scheduled its callbacks, so deferred work fires at the same point in the event loop.
if (typeof global.requestIdleCallback === 'undefined') {
  global.requestIdleCallback = (cb) =>
    setImmediate(() => cb({ didTimeout: false, timeRemaining: () => 50 }));
}
if (typeof global.cancelIdleCallback === 'undefined') {
  global.cancelIdleCallback = (id) => clearImmediate(id);
}

// Mock expo-clipboard
jest.mock('expo-clipboard', () => ({
  setStringAsync: jest.fn(() => Promise.resolve()),
  getStringAsync: jest.fn(() => Promise.resolve('')),
  setString: jest.fn(),
  getString: jest.fn(() => ''),
}), { virtual: true });

// Mock expo-sqlite with async methods
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(() => Promise.resolve({
    execAsync: jest.fn(() => Promise.resolve()),
    runAsync: jest.fn(() => Promise.resolve({ changes: 0, lastInsertRowId: 0 })),
    getFirstAsync: jest.fn(() => Promise.resolve(null)),
    getAllAsync: jest.fn(() => Promise.resolve([])),
    closeAsync: jest.fn(() => Promise.resolve()),
    withTransactionAsync: jest.fn((callback) => callback()),
    createCustomFunctionAsync: jest.fn(() => Promise.resolve()),
    createFunctionAsync: jest.fn(() => Promise.resolve()),
  })),
  openDatabaseSync: jest.fn(() => ({
    execSync: jest.fn(),
    runSync: jest.fn(),
    getFirstSync: jest.fn(),
    getAllSync: jest.fn(),
    closeSync: jest.fn(),
  })),
}));

// Mock Drizzle migrations
jest.mock('./drizzle/migrations', () => ({
  __esModule: true,
  default: {
    journal: {
      version: '7',
      dialect: 'sqlite',
      entries: [],
    },
    migrations: {},
  },
}));

// Mock drizzle-orm migrator
jest.mock('drizzle-orm/expo-sqlite/migrator', () => ({
  migrate: jest.fn(() => Promise.resolve()),
}));

// Mock drizzle-orm
jest.mock('drizzle-orm/expo-sqlite', () => ({
  drizzle: jest.fn((db, config) => {
    // Return a mock Drizzle instance with query builder methods
    return {
      select: jest.fn(() => ({
        from: jest.fn(() => ({
          where: jest.fn(() => ({
            limit: jest.fn(() => Promise.resolve([])),
            orderBy: jest.fn(() => Promise.resolve([])),
          })),
          orderBy: jest.fn(() => Promise.resolve([])),
          leftJoin: jest.fn(() => ({
            where: jest.fn(() => Promise.resolve([])),
          })),
          limit: jest.fn(() => Promise.resolve([])),
        })),
      })),
      insert: jest.fn(() => ({
        values: jest.fn(() => Promise.resolve()),
      })),
      update: jest.fn(() => ({
        set: jest.fn(() => ({
          where: jest.fn(() => Promise.resolve()),
        })),
      })),
      delete: jest.fn(() => ({
        where: jest.fn(() => Promise.resolve()),
      })),
    };
  }),
}));

// Mock drizzle-orm operators
jest.mock('drizzle-orm', () => {
  // Mock sql as a template literal function
  const sqlMock = jest.fn((strings, ...values) => {
    // Return a simple object representing the SQL query
    return { strings, values, sql: true };
  });
  sqlMock.raw = jest.fn((str) => str);

  return {
    eq: jest.fn((field, value) => ({ field, value, op: 'eq' })),
    and: jest.fn((...conditions) => ({ conditions, op: 'and' })),
    isNull: jest.fn((field) => ({ field, op: 'isNull' })),
    desc: jest.fn((field) => ({ field, direction: 'desc' })),
    asc: jest.fn((field) => ({ field, direction: 'asc' })),
    sql: sqlMock,
  };
});

// Mock react-native-uuid
jest.mock('react-native-uuid', () => ({
  v4: jest.fn(() => 'test-uuid-1234'),
}));

// Mock @sentry/react-native (native module). `wrap` must pass the component
// through unchanged so wrapped components still render normally in tests.
jest.mock('@sentry/react-native', () => ({
  init: jest.fn(),
  wrap: jest.fn((component) => component),
  captureException: jest.fn(),
  captureMessage: jest.fn(),
  startIdleNavigationSpan: jest.fn(),
  reactNativeTracingIntegration: jest.fn((options) => ({ name: 'ReactNativeTracing', options })),
  addBreadcrumb: jest.fn(),
  setTag: jest.fn(),
  setUser: jest.fn(),
  setExtra: jest.fn(),
  setContext: jest.fn(),
  logger: {
    trace: jest.fn(),
    debug: jest.fn(),
    info: jest.fn(),
    warn: jest.fn(),
    error: jest.fn(),
    fatal: jest.fn(),
  },
}));

// Mock expo-constants with no Sentry config by default, so Sentry is a no-op in
// tests. Individual tests can override expoConfig.extra via jest.resetModules.
jest.mock('expo-constants', () => ({
  __esModule: true,
  default: {
    expoConfig: { extra: {} },
  },
}));

// Mock Appearance API
jest.mock('react-native/Libraries/Utilities/Appearance', () => ({
  getColorScheme: jest.fn(() => 'light'),
  addChangeListener: jest.fn(() => ({
    remove: jest.fn(),
  })),
  removeChangeListener: jest.fn(),
}));

// Mock split context providers for tests that don't explicitly mock them
// These mocks provide the split contexts needed by the deprecated wrappers
jest.mock('./app/contexts/ThemeConfigContext', () => {
  const React = require('react');
  const PropTypes = require('prop-types');

  const ThemeConfigContext = React.createContext();

  function ThemeConfigProvider({ children }) {
    const value = {
      theme: 'light',
      colorScheme: 'light',
      setTheme: jest.fn(),
    };
    return React.createElement(ThemeConfigContext.Provider, { value }, children);
  }
  ThemeConfigProvider.propTypes = { children: PropTypes.node };

  return {
    ThemeConfigProvider,
    useThemeConfig: jest.fn(() => ({
      theme: 'light',
      colorScheme: 'light',
      setTheme: jest.fn(),
    })),
  };
});

// The live market quote (Google Finance) is a second network request behind
// every rate lookup. Tests that mock fetch for the central banks' answers would
// see it take their mocked responses, so it answers "no quote" unless a test
// opts in with jest.requireActual (see __tests__/services/marketRate.test.js).
jest.mock('./app/services/marketRate', () => ({
  ...jest.requireActual('./app/services/marketRate'),
  fetchMarketRate: jest.fn(async () => null),
  peekMarketRate: jest.fn(() => null),
  clearMarketRateCache: jest.fn(),
}));

// The phone's Material You palette (modules/penny-system-colors) has no native
// side under Jest, and its index imports `expo`, whose runtime then reaches for
// globals after a suite has torn down in every suite that imports a widget. No
// palette: the widgets draw in Penny's own theme. Tests that want one mock the
// module themselves (see __tests__/widgets/widgetColors.test.js).
jest.mock('./modules/penny-system-colors', () => ({ __esModule: true, default: null }));

// The keyboard's change of height (modules/penny-keyboard): no native side
// either. Sheets then follow React Native's own keyboard events alone.
jest.mock('./modules/penny-keyboard', () => ({ __esModule: true, default: null }));

jest.mock('./app/contexts/ThemeColorsContext', () => {
  const React = require('react');
  const PropTypes = require('prop-types');

  const ThemeColorsContext = React.createContext();

  const mockColors = {
    background: '#ffffff',
    surface: '#ffffff',
    primary: '#007AFF',
    text: '#111111',
    mutedText: '#666666',
    border: '#e6e6e6',
    danger: 'red',
  };

  function ThemeColorsProvider({ children }) {
    return React.createElement(ThemeColorsContext.Provider, { value: { colors: mockColors } }, children);
  }
  ThemeColorsProvider.propTypes = { children: PropTypes.node };

  return {
    ThemeColorsProvider,
    useThemeColors: jest.fn(() => ({ colors: mockColors })),
  };
});

jest.mock('./app/contexts/AccountsDataContext', () => {
  const React = require('react');
  const PropTypes = require('prop-types');

  const AccountsDataContext = React.createContext();

  function AccountsDataProvider({ children }) {
    const value = {
      accounts: [],
      visibleAccounts: [],
      hiddenAccounts: [],
      displayedAccounts: [],
      showHiddenAccounts: false,
      loading: false,
      error: null,
    };
    return React.createElement(AccountsDataContext.Provider, { value }, children);
  }
  AccountsDataProvider.propTypes = { children: PropTypes.node };

  return {
    AccountsDataProvider,
    useAccountsData: jest.fn(() => ({
      accounts: [],
      visibleAccounts: [],
      hiddenAccounts: [],
      displayedAccounts: [],
      showHiddenAccounts: false,
      loading: false,
      error: null,
    })),
  };
});

jest.mock('./app/contexts/AccountsActionsContext', () => {
  const React = require('react');
  const PropTypes = require('prop-types');

  const AccountsActionsContext = React.createContext();

  function AccountsActionsProvider({ children }) {
    const value = {
      addAccount: jest.fn(),
      updateAccount: jest.fn(),
      deleteAccount: jest.fn(),
      reloadAccounts: jest.fn(),
      reorderAccounts: jest.fn(),
      resetDatabase: jest.fn(),
      whenResetIsOver: jest.fn(() => Promise.resolve()),
      validateAccount: jest.fn(),
      getOperationCount: jest.fn(),
      toggleShowHiddenAccounts: jest.fn(),
    };
    return React.createElement(AccountsActionsContext.Provider, { value }, children);
  }
  AccountsActionsProvider.propTypes = { children: PropTypes.node };

  return {
    AccountsActionsProvider,
    useAccountsActions: jest.fn(() => ({
      addAccount: jest.fn(),
      updateAccount: jest.fn(),
      deleteAccount: jest.fn(),
      reloadAccounts: jest.fn(),
      reorderAccounts: jest.fn(),
      resetDatabase: jest.fn(),
      whenResetIsOver: jest.fn(() => Promise.resolve()),
      validateAccount: jest.fn(),
      getOperationCount: jest.fn(),
      toggleShowHiddenAccounts: jest.fn(),
    })),
  };
});

jest.mock('./app/contexts/CategoriesContext', () => {
  const React = require('react');
  const PropTypes = require('prop-types');

  const CategoriesContext = React.createContext();

  function CategoriesProvider({ children }) {
    const value = {
      categories: [],
      expandedIds: new Set(),
      loading: false,
      dataLoaded: false,
      saveError: null,
    };
    return React.createElement(CategoriesContext.Provider, { value }, children);
  }
  CategoriesProvider.propTypes = { children: PropTypes.node };

  return {
    CategoriesProvider,
    useCategories: jest.fn(() => ({
      categories: [],
      expandedIds: new Set(),
      loading: false,
      dataLoaded: false,
      saveError: null,
    })),
  };
});

jest.mock('./app/contexts/OperationsDataContext', () => {
  const React = require('react');
  const PropTypes = require('prop-types');

  const OperationsDataContext = React.createContext();

  function OperationsDataProvider({ children }) {
    const value = {
      operations: [],
      loading: false,
      loadingMore: false,
      loadingNewer: false,
      hasMoreOperations: false,
      hasNewerOperations: false,
      activeFilters: {
        types: [],
        accountIds: [],
        categoryIds: [],
        searchText: '',
        dateRange: { startDate: null, endDate: null },
        amountRange: { min: null, max: null },
      },
      filtersActive: false,
      searchState: {
        text: '',
        types: [],
        accountIds: [],
        categoryIds: [],
        dateRange: { startDate: null, endDate: null },
        amountRange: { min: null, max: null },
      },
      hasActiveSearch: false,
      getSearchFilterCount: jest.fn(() => 0),
    };
    return React.createElement(OperationsDataContext.Provider, { value }, children);
  }
  OperationsDataProvider.propTypes = { children: PropTypes.node };

  return {
    OperationsDataProvider,
    useOperationsData: jest.fn(() => ({
      operations: [],
      loading: false,
      loadingMore: false,
      loadingNewer: false,
      hasMoreOperations: false,
      hasNewerOperations: false,
      activeFilters: {
        types: [],
        accountIds: [],
        categoryIds: [],
        searchText: '',
        dateRange: { startDate: null, endDate: null },
        amountRange: { min: null, max: null },
      },
      filtersActive: false,
      searchState: {
        text: '',
        types: [],
        accountIds: [],
        categoryIds: [],
        dateRange: { startDate: null, endDate: null },
        amountRange: { min: null, max: null },
      },
      hasActiveSearch: false,
      getSearchFilterCount: jest.fn(() => 0),
    })),
  };
});

jest.mock('./app/contexts/OperationsActionsContext', () => {
  const React = require('react');
  const PropTypes = require('prop-types');

  const OperationsActionsContext = React.createContext();

  function OperationsActionsProvider({ children }) {
    const value = {
      addOperation: jest.fn(),
      updateOperation: jest.fn(),
      deleteOperation: jest.fn(),
      validateOperation: jest.fn(),
      getOperationsByAccount: jest.fn(),
      getOperationsByCategory: jest.fn(),
      getOperationsByDateRange: jest.fn(),
      reloadOperations: jest.fn(),
      loadMoreOperations: jest.fn(),
      loadNewerOperations: jest.fn(),
      loadInitialOperations: jest.fn(),
      jumpToDate: jest.fn(),
      reportListAtTop: jest.fn(),
      updateFilters: jest.fn(),
      clearFilters: jest.fn(),
      getActiveFilterCount: jest.fn(() => 0),
      setSearchText: jest.fn(),
      updateSearchFilters: jest.fn(),
      clearAllSearch: jest.fn(),
    };
    return React.createElement(OperationsActionsContext.Provider, { value }, children);
  }
  OperationsActionsProvider.propTypes = { children: PropTypes.node };

  return {
    OperationsActionsProvider,
    useOperationsActions: jest.fn(() => ({
      addOperation: jest.fn(),
      updateOperation: jest.fn(),
      deleteOperation: jest.fn(),
      validateOperation: jest.fn(),
      getOperationsByAccount: jest.fn(),
      getOperationsByCategory: jest.fn(),
      getOperationsByDateRange: jest.fn(),
      reloadOperations: jest.fn(),
      loadMoreOperations: jest.fn(),
      loadNewerOperations: jest.fn(),
      loadInitialOperations: jest.fn(),
      jumpToDate: jest.fn(),
      reportListAtTop: jest.fn(),
      updateFilters: jest.fn(),
      clearFilters: jest.fn(),
      getActiveFilterCount: jest.fn(() => 0),
      setSearchText: jest.fn(),
      updateSearchFilters: jest.fn(),
      clearAllSearch: jest.fn(),
    })),
  };
});

// Mock DateTimePicker
jest.mock('@react-native-community/datetimepicker', () => {
  const React = require('react');
  return {
    __esModule: true,
    default: () => React.createElement('DateTimePicker'),
  };
});

// Mock victory-native (Victory Native XL) — it is Skia/Reanimated-powered and
// has no jsdom-friendly runtime, so we stub the chart primitives. `virtual: true`
// because the native package is not resolvable in the Jest environment.
jest.mock(
  'victory-native',
  () => {
    const React = require('react');
    const { View } = require('react-native');
    // Render functions read points[yKey]; a proxy keeps any key access safe.
    const pointsProxy = new Proxy({}, { get: () => [] });
    const chartBounds = { left: 0, right: 300, top: 0, bottom: 200 };
    // eslint-disable-next-line react/prop-types
    const CartesianChart = ({ children }) =>
      React.createElement(
        View,
        { testID: 'cartesian-chart' },
        typeof children === 'function'
          ? children({ points: pointsProxy, chartBounds })
          : children,
      );
    // eslint-disable-next-line react/prop-types
    const PolarChart = ({ children }) =>
      React.createElement(
        View,
        { testID: 'polar-chart' },
        typeof children === 'function' ? null : children,
      );
    // eslint-disable-next-line react/prop-types
    const Line = ({ color }) => React.createElement(View, { testID: 'vn-line', color });
    // Fill colours are forwarded so tests can assert which colour a series got;
    // everything else about the real primitives is irrelevant under Jest.
    // eslint-disable-next-line react/prop-types
    const Bar = ({ color }) => React.createElement(View, { testID: 'vn-bar', color });
    const Area = () => React.createElement(View, { testID: 'vn-area' });
    const AreaRange = () => React.createElement(View, { testID: 'vn-area-range' });
    const StackedArea = () => React.createElement(View, { testID: 'vn-stacked-area' });
    // eslint-disable-next-line react/prop-types
    const StackedBar = ({ colors }) => React.createElement(View, { testID: 'vn-stacked-bar', colors });
    const Scatter = () => React.createElement(View, { testID: 'vn-scatter' });
    // eslint-disable-next-line react/prop-types
    const BarGroup = ({ children }) =>
      React.createElement(View, { testID: 'vn-bar-group' }, children);
    // eslint-disable-next-line react/prop-types
    const BarGroupBar = ({ color }) => React.createElement(View, { testID: 'vn-bar-group-bar', color });
    BarGroupBar.displayName = 'BarGroup.Bar';
    BarGroup.Bar = BarGroupBar;
    // Gesture state stubs: components read `.value` off Reanimated shared values,
    // so every axis slot has to be an object with a `value` field.
    const shared = (v) => ({ value: v });
    const pressAxis = () => ({ value: shared(0), position: shared(0) });
    const Pie = {
      // eslint-disable-next-line react/prop-types
      Chart: ({ children }) =>
        React.createElement(
          View,
          { testID: 'vn-pie' },
          typeof children === 'function' ? null : children,
        ),
      Slice: () => null,
      SliceAngularInset: () => null,
      Label: () => null,
    };
    return {
      __esModule: true,
      CartesianChart,
      PolarChart,
      Line,
      Bar,
      BarGroup,
      StackedBar,
      Area,
      AreaRange,
      StackedArea,
      Scatter,
      Pie,
      useChartPressState: () => ({
        state: {
          x: pressAxis(),
          // Charts index y by series key; a proxy keeps arbitrary keys safe.
          y: new Proxy({}, { get: () => pressAxis() }),
          matchedIndex: shared(-1),
          isActive: shared(false),
        },
        isActive: false,
      }),
      useChartTransformState: () => ({
        state: {
          panActive: shared(false),
          zoomActive: shared(false),
          origin: shared({ x: 0, y: 0 }),
          matrix: shared(null),
          offset: shared(null),
        },
      }),
      useLinePath: () => ({ path: '' }),
      useAreaPath: () => ({ path: '' }),
    };
  },
  { virtual: true },
);

// Mock @shopify/react-native-skia — native Skia bindings are unavailable under
// Jest. `virtual: true` because the package is not installed in this environment.
jest.mock(
  '@shopify/react-native-skia',
  () => ({
    __esModule: true,
    useFont: () => null,
    matchFont: () => ({ getSize: () => 12, getTextWidth: () => 0 }),
    Skia: { Font: () => null },
    Circle: 'SkCircle',
    Path: 'SkPath',
    Group: 'SkGroup',
    Text: 'SkText',
    Canvas: 'SkCanvas',
    Line: 'SkLine',
    Rect: 'SkRect',
    RoundedRect: 'SkRoundedRect',
    Paint: 'SkPaint',
    DashPathEffect: 'SkDashPathEffect',
    LinearGradient: 'SkLinearGradient',
    BlurMask: 'SkBlurMask',
    vec: (x, y) => ({ x, y }),
    // Nothing is drawn: the callback would need the native canvas.
    createPicture: () => null,
    Picture: 'SkPicture',
    FillType: { Winding: 0, EvenOdd: 1 },
    PaintStyle: { Fill: 0, Stroke: 1 },
    TileMode: { Clamp: 0 },
    rect: (x, y, width, height) => ({ x, y, width, height }),
  }),
  { virtual: true },
);

// Mock react-native-reanimated. Victory Native XL's gesture state is built on
// shared values, so chart components read/derive them; under Jest we only need
// the values to be plain `{ value }` boxes and the worklet helpers to be
// synchronous no-ops. `virtual: true` because the native package is not
// resolvable in the Jest environment.
jest.mock(
  'react-native-reanimated',
  () => {
    const shared = (v) => ({ value: v });
    return {
      __esModule: true,
      default: {},
      useSharedValue: shared,
      useDerivedValue: (fn) => {
        try {
          return shared(typeof fn === 'function' ? fn() : undefined);
        } catch {
          return shared(undefined);
        }
      },
      useAnimatedReaction: () => {},
      useAnimatedStyle: (fn) => (typeof fn === 'function' ? fn() : {}),
      runOnJS: (fn) => fn,
      withTiming: (v) => v,
      withSpring: (v) => v,
    };
  },
  { virtual: true },
);

// Mock react-native-svg
jest.mock('react-native-svg', () => ({
  __esModule: true,
  default: 'Svg',
  Svg: 'Svg',
  Circle: 'Circle',
  Line: 'Line',
  Rect: 'Rect',
  Path: 'Path',
  G: 'G',
  Text: 'Text',
  Defs: 'Defs',
  LinearGradient: 'LinearGradient',
  RadialGradient: 'RadialGradient',
  Stop: 'Stop',
}));

// Mock ViewConfigIgnore to avoid Flow syntax issues
jest.mock('react-native/Libraries/NativeComponent/ViewConfigIgnore', () => ({
  ConditionallyIgnoredEventHandlers: (value) => value,
  DynamicallyInjectedByGestureHandler: (value) => value,
}));

// Mock react-native-gesture-handler
jest.mock('react-native-gesture-handler', () => {
  const View = require('react-native/Libraries/Components/View/View');
  const React = require('react');

  const PropTypes = require('prop-types');

  const { View: RNView } = require('react-native');

  const GestureDetector = ({ children }) => React.createElement(RNView, {}, children);
  GestureDetector.propTypes = { children: PropTypes.node };

  const SwipeableMock = ({ children, renderRightActions }) => {
    const rightActions = renderRightActions ? renderRightActions() : null;
    return React.createElement(RNView, {}, children, rightActions);
  };
  SwipeableMock.propTypes = { children: PropTypes.node, renderRightActions: PropTypes.func };

  const Gesture = {
    Pan: jest.fn(() => ({
      onStart: jest.fn().mockReturnThis(),
      onUpdate: jest.fn().mockReturnThis(),
      onEnd: jest.fn().mockReturnThis(),
      onFinalize: jest.fn().mockReturnThis(),
      runOnJS: jest.fn().mockReturnThis(),
      enabled: jest.fn().mockReturnThis(),
      shouldCancelWhenOutside: jest.fn().mockReturnThis(),
      activeOffsetX: jest.fn().mockReturnThis(),
      activeOffsetY: jest.fn().mockReturnThis(),
      failOffsetX: jest.fn().mockReturnThis(),
      failOffsetY: jest.fn().mockReturnThis(),
      minDistance: jest.fn().mockReturnThis(),
      minPointers: jest.fn().mockReturnThis(),
      maxPointers: jest.fn().mockReturnThis(),
      blocksExternalGesture: jest.fn().mockReturnThis(),
      simultaneousWithExternalGesture: jest.fn().mockReturnThis(),
      requireExternalGestureToFail: jest.fn().mockReturnThis(),
    })),
    Tap: jest.fn(() => ({
      onStart: jest.fn().mockReturnThis(),
      onEnd: jest.fn().mockReturnThis(),
      onFinalize: jest.fn().mockReturnThis(),
      enabled: jest.fn().mockReturnThis(),
      numberOfTaps: jest.fn().mockReturnThis(),
      maxDuration: jest.fn().mockReturnThis(),
    })),
    LongPress: jest.fn(() => ({
      onStart: jest.fn().mockReturnThis(),
      onEnd: jest.fn().mockReturnThis(),
      onFinalize: jest.fn().mockReturnThis(),
      enabled: jest.fn().mockReturnThis(),
      minDuration: jest.fn().mockReturnThis(),
    })),
    Pinch: jest.fn(() => ({
      onStart: jest.fn().mockReturnThis(),
      onUpdate: jest.fn().mockReturnThis(),
      onEnd: jest.fn().mockReturnThis(),
      onFinalize: jest.fn().mockReturnThis(),
      runOnJS: jest.fn().mockReturnThis(),
      enabled: jest.fn().mockReturnThis(),
    })),
    Native: jest.fn(() => ({
      enabled: jest.fn().mockReturnThis(),
      blocksExternalGesture: jest.fn().mockReturnThis(),
      simultaneousWithExternalGesture: jest.fn().mockReturnThis(),
      requireExternalGestureToFail: jest.fn().mockReturnThis(),
    })),
    Simultaneous: jest.fn((...gestures) => ({ gestures })),
    Exclusive: jest.fn((...gestures) => ({ gestures })),
    Race: jest.fn((...gestures) => ({ gestures })),
  };

  return {
    Swipeable: SwipeableMock,
    DrawerLayout: View,
    State: {},
    ScrollView: View,
    Slider: View,
    Switch: View,
    TextInput: View,
    ToolbarAndroid: View,
    ViewPagerAndroid: View,
    DrawerLayoutAndroid: View,
    WebView: View,
    NativeViewGestureHandler: View,
    TapGestureHandler: View,
    FlingGestureHandler: View,
    ForceTouchGestureHandler: View,
    LongPressGestureHandler: View,
    PanGestureHandler: View,
    PinchGestureHandler: View,
    RotationGestureHandler: View,
    RawButton: View,
    BaseButton: View,
    RectButton: View,
    BorderlessButton: View,
    FlatList: View,
    gestureHandlerRootHOC: jest.fn(component => component),
    Directions: {},
    // RNView, not the internal Libraries/.../View require above — that path
    // resolves to a module object under RN 0.85 and breaks as an element type.
    GestureHandlerRootView: RNView,
    GestureDetector,
    Gesture,
  };
});

// Mock react-native-paper components used in ListCard
jest.mock('react-native-paper', () => {
  const React = require('react');
  const { View, Text, TouchableOpacity } = require('react-native');
  const PropTypes = require('prop-types');

  const Card = ({ children, style, mode, ...props }) => React.createElement(View, { style, ...props }, children);
  Card.propTypes = {
    children: PropTypes.node,
    style: PropTypes.any,
    mode: PropTypes.string,
  };

  const TouchableRipple = ({ children, onPress, onLongPress, style, ...props }) =>
    React.createElement(TouchableOpacity, { onPress, onLongPress, style, ...props }, children);
  TouchableRipple.propTypes = {
    children: PropTypes.node,
    onPress: PropTypes.func,
    onLongPress: PropTypes.func,
    style: PropTypes.any,
  };

  const Portal = ({ children }) => children;
  Portal.propTypes = { children: PropTypes.node };

  const Modal = ({ children, visible, ...props }) => visible ? React.createElement(View, props, children) : null;
  Modal.propTypes = { children: PropTypes.node, visible: PropTypes.bool };

  const { TextInput: RNTextInput } = require('react-native');
  const TextInput = ({ label, mode, theme, error, ...props }) => React.createElement(RNTextInput, props);  
  TextInput.propTypes = {
    children: PropTypes.node,
    label: PropTypes.string,
    mode: PropTypes.string,
    theme: PropTypes.object,
    error: PropTypes.bool,
  };

  const Button = ({ children, onPress, ...props }) => React.createElement(TouchableOpacity, { onPress, ...props }, children);
  Button.propTypes = { children: PropTypes.node, onPress: PropTypes.func };

  const FAB = ({ onPress, icon, label, ...props }) => React.createElement(TouchableOpacity, { onPress, ...props });
  FAB.propTypes = { onPress: PropTypes.func, icon: PropTypes.string, label: PropTypes.oneOfType([PropTypes.string, PropTypes.number]) };

  const Switch = ({ value, onValueChange, ...props }) => React.createElement(View, props);
  Switch.propTypes = { value: PropTypes.bool, onValueChange: PropTypes.func };

  const Provider = ({ children }) => children;
  Provider.propTypes = { children: PropTypes.node };

  const PaperText = ({ children, style, ...props }) => React.createElement(Text, { style, ...props }, children);
  PaperText.propTypes = { children: PropTypes.node, style: PropTypes.any };

  const Snackbar = ({ children, visible, onDismiss, duration, style, ...props }) =>
    visible ? React.createElement(View, { style, ...props }, React.createElement(Text, {}, children)) : null;
  Snackbar.propTypes = { children: PropTypes.node, visible: PropTypes.bool, onDismiss: PropTypes.func, duration: PropTypes.number, style: PropTypes.any };

  // Renders the anchor always and the menu items only while "open", so tests can
  // press the anchor to open and then press an item.
  const Menu = ({ visible, onDismiss, anchor, children, ...props }) =>
    React.createElement(View, props, anchor, visible ? children : null);
  Menu.propTypes = {
    visible: PropTypes.bool,
    onDismiss: PropTypes.func,
    anchor: PropTypes.node,
    children: PropTypes.node,
  };
  const MenuItem = ({ onPress, title, leadingIcon, ...props }) =>
    React.createElement(TouchableOpacity, { onPress, ...props }, React.createElement(Text, {}, title));
  MenuItem.propTypes = { onPress: PropTypes.func, title: PropTypes.node, leadingIcon: PropTypes.string };
  Menu.Item = MenuItem;

  return {
    Card,
    TouchableRipple,
    Portal,
    Modal,
    Text: PaperText,
    TextInput,
    Button,
    FAB,
    ActivityIndicator: View,
    Divider: View,
    Switch,
    Provider,
    Snackbar,
    Menu,
  };
});

// Mock @expo/vector-icons
// Prefixed with `mock` so jest permits referencing it inside jest.mock factories.
const mockCreateVectorIcon = () => {
  const React = require('react');
  const { Text } = require('react-native');
  const PropTypes = require('prop-types');

  const MockIcon = ({ name, size, color, testID, ...props }) =>
    React.createElement(Text, { ...props, testID: testID || `icon-${name}`, name, size, color }, name);
  MockIcon.propTypes = {
    name: PropTypes.string,
    size: PropTypes.number,
    color: PropTypes.string,
    testID: PropTypes.string,
  };
  return MockIcon;
};

// Barrel entry point (kept for any test importing named families directly).
jest.mock('@expo/vector-icons', () => {
  const MockIcon = mockCreateVectorIcon();
  return {
    MaterialCommunityIcons: MockIcon,
    Ionicons: MockIcon,
    FontAwesome: MockIcon,
    Feather: MockIcon,
    MaterialIcons: MockIcon,
  };
});

// Per-family subpath entry points. App code imports these directly so the
// bundle no longer pulls in every icon font via the barrel (issue #1340).
jest.mock('@expo/vector-icons/MaterialCommunityIcons', () => ({
  __esModule: true,
  default: mockCreateVectorIcon(),
}));
jest.mock('@expo/vector-icons/Ionicons', () => ({
  __esModule: true,
  default: mockCreateVectorIcon(),
}));

// Mock react-native-safe-area-context
jest.mock('react-native-safe-area-context', () => {
  const React = require('react');
  const PropTypes = require('prop-types');
  const insets = { top: 0, right: 0, bottom: 0, left: 0 };
  const SafeAreaProvider = ({ children }) => children;
  SafeAreaProvider.propTypes = { children: PropTypes.node };
  return {
    SafeAreaProvider,
    SafeAreaView: ({ children }) => children,
    useSafeAreaInsets: () => insets,
    SafeAreaConsumer: ({ children }) => children(insets),
  };
});

// Mock react-native-draggable-flatlist
jest.mock('react-native-draggable-flatlist', () => {
  const React = require('react');
  const { FlatList, ScrollView } = require('react-native');
  const Draggable = (props) => React.createElement(FlatList, props);
  return {
    __esModule: true,
    default: Draggable,
    NestableDraggableFlatList: Draggable,
    NestableScrollContainer: (props) => React.createElement(ScrollView, props),
    useOnCellActiveAnimation: () => ({ isActive: false, onActiveAnim: { value: 0 } }),
  };
});

// Mock number-flow-react-native. Its digits roll on Reanimated wheels, which
// the Reanimated mock below cannot drive, so under Jest a NumberFlow is the
// text it settles on (formatted as the library formats it). A jest.fn, so a
// test can read the props it was last given (`animated`, `continuous`).
jest.mock('number-flow-react-native', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const NumberFlow = jest.fn(({ value, format, locales, prefix = '', suffix = '', style }) => {
    const text = `${prefix}${new Intl.NumberFormat(locales, format).format(value)}${suffix}`;
    return React.createElement(Text, { style, accessibilityLabel: text }, text);
  });
  return { __esModule: true, NumberFlow };
});

// Mock react-native-worklets
jest.mock('react-native-worklets', () => ({
  useSharedValue: jest.fn((value) => ({ value })),
  useWorklet: jest.fn((fn) => fn),
  createWorklet: jest.fn((fn) => fn),
  runOnJS: jest.fn((fn) => fn),
  runOnUI: jest.fn((fn) => fn),
}));

// Mock react-native-reanimated
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View, Text, Image, ScrollView } = require('react-native');

  // Layout animation builders are chainable and every method returns the
  // builder, so one self-returning object stands in for the whole family.
  const layoutAnimationMock = () => {
    const o = {};
    for (const method of ['duration', 'easing', 'delay', 'springify', 'withInitialValues', 'reduceMotion', 'withCallback']) {
      o[method] = jest.fn(() => o);
    }
    return o;
  };

  return {
    __esModule: true,
    default: {
      View,
      Text,
      Image,
      ScrollView,
      createAnimatedComponent: (Component) => Component,
    },
    // One box for the component's life, as in the library: a new one per render
    // re-runs every effect that depends on it.
    useSharedValue: jest.fn((value) => React.useState(() => ({ value }))[0]),
    makeMutable: jest.fn((value) => ({ value })),
    useAnimatedStyle: jest.fn((fn) => ({})),
    useDerivedValue: jest.fn((fn) => ({ value: fn() })),
    useAnimatedProps: jest.fn(() => ({})),
    useAnimatedScrollHandler: jest.fn(() => () => {}),
    useAnimatedGestureHandler: jest.fn(() => () => {}),
    useAnimatedReaction: jest.fn(),
    // Callable, as in the library: calling it with a view attaches the ref.
    useAnimatedRef: jest.fn(() => React.useState(() => (
      Object.assign(jest.fn(), { current: null })
    ))[0]),
    useScrollOffset: jest.fn(() => React.useState(() => ({ value: 0 }))[0]),
    scrollTo: jest.fn(),
    // Reanimated reads the OS reduced-motion setting at startup and returns it
    // synchronously; under test there is no such setting, so components get the
    // animated path unless a test says otherwise.
    useReducedMotion: jest.fn(() => false),
    useWorkletCallback: jest.fn((fn) => fn),
    // Both arrive at once, and say so: what waits for an animation to end (a sheet
    // that tells its host only after it has left) runs in tests too.
    withTiming: jest.fn((value, _config, onEnd) => { onEnd?.(true); return value; }),
    withSpring: jest.fn((value, _config, onEnd) => { onEnd?.(true); return value; }),
    withDecay: jest.fn((value) => value),
    withDelay: jest.fn((delay, value) => value),
    withRepeat: jest.fn((value) => value),
    withSequence: jest.fn((...values) => values[0]),
    cancelAnimation: jest.fn(),
    runOnJS: jest.fn((fn) => fn),
    runOnUI: jest.fn((fn) => fn),
    createWorklet: jest.fn((fn) => fn),
    Easing: {
      linear: jest.fn(),
      ease: jest.fn(),
      quad: jest.fn(),
      cubic: jest.fn(),
      sin: jest.fn(),
      back: jest.fn(() => jest.fn()),
      bezier: jest.fn(() => jest.fn()),
      in: jest.fn((easing) => easing),
      out: jest.fn((easing) => easing),
      inOut: jest.fn((easing) => easing),
    },
    Extrapolation: {
      CLAMP: 'clamp',
      EXTEND: 'extend',
      IDENTITY: 'identity',
    },
    interpolate: jest.fn((value, input, output) => output[0]),
    interpolateColor: jest.fn((value, input, output) => output[0]),
    Keyframe: class Keyframe {
      duration(ms) { return this; }
      delay(ms) { return this; }
      withCallback(callback) { return this; }
    },
    FadeIn: layoutAnimationMock(),
    FadeOut: layoutAnimationMock(),
    FadeInDown: layoutAnimationMock(),
    FadeInUp: layoutAnimationMock(),
    FadeInRight: layoutAnimationMock(),
    FadeInLeft: layoutAnimationMock(),
    SlideInRight: layoutAnimationMock(),
    SlideInLeft: layoutAnimationMock(),
    SlideOutLeft: layoutAnimationMock(),
    SlideOutRight: layoutAnimationMock(),
    LinearTransition: layoutAnimationMock(),
    // Reanimated resolves 'system' against the OS accessibility setting at
    // runtime; under test there is no such setting, so the enum just needs to
    // carry stable values for the components that pass it through.
    ReduceMotion: {
      System: 'system',
      Always: 'always',
      Never: 'never',
    },
    SharedValue: class SharedValue {
      constructor(value) { this.value = value; }
    },
  };
});

// Mock @react-native-google-signin/google-signin
jest.mock('@react-native-google-signin/google-signin', () => ({
  GoogleSignin: {
    configure: jest.fn(),
    hasPlayServices: jest.fn().mockResolvedValue(true),
    signIn: jest.fn().mockResolvedValue({ type: 'success', data: { user: { email: 'test@example.com', name: 'Test User' } } }),
    signInSilently: jest.fn().mockResolvedValue({ type: 'success', data: { user: { email: 'test@example.com' } } }),
    getTokens: jest.fn().mockResolvedValue({ accessToken: 'test-access-token', idToken: 'test-id-token' }),
    hasPreviousSignIn: jest.fn().mockReturnValue(false),
    signOut: jest.fn().mockResolvedValue(undefined),
    revokeAccess: jest.fn().mockResolvedValue(undefined),
  },
  statusCodes: {
    SIGN_IN_CANCELLED: 'SIGN_IN_CANCELLED',
    IN_PROGRESS: 'IN_PROGRESS',
    PLAY_SERVICES_NOT_AVAILABLE: 'PLAY_SERVICES_NOT_AVAILABLE',
    SIGN_IN_REQUIRED: 'SIGN_IN_REQUIRED',
  },
}));

// Mock expo-local-authentication
jest.mock('expo-local-authentication', () => ({
  hasHardwareAsync: jest.fn(() => Promise.resolve(true)),
  isEnrolledAsync: jest.fn(() => Promise.resolve(true)),
  authenticateAsync: jest.fn(() => Promise.resolve({ success: true })),
}));

// Mock expo-notifications. Local notifications only — defaults grant permission
// and resolve happily. Individual tests override via
// require('expo-notifications').<fn>.mockResolvedValueOnce(...).
jest.mock('expo-notifications', () => ({
  setNotificationHandler: jest.fn(),
  setNotificationChannelAsync: jest.fn(() => Promise.resolve(null)),
  getPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted', granted: true })),
  requestPermissionsAsync: jest.fn(() => Promise.resolve({ status: 'granted', granted: true })),
  scheduleNotificationAsync: jest.fn(() => Promise.resolve('test-notification-id')),
  dismissNotificationAsync: jest.fn(() => Promise.resolve()),
  setNotificationCategoryAsync: jest.fn(() => Promise.resolve(null)),
  registerTaskAsync: jest.fn(() => Promise.resolve()),
  addNotificationResponseReceivedListener: jest.fn(() => ({ remove: jest.fn() })),
  getLastNotificationResponseAsync: jest.fn(() => Promise.resolve(null)),
  clearLastNotificationResponse: jest.fn(),
  AndroidImportance: {
    MIN: 1, LOW: 2, DEFAULT: 3, HIGH: 4, MAX: 5, NONE: 0, UNSPECIFIED: -1000,
  },
}));

// Mock expo-task-manager. defineTask is a no-op collector; registration lookups
// default to "not registered".
jest.mock('expo-task-manager', () => ({
  defineTask: jest.fn(),
  isTaskRegisteredAsync: jest.fn(() => Promise.resolve(false)),
  unregisterTaskAsync: jest.fn(() => Promise.resolve()),
}));

// Mock expo-background-task. Status defaults to Available so registration paths
// run in tests.
jest.mock('expo-background-task', () => ({
  registerTaskAsync: jest.fn(() => Promise.resolve()),
  unregisterTaskAsync: jest.fn(() => Promise.resolve()),
  getStatusAsync: jest.fn(() => Promise.resolve(2)),
  BackgroundTaskStatus: { Restricted: 1, Available: 2 },
  BackgroundTaskResult: { Success: 1, Failed: 2 },
}));

// Mock expo-haptics. The app only reaches it through app/services/haptics.js,
// which calls performAndroidHapticsAsync; tests assert on that mock (or mock the
// wrapper itself). AndroidHaptics mirrors the real enum's string values.
jest.mock('expo-haptics', () => ({
  performAndroidHapticsAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  AndroidHaptics: {
    Confirm: 'confirm',
    Reject: 'reject',
    Context_Click: 'context-click',
    Long_Press: 'long-press',
    Virtual_Key: 'virtual-key',
    Keyboard_Tap: 'keyboard-tap',
    Clock_Tick: 'clock-tick',
    Segment_Tick: 'segment-tick',
  },
  ImpactFeedbackStyle: {
    Light: 'light', Medium: 'medium', Heavy: 'heavy', Soft: 'soft', Rigid: 'rigid',
  },
  NotificationFeedbackType: { Success: 'success', Warning: 'warning', Error: 'error' },
}));

// Suppress console.error and console.warn during tests to reduce noise
// This prevents expected errors from cluttering test output with red text
const originalConsoleError = console.error;
const originalConsoleWarn = console.warn;
const originalConsoleLog = console.log;

beforeAll(() => {
  console.error = (...args) => {
    // Filter out expected error patterns that are part of normal test behavior
    // Combine all arguments into a single string for pattern matching
    const message = args.map(arg => 
      typeof arg === 'object' ? JSON.stringify(arg) : String(arg),
    ).join(' ');
    
    const suppressedPatterns = [
      // Database and service layer errors (from AccountsDB, etc.)
      'Failed to',
      // Error messages used in tests
      'Database error',
      'Insert failed',
      'Update failed',
      'Delete failed',
      'Query failed',
      'Load failed',
      'Add failed',
      'Create failed',
      'Reload failed',
      'not found',
      'Division by zero',
      // React warnings during async tests
      'Warning: An update to',
      'Warning: Cannot update',
      'act(...)',
      // Error Boundary messages (expected during testing)
      'Error Boundary',
      'ErrorBoundary',
      'Element type is invalid',
      'Check the render method',
      'React will try to recreate',
      'The above error occurred',
    ];
    
    const shouldSuppress = suppressedPatterns.some(pattern => 
      message.includes(pattern),
    );
    
    if (!shouldSuppress) {
      originalConsoleError.apply(console, args);
    }
  };

  console.warn = (...args) => {
    const message = args.map(arg =>
      typeof arg === 'object' ? JSON.stringify(arg) : String(arg),
    ).join(' ');
    
    const suppressedPatterns = [
      'act(...)',
      'Warning:',
      'not found',
      'skipping',
      'Failed to checkpoint database',
      'dynamic import callback',
      'experimental-vm-modules',
    ];
    
    const shouldSuppress = suppressedPatterns.some(pattern =>
      message.includes(pattern),
    );
    
    if (!shouldSuppress) {
      originalConsoleWarn.apply(console, args);
    }
  };

  console.log = (...args) => {
    // Suppress all console.log during tests
    // If you need to see logs for debugging, comment out this line
    // originalConsoleLog.apply(console, args);
  };
});

afterAll(() => {
  console.error = originalConsoleError;
  console.warn = originalConsoleWarn;
  console.log = originalConsoleLog;
});
