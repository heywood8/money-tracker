## Context

See proposal.md for the motivation and `specs/operations-search/spec.md` for the
behaviour. Current state that shapes the approach:

- `searchState` (`OperationsDataContext`) is the single source of truth:
  `{ text, types, accountIds, categoryIds, labels, dateRange, amountRange }`. It
  lives in memory only: the provider deletes any legacy `OPERATIONS_FILTERS` row
  at startup, so a cold start is always unfiltered (spec: "Search does not
  survive a restart"). Labels and single categories are also set by the "Find
  by" chips in the operation long-press menu (`runFindBy`).
- `SearchInsightCard` already sits at the top of the list while a search is
  active: count, per-currency totals, and for a "Find by" label or category a
  title with ✕ and six month bars. It keeps the last complete answer while a
  reload is in flight.
- Any active filter makes `loadInitialOperations` fetch **all** matching rows via
  `OperationsDB.getFilteredOperationsAllDates` (no week window). The in-memory
  `filteredOperations` only narrows that result. So while a search is active the
  loaded list is complete, and a summary computed from it is exact.
- `buildFilteredOperationsQuery` filters `o.category_id IN (...)` literally: it
  does not expand folders to their descendants.
- `SearchContext` holds the UI mode (`open | collapsed | closed`) and
  `filtersExpanded`; `closeSearch` already keeps filters (`collapsed`).
- `OperationsScreen` owns `undoInfo` for `UndoSnackbar` (`kind: 'add' | 'delete'`,
  5 s window), and routes the Drive backup status into `SearchBar` via
  `statusLabel` / `onCancelStatus`.
- `ModalShell` is the shared bottom-sheet wrapper (drag to dismiss, back handling,
  reduced-motion handling, keyboard lift). `CategoryGridSelector` and
  `AccountGridSelector` already support multi-select and folder selection.

## Goals / Non-Goals

**Goals:**
- Ship in independent PRs, each leaving the app releasable.
- No change to the `searchState` shape, and no persistence of it.
- No new dependencies.

**Non-Goals:**
- A label picker. Labels stay filterable only as they are today; the Label chip
  exists so a restored label filter stays visible and clearable.
- Currency conversion in the summary.
- Saved searches, the token/spotlight input and the bottom dock (variants B, C,
  D). The bottom dock may follow later; nothing here should block moving the
  strip to the bottom.
- Restyling the app to the Cinema palette. The mockups' look is a direction; this
  change uses the existing theme tokens (`primary`, `primaryStrong`,
  `selectionTint`, `glass*`).

## Decisions

### 1. Facet changes apply live; the sheet's button only closes it
The sheet edits `searchState` directly and the "Show N" count is
`filteredOperations.length`. **Alternative**: a draft state applied on "Show",
which needs a separate SQL `COUNT` per tap to show a live number. Live apply
reuses the existing reload path, keeps a single source of truth, and makes
drag-to-dismiss and back behave the same as the button (spec: closing keeps
changes).

### 2. Folders expand to descendants at query time
`withLocalMatches` (OperationsActionsContext) already augments filters before the
query; it gains `categoryIds` expansion using the in-memory category tree (same
walk as `getCategoryPath`, no DB call). The persisted `categoryIds` keeps what
the user picked, so the chip still shows "Food", and a category added to the
folder later is included automatically. **Alternative**: store the expanded ids
in `searchState` — breaks the chip label and goes stale when the tree changes.
The in-memory pass in `filteredOperations` uses the same expanded set so it never
drops rows SQL returned.

### 3. The existing search card is the result summary
`SearchInsightCard` (fed by `buildSearchInsight` in `OperationsScreen`) already
shows count and per-currency signed totals, the six-month bars for a single
label or category, and holds the last answer during reloads. It gains the
"Reset" button and loses its title-row ✕ (PR 2), then its title once the facet
chips name the search (PR 4). **Alternative considered**: a separate compact
summary row (mockups, option 2) — about 50 dp shorter but drops the month bars
and duplicates the card's logic; rejected on 2026-12-09.

PR 1 shipped `summarizeOperations` / `searchSummary` in `OperationsDataContext`
as a reshaping of `buildSearchInsight` for the planned row. With the card kept,
PR 2 removes them if nothing else reads them. **Alternative**: an SQL aggregate
— redundant, since the full match set is already in memory whenever a search is
active (see Context).

### 4. Period presets resolve to plain dates
`resolvePeriodPreset(preset, today)` in a new `app/utils/periodPresets.js` returns
`{ startDate, endDate }` as local `YYYY-MM-DD` (same `formatDate` as today).
`matchPeriodPreset(dateRange, today)` does the reverse for the chip label.
Nothing new is persisted, which is why a "This month" applied in November shows
as a November range in December (spec scenario). **Alternative**: persist the
preset id and re-resolve on load — a schema change to the persisted filter for a
small gain; can be added later without breaking this.

### 5. Component structure
- `SearchBar`: open state = back arrow, input, ⊗ (only with text). Collapsed
  state = plain pill, or the accent "applied filters" pill with ✕, or the status
  line — chosen by a single `pillContent` value computed in `OperationsScreen`.
  The width morph stays.
- `FacetStrip` (new): pure, renders chips from `searchState` + lookups; emits
  `onOpenFacet(key)` and `onClearFacet(key)`. It replaces `FilterChipStrip` and
  reuses its label formatting.
- `FacetSheet` (new): one `ModalShell` whose body switches on the active facet
  (`period | category | type | account | amount`) — one sheet open at a time,
  which follows the project's no-nested-modals rule. Amount keeps the existing
  min/max inputs and currency hint logic, moved out of `ExpandableFilters`.
- `SearchInsightCard` (existing): adds the "Reset" button in the count row and
  `accessibilityLiveRegion="polite"` on the count; see decision 3.
- `ExpandableFilters`, `FilterChipStrip`, `SearchOverlay` and the
  `filtersExpanded` state in `SearchContext` are deleted in the last PR, once
  nothing uses them. `reopenSearch` loses its expand callback.

### 6. Reset undo reuses `UndoSnackbar`
`undoInfo` gains `kind: 'search-reset'` carrying the `searchState` snapshot taken
before `clearAllSearch`. Undo calls `_setSearchState(snapshot)`. A newer reset
replaces the pending one (same "newer bar wins" rule the delete undo follows).
**Alternative**: a separate snackbar component — two bars could stack and fight
for the same bottom slot.

### 7. One status router for the pill and the snackbar slot
`OperationsScreen` computes where the Drive status goes:
`pill` when search is closed and `!hasActiveSearch`, otherwise `snackbar`. The
status snackbar renders in the same bottom slot as `UndoSnackbar`, hidden while
`undoInfo` is set (undo wins, spec). It is not auto-dismissed: it lives as long
as `driveBackupLabel` is non-null, and carries `cancelDriveBackup`.

### 8. Back handling
Order in the screen's `hardwareBackPress` handler: facet sheet open → `ModalShell`
handles it first (already does); search open → exit (`closeSearch`, filters
kept). The `filtersExpanded` branch goes away.

## Risks / Trade-offs

- [Live apply reloads SQL on every chip tap in a sheet] → the reload already
  happens today on every filter change and is guarded by `loadRequestIdRef`;
  category/account multi-select taps are debounced by the same mechanism the text
  field uses (~300 ms) before reaching `updateSearchFilters`.
- [Very large match sets make the summary O(n) per change] → it is computed once
  per `filteredOperations` change, which is already O(n); no extra pass on render.
- [Horizontal strip hides the last facet on narrow screens] → order is by
  expected frequency (Period, Category first); Amount being off-screen is the
  accepted cost. Verify on a 360 dp emulator.
- [Users with a muscle memory for the filter icon] → the facet strip is visible
  the moment search opens, so the icon's absence costs nothing to discover.
- [Folder expansion changes results for existing category searches] → a "Find
  by" category that is a folder now also returns its descendants' operations;
  that is the intent, and nothing persisted carries the old meaning across a
  restart.
- [Removing `filtersExpanded` from `SearchContext` touches its consumers] → done
  in the final cleanup PR, after the strip is live and nothing reads it.

## Migration Plan

Nothing is persisted, so there is no data to migrate. Each PR is independently
releasable; the order is in tasks.md. Rollback is a revert of the latest PR —
earlier PRs keep working on their own because the old panel is only removed in
the last one.
