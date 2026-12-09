# Search UX Flow - Manual Verification

Steps to walk through on a device after touching search. Automated coverage is listed below the steps.

## Manual flow

1. Open search: the pill widens into the field and the facet strip (Period, Category, Type, Account, Amount) appears under it. The result card is absent until text or a facet is applied.
2. Type text: the list narrows and the result card appears with the count and totals.
3. Tap a facet chip: its sheet opens, changes apply live, "Show N" closes it. Back closes only the sheet.
4. Tap the x on an active chip: that facet is erased and nothing else.
5. Tap the back arrow or press system back: search exits, filters are kept, the collapsed pill lists them joined by " · ".
6. Tap the collapsed pill: search reopens with the same text and facets.
7. Tap the x on the collapsed pill, or Reset in the result card: everything clears and an Undo snackbar restores it.
8. The x inside the field erases the text only.
9. Drive backup status: shown in the pill while search is closed and nothing is applied, in a snackbar otherwise; the undo snackbar wins while it is up.

## Automated coverage

### Contexts and components
- `__tests__/contexts/SearchContext.test.js` - search mode transitions
- `__tests__/components/search/SearchBar.test.js` - open, collapsed, applied and status states, crossfade
- `__tests__/components/search/FacetStrip.test.js` - chip states and per-chip clear
- `__tests__/components/search/FacetSheet.test.js` - sheet bodies and live apply
- `__tests__/components/search/FacetStripReveal.test.js` - strip enter and exit motion
- `__tests__/screens/OperationsScreen.test.js` - screen wiring, back handling, undo and status routing

### Integration
- `__tests__/integration/SearchFacetSheets.test.js` - Category and Account sheets against the real search state
- `__tests__/integration/HeaderSearchIntegration.test.js` - header and search interaction
- `__tests__/integration/OperationsFiltering.test.js` - operations filtering logic
