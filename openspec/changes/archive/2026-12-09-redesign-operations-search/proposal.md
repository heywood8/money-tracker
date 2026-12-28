# Proposal: Operations search redesign (facet strip)

## Why

Searching operations costs five to seven taps for the most common question a
finance app gets — "how much did I spend on X last month" — and still does not
answer it, because nothing shows the total of what was found. The filters panel
hides the most used facets (type, period) behind a second tap, offers no period
presets, and has no category control at all even though `searchState.categoryIds`
is filtered in SQL. Its footer puts "Clear all" and "Close" side by side in
identical styling, and closing silently keeps the list filtered behind a small
badge, so users regularly press the wrong one and lose track of whether the list
is filtered. The mockups and the chosen direction (variant A) are in
`docs/ux-audit/search-redesign.html`.

## What Changes

- A horizontal **facet strip** under the open search field: Period, Category,
  Type, Account, Amount. An empty facet chip shows the facet name; an active one
  shows its value ("November", "Transport"). Tapping a chip opens a bottom sheet
  for that facet only.
- **Period presets** in the Period sheet: this month, last month, last 30 days,
  this year, plus a custom from/to range as a second level.
- **Category filter UI** through `CategoryGridSelector` (multi-select), and the
  account facet through `AccountGridSelector` (multi-select).
- The existing **search card** above the results becomes the result summary for
  every search: number of operations found, signed expense and income totals per
  currency, and month bars when the search is one category or one label.
- **Exit and clear are separated by shape**: exit is a back arrow at the left of
  the field (and system back); an X only ever erases (text clear in the field,
  per-chip clear, clear-all on the collapsed pill). "Reset" becomes a muted text
  button in the search card. A reset can be undone from a snackbar that restores
  the previous search state.
- The **collapsed pill**, when filters are still applied after exit, is tinted
  with the accent and lists what is applied ("taxi · November · Transport") with
  an X that clears everything.
- The **Drive backup status** yields the collapsed pill while filters are active
  and appears as a snackbar (with its cancel action) instead.
- **BREAKING (internal UI)**: `ExpandableFilters`, `FilterChipStrip` and the
  filter toggle button in `SearchBar` are removed; `SearchOverlay` is replaced by
  the facet strip and sheets. `searchState` shape is unchanged and, as today,
  is not persisted: a cold start is always unfiltered.

## Capabilities

### New Capabilities

- `operations-search`: searching and filtering the operations list — the search
  field and its open/collapsed states, facet filters, the result summary, exit
  and reset behaviour, and how a background status shares the collapsed pill.

### Modified Capabilities

None — `openspec/specs/` has no spec for this area yet.

## Impact

- `app/components/search/`: `SearchBar.js` reworked (back arrow, collapsed
  summary pill); new `FacetStrip.js` and `FacetSheet.js`; `ExpandableFilters.js`,
  `FilterChipStrip.js`, `SearchOverlay.js` removed.
- `app/components/operations/SearchInsightCard.js`: Reset button, no title ✕,
  title dropped once chips name the search.
- `app/screens/OperationsScreen.js`: wiring of the strip, reset-undo snackbar
  and Drive status routing; `SEARCH`-related back handler simplified.
- `app/contexts/OperationsDataContext.js`: folder expansion (done in PR 1); the
  PR 1 `searchSummary` is removed if unused.
- `app/utils/` (new helper): period preset → date range resolution.
- `assets/i18n/*.json` (all 11 languages): facet, preset, summary and reset copy.
- Tests: `__tests__/components/search/*`, `__tests__/integration/Search*.test.js`,
  `__tests__/screens/OperationsScreen.test.js`, and the duplicate
  `__tests__/components/ExpandableFilters.test.js` are rewritten or removed.

No database, schema or migration changes. No new dependencies: sheets use the
existing `ModalShell`.
