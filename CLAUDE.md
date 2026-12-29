# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Language Conventions for Git

**Write all git commit messages and pull request descriptions in English only.** Never use Russian (or any other language) in commit messages or PR titles/descriptions, regardless of the language used in conversation.

## Project Overview

Penny is a React Native mobile app built with Expo for tracking personal finances. The app targets Android, with features for managing accounts, operations, categories, budgets (a single month-scoped Budgets tab holding recurring and one-time allocation targets), and viewing graphs. It includes internationalization (11 languages: English, Italian, Russian, Spanish, French, Chinese, German, Armenian, Japanese, Korean, Portuguese) and theme support (light/dark/system). Supports backup/restore (JSON, CSV, SQLite) and Google Sheets export via native Google Sign-In.

## Documentation Verification with context7

Before proposing any approach that involves a third-party library, Expo API, or React Native module, **use context7 to verify the approach against current documentation**:

1. Call `mcp__plugin_context7_context7__resolve-library-id` with the library name and a query describing what you're trying to do
2. Call `mcp__plugin_context7_context7__query-docs` with the returned library ID and a specific question
3. Let the docs inform your design — training data goes stale, docs don't

This applies especially to: Expo SDK APIs, navigation libraries, auth libraries, database drivers, and any library with a track record of breaking changes between major versions.

## Development Commands

### Testing
```bash
npm test -- --silent                                                 # all tests
npx eslint . --ext .js,.jsx,.ts,.tsx --max-warnings 0                # lint, as in CI
```

### Screens

`.maestro/take-screenshots.yaml` photographs every screen in both themes; `scripts/screenshot.sh` runs it on an emulator with a fresh install (its header lists the prerequisites). A new screen is added to the flow and to the list in `emulator-screenshots.yml`; `__tests__/config/maestroFlows.test.js` keeps the two in step.

`.maestro/first-launch.yaml` takes no pictures: it goes through the first launch with animations on, as a new user does. CI runs it after the pictures.

### Local Android Emulator (agent device)

This describes the owner's Mac. On a Linux host `scripts/bootstrap-android-emulator.sh` provisions an AVD named `penny_test`.

Dependencies install with `bun install` (the lockfile is `bun.lock`, CI uses bun too). The toolchain is JDK 17 and the SDK at `$ANDROID_HOME` (`~/Library/Android/sdk`) with platform 36, build-tools 36.0.0 and NDK 27.1.12297006 — the versions React Native 0.85 pins. `expo-updates` declares no NDK and builds with AGP's default 27.0.12077973, so the SDK holds both; Gradle downloads a missing one on its own.

The AVD for agents is **`penny_agent`** (serial `emulator-5554`): Pixel 7 profile at 1080×2400, API 36 Google APIs arm64 image without the Play Store, so `adb root` works. It has a host GPU and a hardware keyboard, which keeps the soft keyboard from covering the form. **Never wipe its data**: it holds a copy of the owner's real data. No `pm clear`, no uninstall, no `-wipe-data`, no "Reset database"; installing a build over the existing one is fine, and if Android refuses it (another signing key), ask the owner rather than uninstall.

Anything that needs a fresh install or an empty database, the screenshot flow included, runs on **`penny_maestro`**, which holds nothing worth keeping. Run one emulator at a time, the machine is slow with two:

```bash
emulator -avd penny_maestro -port 5560 -no-window -no-boot-anim -noaudio -no-snapshot-save
```

Do not touch `pixel_7_pro_api37`, which is the owner's personal AVD.

To work on `penny_agent`:

```bash
emulator -avd penny_agent -no-boot-anim            # windowed; add -no-window for headless
bunx expo start --dev-client --port 8081           # Metro, keep running
bunx expo run:android --device penny_agent --no-bundler   # rebuild + install the dev client
adb reverse tcp:8081 tcp:8081
adb shell am start -a android.intent.action.VIEW \
  -d 'exp+app://expo-development-client/?url=http%3A%2F%2F127.0.0.1%3A8081'
```

- Rebuild the dev client only after a native change: a new native dependency, `app.config.js` or `plugins/`. Metro picks up JS changes on its own; force a reload with `agent-device metro reload`. After a `git pull` check `git diff <old>..HEAD -- package.json app.config.js plugins/`: a native change there needs `bun install`, `bunx expo prebuild --platform android --clean` and a rebuild, otherwise the installed binary keeps the old version and the in-app updater pops up over the screen.
- The app is driven by `agent-device` (skill `android-emulator`) or by plain `adb` (`e2e-verifier`, `/verify-pr`). Both need the emulator running and `adb` on `PATH`.
- The debug build is debuggable, so the database is readable without root: `adb shell run-as com.heywood8.monkeep ls files/SQLite` (`penny.db`).
- On the first launch after an install the dev client shows a dev-menu sheet over the app: press Continue, then Close. The grey floating gear in the top-right corner is the dev client's Tools button, not app UI; it sits over the date button of the quick-add form.

## Architecture

### Folder Structure

The app follows a feature-based organization under the `app/` directory:

- **contexts/** - React Context providers. Accounts, operations, budgets and budget plans are each split into a `*DataContext` and a `*ActionsContext`
- **screens/** - One per tab or full-screen state (`AppInitializer.js` and `OnboardingScreen.js` are start-up)
- **modals/** - `OperationModal.js`, `UpdateAvailableModal.js`, `ImportProgressModal.js`
- **components/** - Reusable UI, shared pieces in the root (`BottomSheet.js` is the one bottom sheet, moved by `hooks/useSheetMotion.js`; `ModalShell.js` puts a title and Cancel / Save on it and holds every form. Never build a sheet on a bare `Modal`: it would not drag, avoid the keyboard or slide out)
  - **components/operations/**, among them:
    - `CategoryHintRow.js` (the strip under an automatically booked row from a shop that spans several categories: "✕ Or maybe: [Restaurants] [Fast food]"; after such a move, once that category has become the shop's usual one, the same strip asks "✕ Always book as Restaurants? [✓ Make default]"; hints from `services/notifications/categoryHints.js`, offers from `services/notifications/defaultCategoryOffers.js`, state in `hooks/useCategoryHints.js`, see "Shops that span several categories" in docs/NOTIFICATION_PROCESSING.md)
    - `NotificationBolt.js` (the bolt after the title of an operation made from a bank notification, filled when Penny booked it on its own, hollow when the user confirmed its card: whatever books one passes `fromNotification: 'automatic'` or `'confirmed'`, see "The bolt" in docs/NOTIFICATION_PROCESSING.md)
    - `OperationActionMenu.js` (long-press menu; its "Find by" chips search by the operation's category or one of its labels), `SearchInsightCard.js` (the card over a search's results: count, totals, 6-month bars when exactly one category (or, with no category, exactly one label) is selected and no Period filter is set, other facets may sit alongside, see `getSearchChartType`; figures from `utils/searchInsight.js`)
    - `UpcomingOperations.js` (the strip above the list, "2 upcoming operations -$1,215.49", and the drawer under it: operations dated after today live there instead of heading the list, except in a search, which hides nothing. The balance already counts them, so the strip must be there whenever they are). A pull from the top opens the drawer first and refreshes only when pulled further: `UpcomingPullArea.js` and `hooks/useUpcomingDrawer.js` take the pull while the drawer is closed, `RefreshControl` has it otherwise. Scrolling past the open drawer closes it (`hooks/useUpcomingTuck.js`)
  - **components/accounts/**: `NetWorthCard.js`, `AccountRow.js` and `AccountCardSlice.js`. The bar on the card and the dot and share on each row come from one `computeNetWorthShares` (`utils/netWorthShares.js`), the figures from `hooks/useNetWorthSummary.js`. The Accounts list holds currency headers as well as accounts, so an account moves only within its currency, or with its whole group (`utils/accountGroups.js`). Each row draws its own slice of the group's card; the caps and dividers follow the drag as it goes (`cardEnds`), so nothing in a slice may take height for being first or last
  - **components/search/**: `SearchBar.js`, `FacetStrip.js`, `FacetStripReveal.js`, `FacetSheet.js`, `SearchBacking.js` (the opaque band behind the floating search, with a short fade under it while rows scroll beneath)
  - **components/settings/** (one panel per Settings row), **components/budgets/**, **components/graphs/**, **components/startup/** (the cold-start screen)
  - **components/onboarding/** (the tour of the first launch, shown again from Settings → How Penny works by `TourHost`, opened through `TourContext`). The user's first accounts and records are written by `services/firstRun.js` when it is done, and by nothing else; a replay writes only that the tour was seen (`services/tourState.js`). Read `docs/ONBOARDING.md` before changing it
  - **components/yearReview/** (the Year in Review: the story, the album of coins, the picture to share). `YearReviewHost` draws it over the whole app, opened through `YearReviewContext`. Read `docs/YEAR_REVIEW.md` before changing it
- **navigation/** - `SimpleTabs.js`, the custom tab container
- **hooks/** - State shared between components, or too large for one
- **services/** - Business logic and data access: `*DB.js` per table group, plus features
  - `notifications/` - turns bank notifications into operations (parsers, templates, rules, the headless task). Read `docs/NOTIFICATION_PROCESSING.md` before changing it
  - `navDiagnostics.js` - the tab navigator's trail of taps/swipes/snaps; sends a Sentry event "Navigation anomaly: …" when the strip settles on a tab React does not think is active, or when a tab button is long-pressed
  - `sentry.js` - Privacy-protective crash/error reporting
- **widgets/** - Android home-screen widgets, see "Home-Screen Widgets"
- **db/schema.js** - Drizzle ORM schema
- **defaults/** - The categories of a new database, and the sample data the first launch offers
- **utils/** - Pure helpers
- **styles/** - `designTokens.js` (scalars), `componentStyles.js` (recurring elements), `semanticColors.js` (for consumers that cannot read the theme context), see "Shared Element Styles"

Outside `app/`:

- **modules/** - Local Expo modules in Kotlin, autolinked at prebuild: `penny-installer/` (self-update), `penny-system-colors/` (the phone's palette for the widgets and the "System" accent), `penny-keyboard/` (the height of a keyboard that changes while it is up, which React Native does not report) and `penny-recovery/` (starts Penny anew when an exception nobody caught has taken the interface down, `docs/SCREEN_RECOVERY.md`)
- **plugins/** - Expo config plugins; **patches/** - the patched libraries, applied by `bun install`: the widgets' (`docs/WIDGETS.md`) and Reanimated (`docs/REANIMATED_PATCH.md`)
- **drizzle/** - Migrations
- **.maestro/** - the flow that photographs every screen and the one that goes through the first launch; **scripts/e2e/** - scenarios for `/verify-pr`

### Context-Based State Management

Global state lives in React contexts mounted in `App.js`.

- A component reads the narrowest context: `use…Data` for values, `use…Actions` for functions, so an action does not re-render the readers of data.
- Text goes through `t(key)` from `LocalizationContext`; a new key is added to all 11 files in `assets/i18n/`.
- Colours come from `ThemeColorsContext`. The accent is a preset (`styles/accentPresets.js`) or `system`, made from the phone's palette (`styles/systemAccent.js`): pass `systemAccent` from `useThemeConfig` along with the id wherever an accent is read directly. Theme, accent, language and display settings are preferences in the database (`PreferencesDB`).
- An account's balance and an operation's amount are strings, never floats.
- Search filters (`SearchContext.js`) live for the session only: nothing restores a search on launch (the old `OPERATIONS_FILTERS` row is deleted at start-up). Every active filter loads all matches at once, and the label match runs in JS, so the filtered list is the whole result set.

### Navigation Structure

Uses custom tab-based navigation (`app/navigation/SimpleTabs.js`) instead of react-navigation:
- **Operations**: Transactions with search, filters, quick-add and split
- **Graphs**: Expense/income breakdowns, trends, balance history with its forecast, exchange rates
- **Budget**: The month's plan. Shown by default, can be turned off in Settings → Appearance
- **Accounts**: Off by default, turned on in Settings → Appearance
- **Settings**: Everything else, each row a sub-panel. Accounts and Categories are always reachable here

The tabs keep no history: system back leads to Operations, and there it closes the app. **So a tap that takes the user to another tab, or replaces what the tab shows, leaves its way back with `pushReturn` (`app/navigation/backTrail.js`)**, and `SimpleTabs` undoes it on system back. Examples: a budget line's operations (back opens the line again), "Find by" (back restores the search before it), a Settings panel opened from another tab. Going to another tab by the bar or a swipe clears the trail.

The tab bar is a floating pill over the content; a scrolling screen leaves `TAB_BAR_CLEARANCE` (`designTokens.js`) under its last row.

A full-screen form inside a tab (the account and category add/edit panels, in the Accounts tab or a Settings sub-panel) hides the bar while it is open through `useHideTabBar` (`app/contexts/TabBarContext.js`, a per-tab request SimpleTabs reads for the tab on screen): the bar, its fade and the "Install update" button go, swiping between tabs is off, and back closes the form. The form's footer then clears only the safe-area inset.

The add button is one for all tabs (`SHARED_FAB_TABS` in `app/contexts/TabFabContext.js`: Operations, Budget, Accounts). A screen still renders `<AddFAB />`, but on those tabs it draws nothing and only registers what the button does there; `app/components/TabFabHost.js` draws it once, beside the page strip in SimpleTabs. Between two tabs that have it the button stays put, towards a tab without one it fades with the strip's position. A new tab with an add button must be added to `SHARED_FAB_TABS` and to the host's `sources`; anywhere else (Settings sub-panels) `<AddFAB />` draws its own button in place. To move the button out of the way of something on the screen, pass a shared value as `lift`: an animated wrapper around `<AddFAB />` moves nothing.

### Data Persistence

**Database** (`penny.db`, SQLite via Drizzle ORM):
- Schema in `app/db/schema.js`, migrations in `drizzle/`; tables and the migration workflow are described in `docs/DATABASE.md` (the four notification tables are only in the schema)
- `budgets` and `planned_operations` are legacy and append-only since Budgets v3
- Preferences (language, theme, Google Sheets spreadsheet ID and others) are rows of `app_metadata`, read through `PreferencesDB.js`

**Database Services**:
- `app/services/db.js` - SQLite wrapper with transaction support
- `app/services/currency.js` - Precise currency calculations using `decimal.js` (avoids floating-point errors)
- **Exchange rates: history from the Frankfurter v2 API, "now" from Google**, used only within 3% of the central banks' figure. Do not add a third rate source, and read `docs/EXCHANGE_RATES.md` before touching `frankfurter.js`, `googleFinance.js`, `marketRate.js` or `ExchangeRateHistory.js`.
- `app/services/GoogleSheetsService.js` - Google Sheets export via native `@react-native-google-signin/google-signin` and Sheets REST API
- `app/services/GoogleDriveBackupService.js` - backups to Google Drive, state in `DriveBackupContext`
- `app/services/DailyBackupService.js` - Automatic daily/weekly backup management
- `app/services/BackupRestore.js` - Import/export in JSON, CSV, SQLite formats

**Data Integrity**:
- Atomic transactions for all multi-step operations
- Foreign key constraints with deletion safeguards
- Precise currency arithmetic using integer cents internally

### Assets Structure

- `assets/i18n/`: Translation files, one per language (en.json, it.json, ru.json, es.json, fr.json, zh.json, de.json, hy.json, ja.json, ko.json, pt.json)
- `assets/currencies.json`: Currency list for accounts. Its `decimal_digits` decide how many decimals every amount in that currency keeps (input, rounding at save, conversion, display), read through `Currency.getDecimalPlaces`.
  - **Whole-unit currencies are a deliberate product decision, not a bug:** RUB, CNY, THB, TRY and AMD have `decimal_digits: 0`, like JPY and KRW, although ISO 4217 gives them 2. Amounts entered or edited in those currencies are rounded to whole units when saved, the amount field takes no decimal point, and balances show no fraction. Do not "correct" them to 2 — `__tests__/assets/currencies.test.js` pins the table, and changing a value means revisiting this decision.
  - No currency may carry more than 2 decimals: amount parsing reads a lone 3-digit tail as thousands grouping, and SQL money sums scale by 10^4 (`app/services/sqlMoney.js`).
- `assets/*.png`: App icons and splash screens

### Build Configuration

- Expo managed workflow with EAS
- Bundle identifier: `com.heywood8.monkeep`
- App name: "Penny"
- New Architecture enabled (`newArchEnabled: true`)
- Reanimated is ahead of the version Expo SDK 56 asks for, and `expo.install.exclude` keeps `expo install --fix` from taking it back. When the SDK is upgraded, set its version by hand: `__tests__/config/reanimated.test.js` says which ones will do
- Reanimated is patched too: React and the UI thread wait for each other when they change the views. Without that a change could overtake the one it builds on, and the whole screen was lost: after closing a panel, after the tour, rarely at the start. **Read `docs/REANIMATED_PATCH.md` before upgrading Reanimated**: the patch has to be made anew with `bun patch`, and the same test fails when it is left behind
- An exception nobody caught takes the whole interface down, and Expo up to SDK 58 leaves an empty window then: `modules/penny-recovery` starts Penny anew, in a new process. **Read `docs/SCREEN_RECOVERY.md` before upgrading to SDK 59**, which closes the app instead unless the handler is moved
- EAS project ID: `89372eb2-93f5-475a-a630-9caa827d8406`

#### Generated Native Code

**Rule: never edit files under the `android/` folder in the repo root.** It is generated by `bunx expo prebuild` and gitignored as a whole; EAS regenerates it on every build, so a hand edit never reaches a build and the next prebuild wipes it. The Kotlin in `modules/*/android/` is ordinary source and is edited by hand.

- A change to the manifest, Gradle files, resources or any other native config goes through `app.config.js`, a config plugin in `plugins/`, or `expo-build-properties`. There is no `eas-build-gradle.properties`: EAS does not read one.
- When a task needs to read the native output (auditing `AndroidManifest.xml` or R8 keep rules, e.g. with the `android-intent-security` or `r8-analyzer` skills), generate it with `bunx expo prebuild --platform android --clean` and treat the result as read-only. A finding becomes a change to the plugin or config that produces the offending line; prebuild again to confirm it.

#### EAS Build & CI/CD

`plugins/withR8Config.js` sets R8 and Gradle's memory (4 GB heap + 1 GB Metaspace). Do not raise it: 6 + 2 GB made CI builds hang. The rest is in `docs/R8_CICD_SETUP.md`.

**Build Workflows:**

- `.github/workflows/build-release-apk.yml` - APKs for GitHub Releases (`eas build --local`, which is synchronous: no `--no-wait`)
- `.github/workflows/play-release.yml` - Production AAB (built `--local`) submitted to Google Play via EAS Submit, automatically on every `penny-v*` tag (closed testing track)
- `.github/workflows/eas-build-android.yml` - Cloud builds with EAS
- `.github/workflows/emulator-screenshots.yml` - Photographs every screen; "/screenshots" in a PR comment runs it

**Two distribution channels:**

The app ships as two different binaries and the difference is not cosmetic:

- **GitHub Releases** (`preview`/`emulator`/`x86` profiles) - APK that declares
  `REQUEST_INSTALL_PACKAGES` and updates itself through `AppUpdateService`
- **Google Play** (`production` profile) - App Bundle with that permission removed,
  because Play forbids an app updating itself by any route other than Play

`app.config.js` keys both off `DISTRIBUTION_CHANNEL` (set only by eas.json's `production`
profile, *not* off `APP_VARIANT`) and writes `extra.distributionChannel`;
`app/services/distribution.js` reads it at runtime. Anything that downloads or
installs an APK must go through `supportsInAppUpdates()` first. The update *check*
still runs on Play builds - only the action changes, to opening the Play listing.

See `docs/GOOGLE_PLAY_RELEASE.md` for the full setup and release procedure.

**Silent self-update (GitHub build, Android 12+):**

`modules/penny-installer` installs a downloaded APK through a `PackageInstaller` session with no confirmation screen; `silentInstaller.js` reads what the device allows and `AppUpdateService` falls back to the system installer otherwise. **Read `docs/SELF_UPDATE.md` before changing it.** Two decisions to keep:

- Installing only ever starts from a tap, because an install closes Penny. A finished download waits behind `UpdateReadyButton`.
- `setPackageSource` is deliberately not called: Android 13+ would then restrict the bank-notification listener.

## Development Guidelines

- Android only: no `.ios.js`/`.android.js` files, no iOS branches.
- Functional components, `StyleSheet.create`, `FlatList` for long lists, `useMemo`/`useCallback` where a re-render costs something.
- Everything tappable carries `accessibilityRole` and a translated `accessibilityLabel`.

### Modal Sub-Navigation: Subpanel Pattern

**Rule: never open a new modal for secondary views inside an existing modal. Use the subpanel pattern instead.**

When a row leads to a secondary view (a picker, export options, a confirmation, logs), that view slides in over the current one, inside the same surface: no `showDialog`, no nested `Modal`, no extra screen. Reference implementations:

- **A form in a bottom sheet:** `BudgetPlanLineModal` and `OperationModal`, through `ModalShell`'s `overlayPanel` slot. The panel is a `SheetSubPanel` moved by `useSheetSubPanel`, which also gives it the swipe to the right; the host keeps what it shows and clears that in `onClosed`. A step inside the panel (the category grid of a split) goes through `canStepBack`/`onStepBack`.
- **The Settings tab:** `SettingsScreen`. Navigation is a stack (`useSettingsPanelStack`), so the header arrow, hardware back and swipe (`useSwipeDismiss`) all ask one place. A new row adds a file in `components/settings/` and a branch in `SettingsScreen`; nested steps are `push`ed, never another panel. A panel that sends the user to another one (Import, to set up the export) does it by `openOver`, so that back returns to it. Each step is a `SettingsStep` layer over the one before it, which stays mounted under it in a `SettingsStepParent`: the layer follows the finger, asks about unsaved input (`isDirty`), and the stack is popped only when it is out of sight, so a panel cleans up in `onClosed`, not in the handler that closes it.

**Easing conventions** for a panel that slides on the `Animated` API (a subpanel of a sheet moves by `useSheetSubPanel`, over a form that stays still, and needs none of this; constants in `app/utils/motion.js`, use them rather than numbers):
- Exit (what was on screen moves away): `Easing.in(Easing.quad)`, 200ms (`DURATION_EXIT`)
- Entry (subpanel slides in): `Easing.out(Easing.cubic)`, 260ms (`DURATION_ENTER`)
- Reverse on close: 180ms exit for the subpanel, 240ms entry for what was under it
- Durations on the `Animated` API go through `motionDuration` (`app/utils/reducedMotion.js`), which honours the system's reduced motion

**Critical: never use `Animated.delay` or `Animated.sequence` with `useNativeDriver: true`.** The delay node does not propagate `useNativeDriver`, breaking native-thread transform animations. Use asymmetric durations inside `Animated.parallel` to achieve visual stagger without a delay node.

**What a frame costs on Android.** Every frame of a Reanimated `useAnimatedStyle` commits the shadow tree of the whole app, all tabs of it (`ANDROID_SYNCHRONOUSLY_UPDATE_UI_PROPS` is off, because with it on a `Pressable` under a moved view loses presses), and an animated `height` lays it out as well. One such animation at a time is fine; a heavy screen that runs several at once drops frames on a 120Hz phone. There:
- move views by RN's `Animated` with the native driver, and by a spring (`SPRING_PUSH_NATIVE`), not a `timing`: the native driver plays a timing at 60 frames a second. Reference: `components/graphs/DrillSlide.js`
- change a height once and let `layout={LinearTransition…}` move the views (`PANEL_MOVE` in `GraphsScreen`)
- mount heavy content before the motion and update the rest of the screen after it; memoize the cards that do not take part

**Conditional mount vs always-in-tree:** Mount the `Animated.View` only when `activeSubPanel !== null`. An always-mounted view with `opacity: 0` conflicts with the animated value and causes the panel to appear without sliding. Start the slide through `useAfterCommit` (`useSwipeDismiss` does it itself), not in the handler that mounts the panel: the animation would run out while the content is still rendering.

**Confirmation flows (destructive actions):** Use a centered layout inside the subpanel — warning icon + message text + destructive button. The back arrow serves as cancel; no separate cancel button needed.

**Long async operations (e.g. Google Sheets export):** Keep the subpanel open during the async work. Show an `ActivityIndicator` inline on the triggering row. On success, show inline feedback (green checkmark, "Open" button) on the same row. On error, show inline error text. Never close the subpanel silently while work is in-flight.

**Share-sheet exports (Expo `Sharing.shareAsync`):** Do not show a success dialog — the share sheet is the user feedback. `shareAsync` resolves when the sheet is dismissed with no cancel signal, so you cannot distinguish cancel from success.

**Log/chat-style lists:** Use `FlatList` with `inverted={true}` and `data={entries.slice().reverse()}`. Newest entry is always item[0], shown at the bottom automatically — no `scrollToEnd` calls needed, and no mount cost from rendering all entries at once.

### Home-Screen Widgets

Three widgets built with `react-native-android-widget`: `ExchangeRate`, `ExchangeRatePair` and `BalanceForecast`. Code in `app/widgets/`, setup in `app.config.js` (`WIDGETS`). **Read `docs/WIDGETS.md` before changing any of them**: layout, tap zones, the phone's colours, the rolling digits and the patched library are described there. The rules broken most easily:

- Widget components are plain functions, not React components: no hooks, no context, no state.
- The task handler runs with the app closed; every read must degrade to an "empty"/"error" widget rather than throw.
- The widget names must never change: the launcher keys placed widgets by them.
- A new widget adds its branch to `WidgetConfigScreen` and its route to `widgetTaskHandler`.
- Native changes need a new APK/AAB; an OTA update cannot add or change a widget.

### Category Selection

**Rule: never render a list of categories yourself. Any UI that asks the user to pick a category renders `app/components/CategoryGridSelector.js`.**

Categories are a tree (folders holding entries). Every picker that flattened that tree into a `FlatList` lost the hierarchy and showed parents and children as equals — which is what happened four separate times before these were consolidated. The shared grid owns the drill-down (folder chips walk in, a Back chip walks out, a breadcrumb names where you are), so a host only supplies data and receives an id:

```javascript
<CategoryGridSelector
  categories={categories}        // the WHOLE list — the grid slices each level itself
  categoryType={type}            // 'expense' | 'income'; shadow categories are filtered out
  selectedCategoryId={id}        // single-select
  onSelect={handleSelect}        // called with the chosen category id
  colors={colors}
  t={t}
/>
```

Options, each off by default:
- `selectedCategoryIds={[...]}` — multi-select. Chips become checkboxes and report every tap; the host keeps the array (see `BudgetPlanLineModal`).
- `selectableFolders` — a folder may itself be the target. The folder chip still drills in; a "whole category" chip inside it picks the folder, so navigating and selecting never fight over one tap.
- `query` + `onQueryChange` — external search field. A non-empty query searches the whole tree instead of one level; the grid clears it through `onQueryChange` when a folder result takes over the navigation.
- `topCategoryIds={[...]}` — QuickAdd-style suggestions layout (frequent leaves four across, plus "All categories").
- `testIDPrefix` — keep a host's existing chip testIDs.

System back inside a folder walks out of it, like the Back chip, before the host closes. The grid asks for it through `BackStepContext`, which `BottomSheet` provides; a host outside a sheet that hears back itself (`TrendsCard`'s modal, `NotificationBindingStack`) provides its own with `useBackSteps`. The Settings notification panels provide none: their grids sit in long pages, and back there leaves the page.

The grid renders a plain `View`, so a host that can overflow wraps it in a `ScrollView`. Hosts: `BudgetPlanLineModal`, `SplitOperationForm`, `PickerModal`, `OperationModal`, `NotificationBindingCard`, `FacetSheet`, `TrendsCard` and the notification panels (`NotificationProcessingContentPanel`, `NotificationBindingsContentPanel`, `NotificationTemplateEditorPanel`).

One deliberate exception: `CategoryHintRow` (the strip under an automatically booked row) draws its own one or two chips. It is not a picker: it offers named answers to one question ("or is it one of these?"), never browses the tree, and the full picker is a tap away in the operation's form. Anything that lets the user choose freely among categories still renders the grid.

### Account Selection

**Rule: the same applies to accounts — every account picker renders `app/components/AccountGridSelector.js`.**

A chip grid grouped by currency. The groups are *not* a hierarchy — there is nothing to drill into, they are containers you read past — but "which account" is nearly always asked inside a currency, and a flat list of a dozen accounts makes the reader do that sort in their head every time.

```javascript
<AccountGridSelector
  accounts={accounts}            // already filtered by the host (e.g. source account removed)
  selectedAccountId={id}
  onSelect={handleSelect}        // called with the chosen account id
  colors={colors}
  t={t}
  query={query}                  // optional, filters by account name
  testIDPrefix="plan-account-option"
/>
```

- `selectedAccountIds={[...]}` — multi-select, mirroring `CategoryGridSelector`'s option of the same shape. Chips become checkboxes and report every tap; the host keeps the array (see `BudgetPlanLineModal`'s spending-account filter). Takes precedence over `selectedAccountId`. Ids are compared as strings, so an integer account matches an id that came back from a CSV or Sheets round trip.
- Group order follows the accounts' own order (first currency to appear wins), so it matches what the user arranged on the Accounts screen; accounts are never reordered within a group.
- A single-currency set gets **no** headers — one header over everything says nothing. The same applies after a search narrows the set to one currency.
- The grid reads `hideBalances` from `DisplaySettingsContext` itself rather than taking it as a prop, so a host cannot forget the setting.
- A chip carries **no** icon. Every account in a grid drew the same wallet/card glyph, so it said nothing about which account a chip is while costing a line of chip height on every picker; the name and balance are the whole chip. There is no `icon` prop.

Hosts: `PickerModal`, `OperationModal`, `BudgetPlanLineModal` (transfer target + execution account + spending-account filter), `AccountsScreen` (transfer-on-delete), `FacetSheet`, `BalanceForecastWidgetConfigScreen`.

### Fields and the Keyboard

**Rule: a text field scrolls in `app/components/FormScrollView.js`, and on a screen that sits in `app/components/KeyboardAvoider.js`.** The window runs edge to edge and does not resize for the keyboard, so nothing else keeps a field from ending up behind it.

- `FormScrollView` brings the field being typed into back into view when the form gets shorter or grows above it. `ModalShell` has it already.
- `KeyboardAvoider` ends the screen above the keyboard. A sheet lifts itself and needs none. Pass `hasFooter` when the content ends in buttons with the safe-area inset under them, and keep sheets out of it. Hosts: the account and category forms, the notification panels, the Graphs tab.
- Whatever makes room for the keyboard takes its height from `hooks/useKeyboardHeight.js`, sheets included.

### Shared Element Styles

**Rule: a recurring UI element is styled from `app/styles/componentStyles.js`, never re-specified per file.**

The same handful of elements appear on every screen, and each one had drifted into four or five versions — chips at five different radii, cards at two radii and two border widths, eyebrow labels at four weight/tracking pairs, nine different destructive reds. They are now single constants, spread into the host's own StyleSheet:

```javascript
import { CARD_SURFACE, CHIP, CHIP_TEXT } from '../styles/componentStyles';

const styles = StyleSheet.create({
  card: { ...CARD_SURFACE, padding: SPACING.lg },  // host keeps its own spacing
  chip: CHIP,
  chipText: CHIP_TEXT,
});
```

Available: `CARD_SURFACE`, `CHIP` / `CHIP_TEXT`, `BADGE` / `BADGE_TEXT`, `BUTTON` / `BUTTON_COMPACT` / `BUTTON_TEXT`, `SECTION_LABEL` (eyebrow), `SECTION_HEADING`, `MODAL_TITLE`, `AMOUNT_TEXT` (tabular numerals for a money amount in a list or column). Spread them and add the host's own layout (margins, flex, fixed sizes) alongside — the constants deliberately carry no spacing that varies by context.

Two supporting rules:

- **Scalars come from `designTokens.js`.** A bare number for `borderRadius`, `fontSize`, `gap` or padding is a defect unless it is genuinely one-off. In particular a radius that is half its element's own fixed height is `BORDER_RADIUS.pill`, not the computed half — `pill` clamps to half the height, so it renders identically and cannot fall out of sync when the height changes.
- **There is one red: `colors.destructive`.** Errors, delete affordances and validation all read it. `colors.danger`, `colors.delete` and `colors.error` are aliases of the same value. Never hardcode a red at a call site — four of the old hardcoded ones were the *dark*-theme red, so they rendered unchanged on the light theme.

**On/off options in a form render `app/components/SwitchCard.js`** (`SwitchCard` holding `SwitchCardRow`s: a bordered card, sentence-case title, muted hint, a divider between rows) rather than a local switch row. Rows may be conditional; the card handles the dividers and renders nothing when no row is shown. Hosts: `AccountsScreen` (account form), `OperationModal`.

**Empty states render `app/components/EmptyState.js`** rather than a local icon-plus-text block. `fill={false}` for one that sits inline in a scrolling panel; `iconSet="ionicons"` where the surrounding panel draws from Ionicons.

### Testing

The app uses Jest with React Native Testing Library for unit, integration, and regression testing.

```bash
npm test -- --silent             # everything; agents always run it silent
npm test -- --silent <pattern>   # matching files only
```

- Tests live in `__tests__/`, which mirrors `app/`; `__tests__/config/` checks the repo itself (workflows, Maestro flows, translation keys). Global mocks are in `jest.setup.js`, coverage thresholds in `jest.config.js`.
- **All tests must pass before any commit or push.** A failure is a blocker: find the cause and fix the code. If the test itself is wrong, fix it and say why in the commit message; never skip or disable it.
- New behaviour and bug fixes come with tests. Money is compared as strings, with the precision cases included.
- `number-flow-react-native` (the Graphs rate card's rolling headline) is mocked in `jest.setup.js` as plain text formatted the way the library formats it; `NumberFlow` is a `jest.fn`, so a test reads the props it was last given (`animated`, `continuous`).
- `jest.setup.js` stubs `marketRate` to "no quote": see `docs/EXCHANGE_RATES.md`.

### Code Review Before a Pull Request

**After implementing a feature and passing tests, run a code review of the change before opening the pull request.** Invoke the `/code-review` skill on the working diff (default effort, or `high`/`max` for larger or riskier changes), address the findings it surfaces (fix them, or consciously decide they're not worth acting on), then open the PR. This is a required step in the feature workflow: implement → tests green → `/code-review` → PR → CI green. Do not skip it for non-trivial feature work.

### Wait for CI After Opening a Pull Request

**Opening the PR is not the end of the task — the PR is only done when CI is green.** After creating or pushing to a PR, wait for the GitHub Actions checks to finish and inspect the result (`gh pr checks <N> --watch`, or poll `gh pr checks <N>`). If any check fails (lint, tests, CodeQL, title validation, etc.), read the failing job's log (`gh run view --job <job-id> --log`), reproduce the failure locally, fix it, commit, push, and wait for CI again. Repeat until every required check passes. Do not report a PR as finished, and do not move on to the next task, while CI is red or still running.

**Reproduce CI checks locally before and after pushing** so you catch failures without burning CI round-trips:
- Lint runs `eslint . --ext .js,.jsx,.ts,.tsx --max-warnings 0` — **zero** warnings allowed, so a single new `react/prop-types` (or any) warning fails the build. Run `npx eslint . --ext .js,.jsx,.ts,.tsx --max-warnings 0` locally and get it clean before pushing. For unavoidable warnings in test mocks, follow the existing convention (`/* eslint-disable react/prop-types */` at the top of the test file, as in `__tests__/screens/AccountsScreen.test.js`).
- Tests must pass (`Run Tests` job). Remember the worktree caveat: run `npx jest --testPathIgnorePatterns=/node_modules/` locally (the default config's `/.claude/` ignore otherwise matches the whole worktree path and runs zero tests).
- The PR title must follow Conventional Commits (a `Validate PR title` check enforces it).

### Release Flow

Merging a `feat:` or `fix:` PR makes release-please (`release-please.yml`) open or update a release PR that bumps the version in `package.json`, `app.config.js` and `CHANGELOG.md`. That PR merges itself once its checks pass, and its `penny-v*` tag builds the APKs for GitHub Releases and the App Bundle for Google Play. Never bump the version by hand.

