Each numbered group is one pull request, in this order, each releasable on its
own. Every group ends with the project's ship steps: `npx jest
--testPathIgnorePatterns=/node_modules/ --silent` and `npx eslint . --ext
.js,.jsx,.ts,.tsx --max-warnings 0` clean, `/code-review`, PR with a Conventional
Commits title, CI green.

## 1. Data layer: summary, period presets, folder expansion (PR 1, no visible UI)

- [x] 1.1 Add `app/utils/periodPresets.js` with `resolvePeriodPreset(preset, today)` for `this_month | last_month | last_30_days | this_year` and `matchPeriodPreset(dateRange, today)`, returning local `YYYY-MM-DD` strings
- [x] 1.2 Unit tests for 1.1: month boundaries, January "last month", leap February, 30-day window including today, `matchPeriodPreset` returning null on a stale range (spec "Preset range on a later day")
- [x] 1.3 Add `summarizeOperations(ops, currencyByAccountId)` (e.g. `app/utils/searchSummary.js`) returning `{ count, byCurrency: { [code]: { expense, income } } }` with decimal sums via `app/services/currency.js`; transfers counted, not summed
- [x] 1.4 Unit tests for 1.3: single currency, several currencies, transfers only counted, empty input, precision (`0.1 + 0.2`)
- [x] 1.5 Expose `searchSummary` from `OperationsDataContext` (memoised on `filteredOperations` and account currencies; `null` when `!hasActiveSearch`)
- [x] 1.6 Expand `categoryIds` to descendants from the in-memory category tree in `withLocalMatches` (OperationsActionsContext) and use the same expanded set in the `filteredOperations` category pass; persisted `categoryIds` stay as picked
- [x] 1.7 Tests for 1.6: folder id matches child and grandchild operations in both the SQL filter call and the in-memory pass; persisted value unchanged
- [x] 1.8 Ship PR 1 (#1941)

## 2. Search card becomes the result summary, reset with undo (PR 2)

- [x] 2.1 `SearchInsightCard`: add a muted "Reset" text button at the right of the count row (styles from `componentStyles` / `designTokens`, 44 dp target, `accessibilityLabel` "Reset all filters"); keep the −expense / +income totals and the month bars as they are
- [x] 2.2 `SearchInsightCard`: drop the ✕ from the "Find by" title row (Reset replaces it); keep the title itself until PR 4, where the facet chips take over naming the search
- [x] 2.3 Keep the card shown for every active search (text or any facet; it already is), and announce count changes politely (`accessibilityLiveRegion`) without re-announcing while the last answer is held during a reload
- [x] 2.4 Extend `undoInfo` with `kind: 'search-reset'` and a `searchState` snapshot; reset = snapshot, then `clearAllSearch`; Undo restores the snapshot (done via `updateSearchFilters(snapshot)`); a newer reset replaces a pending one; the undo offer is withdrawn once a new search starts
- [x] 2.5 Remove the "Clear all" button from the `ExpandableFilters` footer (reset now lives in the card)
- [x] 2.6 Decide the fate of PR 1's `searchSummary` / `summarizeOperations`: the card keeps `buildSearchInsight` (it carries the month chart); if nothing else reads `searchSummary`, remove it and its tests rather than leave dead code (removed)
- [x] 2.7 i18n in all 11 files: "Reset", "Search reset"; reuse existing "Undo" and `operations_count` (reused existing `reset`; added `search_reset`, `reset_all_filters`)
- [x] 2.8 Tests: Reset clears state and shows the undo snackbar; Undo restores text and every facet; expiry keeps the reset; title row has no ✕; card present for a text-only search
- [x] 2.9 Ship PR 2 (#1943)

## 3. Exit vs erase, collapsed pill, Drive status routing (PR 3)

- [x] 3.1 `SearchBar` open state: back arrow on the left (exit), ⊗ inside the field only while text is non-empty; remove the right-hand close X; the filter toggle button stays until PR 4
- [x] 3.2 `SearchBar` collapsed state driven by one `pillContent` prop: `plain | applied | status`; `applied` renders the accent-tinted list of text and facet values joined by " · " with ellipsis and a ✕ that triggers reset-with-undo; tap elsewhere reopens with the same state
- [x] 3.3 Build the applied-filters label in a pure helper shared with the future facet chips (reuse `FilterChipStrip`'s date/amount formatting) — `app/utils/appliedFilters.js`
- [x] 3.4 Status router in `OperationsScreen`: Drive status goes to the pill only when search is closed and `!hasActiveSearch`, otherwise to a status snackbar in the undo slot with the cancel action; hidden while `undoInfo` is set and shown again after
- [x] 3.5 Remove the "Close" button from the `ExpandableFilters` footer; system back exits search (filters kept)
- [x] 3.6 Accessibility labels: "Exit search", "Clear text", "Reset all filters"; 44 dp targets
- [x] 3.7 i18n in all 11 files for the new labels
- [x] 3.8 Tests: back arrow and system back keep filters and show the applied pill; ⊗ clears text only; pill ✕ resets with undo; Drive status in pill vs snackbar per state; undo snackbar takes precedence over status; cancel from the snackbar calls `cancelDriveBackup`
- [x] 3.9 Ship PR 3 (#1945)

## 4. Facet strip with Period, Type and Amount sheets (PR 4)

- [x] 4.1 Add `app/components/search/FacetStrip.js`: horizontal chips Period, Category, Type, Account, Amount, plus Label when active; empty = facet name, active = value in selected style with per-chip ✕; `accessibilityState.selected`
- [x] 4.2 Add `app/components/search/FacetSheet.js` on `ModalShell`, one sheet at a time, body switched by facet; live apply to `searchState`; per-facet reset; primary button "Show N" from `filteredOperations.length`
- [x] 4.3 Period body: four presets via `resolvePeriodPreset`, custom from/to with the native date picker; chip label via `matchPeriodPreset` or formatted range in the app language
- [x] 4.4 Type body: Expense / Income / Transfer toggles (existing icons and selected-chip colours)
- [x] 4.5 Amount body: min/max inputs moved from `ExpandableFilters` with the same locale-tolerant parsing and single-currency symbol hint
- [x] 4.6 Wire the strip under the open field in `OperationsScreen`; remove the filter toggle button from `SearchBar` and stop rendering `SearchOverlay` / `FilterChipStrip`
- [x] 4.6b Period label (chip and collapsed pill, shared `appliedFilters` formatter) shows the year when the range is not entirely in the current year ("Nov 1 – Nov 30" is ambiguous; found in PR 3 review)
- [x] 4.6c Exiting search within the 300 ms text debounce flushes the pending text into `searchState` before `closeSearch`, so the pill does not jump from plain to applied (pre-existing, found in PR 3 review)
- [x] 4.6a Drop the "Find by" title row from `SearchInsightCard` while search is open: the Label / Category chip now names the search (keep the subject only to decide whether the month bars show)
- [x] 4.7 i18n in all 11 files: facet names, preset names, "Show {count}", custom range labels
- [x] 4.8 Tests: chip states and per-chip clear; sheet live apply and "Show N"; back closes only the sheet; presets set the right ranges; amount parsing; reduced-motion sheet appearance
- [ ] 4.9 Verify the strip on a 360 dp emulator in light and dark themes (the `run` / `android-emulator` skills) — skipped by user request (no emulator); check on a device by hand, incl. whether Amount scrolls off-screen
- [x] 4.10 Ship PR 4 (#1947; Account chip already opens an `AccountGridSelector` sheet, Category chip opens a hint sheet until 5.1)

## 5. Category and Account sheets (PR 5)

- [x] 5.1 Category body: Expense / Income segmented switch at the top of the sheet (decided 2026-12-09), feeding `categoryType` to `CategoryGridSelector` with `selectedCategoryIds`, `selectableFolders` and `query`, wrapped in a `ScrollView`; the switch starts on the Type facet's type when exactly one of Expense/Income is selected there, otherwise Expense; selections from both types are kept together in `categoryIds` (switching sides never drops them); replaces the PR 4 hint sheet; when the Type facet is Transfer only, the sheet shows a "Transfers have no categories" hint in place of switch and grid (reset stays if `categoryIds` is non-empty); chip shows the first name plus "+N"
- [x] 5.2 Account body: `AccountGridSelector` with `selectedAccountIds`; chip shows the first name plus "+N"
- [x] 5.3 Debounce rapid multi-select taps before `updateSearchFilters` so each tap does not issue its own SQL reload
- [x] 5.3a Month bars in `SearchInsightCard` appear whenever exactly one category (or one label) is the only facet, however it was chosen — facet sheet or "Find by"; check how `searchSubject` is derived and widen it if it only recognises "Find by"
- [x] 5.3b Period and Amount edge cases found in PR 4 review: `matchPeriodPreset` prefers one preset when "Last 30 days" and "This month" give the same range on day 30 of a 30-day month ("This month" wins: calendar presets are checked first); the custom range rejects or swaps From later than To; the amount field reads a grouping separator ("1,000" → 1000, not 1)
- [x] 5.4 Tests: selecting a folder filters its descendants end to end; month bars for a single category picked in the sheet; account filter keeps incoming transfers; "+N" chip labels; TalkBack labels name facet and value
- [x] 5.5 Ship PR 5 (#1949; review fixes: crossed date bound clears the other end, coinciding presets all highlighted, amount min > max swapped on commit)

## 5b. Open / exit motion (PR 5b, requested 2026-12-09: opening and leaving search feels snappy)

Today only the pill width tweens (260 ms); the content swaps on the first frame, the applied pill is already full width so reopening it does not animate at all, and the facet strip mounts and unmounts instantly, jolting the list.

- [x] 5b.1 `SearchBar`: crossfade the content between states (outgoing fades out, incoming fades in), the magnifier gives way to the back arrow with a short slide; runs for plain→open, applied→open and back, so reopening the full-width applied pill animates too
- [x] 5b.2 Facet strip (and the result card if it appears with it) enters and leaves with height + fade instead of a hard mount, so the list slides down and back up (strip only: the card shows for any active search, not with the strip)
- [x] 5b.3 Timings follow the project convention: entry `Easing.out(Easing.cubic)` ~260 ms, exit `Easing.in(Easing.quad)` ~200 ms; UI thread (Reanimated); no `Animated.delay`/`sequence` with the native driver
- [x] 5b.4 Reduced motion: the system setting skips the tweens (state change is instant)
- [x] 5b.5 Tests: states still reachable and testIDs intact after the change; reduced-motion path renders the final state
- [x] 5b.6 Ship PR 5b (#1950; pull-to-refresh is off while search is open)
- [ ] 5b.7 Eyeball on a device: no sideways jump of the "Search" label on frame 1; applied ↔ open; strip and list slide together, also when scrolled; date-picker jump (`scrollToIndex`) lands right with search open; keyboard during the crossfade; reduced motion; scroll-to-top button position; light and dark

## 5c. Looser month bars (PR 5c, decided 2026-12-09)

- [x] 5c.1 `getSearchChartType`: bars when exactly one category is selected (or, with no category, exactly one label) and no Period filter; text, Type, Account and Amount may be applied alongside
- [x] 5c.2 Tests: category + Type keeps bars; category + Period drops them; two categories drop them; label + category uses the category; held-during-reload behaviour unchanged
- [x] 5c.3 Ship PR 5c (#1953)

## 6. Cleanup (PR 6)

- [x] 6.1 Delete `ExpandableFilters.js`, `FilterChipStrip.js`, `SearchOverlay.js`, `FilterBadge.js` and their tests (including the duplicate `__tests__/components/ExpandableFilters.test.js`)
- [x] 6.2 Remove `filtersExpanded` / `toggleFilters` from `SearchContext`, the expand callback from `reopenSearch`, and the `filtersExpanded` branch from the back handler; update `__tests__/integration/Search*.test.js` and `SearchUXFlow.md`
- [x] 6.3 Drop i18n keys no longer referenced (check every language file) — 11 keys
- [x] 6.4 Update CLAUDE.md's `components/search/` listing (and the SearchInsightCard month-bars line)
- [x] 6.5 Ship PR 6 (#1954)
- [x] 6.6 Follow-ups (optional, #1956): merge `reopenSearch` into `openSearch` (now identical); stale mentions in `.claude/feature-backlog.md` and the `BADGE` comment in `componentStyles.js`; "last 6 months" caption over the month bars
