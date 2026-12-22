// Architecture filtering to speed up build time:
//  - preview:  arm64-v8a only (real devices; ~75% faster than all-ABI)
//  - emulator: arm64-v8a + x86_64 (installable on x86_64 AVDs for UI testing)
//  - x86:      x86_64 only (parallel CI build for x86_64 AVDs / Chromebooks)
//  - other:    all architectures
const IS_PREVIEW = process.env.APP_VARIANT === 'preview';
const IS_EMULATOR = process.env.APP_VARIANT === 'emulator';
const IS_X86 = process.env.APP_VARIANT === 'x86';
const ANDROID_ARCHITECTURES = IS_PREVIEW
  ? ['arm64-v8a']
  : IS_EMULATOR
    ? ['arm64-v8a', 'x86_64']
    : IS_X86
      ? ['x86_64']
      : undefined; // undefined = all architectures

// Whether this binary is the one going to Google Play. Its own variable rather
// than a reading of APP_VARIANT: APP_VARIANT describes the build's shape (which
// ABIs, which R8 settings) and emulator-screenshots.yml already prebuilds with
// APP_VARIANT=production without being a store build at all. Only eas.json's
// `production` profile sets this.
//
// The distinction is not cosmetic. Google Play's Device and Network Abuse policy
// forbids an app updating itself by any route other than Play, so the Play build
// must drop both REQUEST_INSTALL_PACKAGES and the in-app updater that needs it
// (see app/services/distribution.js for the runtime half of this).
const IS_PLAY = process.env.DISTRIBUTION_CHANNEL === 'play';

// The home-screen widgets (react-native-android-widget). The name is the key the
// launcher hands back on every update (app/widgets/widgetConstants.js) and must
// never change. The label is a string resource rather than text so the widget
// picker shows it in the phone's language; plugins/withWidgetStrings.js writes
// that resource and the description's translations from assets/i18n.
const WIDGETS = {
  widgets: [
    {
      name: 'ExchangeRate',
      label: '@string/widget_exchange_rate_label',
      description: require('./assets/i18n/en.json').widget_rate_description,
      // Two cells either way is the smallest the rate and its change fit in;
      // three by two leaves room for the line under them.
      minWidth: '110dp',
      minHeight: '110dp',
      targetCellWidth: 3,
      targetCellHeight: 2,
      resizeMode: 'horizontal|vertical',
      previewImage: './assets/widget-preview/exchange-rate.png',
      // Rates are daily fixings: hourly is plenty, and the app redraws the
      // widget itself whenever it has fresher data (useExchangeRateWidgetSync).
      updatePeriodMillis: 60 * 60 * 1000,
      // Placing the widget opens its screen to pick which chart it shows; a long
      // press → reconfigure opens it again later.
      widgetFeatures: 'reconfigurable',
    },
    {
      // Two rates side by side, for a full row: on a home screen five icons
      // wide, one rate widget plus another leaves a 2 + 3 split or a gap.
      name: 'ExchangeRatePair',
      label: '@string/widget_exchange_rate_pair_label',
      description: require('./assets/i18n/en.json').widget_pair_description,
      // Each half needs about what the one-rate widget does at its smallest.
      minWidth: '250dp',
      minHeight: '110dp',
      targetCellWidth: 5,
      targetCellHeight: 2,
      resizeMode: 'horizontal|vertical',
      previewImage: './assets/widget-preview/exchange-rate-pair.png',
      updatePeriodMillis: 60 * 60 * 1000,
      widgetFeatures: 'reconfigurable',
    },
    {
      // What each picked account will hold at the end of the month at its
      // current spending rate. The accounts scroll, so two cells tall is
      // enough for any number of them.
      name: 'BalanceForecast',
      label: '@string/widget_balance_forecast_label',
      description: require('./assets/i18n/en.json').widget_forecast_description,
      // An account's name and its forecast on one line need about three cells.
      minWidth: '180dp',
      minHeight: '110dp',
      targetCellWidth: 4,
      targetCellHeight: 2,
      resizeMode: 'horizontal|vertical',
      previewImage: './assets/widget-preview/balance-forecast.png',
      // The app redraws it whenever it leaves the foreground and after a
      // background booking; the hourly update carries it over midnight, when
      // a day fewer is left to spend.
      updatePeriodMillis: 60 * 60 * 1000,
      widgetFeatures: 'reconfigurable',
    },
  ],
};

module.exports = {
  expo: {
    name: 'Penny',
    slug: 'app',
    version: '0.333.13', // x-release-please-version
    orientation: 'portrait',
    icon: './assets/icon.png',
    userInterfaceStyle: 'light',
    newArchEnabled: true, // Required for react-native-worklets (used by reanimated 4.x)
    packagerOpts: {
      hostType: 'tunnel',
    },
    scheme: 'com.heywood8.monkeep',
    android: {
      adaptiveIcon: {
        // Penny alone on a transparent canvas, kept inside the centre two thirds
        // of it so no launcher mask (circle, squircle) cuts into the ponytail.
        // The navy is the logo's own and the one brand navy: BRAND.surface in
        // app/styles/semanticColors.js, which the splash below repeats.
        foregroundImage: './assets/adaptive-icon.png',
        backgroundColor: '#00152b',
        // Android 13+ themed icons tint a single-colour layer with the user's
        // wallpaper palette. Without one the launcher falls back to the full
        // adaptive icon, so Penny sat unthemed among themed icons. The layer is
        // the same drawing as a white silhouette: the coin solid, with its
        // ring, eyes and smile cut out of it (a flat silhouette of a coin is
        // just a disc) and the ponytail set off from the rim by a gap, in the
        // same centre two thirds.
        monochromeImage: './assets/monochrome-icon.png',
      },
      edgeToEdgeEnabled: true,
      package: 'com.heywood8.monkeep',
      permissions: [
        // Lets the GitHub-distributed build hand a downloaded APK to Android's
        // installer. Declared only there — on Play it is both unnecessary and
        // disallowed, and merely declaring it triggers a Play Console review
        // form the app cannot satisfy.
        //
        // UPDATE_PACKAGES_WITHOUT_USER_ACTION goes with it: on Android 12+ it
        // lets Penny install its own update with no confirmation screen
        // (modules/penny-installer). Play forbids self-updating, so it too is
        // GitHub-only.
        ...(IS_PLAY ? [] : [
          'android.permission.REQUEST_INSTALL_PACKAGES',
          'android.permission.UPDATE_PACKAGES_WITHOUT_USER_ACTION',
        ]),
      ],
    },
    extra: {
      eas: {
        projectId: '89372eb2-93f5-475a-a630-9caa827d8406',
      },
      // Which store this binary was built for, read at runtime by
      // app/services/distribution.js. It is what gates the in-app updater, so it
      // has to be baked in at build time rather than inferred on device.
      distributionChannel: IS_PLAY ? 'play' : 'github',
      // Sentry runtime config, read by app/services/sentry.js via expo-constants.
      // The DSN is a public client key — it ships inside every release APK
      // regardless, so it is safe to commit. An env var can override it.
      sentry: {
        dsn:
          process.env.SENTRY_DSN ||
          'https://f06a0b39f8c767ce0baa256f79dabe5b@o4510430127980544.ingest.de.sentry.io/4510430145740880',
        environment: process.env.APP_VARIANT || undefined,
      },
    },
    owner: 'lopatinikita',
    platforms: ['android'],
    plugins: [
      // The splash is configured through the plugin rather than the deprecated
      // top-level `splash` key so the icon size can be pinned: `resizeMode:
      // 'contain'` scaled it to the screen width, which made it jump when
      // ColdStartScreen took over. `imageWidth` must stay equal to MARK_SIZE in
      // app/components/startup/ColdStartScreen.js, and the background is the
      // brand navy (BRAND.surface) in both themes so the handover has no seam.
      //
      // Android 12+ masks the icon to a circle two thirds of the 288 dp canvas
      // it sits in; the mark stays inside it.
      //
      // This image is also the frame ColdStartScreen opens on: Penny rendered
      // through MARK_VIEWBOX (app/components/startup/pennyPose.js), which
      // PennyMark draws with PennyFace's own shapes. Change the window or the
      // drawing and the PNG has to be exported again by hand (there is no render
      // script; see pennyPose.js), or the handover gains a seam.
      [
        'expo-splash-screen',
        {
          image: './assets/splash-icon.png',
          imageWidth: 200,
          backgroundColor: '#00152b',
        },
      ],
      'expo-sqlite',
      '@react-native-google-signin/google-signin',
      '@react-native-community/datetimepicker',
      [
        'expo-build-properties',
        {
          android: {
            // Only build arm64-v8a for preview builds to speed up build time (~75% faster)
            // For production, build all architectures (default)
            ...(ANDROID_ARCHITECTURES && { buildArchs: ANDROID_ARCHITECTURES }),
          },
        },
      ],
      [
        // Sets up native Sentry and uploads source maps + ProGuard mappings at
        // build time. Authentication uses the SENTRY_AUTH_TOKEN env var. The
        // org/project slugs and region URL are not secret; they default to this
        // project's values and can be overridden by env vars.
        '@sentry/react-native/expo',
        {
          organization: process.env.SENTRY_ORG || 'heywood8',
          project: process.env.SENTRY_PROJECT || 'penny',
          // This org lives in Sentry's EU/DE data region, so source-map uploads
          // must target de.sentry.io rather than the default https://sentry.io/.
          url: process.env.SENTRY_URL || 'https://de.sentry.io/',
        },
      ],
      './plugins/withR8Config.js',
      // Drops MainActivity's saved view hierarchy on stop. React Native views all
      // carry ids, so with every tab mounted that bundle passed the binder limit
      // and crashed the app on backgrounding (TransactionTooLargeException).
      './plugins/withDroppedViewState.js',
      // Declares a no-op NotificationListenerService so the app can request the
      // "Notification access" special permission (read notifications in the
      // background). No notifications are read or processed.
      './plugins/withNotificationListener.js',
      // Local notifications for the opt-in background "transactions to review"
      // alert. Only local (scheduled) notifications are used — no push/FCM setup
      // is required. The plugin also declares the POST_NOTIFICATIONS permission
      // needed on Android 13+.
      //
      // `icon` is required, not cosmetic: Android draws the small icon as an
      // alpha mask, so without a purpose-made monochrome asset it falls back to
      // the launcher icon and every alert shows up as a featureless white blob.
      // This one is the default; the per-alert icons are set by the plugin below.
      [
        'expo-notifications',
        {
          icon: './assets/notification-icon.png',
          color: '#007AFF',
        },
      ],
      // Gives the "transactions to review" and "operations added" alerts their
      // own status-bar icons, which expo-notifications alone cannot express.
      './plugins/withNotificationIcons.js',
      // Before the widget library on purpose: it edits the strings the library
      // writes, and Expo runs the mods of earlier plugins last.
      './plugins/withWidgetStrings.js',
      ['react-native-android-widget', WIDGETS],
    ],
    updates: {
      'url': 'https://u.expo.dev/89372eb2-93f5-475a-a630-9caa827d8406',
    },
    runtimeVersion: {
      policy: 'sdkVersion',
    },
  },
};
