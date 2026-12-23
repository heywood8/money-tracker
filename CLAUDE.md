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
npm test               # Run Jest tests (if configured)
```

### Architecture

### Folder Structure

The app follows a feature-based organization under the `app/` directory:

- **contexts/** (19 files) - React Context providers for global state management
  - Theme: `ThemeContext.js`, `ThemeColorsContext.js`, `ThemeConfigContext.js`
  - Accounts: `AccountsContext.js`, `AccountsDataContext.js`, `AccountsActionsContext.js`
  - Operations: `OperationsContext.js`, `OperationsDataContext.js`, `OperationsActionsContext.js`
  - Other: `BudgetsContext.js`, `CategoriesContext.js`, `DialogContext.js`, `LocalizationContext.js`
  - `SearchContext.js`, `DisplaySettingsContext.js`
  - `AppBlurContext.js`, `ImportProgressContext.js`, `UpdateDownloadContext.js`

- **screens/** - Full-screen components for main navigation
  - `AccountsScreen.js`, `AppInitializer.js`, `CategoriesScreen.js`
  - `GraphsScreen.js`, `LanguageSelectionScreen.js`, `OperationsScreen.js`, `BudgetScreen.js`

- **modals/** - Modal dialog components for data entry
  - `CategoryModal.js`, `OperationModal.js`, `SettingsModal.js`
  - `ImportProgressModal.js`

- **components/** (40+ files across subdirectories) - Reusable UI components
  - Root: `BudgetProgressBar.js`, `Calculator.js`, `ErrorBoundary.js`, `Header.js`
  - Root: `IconPicker.js`, `MaterialDialog.js`, `SimplePicker.js`, `FormInput.js`
  - Root: `AddFAB.js`, `DescriptionAutocomplete.js`, `EmptyState.js`, `ListCard.js`
  - Root: `LoadingView.js`, `ModalBlurOverlay.js`, `ModalHeader.js`
  - **components/operations/**: `OperationsList.js`, `OperationListItem.js`, `OperationFormFields.js`
    - `QuickAddForm.js`, `SplitOperationModal.js`, `PickerModal.js`, `DateSeparator.js`, `DescriptionSuggestionRow.js`
    - `CategoryHintRow.js` (the strip under an automatically booked row from a shop that spans several categories: "✕ Or maybe: [Restaurants] [Fast food]"; after such a move, once that category has become the shop's usual one, the same strip asks "✕ Always book as Restaurants? [✓ Make default]"; hints from `services/notifications/categoryHints.js`, offers from `services/notifications/defaultCategoryOffers.js`, state in `hooks/useCategoryHints.js`, see "Shops that span several categories" in docs/NOTIFICATION_PROCESSING.md)
    - `OperationActionMenu.js` (long-press menu; its "Find by" chips search by the operation's category or one of its labels), `SearchInsightCard.js` (the card over a search's results: count, totals, 6-month bars when exactly one category (or, with no category, exactly one label) is selected and no Period filter is set, other facets may sit alongside, see `getSearchChartType`; figures from `utils/searchInsight.js`)
  - **components/search/**: `SearchBar.js`, `FacetStrip.js`, `FacetStripReveal.js`, `FacetSheet.js`, `SearchBacking.js` (the opaque band behind the floating search, with a short fade under it while rows scroll beneath)
  - **components/graphs/**: `ExpenseSummaryCard.js`, `IncomeSummaryCard.js`, `ExpensePieChart.js`, `IncomePieChart.js`
    - `TrendsCard.js`, `SpendingPredictionCard.js`, `BalanceHistoryCard.js`, `BalanceHistoryModal.js`
    - `ChartModal.js`, `CustomLegend.js`
  - **components/modals/**: `MultiCurrencyFields.js`
  - **components/accounts/**: account-specific components

- **navigation/** (1 file) - Navigation container
  - `SimpleTabs.js` - Custom tab-based navigation

- **hooks/** (10 files) - Custom React hooks
  - `useMaterialTheme.js`, `useOperationForm.js`, `useOperationPicker.js`
  - `useQuickAddForm.js`, `useMultiCurrencyTransfer.js`, `useExpenseData.js`
  - `useIncomeData.js`, `useBalanceHistory.js`, `useMonthlyTrendSeries.js`
  - `useLogEntries.js`

- **services/** (18 files) - Business logic and data access layer
  - Database: `AccountsDB.js`, `BudgetsDB.js`, `CategoriesDB.js`, `OperationsDB.js`
  - Database: `BudgetPlansDB.js`, `BalanceHistoryDB.js`, `PreferencesDB.js`
  - Utilities: `BackupRestore.js`, `currency.js`, `db.js`, `eventEmitter.js`, `LastAccount.js`
  - Features: `GoogleSheetsService.js`, `DailyBackupService.js`, `AppUpdateService.js`
  - Exchange rates: `frankfurter.js` (central-bank rates, all history), `googleFinance.js` + `marketRate.js` (the rate now, as Google shows it), `ExchangeRateHistory.js` (on-disk, top-up-only history for the rate charts), `ExchangeRateCharts.js` (the charts configured in Settings → Graphs)
  - Logging: `LogService.js`, `LogsFile.js`, `navDiagnostics.js` (the tab navigator's trail of taps/swipes/snaps; sends a Sentry event "Navigation anomaly: …" when the strip settles on a tab React does not think is active, or when a tab button is long-pressed)
  - Monitoring: `sentry.js` - Privacy-protective crash/error reporting (Sentry)

- **widgets/** - Android home-screen widgets (react-native-android-widget)
  - `ExchangeRateWidget.js` (both widgets' layouts, built from the library's primitives: `ExchangeRateWidget`, one rate, and `ExchangeRatePairWidget`, two side by side for a full row), `exchangeRateWidgetRender.js` (data + render + `refreshExchangeRateWidgets`), `widgetTaskHandler.js` (launcher entry point, registered in `index.js`)
  - `ExchangeRateWidgetConfigScreen.js` (pick the chart when the widget is placed), `exchangeRateWidgetStore.js` (widgetId → chart, a file of its own, not in backups), `useExchangeRateWidgetSync.js` (redraws on chart changes, restores and backgrounding; mounted in `SimpleTabs`), `widgetConstants.js`
  - `BalanceForecastWidget.js` (the month-end forecast table, one line per account in a scrolling `ListWidget`), `balanceForecastWidgetRender.js` (forecast per account + render + `refreshBalanceForecastWidgets`), `BalanceForecastWidgetConfigScreen.js` (pick the columns and accounts), `balanceForecastWidgetStore.js` (widgetId → account ids + columns, a file of its own, not in backups), `useBalanceForecastWidgetSync.js` (redraws on restores and backgrounding; mounted in `SimpleTabs`)
  - `WidgetConfigScreen.js` - the one configuration screen registered in `index.js`; hands each widget its own screen by `widgetName`. `useWidgetConfigAnswer.js` - the launcher answer every screen shares
  - `widgetColors.js` - the colours every widget is drawn in: the phone's Material You palette on Android 12+, Penny's theme otherwise (see "Colours" under Home-Screen Widgets)
  - `RollingTextWidget.js` - the rate's text, whose digits roll when it changes (see "Rolling digits" under Home-Screen Widgets)

- **modules/** (repo root, not under `app/`) - Local Expo modules, autolinked from `./modules` at prebuild
  - `penny-installer/` - the silent self-updater (Kotlin): installs a downloaded Penny APK through a `PackageInstaller` session with no confirmation screen. See "Silent self-update" under Build Configuration
  - `penny-system-colors/` - the system palette (Kotlin): reads Android 12+'s tonal palettes for the widgets, and asks every widget to redraw when they change. See "Colours" under Home-Screen Widgets

- **db/** (1 file) - Database schema
  - `schema.js` - Drizzle ORM schema (tables: accounts, categories, operations, budgets, budgetPlans, budgetPlanLines, budgetPlanLineCategories, budgetPlanLineAccounts, budgetPlanLineLabels, budgetPlanLineGroups, plannedOperations, balanceHistory, appMetadata; `budgets` and `plannedOperations` are legacy/append-only since Budgets v3 — see docs/DATABASE.md)

- **defaults/** (2 files) - Default/seed data
  - `defaultAccounts.js`, `defaultOperations.js`

- **utils/** (4 files) - Utility functions
  - `resetDatabase.js`, `emergencyReset.js`, `categoryUtils.js`, `calculatorUtils.js`

- **styles/** (4 files) - Shared style definitions
  - `designTokens.js` - scalars (spacing, radii, font sizes, heights, icon sizes)
  - `componentStyles.js` - composite styles for recurring elements (card, chip, badge, button, section label, modal title)
  - `semanticColors.js` - scheme-keyed semantic colours for consumers that cannot read the theme context
  - `layout.js` - deprecated re-export of `designTokens.js`, kept for backward compatibility

### Context-Based State Management

The app uses React Context API for global state, with primary contexts that wrap the entire application in App.js:

1. **LocalizationContext** (`app/contexts/LocalizationContext.js`)
   - Manages app language (11 supported languages: en, it, ru, es, fr, zh, de, hy, ja, ko, pt)
   - Loads translations from separate files in `assets/i18n/` directory (one file per language)
   - Persists language preference to database (PreferencesDB)
   - Provides `t(key)` function for translations

2. **ThemeContext / ThemeColorsContext / ThemeConfigContext** (split across 3 files)
   - `ThemeContext.js` - Manages theme selection: 'light', 'dark', or 'system'
   - `ThemeColorsContext.js` - Provides the resolved color palette
   - `ThemeConfigContext.js` - Configuration and persistence (AsyncStorage)
   - Listens to OS appearance changes via `Appearance` API
   - Colors include: background, surface, primary, text, mutedText, border, selected, altRow, etc.

3. **AccountsContext / AccountsDataContext / AccountsActionsContext** (split across 3 files)
   - Manages financial accounts with CRUD operations
   - Each account has: id (uuid), name, balance (string), currency
   - Provides validation via `validateAccount()`
   - Exposes currencies from `assets/currencies.json`

4. **OperationsContext / OperationsDataContext / OperationsActionsContext** (split across 3 files)
   - Manages financial transactions with full CRUD and filtering
   - `SearchContext.js` provides search/filter state across operations
   - Filters live for the session only: nothing restores a search on launch (the old `OPERATIONS_FILTERS` row is deleted at start-up). Every active filter loads all matches at once, and the label match runs in JS, so the filtered list is the whole result set

5. **Other Contexts**
   - `BudgetsContext.js` - Budget management
   - `CategoriesContext.js` - Category management
   - `BudgetPlansContext.js` - Monthly plans and their lines (budget targets)
   - `DialogContext.js` - Global dialog/alert system
   - `DisplaySettingsContext.js` - UI preferences (e.g., hide balances)
   - `AppBlurContext.js` - Blur overlay state for security
   - `ImportProgressContext.js` - Import progress tracking
   - `UpdateDownloadContext.js` - App update download state

### Navigation Structure

Uses custom tab-based navigation (`app/navigation/SimpleTabs.js`) instead of react-navigation:
- **Operations**: Financial transactions with search, filtering, quick-add, split operations
- **Accounts**: Account management with full CRUD and multi-currency transfers
- **Categories**: Transaction categories screen
- **Graphs**: Financial visualizations (expense/income pie charts, balance history, spending prediction)

Bottom tab bar height is set to 80px with 24px bottom padding.

A full-screen form inside a tab (the account and category add/edit panels, in the Accounts tab or a Settings sub-panel) hides the bar while it is open through `useHideTabBar` (`app/contexts/TabBarContext.js`, a per-tab request SimpleTabs reads for the tab on screen): the bar, its fade and the "Install update" button go, swiping between tabs is off, and back closes the form. The form's footer then clears only the safe-area inset.

The add button is one for all tabs (`SHARED_FAB_TABS` in `app/contexts/TabFabContext.js`: Operations, Budget, Accounts). A screen still renders `<AddFAB />`, but on those tabs it draws nothing and only registers what the button does there; `app/components/TabFabHost.js` draws it once, beside the page strip in SimpleTabs. Between two tabs that have it the button stays put, towards a tab without one it fades with the strip's position. A new tab with an add button must be added to `SHARED_FAB_TABS` and to the host's `sources`; anywhere else (Settings sub-panels) `<AddFAB />` draws its own button in place. To move the button out of the way of something on the screen, pass a shared value as `lift`: an animated wrapper around `<AddFAB />` moves nothing.

### Key Components

- **SimpleTabs** (`app/navigation/SimpleTabs.js`): Main navigation container with custom tab bar
- **Header** (`app/components/Header.js`): Top header with settings icon and search integration
- **SettingsModal** (`app/modals/SettingsModal.js`): Settings hub - theme, language, backup/restore, Google Sheets export, logs, app updates
- **AccountsScreen** (`app/screens/AccountsScreen.js`): Full-featured account management with add/edit/delete
- **OperationsScreen** (`app/screens/OperationsScreen.js`): Full transaction management with search, filters, quick-add
- **GraphsScreen** (`app/screens/GraphsScreen.js`): Financial visualizations with multiple chart types

### Data Persistence

**Database Layer** (SQLite via Drizzle ORM):
- SQLite database (`penny.db`)
- Schema defined in `app/db/schema.js` - tables: accounts, categories, operations, budgets, budgetPlans, budgetPlanLines, budgetPlanLineCategories, budgetPlanLineAccounts, budgetPlanLineLabels, budgetPlanLineGroups, plannedOperations, balanceHistory, appMetadata
- Migrations managed by Drizzle Kit in `drizzle/` directory
- DB modules: `AccountsDB.js`, `BudgetsDB.js`, `BudgetPlansDB.js`, `CategoriesDB.js`, `OperationsDB.js`, `BalanceHistoryDB.js`, `PreferencesDB.js`

**Application Preferences** (PreferencesDB via SQLite):
- Language, theme, Google Sheets spreadsheet ID, and other preferences are stored in the `appMetadata` table via `PreferencesDB.js`
- Theme also persists to AsyncStorage as a fast-read fallback

**Database Services**:
- `app/services/db.js` - SQLite wrapper with transaction support
- `app/services/currency.js` - Precise currency calculations using `decimal.js` (avoids floating-point errors)
- **Exchange rates: history from the Frankfurter v2 API, "now" from Google.** Frankfurter (`app/services/frankfurter.js`, free, keyless, daily central-bank rates) is the source of every rate's history: the Graphs tab's rate charts read `ExchangeRateHistory`, which saves each pair's history under the cache directory and only asks for the days since the last visit. Frankfurter rounds to ~5 significant digits *in the direction asked*, so a rate below 1 is asked the other way round and inverted. Do not add a third rate source.
  - **The rate now is Google's** (`googleFinance.js` → `marketRate.js`): the price the owner swaps currency at person to person. Central banks fix once a day, not at weekends, and a pair can sit a day behind Google. There is no public API: it is the quote request Google Finance's own page makes (`batchexecute`, rpc `xh8wxf`), so it can change; every caller falls back to the central banks when it fails. `currency.fetchLiveExchangeRate` (conversions in operations and transfers) and `ExchangeRateHistory.fetchRateSeries` (the charts' latest point and headline, both widgets) read it, cached 10 minutes per pair.
  - **A Google quote is only used within 3% of the central banks' figure** (`MAX_MARKET_DEVIATION`): its thin pairs quote nonsense at weekends (RUB → AMD read 4.04 between weekdays of 4.35), which is also why Google's own daily history is not used for charts.
  - Tests: `jest.setup.js` stubs `marketRate` to "no quote", so tests that mock `fetch` for Frankfurter are not handed a second request; `__tests__/services/marketRate.test.js` unmocks it.
  - **Source per pair:** by default the API's *blend* (a median over every central bank quoting a currency). A pair with a currency in `HOME_PROVIDERS` (`frankfurter.js`: RUB → Bank of Russia, AMD → Central Bank of Armenia) reads those banks instead (`providers=` filter), because the blend trails the market on them by ~1% when the rouble moves. Add a bank only for a measured gap: for most currencies the blend is the closer figure, and some home banks publish a policy fix (CFETS for CNY sits ~0.9% off the market).
  - Conversions and the charts' daily series read the same source. A chart's saved history records it (`providers` in the cache file, decided by `currency.fetchRateSource`: do the banks quote both sides?) and is started over, never spliced, when that changes, including after an edit to `HOME_PROVIDERS`. The all-time line's monthly averages always read the blend.
  - A single bank has no median to outvote a bad day (CBA once published its dollar rate in the rouble's slot) or a quiet spell (CBR publishes nothing 1–12 January). So a home-bank live rate failing `isReasonableRate` reads the blend for that lookup, the charts drop one-day spikes past 50% (`dropRateSpikes`), and a short range starts from the last two fixings when it has fewer.
- `app/services/GoogleSheetsService.js` - Google Sheets export via native `@react-native-google-signin/google-signin` and Sheets REST API
- `app/services/DailyBackupService.js` - Automatic daily/weekly backup management
- `app/services/BackupRestore.js` - Import/export in JSON, CSV, SQLite formats

**Data Integrity**:
- Atomic transactions for all multi-step operations
- Foreign key constraints with deletion safeguards
- Precise currency arithmetic using integer cents internally

### Styling Patterns

- Uses `StyleSheet.create` for performance
- Dynamic colors from ThemeContext (`colors` object)
- Platform-specific adjustments via `Platform.OS` (Android only)
- Alternating row colors using `altRow` from theme
- Accessibility props included (accessibilityRole, accessibilityLabel, etc.)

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
- EAS project ID: `89372eb2-93f5-475a-a630-9caa827d8406`

#### EAS Build & CI/CD

**Gradle Properties Configuration:**

The project uses an Expo config plugin (`plugins/withR8Config.js`) to configure Gradle properties for both local and CI/CD builds. The `android/` folder is gitignored (managed workflow), so **all Gradle configuration must be done through config plugins**.

**Important:** Do NOT create or use `eas-build-gradle.properties` or similar files - they are not part of the EAS Build process. The proper way to configure Gradle is through:

1. **Expo Config Plugin** - `plugins/withR8Config.js` (using `withGradleProperties`)
2. **expo-build-properties** plugin (for SDK-level settings)

**Memory Configuration:**

The `withR8Config.js` plugin sets Gradle JVM memory limits optimized for GitHub Actions runners:

```javascript
'org.gradle.jvmargs': '-Xmx4096m -XX:MaxMetaspaceSize=1024m -XX:+HeapDumpOnOutOfMemoryError -XX:+UseG1GC'
```

- **4GB heap + 1GB Metaspace = 5GB total**
- GitHub Actions runners have 7GB RAM, leaving 2GB for OS, Node.js, and EAS CLI
- Previous configuration (6GB+2GB=8GB) caused builds to hang due to memory pressure

**Build Workflows:**

- `.github/workflows/build-release-apk.yml` - Local APK builds with EAS (`--local`)
- `.github/workflows/eas-build-android.yml` - Cloud builds with EAS
- `.github/workflows/play-release.yml` - Production AAB (built `--local`) submitted to Google Play via EAS Submit, automatically on every `penny-v*` tag (closed testing track)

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

The system installer (an `ACTION_VIEW` intent) always shows "Do you want to update this app?". A `PackageInstaller` session can skip it when every condition of `SessionParams#setRequireUserAction` holds: `USER_ACTION_NOT_REQUIRED`, the app declares `UPDATE_PACKAGES_WITHOUT_USER_ACTION` (in `app.config.js`, GitHub build only, next to `REQUEST_INSTALL_PACKAGES`), the user has allowed Penny to install apps, the app updates itself, and the APK targets a recent enough API. `modules/penny-installer` does that; `app/services/silentInstaller.js` reads it; `AppUpdateService.launchApkInstaller` uses it whenever `canInstallSilently()` and falls back to the system installer otherwise (Android 11 and older, an OTA bundle on a binary without the module, "Install unknown apps" not granted yet: that screen is the one that asks for it).

- **Installing only ever starts from a tap.** With no screen in the way, an install closes Penny, so `downloadAndInstallApk` hands a silent install back (`deferSilentInstall`, `{ installDeferred: true }`) and `UpdateDownloadContext` keeps the APK as ready (`isUpdateReady`): `UpdateReadyButton` ("Install update", docked bottom-left above the tab bar, clear of the add button) offers it until the update is installed; a tap runs `installReadyUpdate`. It is hidden while a download or install runs and over Settings sub-panels, stays after a cancelled or failed install, and goes away when a new download starts or the APK is gone (`incomplete_download`, `file_missing`). Everything installs through `installDownloaded`, which decides `silent` once per tap and passes it down, takes the pre-update backup at the tap on either route (`backupBeforeUpdate`; a deferred download took none, and while the button waits a download-time snapshot could be days old), shows "Backing up…" then "Installing…" (silent only: the system installer is its own screen), refuses a second install or download with `UPDATE_IN_PROGRESS` rather than ignoring it, explains failures in its own dialog, and does nothing on a Play build. The update panel closes from `onStarted`, the same hand-off to the settings row as a download.
- **The status arrives at `InstallResultActivity`** (not exported, `taskAffinity=""`, finishes in `onCreate`): `STATUS_PENDING_USER_ACTION` starts Android's confirmation after all, `STATUS_SUCCESS` arrives in the new process and reopens Penny (best effort: Android 14+ may refuse a background start), a failure is named (`conflict` → signed with another key, `incompatible` → older build or wrong device, `blocked`, `storage`, `invalid` → the APK is deleted). The first status settles the `install` promise; later ones (how Android's own confirmation ended) are `onInstallStatus` events, and a status that never comes resolves as `pending` after 2 minutes, with anything Android says afterwards still reported. Both reach `onLateInstallFailure`, which the context shows. Whether an older session is still open is asked of `PackageInstaller.mySessions`, not remembered: a tap on Install abandons whatever session of ours is still listed (a lost status, a confirmation nobody sees) and stages a fresh one, its old promise resolving as `superseded`. A session committed less than 5 s ago (`RECENT_SESSION_MS`) is not abandoned, because Android may be installing it. The age comes from `CommitStamps`, a process-level object (so a JS reload does not lose it) stamped at creation and again at commit; for a session this process did not stamp, `SessionInfo.getCreatedMillis()` (API 30+) is used, and older than that is assumed. The guard is best effort: a slow verify or install can outlast 5 s, and nothing reliable says a session is still installing. `ERR_INSTALL_IN_PROGRESS` is left for a second tap while an APK is still being copied in, a session that recent, or a session Android will not abandon; `isInstallBusy()` lets JS ask before the pre-update backup (`preflightInstall`). Known gap: the status goes to an activity `PendingIntent`, which Android may not start while Penny is in the background, so the status of a session committed just before the user leaves Penny can be lost (Android's docs say to use a notification for `STATUS_PENDING_USER_ACTION` then).
- **The APK matches the device**: `extractApkAsset` picks by `Build.SUPPORTED_ABIS` (`getCapabilities().supportedAbis`, preferred first), then an APK that names no ABI; an APK for another CPU is never a fallback, so a release that has only `_x86_64.apk` (the two ABIs are built in parallel and attached as each finishes) counts as having no APK yet. Without the native field an ARM phone is assumed. `INCOMPATIBLE_APK` stops a mismatched file before download and before install.
- **`setPackageSource` is deliberately not called**: Android 13+ applies restricted settings to apps whose source is a downloaded/local file, and the bank-notification listener is one of them.
- **The first update after this shipped still asks**: the installed build uses the old route. Native changes need a new APK, and the native code has no test in this repo (no `android/` project); it was checked by compiling against `android.jar` (API 36) and a Robolectric suite run outside it (status routing, confirmation fallback, session params, validation).

**Local Builds on CI:**

When using `eas build --local` in CI:
- ✅ DO wait for build completion (no `--no-wait` flag)
- ✅ DO set appropriate memory limits for the runner
- ❌ DO NOT use `--no-wait` with `--local` (meaningless for synchronous local builds)

**Troubleshooting Build Hangs:**

If builds hang on GitHub Actions:
1. Check Gradle memory settings in `plugins/withR8Config.js`
2. Verify runner has enough RAM (GitHub Actions standard: 7GB)
3. Look for OOM errors in build logs
4. Consider reducing parallel builds or caching if memory-constrained

**Reference Documentation:**
- See `docs/R8_CICD_SETUP.md` for complete R8/ProGuard configuration
- [EAS Build Local Builds](https://docs.expo.dev/build-reference/local-builds/)
- [Expo Config Plugins](https://docs.expo.dev/config-plugins/introduction/)

## Development Guidelines (from .github/copilot-instructions.md)

### Code Organization
- Use modular structure separating components, screens, services, contexts
- Keep reusable components in `components/` directory, organized into feature subdirectories (operations/, search/, graphs/, accounts/, modals/)
- Organize assets in `assets/` folder
- Use functional components and React hooks

### State Management
- Use React Context API for global state (already implemented)
- Avoid prop drilling by leveraging contexts

### Styling
- Use `StyleSheet.create` for consistent and performant styles
- Ensure responsive design using `Dimensions`, `PixelRatio`
- Android-only focus: no platform-specific files needed

### Performance
- Use `useMemo` and `useCallback` to optimize re-renders (already used in AccountsContext)
- Avoid anonymous functions in render methods
- Use FlatList for rendering large lists efficiently

### Accessibility
- Include accessibility props (accessibilityRole, accessibilityLabel, accessibilityHint)
- Test with screen readers (TalkBack for Android)

### Security
- Avoid storing sensitive data in plain text
- Use secure storage libraries like `react-native-keychain` for sensitive data
- Validate user inputs to prevent injection attacks

### Modal Sub-Navigation: Subpanel Pattern

**Rule: never open a new modal for secondary views inside an existing modal. Use the subpanel pattern instead.**

`SettingsModal` is the reference implementation. When a settings row leads to a secondary view (language picker, export options, confirmation, logs, etc.), that view slides in over the main settings list within the same modal — no `showDialog`, no nested `Modal`, no extra screen.

**Core pattern:**

```javascript
// State
const [activeSubPanel, setActiveSubPanel] = useState(null); // null | 'language' | 'export' | ...
const settingsAnim = useRef(new Animated.Value(0)).current;  // main list: 0=visible, 1=dimmed/shifted
const subPanelAnim = useRef(new Animated.Value(0)).current;  // subpanel: 0=hidden, 1=visible

const openSubPanel = useCallback((panel) => {
  setActiveSubPanel(panel);
  Animated.parallel([
    Animated.timing(settingsAnim, { toValue: 1, duration: 200, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    Animated.timing(subPanelAnim, { toValue: 1, duration: 260, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
  ]).start();
}, [settingsAnim, subPanelAnim]);

const closeSubPanel = useCallback(() => {
  Animated.parallel([
    Animated.timing(subPanelAnim, { toValue: 0, duration: 180, easing: Easing.in(Easing.quad), useNativeDriver: true }),
    Animated.timing(settingsAnim, { toValue: 0, duration: 240, easing: Easing.out(Easing.cubic), useNativeDriver: true }),
  ]).start(() => setActiveSubPanel(null));
}, [settingsAnim, subPanelAnim]);

// JSX — single Animated.View, conditionally mounted
{activeSubPanel && (
  <Animated.View style={[styles.subPanelContent, { transform: [{ translateX: subPanelTranslateX }], opacity: subPanelOpacity }]}>
    {/* header with back arrow */}
    {activeSubPanel === 'language' && <LanguageContent />}
    {activeSubPanel === 'export' && <ExportContent />}
    {/* ... */}
  </Animated.View>
)}
```

**Easing conventions:**
- Exit (main list fades/slides away): `Easing.in(Easing.quad)`, 200ms
- Entry (subpanel slides in): `Easing.out(Easing.cubic)`, 260ms
- Reverse on close: 180ms exit for subpanel, 240ms entry for main list

**Critical: never use `Animated.delay` or `Animated.sequence` with `useNativeDriver: true`.** The delay node does not propagate `useNativeDriver`, breaking native-thread transform animations. Use asymmetric durations inside `Animated.parallel` to achieve visual stagger without a delay node.

**Conditional mount vs always-in-tree:** Mount the `Animated.View` only when `activeSubPanel !== null`. An always-mounted view with `opacity: 0` conflicts with the animated value and causes the panel to appear without sliding.

**Confirmation flows (destructive actions):** Use a centered layout inside the subpanel — warning icon + message text + destructive button. The back arrow serves as cancel; no separate cancel button needed.

**Long async operations (e.g. Google Sheets export):** Keep the subpanel open during the async work. Show an `ActivityIndicator` inline on the triggering row. On success, show inline feedback (green checkmark, "Open" button) on the same row. On error, show inline error text. Never close the subpanel silently while work is in-flight.

**Share-sheet exports (Expo `Sharing.shareAsync`):** Do not show a success dialog — the share sheet is the user feedback. `shareAsync` resolves when the sheet is dismissed with no cancel signal, so you cannot distinguish cancel from success.

**Log/chat-style lists:** Use `FlatList` with `inverted={true}` and `data={entries.slice().reverse()}`. Newest entry is always item[0], shown at the bottom automatically — no `scrollToEnd` calls needed, and no mount cost from rendering all entries at once.

### Home-Screen Widgets

There are two exchange-rate widgets, built with `react-native-android-widget` (configured in `app.config.js`, `WIDGETS`): `ExchangeRate` (one rate, 3×2) and `ExchangeRatePair` (two rates in one card, 5×2: each rate centred over its own half, the window, the date and "↻ 14:05" shown once in a middle column laid over them with `OverlapWidget`, level with the names, the rates and the moves, a hairline between the two lines only). Both share the store, the task handler, the setup screen (which asks for one chart or two by `widgetName`) and the per-rate layout (`ratePanel`, `centered` for the pair's halves): text padded, the line and its fill running to the card's edges and bottom with the SVG rounding its own bottom corners. The pair's middle shows the older of the two dates and fetch times, so neither half looks fresher than it is.

Each widget shows its window ("‹ Month ›": beside the move on the one-rate widget, atop the middle on the pair), its arrows stepping through `RATE_RANGES` and stopping at the ends. The window is the widget's own (`exchangeRateWidgetStore`'s `getWidgetWindow`/`setWidgetWindow`, a file apart from the charts): switching it never changes the chart's range in Settings, and a widget never switched shows its first chart's range. Both halves of the pair follow one window (`applyWidgetWindow`). Setting a widget up again drops its window, so it shows the chart just picked. Steps go through `stepWidgetWindow`, which reads and writes the windows file under one queue, so quick taps in headless tasks are not lost. A one-rate widget too narrow for the move and both arrows shows "Month ›", one tap stepping round (`wrap`). The window stays when a rate fails to load, so a window that would not load can be left. A rate read from the cache after a failed fetch shows "offline" in the date's place.

A third widget, `BalanceForecast` (4×2), is a table of the accounts the user picked, one line each, with the columns they picked (`FORECAST_COLUMNS`: the balance now, the daily spending rate, and what the account will open next month with (the 1st, every day through the month's last spent, today included) at its trailing 30-day rate, which is the balance chart's forecast: `forecastMonthEndBalance` in `utils/spendingPrediction.js`, fed by the same `getTotalExpenses`/`getFirstOperationDate` reads). An account with a rounding step (`autoTxnRounding`/`autoTxnRoundingMode`: 10, 100 or 1000; nearest, up or down) has its daily rate rounded the same way (`accountRateRounding` → `dailySpendingRate`), on the widget and the Graphs chart alike, so a round balance forecasts a round one. One line per account is what lets two accounts with every column fit two cells without scrolling. Each figure column is as wide as its widest text (`columnWidths`, from estimated glyph widths), narrowed in proportion when the names would get less than 56 dp, and its cells autosize (`adjustsFontSizeToFit`) to the box. The lines sit in a `ListWidget` the launcher scrolls; each list item carries the deep link itself, since list items are drawn apart from the card. It honours Settings' hide-balances and leaves archived accounts out. Its store keeps either a list of account ids or `null` for "every account": the setup screen saves `null` when every account is picked (a new widget starts with all of them picked), so an account opened later joins the widget rather than being left off. It is redrawn when the app goes to the background and after the headless bank task books operations (`backgroundBankTask`).

Things that are easy to get wrong:

- **Widget components are plain functions, not React components.** The library builds the RemoteViews tree by calling them directly: no hooks, no context, no state. They take their colours from `widgetColors(theme, palette)` (below) and text through `translate(language, key)` (`notificationStrings.js`), and return `{ light, dark }` variants.
- **The task handler runs headless** (app closed) for WIDGET_ADDED/UPDATE/RESIZED/DELETED, like the background bank task. It reads the same services the app does (`ExchangeRateHistory`, `ExchangeRateCharts`); every read must degrade to an "empty"/"error" widget rather than throw.
- **The library registers one configuration screen for all widgets.** `index.js` registers `WidgetConfigScreen`, which dispatches by `widgetName`; a new widget adds its branch there, and its own route in `widgetTaskHandler`. Every screen answers the launcher through `useWidgetConfigAnswer` (exactly one `setResult`, hardware back as cancel, the draw given 4 s before it is left to a background refresh).
- **A tap opens `com.heywood8.monkeep://graphs`**, which `SimpleTabs` routes to the Graphs tab, except on the "↻ 14:05" fetch time and the window's arrows. The fetch time's `clickAction` is `REFRESH_RATES`, which reaches the task handler as `WIDGET_CLICK`; it redraws at once from the cache ("↻ …"), then with `force: true`, then refreshes the other widgets. An arrow's is `RATE_WINDOW` with `{ step: -1 | 1 }` (`stepExchangeRateWidgetWindow`), redrawn from the cache (`preferCache`) and then topped up; a faint arrow at either end still takes the tap, so it does not fall through to opening the app.
- **Tap areas are their own layer.** The library draws the widget as one bitmap and turns each view with a `clickAction` into a transparent overlay frame matching that view's bounds. A tap target is therefore only as big as its box, and padding a glyph's box to a thumb's size pushes the figures and shrinks the line. Instead, the exchange-rate widgets draw the arrows and "↻ 14:05" without a `clickAction`, and lay empty boxes the size of a thumb over them in an `OverlapWidget` layer (`tapZone`/`windowZones`). This holds in every state, the failure footer included.
  - One-rate widget: the refresh zone is the top right corner, 96 dp wide and at most 40% of the card, so a narrow widget's rate still opens the app. The window's halves are 52×44 dp each.
  - Pair: the arrows are 44×36 dp, and the refresh is 80×48 dp under them, kept clear of the halves' figures.
  - Sizes come from the line heights they cover. Text is set in sp, so the zones grow with the system font size (`fontScale`, from `PixelRatio.getFontScale()` in the render module, capped at 2).
  - Overlays stack in the order of their tree-path ids (`0`, `0-0`, `0-0-1`, sorted as strings in `WidgetFactory`). The root's deep link therefore lies under everything, and a later sibling's subtree lies over an earlier one's. Keep the zone layer the last child of its `OverlapWidget`.
- **The widget names (`ExchangeRate`, `ExchangeRatePair`, `BalanceForecast`) must never change**: the launcher keys placed widgets by them.
- **Picker label and description are localized** by `plugins/withWidgetStrings.js` from `assets/i18n` (`widget_rate_label`/`widget_rate_description`, `widget_pair_label`/`widget_pair_description`, `widget_forecast_label`/`widget_forecast_description`; `WIDGET_STRINGS` in the plugin). It must stay *before* the library in `plugins` (Expo runs earlier plugins' mods last), because it strips the library's `translatable="false"` from the description; a translated untranslatable string fails release builds (lint `ExtraTranslation`).
- **The launcher draws a widget from the top at the height it reports**, which can be taller than the cell it shows (the library uses `OPTION_APPWIDGET_MAX_HEIGHT` in portrait and an unscaled `ImageView`), so the bottom few dp may be clipped. Keep what matters at the top; don't size content to fill `height` exactly.
- **Native changes need a new APK/AAB**: OTA updates cannot add or change a widget, and widgets do not run in Expo Go.

**Colours (Material You).** On Android 12+ the widgets follow the phone's palette, as the system's and Google's widgets do, instead of Penny's fixed near-black/white card. `modules/penny-system-colors` reads the five tonal palettes (`accent1..3`, `neutral1..2`, shades 0–1000, the `@android:color/system_*` resources) and `widgetColors.js` maps them onto the roles the widgets draw with, in the shades Glance's dynamic scheme uses: card `accent2` 50 / 800, text `neutral1` 900 / 100, secondary text `neutral2` 700 / 200, line and arrows `accent1` 600 / 200, faint arrows and the hairline `neutral2` 200 / 700 (light / dark).
- Rises, falls and a forecast below zero keep Penny's green and red (`success`, `overspend`, `destructive`) whatever the wallpaper. Contrast holds for any palette because a Material tone fixes luminance whatever its hue; `__tests__/widgets/widgetColors.test.js` measures it on greys at those tones.
- No palette (Android 11 and older, an OTA bundle on a binary without the module, a failed read, a palette missing a shade) means Penny's own `lightTheme`/`darkTheme`, never a mix. The render modules read the palette once per draw, after the rates load, and hand it to both variants.
- A widget is a picture, so a new palette shows only once Penny redraws. Android reports no palette change to an app (it arrives as a resource overlay, which `Application.onConfigurationChanged` is not told about), so `PaletteWatcher` (started with every process from `PennySystemColorsPackage`) watches what the palette is made from: the wallpaper's colours (`WallpaperManager.addOnColorsChangedListener`) and the colour choice in "Wallpaper & style" (an observer on the secure setting `theme_customization_overlay_packages`, which AOSP's picker writes and SystemUI reads; never read, only watched). On either it re-reads the palette over the next minute, and when it differs from the one it last saw sends `ACTION_APPWIDGET_UPDATE` to every provider with placed widgets: the library's `onUpdate`, then a normal `WIDGET_UPDATE` draw (rates over an hour old are topped up on the way, as on the hourly update). The palette counts as seen only once that request went out, so a failure is retried. It also checks at each process start (a palette never seen counts as changed, so the first start after this shipped redraws the old black widgets). Missed while Penny's process is not running: the hourly update and the redraw on backgrounding catch that.
- The native code has no test in this repo (no `android/` project). It was compiled against `android-all` (API 36) and checked with a Robolectric suite run outside it (palette shape, no palette below API 31, redraw on a new palette only and to placed widgets only, the start-up check posted after `onCreate`, the colour-choice observer's delayed re-reads).

**Rolling digits (a patched library).** A widget is one bitmap, so nothing on it can move. When a rate changes, its digits roll anyway, 4,459 → 4,460 → … → 4,465: old digit down and out, new one in from above (the other way on a fall). This comes from Penny's patch to the library, `patches/react-native-android-widget@0.24.0.patch` (`patchedDependencies` in `package.json`; `bun install` applies it).
- The rate is a `RollingTextWidget` (`app/widgets/RollingTextWidget.js`): a TextWidget with a `rollingGroup`, 0 on the one-rate widget, 0 and 1 for the pair's halves, and a `rollingKey`, its pair and amount. A group remembers its last text, so a half keeps its group even when the other half shows a message; a new key in its place (another chart) is a new figure, shown at once rather than rolled to.
- Natively (`RollingText.java`), a rolling text is drawn transparent in the bitmap and shown in live views over it (`res/layout/rn_widget_rolling.xml`): one `ViewFlipper` per character with two TextViews, placed at the character's own x and with its baseline on the drawn line's (a fallback glyph such as ֏ makes its slot's line taller than a digit's). Only a widget with something rolling is sent the layout holding them (`rn_widget_rolling_host.xml`, the library's own `rn_widget.xml` plus the slots), so the forecast widget and every widget below Android 12 inflate none.
- When the text changes to one of the same shape (digits where digits were, every other character equal), each step is a full update in which only the changing slots flip, at most 8 steps. Another shape (9.99 → 10.01) shows at once, and so does any change while the screen is off: nobody sees it, and a process killed before its steps ran would leave the old figure up.
- A flipper animates whenever it is told which child to show, even the one it already shows. Never send a frame that names a child for a slot that is not changing; the frame after the last roll names none.
- The slots are bold sans-serif, and hidden from accessibility (the widget's label says the rate). A rate in another weight, cut short or clipped by its box, wrapping or longer than 16 characters stays in the bitmap and does not roll, and so does every rate below Android 12 (API 31).
- The native code has no test in this repo (the managed workflow has no `android/` project). It was checked with a Robolectric suite run outside it: real `RemoteViews` reapply, frames per step, flips per slot, night colours, baselines.
- The layout, its ids (`RollingIds.java`) and the animations are generated by `scripts/rollingWidgetResources.js`. To change the patch: `bun patch react-native-android-widget`, edit (re-run the script for the generated files), then `bun patch --commit node_modules/react-native-android-widget`. Bumping the library means rebasing the patch.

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

The grid renders a plain `View`, so a host that can overflow wraps it in a `ScrollView`. Hosts: `BudgetPlanLineModal`, `SplitOperationModal`, `PickerModal`, `OperationModal`, `NotificationBindingCard`, `NotificationProcessingContentPanel`.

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

Hosts: `PickerModal`, `OperationModal`, `BudgetPlanLineModal` (transfer target + execution account + spending-account filter), `AccountsScreen` (transfer-on-delete).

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

**Testing Framework:**
- Jest (`jest`) - Test runner and assertion library
- React Native Testing Library (`@testing-library/react-native`) - Component testing utilities
- `jest-expo` - Expo-specific Jest preset
- `react-test-renderer` - React component rendering for tests

**Test Organization:**
- Tests located in `__tests__/` directory
- Directory structure mirrors app structure: `contexts/`, `services/`, `integration/`, `components/`
- Test files use `.test.js` naming convention
- Setup file at `jest.setup.js` for global mocks and configuration

**Running Tests:**
```bash
npm test                  # Run all tests
npm test -- --watch      # Run in watch mode
npm test -- <pattern>    # Run specific test files matching pattern
```

**IMPORTANT: When running tests as an AI agent, always use the silent/quiet mode to reduce token usage:**
```bash
npm test -- --silent     # Only show test failures, not passing tests
```
This minimizes output and focuses on what needs attention.

**CRITICAL: Test Quality Requirements**

**All tests must be 100% passing before any code changes are committed or considered complete.**

When working on this codebase, you MUST:

1. **Run tests before making changes** - Verify the test suite is passing before you begin
2. **Run tests during development** - Test frequently as you make changes to catch issues early
3. **Run tests before committing** - All tests must pass before creating any commit
4. **Fix broken tests immediately** - If your changes break existing tests, fix them before proceeding
5. **Add tests for new functionality** - New features and bug fixes should include appropriate test coverage
6. **Never commit failing tests** - Under no circumstances should code be committed with failing tests
7. **Investigate test failures thoroughly** - Understand why a test failed; don't skip or disable tests without excellent reason

**Test failures are blockers.** If tests are failing:
- Stop and investigate the root cause
- Fix the underlying issue (don't modify tests to pass without fixing the actual problem)
- Only proceed when all tests pass
- If a test is genuinely incorrect, fix the test AND document why in your commit message

**Before pushing to remote:**
```bash
npm test  # Must show all tests passing (0 failed)
```

If tests fail, DO NOT push. Fix the failures first.

### Code Review Before a Pull Request

**After implementing a feature and passing tests, run a code review of the change before opening the pull request.** Invoke the `/code-review` skill on the working diff (default effort, or `high`/`max` for larger or riskier changes), address the findings it surfaces (fix them, or consciously decide they're not worth acting on), then open the PR. This is a required step in the feature workflow: implement → tests green → `/code-review` → PR → CI green. Do not skip it for non-trivial feature work.

### Wait for CI After Opening a Pull Request

**Opening the PR is not the end of the task — the PR is only done when CI is green.** After creating or pushing to a PR, wait for the GitHub Actions checks to finish and inspect the result (`gh pr checks <N> --watch`, or poll `gh pr checks <N>`). If any check fails (lint, tests, CodeQL, title validation, etc.), read the failing job's log (`gh run view --job <job-id> --log`), reproduce the failure locally, fix it, commit, push, and wait for CI again. Repeat until every required check passes. Do not report a PR as finished, and do not move on to the next task, while CI is red or still running.

**Reproduce CI checks locally before and after pushing** so you catch failures without burning CI round-trips:
- Lint runs `eslint . --ext .js,.jsx,.ts,.tsx --max-warnings 0` — **zero** warnings allowed, so a single new `react/prop-types` (or any) warning fails the build. Run `npx eslint . --ext .js,.jsx,.ts,.tsx --max-warnings 0` locally and get it clean before pushing. For unavoidable warnings in test mocks, follow the existing convention (`/* eslint-disable react/prop-types */` at the top of the test file, as in `__tests__/screens/AccountsScreen.test.js`).
- Tests must pass (`Run Tests` job). Remember the worktree caveat: run `npx jest --testPathIgnorePatterns=/node_modules/` locally (the default config's `/.claude/` ignore otherwise matches the whole worktree path and runs zero tests).
- The PR title must follow Conventional Commits (a `Validate PR title` check enforces it).

**Testing Patterns:**

1. **Context Testing** (see `__tests__/contexts/ThemeContext.test.js`):
   - Use `renderHook` from `@testing-library/react-native` to test custom hooks
   - Wrap hooks with their Provider component using `wrapper` pattern
   - Test initialization, state changes, persistence, and cleanup
   - Group related tests with `describe` blocks (Initialization, Behavior, Edge Cases)
   - Use `waitFor` for async state updates
   - Use `act` wrapper for state-changing operations
   - Mock dependencies (AsyncStorage, Appearance API, etc.)
   - Clear mocks and AsyncStorage in `beforeEach`

2. **Service/Utility Testing** (see `__tests__/services/currency.test.js`):
   - Test pure functions with various inputs
   - Include edge cases: zero, negative, empty, invalid inputs
   - Test precision and floating-point accuracy (critical for currency)
   - Add regression tests for known bugs or critical accuracy requirements
   - Group tests by function with `describe` blocks
   - Use descriptive test names explaining what is being tested

3. **Integration Testing** (see `__tests__/integration/AccountManagement.test.js`):
   - Test complete workflows (CRUD cycles, multi-step operations)
   - Mock database layer and track state changes
   - Test concurrent operations and race conditions
   - Verify data integrity across multiple operations
   - Test error handling and recovery
   - Include regression tests for bugs and edge cases

4. **Component Testing** (see `__tests__/components/`):
   - Use `render` from `@testing-library/react-native`
   - Test user interactions with `fireEvent` or `userEvent`
   - Verify rendered output with queries: `getByText`, `getByTestId`, etc.
   - Mock contexts using wrapper pattern
   - Test accessibility props and behavior

**Mocking Patterns:**

- **AsyncStorage**: Mocked globally in `jest.setup.js`
- **expo-sqlite**: Mocked with spy functions for DB operations
- **react-native APIs**: Mock Appearance, DateTimePicker, etc. in `jest.setup.js`
- **Third-party libraries**: Mock chart-kit, SVG, gesture-handler in setup file
- **number-flow-react-native** (the Graphs rate card's rolling headline): mocked in `jest.setup.js` as plain text formatted the way the library formats it; `NumberFlow` is a `jest.fn`, so a test reads the props it was last given (`animated`, `continuous`)
- **Database services**: Mock in integration tests to control DB behavior
- **UUIDs**: Mock `react-native-uuid` for predictable test IDs

**Best Practices:**

- Clear all mocks in `beforeEach` to ensure test isolation
- Use `waitFor` for async operations, not arbitrary timeouts
- Wrap state updates in `act` to avoid warnings
- Test both happy paths and error cases
- Add regression tests when fixing bugs
- Use descriptive test names: "should do X when Y"
- Group related tests with `describe` blocks
- Test state persistence (AsyncStorage/SQLite operations)
- Mock external dependencies, test internal logic
- Verify cleanup (listeners removed, resources freed)
- Test data type consistency (strings vs numbers, especially for currency)
- For financial calculations, verify precision and avoid floating-point errors

**Common Test Structure:**
```javascript
describe('ComponentOrService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Additional setup
  });

  describe('Feature Group', () => {
    it('does something specific', async () => {
      // Arrange: Set up test data and mocks

      // Act: Perform the operation

      // Assert: Verify the result
    });
  });

  describe('Regression Tests', () => {
    it('handles edge case that caused bug #123', () => {
      // Test specific regression
    });
  });
});
```

**What to Test:**

- Context providers: initialization, state management, persistence
- Services: business logic, calculations, data transformations
- Database operations: CRUD, transactions, error handling
- Integration flows: multi-step user workflows
- Validation functions: all edge cases and error conditions
- Error handling: graceful degradation, error messages
- Concurrent operations: race conditions, state consistency
- Cleanup: resource disposal, listener removal

**What NOT to Test:**

- Implementation details (internal state, private methods)
- External library behavior (assume they work correctly)
- Exact styling or visual appearance (use snapshot tests sparingly)
- Complex integration with native modules (use E2E tests instead)

## Current Implementation Status

**Completed:**
- ✅ Basic app scaffold with Expo
- ✅ Custom tab navigation (Operations, Accounts, Categories, Graphs, Budgets)
- ✅ Theme system (light/dark/system)
- ✅ Internationalization (11 languages)
- ✅ Account management (full CRUD, multi-currency transfers)
- ✅ Operations management (full CRUD, search, filtering, quick-add, split operations)
- ✅ Categories management (full CRUD)
- ✅ Budgets (budget tracking with progress bars)
- ✅ Graphs (expense/income pie charts, balance history, spending prediction, category spending)
- ✅ Backup/restore (JSON, CSV, SQLite formats)
- ✅ Google Sheets export (via native Google Sign-In)
- ✅ Daily/weekly automatic backups
- ✅ App update checking and download
- ✅ Display settings (hide balances)
- ✅ Developer tools (logs viewer, emergency reset)
- ✅ SQLite persistence via Drizzle ORM
- ✅ Comprehensive test suite (80+ test files)
