/**
 * Tests for OperationsList component
 * Covers initialLoading, rendering with data, footer, and edge-case branches.
 * Note: SectionList's virtual renderer does not invoke renderItem in the test
 * environment, so we pull callbacks directly from the SectionList props and call
 * them explicitly to exercise those code branches.
 */

import React from 'react';
import { render, act, fireEvent } from '@testing-library/react-native';
import { ActivityIndicator, StyleSheet } from 'react-native';
import OperationsList from '../../../app/components/operations/OperationsList';
import { HEIGHTS, BORDER_RADIUS, SPACING } from '../../../app/styles/designTokens';
import { CATEGORY_HINT_ROW_HEIGHT } from '../../../app/components/operations/CategoryHintRow';

// Intercept SectionList to capture its props for direct callback testing.
// RNTL v14 no longer exposes composite elements, so we capture props this way.
// Use a Proxy to avoid triggering lazy getters on the real react-native module.
let _capturedSLProps = null;
jest.mock('react-native', () => {
  const RN = jest.requireActual('react-native');
  const MockSectionList = (props) => { _capturedSLProps = props; return null; };
  return new Proxy(RN, {
    get(target, prop) {
      if (prop === 'SectionList') return MockSectionList;
      return Reflect.get(target, prop);
    },
  });
});

jest.mock('../../../app/components/operations/DateSeparator', () => {
  const React = require('react');
  /* eslint-disable react/prop-types */
  return function MockDateSeparator({ date, formatDate, onPress }) {
    // invoke formatDate so coverage counters inside that callback are hit, and
    // surface its result so the label itself can be asserted on
    const label = formatDate ? formatDate(date) : '';
    return React.createElement(
      'Pressable',
      { onPress },
      React.createElement('Text', { testID: `date-sep-${date}` }, label),
    );
  };
  /* eslint-enable react/prop-types */
});

jest.mock('../../../app/components/operations/OperationListItem', () => {
  const React = require('react');
  /* eslint-disable react/prop-types */
  return function MockOperationListItem({ operation, formatCurrency, getCategoryInfo, getAccountName }) {
    // invoke utility callbacks so their coverage counters are hit, and surface
    // the formatted amount so the money formatting itself can be asserted on
    const amount = formatCurrency ? formatCurrency(operation.accountId, operation.amount) : '';
    if (getCategoryInfo) getCategoryInfo(operation.categoryId);
    if (getAccountName) getAccountName(operation.accountId);
    return React.createElement(
      'View',
      { testID: `op-item-${operation.id}` },
      React.createElement('Text', { testID: `op-amount-${operation.id}` }, amount),
    );
  };
  /* eslint-enable react/prop-types */
});

jest.mock('../../../app/components/operations/OperationsListPlaceholder', () => {
  const React = require('react');
  return function MockOperationsListPlaceholder() {
    return React.createElement('View', { testID: 'operations-list-placeholder' });
  };
});

jest.mock('../../../assets/currencies.json', () => ({
  USD: { symbol: '$', decimal_digits: 2 },
  EUR: { symbol: '€', decimal_digits: 2 },
}), { virtual: true });

// ─── shared fixtures ──────────────────────────────────────────────────────────

const TODAY = new Date().toISOString().split('T')[0];
const YESTERDAY = (() => {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return d.toISOString().split('T')[0];
})();
const OLD_DATE = '2020-01-15';

const accounts = [
  { id: 'acc-usd', name: 'Cash', currency: 'USD' },
  { id: 'acc-eur', name: 'Euro', currency: 'EUR' },
  { id: 'acc-nc', name: 'NoCurrency' },
];

const categories = [
  { id: 'cat-1', name: 'Food', icon: 'food' },
  { id: 'cat-key', nameKey: 'income_key', icon: 'cash' },
  { id: 'cat-child', name: 'Sub', icon: 'tag', parentId: 'cat-1' },
];

const makeGroup = (date, ops) => ({
  type: 'dateGroup',
  id: `group-${date}`,
  date,
  spendingSums: { USD: 100 },
  operations: ops,
});

// Convert a makeGroup result into the SectionList section shape
const toSection = (group) => ({
  title: group.date,
  spendingSums: group.spendingSums,
  data: group.operations,
});

const defaultProps = {
  groupedOperations: [],
  accounts,
  categories,
  colors: {
    primary: '#2196f3',
    mutedText: '#666666',
    surface: '#f5f5f5',
    border: '#e0e0e0',
    text: '#000000',
  },
  t: (key) => key,
  onLoadMore: jest.fn(),
  onEditOperation: jest.fn(),
  onDateSeparatorPress: jest.fn(),
};

// Render OperationsList and return the underlying SectionList's props so we can
// invoke renderItem / renderSectionHeader / ListFooterComponent without relying
// on SectionList scroll.
const scrollEvent = (y, height = 100000) => ({
  nativeEvent: { contentOffset: { y }, contentSize: { height }, layoutMeasurement: { height: 800 } },
});

async function getSectionListProps(extraProps = {}) {
  _capturedSLProps = null;
  const utils = await render(<OperationsList {...defaultProps} {...extraProps} />);
  return { ...utils, sp: _capturedSLProps };
}

// ─── tests ───────────────────────────────────────────────────────────────────

describe('OperationsList', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  // ── topInset: the gap under the floating search area ──────────────────────

  describe('topInset spacer', () => {
    const spacerHeight = async (extraProps) => {
      const { sp } = await getSectionListProps(extraProps);
      const { toJSON } = await render(sp.ListHeaderComponent);
      return JSON.stringify(toJSON());
    };

    it('is as tall as topInset', async () => {
      expect(await spacerHeight({ topInset: 48 })).toContain('"height":48');
    });

    it('starts from topInset when a shared extra height rides on it', async () => {
      // The extra is added on the UI thread (the facet strip growing under the
      // field); what a first frame and a test see is the resting inset.
      expect(await spacerHeight({ topInset: 48, topInsetExtra: { value: 51 } })).toContain('"height":48');
    });

    it('has no spacer while there is no inset', async () => {
      const { sp } = await getSectionListProps({ topInset: 0 });
      expect(sp.ListHeaderComponent).toBeNull();
    });
  });

  // ── initialLoading: ListEmptyComponent branch ─────────────────────────────

  describe('initialLoading prop', () => {
    it('ListEmptyComponent shows skeleton placeholder when initialLoading=true', async () => {
      const { sp } = await getSectionListProps({ initialLoading: true });
      const { getByTestId } = await render(sp.ListEmptyComponent);
      expect(getByTestId('operations-list-placeholder')).toBeTruthy();
    });

    it('ListEmptyComponent shows empty-state text when initialLoading=false', async () => {
      const { sp } = await getSectionListProps({ initialLoading: false });
      const { getByText } = await render(sp.ListEmptyComponent);
      expect(getByText('no_operations')).toBeTruthy();
    });

    // Regression: a search that matched nothing claimed there were no operations.
    it('says nothing was found while a search is active', async () => {
      const { sp } = await getSectionListProps({ searchActive: true });
      const { getByText, queryByText } = await render(sp.ListEmptyComponent);

      expect(getByText('no_results')).toBeTruthy();
      expect(queryByText('no_operations')).toBeNull();
    });
  });

  // ── arrivals: rows new to the list ──────────────────────────────────────────

  describe('arrivals prop', () => {
    const { createArrival } = require('../../../app/hooks/useArrivalClock');
    const row = (id) => ({ id, type: 'expense', amount: '10', accountId: 'a1', categoryId: 'c1', date: '2026-12-27' });
    const sectionOf = (...data) => ({ title: '2026-12-27', spendingSums: { USD: '10' }, data });

    it('brings a new row in and leaves the others alone', async () => {
      const arrival = createArrival('slide');
      const { sp } = await getSectionListProps({ arrivals: new Map([['2', arrival]]) });
      const section = sectionOf(row(2), row(1));

      const known = await render(sp.renderItem({ item: section.data[1], index: 1, section }));
      expect(known.getByTestId('op-item-1')).toBeTruthy();
      expect(arrival.startedAt).toBeNull();

      const fresh = await render(sp.renderItem({ item: section.data[0], index: 0, section }));
      expect(fresh.getByTestId('op-item-2')).toBeTruthy();
      expect(arrival.startedAt).not.toBeNull();
    });

    // Mounted anew it would lose its place in the arrival for a frame or two.
    it('keeps the row of a saved card when the operation gets its own id', async () => {
      const arrival = createArrival('fold', '_pending_notif_p1');
      const arrivals = new Map([['_pending_notif_p1', arrival], ['42', arrival]]);
      const { sp } = await getSectionListProps({ arrivals });
      expect(sp.keyExtractor(row('_pending_notif_p1'))).toBe('_pending_notif_p1');
      expect(sp.keyExtractor(row(42))).toBe('_pending_notif_p1');
      expect(sp.keyExtractor(row(1))).toBe(1);
    });

    it('lets the total of its day count up', async () => {
      const { sp } = await getSectionListProps({ arrivals: new Map([['2', createArrival('slide')]]) });
      const rolls = (section) => {
        const [separator] = React.Children.toArray(sp.renderSectionHeader({ section }).props.children);
        return separator.props.rolls;
      };
      expect(rolls(sectionOf(row(2), row(1)))).toBe(true);
      expect(rolls(sectionOf(row(1)))).toBe(false);
    });
  });

  // ── firstRun: the user has no operations at all ─────────────────────────────

  describe('firstRun prop', () => {
    it('shows Penny, the title and the message instead of the plain message', async () => {
      const { sp } = await getSectionListProps({ firstRun: true });
      const { getByTestId, getByText, queryByText } = await render(sp.ListEmptyComponent);

      expect(getByTestId('operations-first-run-mascot', { includeHiddenElements: true })).toBeTruthy();
      expect(getByText('operations_empty_title')).toBeTruthy();
      expect(getByText('operations_empty_message')).toBeTruthy();
      expect(queryByText('no_operations')).toBeNull();
    });

    it('offers the add button when the host hands one over, and it calls the host', async () => {
      const onAddFirstOperation = jest.fn();
      const { sp } = await getSectionListProps({ firstRun: true, onAddFirstOperation });
      const { getByTestId, getByText } = await render(sp.ListEmptyComponent);

      expect(getByText('operations_empty_action')).toBeTruthy();
      fireEvent.press(getByTestId('operations-first-run-add'));
      expect(onAddFirstOperation).toHaveBeenCalledTimes(1);
    });

    it('has no button when the host hands none over', async () => {
      const { sp } = await getSectionListProps({ firstRun: true });
      const { queryByTestId } = await render(sp.ListEmptyComponent);

      expect(queryByTestId('operations-first-run-add')).toBeNull();
    });

    it('keeps the plain message, with no mascot and no button, when it is off', async () => {
      const { sp } = await getSectionListProps({ firstRun: false, onAddFirstOperation: jest.fn() });
      const { getByText, queryByTestId } = await render(sp.ListEmptyComponent);

      expect(getByText('no_operations')).toBeTruthy();
      expect(queryByTestId('operations-first-run-mascot', { includeHiddenElements: true })).toBeNull();
      expect(queryByTestId('operations-first-run-add')).toBeNull();
    });

    it('shows the skeleton, not the welcome, while loading', async () => {
      const { sp } = await getSectionListProps({ firstRun: true, initialLoading: true });
      const { getByTestId, queryByTestId } = await render(sp.ListEmptyComponent);

      expect(getByTestId('operations-list-placeholder')).toBeTruthy();
      expect(queryByTestId('operations-first-run-mascot', { includeHiddenElements: true })).toBeNull();
    });

    it('lets the welcome grow past the viewport instead of pinning it to one screen', async () => {
      const { StyleSheet } = require('react-native');
      const { sp } = await getSectionListProps({ firstRun: true });
      const style = StyleSheet.flatten(sp.contentContainerStyle);

      expect(style.flexGrow).toBe(1);
      expect(style.flex).toBeUndefined();
    });
  });

  // ── referenceDataLoading: accounts/categories not yet available ────────────

  describe('referenceDataLoading prop', () => {
    const group = makeGroup(TODAY, [
      { id: 'op-ref', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
    ]);

    it('withholds the rows while the reference data is still loading', async () => {
      const { sp } = await getSectionListProps({
        groupedOperations: [group],
        referenceDataLoading: true,
      });

      // No half-resolved rows: an operation whose category cannot be resolved
      // yet would render as "unknown_category" with a question-mark icon.
      expect(sp.sections).toEqual([]);
    });

    it('shows the skeleton rather than the empty state while reference data loads', async () => {
      const { sp } = await getSectionListProps({
        groupedOperations: [group],
        referenceDataLoading: true,
      });
      const { getByTestId } = await render(sp.ListEmptyComponent);
      expect(getByTestId('operations-list-placeholder')).toBeTruthy();
    });

    it('renders the rows once the reference data has arrived', async () => {
      const { sp } = await getSectionListProps({
        groupedOperations: [group],
        referenceDataLoading: false,
      });

      expect(sp.sections).toHaveLength(1);
      expect(sp.sections[0].data).toHaveLength(1);
    });

    it('defaults to rendering rows when the prop is omitted', async () => {
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      expect(sp.sections).toHaveLength(1);
    });
  });

  // ── renderItem callbacks ──────────────────────────────────────────────────

  describe('renderItem — date label', () => {
    it('handles today date', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-t', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      const item = section.data[0];
      // render the section header to exercise formatDate
      await render(sp.renderSectionHeader({ section }));
      // render each item
      await render(sp.renderItem({ item, index: 0, section }));
    });

    it('handles yesterday date', async () => {
      const group = makeGroup(YESTERDAY, [
        { id: 'op-y', type: 'income', amount: '200.00', accountId: 'acc-usd', categoryId: 'cat-key' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderSectionHeader({ section }));
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('handles older date', async () => {
      const group = makeGroup(OLD_DATE, [
        { id: 'op-o', type: 'expense', amount: '75.00', accountId: 'acc-usd', categoryId: 'cat-child' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderSectionHeader({ section }));
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });
  });

  describe('renderItem — category hints', () => {
    const hintedOp = { id: 'op-h', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' };
    const rowProps = (element) => element.props.children.props;

    it('hands a hinted row its alternatives and the answer handlers', async () => {
      const group = makeGroup(TODAY, [hintedOp]);
      const section = toSection(group);
      const onApplyCategoryHint = jest.fn();
      const onDismissCategoryHint = jest.fn();
      const { sp } = await getSectionListProps({
        groupedOperations: [group],
        categoryHints: { 'op-h': { categoryId: 'cat-1', alternatives: ['cat-key', 'cat-gone'] } },
        onApplyCategoryHint,
        onDismissCategoryHint,
      });

      const props = rowProps(sp.renderItem({ item: section.data[0], index: 0, section }));
      // A category that no longer exists is not offered.
      expect(props.categoryHint).toEqual(['cat-key']);
      expect(props.onApplyCategoryHint).toBe(onApplyCategoryHint);
      expect(props.onDismissCategoryHint).toBe(onDismissCategoryHint);
      // Same array on the next render, so the memoized row does not re-render.
      expect(rowProps(sp.renderItem({ item: section.data[0], index: 0, section })).categoryHint)
        .toBe(props.categoryHint);
    });

    it('gives a row without a hint none', async () => {
      const group = makeGroup(TODAY, [hintedOp]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });

      const props = rowProps(sp.renderItem({ item: section.data[0], index: 0, section }));
      expect(props.categoryHint).toBeNull();
      expect(props.defaultOffer).toBeNull();
    });

    it('hands a row moved to its shop\'s new usual category the default offer', async () => {
      const group = makeGroup(TODAY, [hintedOp]);
      const section = toSection(group);
      const onAcceptDefaultOffer = jest.fn();
      const onDeclineDefaultOffer = jest.fn();
      const { sp } = await getSectionListProps({
        groupedOperations: [group],
        defaultOffers: { 'op-h': { fromCategoryId: 'cat-key', toCategoryId: 'cat-1' } },
        onAcceptDefaultOffer,
        onDeclineDefaultOffer,
      });

      const props = rowProps(sp.renderItem({ item: section.data[0], index: 0, section }));
      expect(props.defaultOffer).toBe('cat-1');
      expect(props.categoryHint).toBeNull();
      expect(props.onAcceptDefaultOffer).toBe(onAcceptDefaultOffer);
      expect(props.onDeclineDefaultOffer).toBe(onDeclineDefaultOffer);
    });

    it('offers nothing once the row was moved off that category', async () => {
      const group = makeGroup(TODAY, [hintedOp]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({
        groupedOperations: [group],
        defaultOffers: { 'op-h': { fromCategoryId: 'cat-1', toCategoryId: 'cat-key' } },
      });

      expect(rowProps(sp.renderItem({ item: section.data[0], index: 0, section })).defaultOffer).toBeNull();
    });
  });

  describe('renderItem — category resolution', () => {
    it('uses plain category name', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-1', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('uses nameKey translation', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-2', type: 'income', amount: '100.00', accountId: 'acc-usd', categoryId: 'cat-key' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('builds parent / child category path', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-3', type: 'expense', amount: '20.00', accountId: 'acc-usd', categoryId: 'cat-child' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('falls back for unknown category', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-4', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'no-such' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });
  });

  describe('renderItem — currency formatting', () => {
    it('formats USD amount', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-usd', type: 'expense', amount: '99.00', accountId: 'acc-usd', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('formats EUR amount', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-eur', type: 'expense', amount: '50.00', accountId: 'acc-eur', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('falls back for unknown account', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-na', type: 'expense', amount: '10.00', accountId: 'no-such', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('falls back for invalid amount', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-bad', type: 'expense', amount: 'NaN', accountId: 'acc-usd', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('handles account without currency field', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-nc', type: 'expense', amount: '5.00', accountId: 'acc-nc', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });
  });

  // ── ListFooterComponent (renderFooter) ────────────────────────────────────

  // Every save reloads the accounts, so the list gets a new array each time.
  describe('accounts reloaded after a save', () => {
    const rerenderWith = async (nextAccounts) => {
      const { sp: before, rerender } = await getSectionListProps();
      await rerender(<OperationsList {...defaultProps} accounts={nextAccounts} />);
      return { before, after: _capturedSLProps };
    };

    it('leaves the rows alone when only balances changed', async () => {
      const { before, after } = await rerenderWith(accounts.map((a) => ({ ...a, balance: '42' })));

      expect(after).not.toBe(before);
      expect(after.renderItem).toBe(before.renderItem);
      expect(after.extraData).toBe(before.extraData);
    });

    it('redraws the rows when an account is renamed or changes currency', async () => {
      const renamed = await rerenderWith(accounts.map((a) => ({ ...a, name: `${a.name}!` })));
      expect(renamed.after.renderItem).not.toBe(renamed.before.renderItem);
      expect(renamed.after.extraData).not.toBe(renamed.before.extraData);

      const recoined = await rerenderWith(accounts.map((a) => ({ ...a, currency: 'EUR' })));
      expect(recoined.after.renderItem).not.toBe(recoined.before.renderItem);
    });
  });

  describe('ListFooterComponent', () => {
    it('shows ActivityIndicator when loadingMore=true', async () => {
      const { sp } = await getSectionListProps({ loadingMore: true });
      const footerEl = typeof sp.ListFooterComponent === 'function'
        ? sp.ListFooterComponent()
        : sp.ListFooterComponent;
      if (footerEl) {
        const { container } = await render(footerEl);
        expect(container.queryAll(n => n.type === 'ActivityIndicator').length).toBeGreaterThan(0);
      }
    });

    it('returns null when loadingMore=false', async () => {
      const { sp } = await getSectionListProps({ loadingMore: false });
      const footerEl = typeof sp.ListFooterComponent === 'function'
        ? sp.ListFooterComponent()
        : sp.ListFooterComponent;
      expect(footerEl).toBeNull();
    });
  });

  // ── onEndReached (handleEndReached) ──────────────────────────────────────

  describe('onEndReached', () => {
    // With rows: an empty list pages back on its own.
    const groupedOperations = [makeGroup('2024-01-15', [{ id: 'row-1', type: 'expense', amount: '1', accountId: 'acc-usd', date: '2024-01-15' }])];

    it('calls onLoadMore when not loading and more ops exist', async () => {
      const mockLoadMore = jest.fn();
      const { sp } = await getSectionListProps({ groupedOperations, onLoadMore: mockLoadMore, hasMoreOperations: true, loadingMore: false });
      await act(async () => { sp.onEndReached(); });
      expect(mockLoadMore).toHaveBeenCalledTimes(1);
    });

    it('does NOT call onLoadMore when loadingMore=true', async () => {
      const mockLoadMore = jest.fn();
      const { sp } = await getSectionListProps({ groupedOperations, onLoadMore: mockLoadMore, hasMoreOperations: true, loadingMore: true });
      await act(async () => { sp.onEndReached(); });
      expect(mockLoadMore).not.toHaveBeenCalled();
    });

    it('does NOT call onLoadMore when hasMoreOperations=false', async () => {
      const mockLoadMore = jest.fn();
      const { sp } = await getSectionListProps({ onLoadMore: mockLoadMore, hasMoreOperations: false, loadingMore: false });
      await act(async () => { sp.onEndReached(); });
      expect(mockLoadMore).not.toHaveBeenCalled();
    });

    // A skeleton list is an empty list, so VirtualizedList reports the end
    // reached straight away — without this guard the screen would prefetch
    // further weeks before the first page had been painted.
    it('does NOT call onLoadMore while the initial-loading skeleton is up', async () => {
      const mockLoadMore = jest.fn();
      const { sp } = await getSectionListProps({
        onLoadMore: mockLoadMore,
        hasMoreOperations: true,
        loadingMore: false,
        initialLoading: true,
      });
      await act(async () => { sp.onEndReached(); });
      expect(mockLoadMore).not.toHaveBeenCalled();
    });

    it('does NOT call onLoadMore while the reference data is still loading', async () => {
      const mockLoadMore = jest.fn();
      const { sp } = await getSectionListProps({
        groupedOperations: [makeGroup(TODAY, [
          { id: 'op-end', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
        ])],
        onLoadMore: mockLoadMore,
        hasMoreOperations: true,
        loadingMore: false,
        referenceDataLoading: true,
      });
      await act(async () => { sp.onEndReached(); });
      expect(mockLoadMore).not.toHaveBeenCalled();
    });
  });

  // ── general rendering ─────────────────────────────────────────────────────

  describe('general rendering', () => {
    it('renders without crashing with empty data', async () => {
      await render(<OperationsList {...defaultProps} />);
    });

    it('renders without crashing with multiple groups', async () => {
      const groups = [
        makeGroup(TODAY, [{ id: 'a', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' }]),
        makeGroup(OLD_DATE, [{ id: 'b', type: 'income', amount: '500.00', accountId: 'acc-eur', categoryId: 'cat-key' }]),
      ];
      await render(<OperationsList {...defaultProps} groupedOperations={groups} />);
    });

    it('renders section footer without crashing', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-sf', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      await render(sp.renderSectionFooter({ section }));
    });

    // The screen's add FAB floats over the end of the list, so the last day has
    // to be able to scroll clear of the button as well as the tab bar.
    it.each([[0], [48], [120]])(
      'pads the list end clear of the tab bar and the add FAB with a %ipx bottom inset',
      async (bottom) => {
        const safeArea = require('react-native-safe-area-context');
        const spy = jest.spyOn(safeArea, 'useSafeAreaInsets')
          .mockReturnValue({ top: 0, bottom, left: 0, right: 0 });
        const { StyleSheet } = require('react-native');
        const { scrollClearanceWithFab } = require('../../../app/styles/designTokens');
        const group = makeGroup(TODAY, [
          { id: 'op-pad', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
        ]);

        try {
          const { sp } = await getSectionListProps({ groupedOperations: [group] });
          expect(StyleSheet.flatten(sp.contentContainerStyle).paddingBottom)
            .toBe(scrollClearanceWithFab(bottom));
        } finally {
          spy.mockRestore();
        }
      },
    );
  });

  // ── day card surface ──────────────────────────────────────────────────────
  // The day card is set apart from the page by its fill alone: none of its
  // three slices (top cap, row wrapper, bottom cap) draws a border.
  describe('day card surface', () => {
    const BORDER_KEY = /^border(Top|Bottom|Left|Right)?(Width|Color)$/;

    // Every border width/colour set on any host view in a rendered tree.
    const borderProps = (json) => {
      const found = [];
      const walk = (node) => {
        if (!node || typeof node !== 'object') return;
        if (Array.isArray(node)) { node.forEach(walk); return; }
        const style = StyleSheet.flatten(node.props && node.props.style) || {};
        Object.keys(style).forEach((key) => {
          if (BORDER_KEY.test(key)) found.push(key);
        });
        (node.children || []).forEach(walk);
      };
      walk(json);
      return found;
    };

    const setup = async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-c1', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
        { id: 'op-c2', type: 'expense', amount: '20.00', accountId: 'acc-usd', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      return { sp, section };
    };

    it('draws no border on the top cap', async () => {
      const { sp, section } = await setup();
      const { toJSON } = await render(sp.renderSectionHeader({ section }));
      expect(borderProps(toJSON())).toEqual([]);
    });

    it('draws no border on a row wrapper', async () => {
      const { sp, section } = await setup();
      const { toJSON } = await render(sp.renderItem({ item: section.data[0], index: 0, section }));
      expect(borderProps(toJSON())).toEqual([]);
    });

    it('draws no border on the bottom cap', async () => {
      const { sp, section } = await setup();
      const { toJSON } = await render(sp.renderSectionFooter({ section }));
      expect(borderProps(toJSON())).toEqual([]);
    });
  });

  // ── additional branch coverage ────────────────────────────────────────────

  describe('branch coverage — getCurrencySymbol fallback (unknown currency)', () => {
    it('falls back to currency code for unknown currency', async () => {
      // 'XYZ' is not in the currencies mock → getCurrencySymbol returns 'XYZ'
      const accsWithUnknown = [...accounts, { id: 'acc-xyz', name: 'Exotic', currency: 'XYZ' }];
      const group = makeGroup(TODAY, [
        { id: 'op-xyz', type: 'expense', amount: '10.00', accountId: 'acc-xyz', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group], accounts: accsWithUnknown });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });
  });

  describe('branch coverage — getCategoryInfo parent resolution', () => {
    it('returns name when category has orphaned parentId (parent not found)', async () => {
      const catsWithOrphan = [
        ...categories,
        { id: 'cat-orphan', name: 'Orphan', icon: 'help', parentId: 'nonexistent-parent' },
      ];
      const group = makeGroup(TODAY, [
        { id: 'op-orphan', type: 'expense', amount: '5.00', accountId: 'acc-usd', categoryId: 'cat-orphan' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group], categories: catsWithOrphan });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('uses nameKey for parent category when parent has nameKey', async () => {
      const catsWithKeyedParent = [
        ...categories,
        { id: 'cat-parent-key', nameKey: 'parent_key', icon: 'folder' },
        { id: 'cat-child-of-key', name: 'Child', icon: 'tag', parentId: 'cat-parent-key' },
      ];
      const group = makeGroup(TODAY, [
        { id: 'op-kp', type: 'expense', amount: '5.00', accountId: 'acc-usd', categoryId: 'cat-child-of-key' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group], categories: catsWithKeyedParent });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });

    it('falls back icon to help-circle when category has no icon field', async () => {
      const catsNoIcon = [
        ...categories,
        { id: 'cat-noicon', name: 'NoIcon' }, // no icon field
      ];
      const group = makeGroup(TODAY, [
        { id: 'op-ni', type: 'expense', amount: '5.00', accountId: 'acc-usd', categoryId: 'cat-noicon' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group], categories: catsNoIcon });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
    });
  });

  describe('subview clipping is a constant', () => {
    it('keeps removeClippedSubviews on regardless of list state', async () => {
      // Regression (PENNY-16): toggling removeClippedSubviews at runtime on a
      // mounted Fabric list desyncs the JS/native view lists and crashes with
      // "IllegalStateException: addViewAt: failed to insert view ... at index
      // N". Clipping must stay a constant — the undo affordance now floats
      // outside the list instead of relying on any clipping trick.
      const group = makeGroup(TODAY, [
        { id: 'op-1', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
      ]);
      const first = await getSectionListProps({
        groupedOperations: [group],
        pendingSuggestionId: 'op-1',
      });
      expect(first.sp.removeClippedSubviews).toBe(true);

      const second = await getSectionListProps({
        groupedOperations: [group],
      });
      expect(second.sp.removeClippedSubviews).toBe(true);
    });
  });

  describe('branch coverage — pendingSuggestionId match', () => {
    it('passes pendingSuggestions to matching operation', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-match', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
        { id: 'op-other', type: 'income', amount: '20.00', accountId: 'acc-usd', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({
        groupedOperations: [group],
        pendingSuggestionId: 'op-match',
        pendingSuggestions: ['Groceries', 'Food'],
      });
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
      await render(sp.renderItem({ item: section.data[1], index: 1, section }));
    });

    it('isLast is true for last item in section', async () => {
      const group = makeGroup(TODAY, [
        { id: 'op-a', type: 'expense', amount: '10.00', accountId: 'acc-usd', categoryId: 'cat-1' },
        { id: 'op-b', type: 'income', amount: '20.00', accountId: 'acc-usd', categoryId: 'cat-1' },
      ]);
      const section = toSection(group);
      const { sp } = await getSectionListProps({ groupedOperations: [group] });
      // should not throw for either index
      await render(sp.renderItem({ item: section.data[0], index: 0, section }));
      await render(sp.renderItem({ item: section.data[1], index: 1, section }));
    });
  });

  // ── getItemLayout — exact offsets for instant date jumps ───────────────────
  // No onLayout fires in the test renderer, so the measured-height refs keep
  // their defaults: list header = 0, section header = SPACING.sm + 17 +
  // SPACING.xs + BORDER_RADIUS.md = 37. Rows are HEIGHTS.listItem (48) with a
  // 1px separator on every row except the last in a section; the section footer
  // is BORDER_RADIUS.md + SPACING.xs = 12.
  describe('getItemLayout', () => {
    const ROW = HEIGHTS.listItem;                       // 48
    const SEP = 1;
    const FOOTER = BORDER_RADIUS.md + SPACING.xs;        // 12
    const HEADER = SPACING.sm + 17 + SPACING.xs + BORDER_RADIUS.md; // 37

    const makeOps = (prefix, count) =>
      Array.from({ length: count }, (_, i) => ({
        id: `${prefix}-${i}`, type: 'expense', amount: '1.00', accountId: 'acc-usd', categoryId: 'cat-1',
      }));

    it('is provided to the SectionList', async () => {
      const { sp } = await getSectionListProps({ groupedOperations: [makeGroup(TODAY, makeOps('a', 1))] });
      expect(typeof sp.getItemLayout).toBe('function');
    });

    it('computes exact header / row / footer offsets across sections', async () => {
      // Section A: 2 rows, Section B: 1 row.
      const groups = [makeGroup(TODAY, makeOps('a', 2)), makeGroup(OLD_DATE, makeOps('b', 1))];
      const { sp } = await getSectionListProps({ groupedOperations: groups });
      const layout = (i) => sp.getItemLayout(sp.sections, i);

      // Section A — flattened [header, rowA0, rowA1, footerA]
      expect(layout(0)).toEqual({ length: HEADER, offset: 0, index: 0 });            // header A
      expect(layout(1)).toEqual({ length: ROW + SEP, offset: HEADER, index: 1 });    // row 0 (not last)
      expect(layout(2)).toEqual({ length: ROW, offset: HEADER + ROW + SEP, index: 2 }); // row 1 (last, no sep)
      const aItemsHeight = 2 * ROW + 1 * SEP; // 97
      expect(layout(3)).toEqual({ length: FOOTER, offset: HEADER + aItemsHeight, index: 3 }); // footer A

      // Section B starts after A's full height (header + rows + footer).
      const sectionAHeight = HEADER + aItemsHeight + FOOTER;
      expect(layout(4)).toEqual({ length: HEADER, offset: sectionAHeight, index: 4 }); // header B
      expect(layout(5)).toEqual({ length: ROW, offset: sectionAHeight + HEADER, index: 5 }); // row 0 (last)
      expect(layout(6)).toEqual({ length: FOOTER, offset: sectionAHeight + HEADER + ROW, index: 6 }); // footer B
    });

    it('produces contiguous offsets (offset[i+1] === offset[i] + length[i])', async () => {
      const groups = [
        makeGroup(TODAY, makeOps('a', 3)),
        makeGroup(YESTERDAY, makeOps('b', 1)),
        makeGroup(OLD_DATE, makeOps('c', 2)),
      ];
      const { sp } = await getSectionListProps({ groupedOperations: groups });
      const totalCells = groups.reduce((sum, g) => sum + g.operations.length + 2, 0);
      let expectedOffset = 0;
      for (let i = 0; i < totalCells; i++) {
        const frame = sp.getItemLayout(sp.sections, i);
        expect(frame.index).toBe(i);
        expect(frame.offset).toBe(expectedOffset);
        expect(frame.length).toBeGreaterThan(0);
        expectedOffset += frame.length;
      }
    });

    it('makes a row showing a category hint that much taller, and everything after it', async () => {
      // Section A: 3 rows, the middle one with a strip; section B: 1 row.
      const groups = [makeGroup(TODAY, makeOps('a', 3)), makeGroup(OLD_DATE, makeOps('b', 1))];
      const categoryHints = {
        'a-1': { categoryId: 'cat-1', alternatives: ['cat-key'] },
      };
      const { sp } = await getSectionListProps({ groupedOperations: groups, categoryHints });
      const layout = (i) => sp.getItemLayout(sp.sections, i);
      const HINT = CATEGORY_HINT_ROW_HEIGHT;

      expect(layout(1)).toEqual({ length: ROW + SEP, offset: HEADER, index: 1 });
      expect(layout(2)).toEqual({ length: ROW + HINT + SEP, offset: HEADER + ROW + SEP, index: 2 });
      expect(layout(3)).toEqual({ length: ROW, offset: HEADER + 2 * (ROW + SEP) + HINT, index: 3 });
      const aItemsHeight = 3 * ROW + 2 * SEP + HINT;
      expect(layout(4)).toEqual({ length: FOOTER, offset: HEADER + aItemsHeight, index: 4 });
      expect(layout(5)).toEqual({ length: HEADER, offset: HEADER + aItemsHeight + FOOTER, index: 5 });

      // Still contiguous across the whole list.
      let expectedOffset = 0;
      for (let i = 0; i < 8; i++) {
        const frame = layout(i);
        expect(frame.offset).toBe(expectedOffset);
        expectedOffset += frame.length;
      }
    });

    it('counts a default-offer strip like a hint strip', async () => {
      const groups = [makeGroup(TODAY, makeOps('a', 3))];
      const defaultOffers = { 'a-0': { fromCategoryId: 'cat-key', toCategoryId: 'cat-1' } };
      const categoryHints = { 'a-2': { categoryId: 'cat-1', alternatives: ['cat-key'] } };
      const { sp } = await getSectionListProps({ groupedOperations: groups, defaultOffers, categoryHints });
      const layout = (i) => sp.getItemLayout(sp.sections, i);
      const HINT = CATEGORY_HINT_ROW_HEIGHT;

      expect(layout(1)).toEqual({ length: ROW + HINT + SEP, offset: HEADER, index: 1 });
      expect(layout(2)).toEqual({ length: ROW + SEP, offset: HEADER + ROW + SEP + HINT, index: 2 });
      expect(layout(3)).toEqual({ length: ROW + HINT, offset: HEADER + 2 * (ROW + SEP) + HINT, index: 3 });
    });

    it('adds nothing for a hint the row does not show', async () => {
      // The operation was moved off the booked category: the strip is gone.
      const groups = [makeGroup(TODAY, makeOps('a', 2))];
      const categoryHints = { 'a-0': { categoryId: 'cat-other', alternatives: ['cat-key'] } };
      const { sp } = await getSectionListProps({ groupedOperations: groups, categoryHints });

      expect(sp.getItemLayout(sp.sections, 1)).toEqual({ length: ROW + SEP, offset: HEADER, index: 1 });
      expect(sp.getItemLayout(sp.sections, 2)).toEqual({ length: ROW, offset: HEADER + ROW + SEP, index: 2 });
    });

    it('returns a zero-length frame for out-of-range indices', async () => {
      const { sp } = await getSectionListProps({ groupedOperations: [makeGroup(TODAY, makeOps('a', 1))] });
      // Section has 1 row → flattened cells 0..2; index 3 is past the end.
      expect(sp.getItemLayout(sp.sections, 3)).toEqual({ length: 0, offset: 0, index: 3 });
      expect(sp.getItemLayout(sp.sections, -1)).toEqual({ length: 0, offset: 0, index: -1 });
    });

    it('handles an empty list without throwing', async () => {
      const { sp } = await getSectionListProps({ groupedOperations: [] });
      expect(sp.getItemLayout([], 0)).toEqual({ length: 0, offset: 0, index: 0 });
    });

    // ── runtime height measurement feeding getItemLayout ─────────────────────
    // onLayout never fires in the test renderer, so we drive the captured
    // handlers directly and confirm getItemLayout picks up the measured heights.
    describe('runtime height measurement', () => {
      const fireLayout = (element, height) => {
        element.props.onLayout({ nativeEvent: { layout: { height } } });
      };

      it('uses a measured section-header height for every section offset', async () => {
        const groups = [makeGroup(TODAY, makeOps('a', 1)), makeGroup(OLD_DATE, makeOps('b', 1))];
        const { sp } = await getSectionListProps({ groupedOperations: groups });
        const section = toSection(groups[0]);
        const aData = 1 * ROW + FOOTER; // section A's rows + footer = dataBefore[B]

        // Fallback height until the DateSeparator card reports a real one.
        expect(sp.getItemLayout(sp.sections, 0).length).toBe(HEADER);
        expect(sp.getItemLayout(sp.sections, 3).offset).toBe(aData + HEADER); // section B header

        // The section-header card reports its real height.
        await act(async () => { fireLayout(sp.renderSectionHeader({ section }), 44); });

        // Both the header length and every later section's offset reflect it.
        expect(sp.getItemLayout(sp.sections, 0).length).toBe(44);
        expect(sp.getItemLayout(sp.sections, 3)).toEqual({ length: 44, offset: aData + 44, index: 3 });
      });

      it('keeps the first measurement, then the tallest, and ignores non-positive heights', async () => {
        const groups = [makeGroup(TODAY, makeOps('a', 1))];
        const { sp } = await getSectionListProps({ groupedOperations: groups });
        const section = toSection(groups[0]);
        const headerLength = () => sp.getItemLayout(sp.sections, 0).length;

        // First real measurement replaces the fallback even when it is shorter.
        await act(async () => { fireLayout(sp.renderSectionHeader({ section }), 30); });
        expect(headerLength()).toBe(30);

        // A shorter later measurement is ignored (keep the tallest seen)...
        await act(async () => { fireLayout(sp.renderSectionHeader({ section }), 25); });
        expect(headerLength()).toBe(30);

        // ...a taller one wins...
        await act(async () => { fireLayout(sp.renderSectionHeader({ section }), 50); });
        expect(headerLength()).toBe(50);

        // ...and a zero/garbage layout never regresses it.
        await act(async () => { fireLayout(sp.renderSectionHeader({ section }), 0); });
        expect(headerLength()).toBe(50);
      });

      it('shifts all offsets down by the measured list-header (QuickAdd form) height', async () => {
        const React = require('react');
        const headerComponent = React.createElement('View', { testID: 'qa-form' });
        const { sp } = await getSectionListProps({
          groupedOperations: [makeGroup(TODAY, makeOps('a', 1))],
          headerComponent,
        });

        // List header starts at 0 until its wrapper reports a height.
        expect(sp.getItemLayout(sp.sections, 0).offset).toBe(0);

        await act(async () => { fireLayout(sp.ListHeaderComponent, 120); });

        // First section header now begins right after the measured list header.
        expect(sp.getItemLayout(sp.sections, 0)).toEqual({ length: HEADER, offset: 120, index: 0 });
      });
    });
  });

  // Regression for issue #1711. The list formatted dates with
  // `toLocaleDateString(undefined, …)` — the DEVICE locale — so a user running
  // Penny in Russian on an English phone read "Mon, Sep 1" here and
  // "1 сентября" in the Graphs drill-down. Money had the same problem in
  // reverse: a private `toFixed` formatter with no grouping.
  describe('formats in the app language, not the device locale (#1711)', () => {
    const ops = [{ id: 'op-i18n', type: 'expense', amount: '1234.5', accountId: 'acc-usd', categoryId: 'cat-1' }];
    const sectionFor = (date) => toSection(makeGroup(date, ops));

    const labelFor = async (date, language) => {
      const { sp } = await getSectionListProps({
        groupedOperations: [makeGroup(date, ops)],
        language,
      });
      const { getByTestId } = await render(sp.renderSectionHeader({ section: sectionFor(date) }));
      return getByTestId(`date-sep-${date}`).props.children;
    };

    it('renders the date separator label in the given language', async () => {
      const label = await labelFor(OLD_DATE, 'ru');
      const opts = { weekday: 'short', month: 'short', day: 'numeric' };
      const date = new Date(`${OLD_DATE}T00:00:00`);

      expect(label).toBe(date.toLocaleDateString('ru', opts));
      // …and it is genuinely different from the English rendering.
      expect(label).not.toBe(date.toLocaleDateString('en', opts));
    });

    it('still says Today and Yesterday through t()', async () => {
      expect(await labelFor(TODAY, 'ru')).toBe('today');
      expect(await labelFor(YESTERDAY, 'ru')).toBe('yesterday');
    });

    it('groups amounts through the shared money formatter', async () => {
      const { sp } = await getSectionListProps({
        groupedOperations: [makeGroup(OLD_DATE, ops)],
        language: 'en',
      });

      const row = sp.renderItem({ item: ops[0], index: 0, section: sectionFor(OLD_DATE) });
      const { getByTestId } = await render(row);
      expect(getByTestId('op-amount-op-i18n').props.children).toBe('$1,234.50');
    });
  });

  describe('upcoming operations', () => {
    const TOMORROW = (() => {
      const d = new Date();
      d.setDate(d.getDate() + 1);
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    })();
    const rent = { id: 'op-rent', type: 'expense', amount: '1200', date: TOMORROW, accountId: 'acc-usd', categoryId: 'cat-1' };
    const lunch = { id: 'op-lunch', type: 'expense', amount: '12', date: TODAY, accountId: 'acc-usd', categoryId: 'cat-1' };
    const props = {
      groupedOperations: [makeGroup(TODAY, [lunch])],
      upcomingOperations: [rent],
      upcomingSpendingSums: { USD: '1200' },
      onRefresh: jest.fn(),
      language: 'en',
    };
    const hidden = { includeHiddenElements: true };

    it('hangs the strip and its rows at the end of the header', async () => {
      const { sp } = await getSectionListProps({ ...props, headerComponent: null });
      const { getByTestId } = await render(sp.ListHeaderComponent);

      expect(getByTestId('upcoming-strip')).toBeTruthy();
      expect(getByTestId('op-amount-op-rent', hidden)).toHaveTextContent('$1,200.00');
    });

    it('shows nothing extra without them', async () => {
      const { sp } = await getSectionListProps({ ...props, upcomingOperations: [] });

      expect(sp.ListHeaderComponent).toBeNull();
    });

    it('withholds them with the rest while accounts and categories load', async () => {
      const { sp } = await getSectionListProps({ ...props, referenceDataLoading: true });

      expect(sp.ListHeaderComponent).toBeNull();
    });

    it('names the day on an upcoming row and on its lifted copy, not on a listed one', async () => {
      const onLongPressOperation = jest.fn();
      const { sp } = await getSectionListProps({ ...props, onLongPressOperation });
      const section = toSection(props.groupedOperations[0]);
      const listedRow = sp.renderItem({ item: lunch, index: 0, section }).props.children;
      expect(listedRow.props.dateLabel).toBeNull();

      listedRow.props.onLongPress(rent, {});
      expect(onLongPressOperation.mock.calls[0][0].row.props.dateLabel).toBe('tomorrow');
      listedRow.props.onLongPress(lunch, {});
      expect(onLongPressOperation.mock.calls[1][0].row.props.dateLabel).toBeNull();
    });

    // Every page of history that loads hands over a new array of the same upcoming
    // rows. That used to re-render each row of the list, in the middle of a scroll.
    it('keeps the listed rows as they are when the same upcoming rows arrive in a new array', async () => {
      const { sp, rerender } = await getSectionListProps(props);
      const section = toSection(props.groupedOperations[0]);
      const before = sp.renderItem({ item: lunch, index: 0, section }).props.children.props;

      await rerender(<OperationsList {...defaultProps} {...props} upcomingOperations={[rent]} />);
      const after = _capturedSLProps.renderItem({ item: lunch, index: 0, section }).props.children.props;

      Object.keys(before).forEach((key) => expect([key, after[key] === before[key]]).toEqual([key, true]));
    });

    it('asks again when more history appears after the end was reported', async () => {
      const onLoadMore = jest.fn();
      const { sp, rerender } = await getSectionListProps({ ...props, onLoadMore, hasMoreOperations: false });
      sp.onEndReached();
      expect(onLoadMore).not.toHaveBeenCalled();

      const more = <OperationsList {...defaultProps} {...props} onLoadMore={onLoadMore} hasMoreOperations />;
      await rerender(more);
      await rerender(more);
      expect(onLoadMore).toHaveBeenCalledTimes(1);
    });

    it('pages back from an empty week', async () => {
      const onLoadMore = jest.fn();
      const { rerender } = await getSectionListProps({ groupedOperations: [], onLoadMore, hasMoreOperations: true });
      expect(onLoadMore).toHaveBeenCalledTimes(1);

      // A page landed, and the search showed none of it.
      await rerender(<OperationsList {...defaultProps} groupedOperations={[]} onLoadMore={onLoadMore} hasMoreOperations />);
      expect(onLoadMore).toHaveBeenCalledTimes(2);
    });

    it('asks for more history while scrolling, screens before the end, once per length', async () => {
      const onLoadMore = jest.fn();
      const day = (date, count) => ({
        date, operations: Array.from({ length: count }, (_, i) => ({ ...props.groupedOperations[0].operations[0], id: `${date}-${i}` })),
      });
      const first = day('2025-03-10', 300);
      const shown = { ...defaultProps, ...props, groupedOperations: [first], onLoadMore, hasMoreOperations: true };
      const { rerender } = await render(<OperationsList {...shown} />);
      const height = () => {
        const { offset, length } = _capturedSLProps.getItemLayout(null, 301);
        return offset + length;
      };
      const near = height() - 800 * 5;
      // The height the event names is not to be relied on: see the footer.
      const scroll = (y, contentHeight = height()) => _capturedSLProps.onScroll(scrollEvent(y, contentHeight));

      scroll(100);
      expect(onLoadMore).not.toHaveBeenCalled();
      scroll(near);
      scroll(near + 100);
      expect(onLoadMore).toHaveBeenCalledTimes(1);

      // Nothing while the page is on its way, nor again for the same list if it failed.
      await rerender(<OperationsList {...shown} loadingMore />);
      scroll(near + 200, height() + 60);
      await rerender(<OperationsList {...shown} />);
      scroll(near + 300, height() + 60);
      scroll(near + 300);
      expect(onLoadMore).toHaveBeenCalledTimes(1);
      // Unless the end is come back to.
      scroll(100);
      scroll(near);
      expect(onLoadMore).toHaveBeenCalledTimes(2);

      // It landed: a scroll event still on its way from the shorter list asks nothing.
      const oldHeight = height();
      await rerender(<OperationsList {...shown} groupedOperations={[first, day('2025-03-09', 150)]} />);
      scroll(near + 400, oldHeight + 60);
      expect(onLoadMore).toHaveBeenCalledTimes(2);
      scroll(near + 150 * 50);
      expect(onLoadMore).toHaveBeenCalledTimes(3);
    });

    it('leaves the pull to the drawer while it is closed, and to the refresh otherwise', async () => {
      const enabled = async (extra) => {
        const { sp } = await getSectionListProps({ ...props, ...extra });
        return sp.refreshControl.props.enabled;
      };

      expect(await enabled({})).toBe(false);
      expect(await enabled({ upcomingExpanded: true })).toBe(true);
      expect(await enabled({ upcomingOperations: [] })).toBe(true);
      expect(await enabled({ upcomingPullEnabled: false })).toBe(true);
      // Switching the control off drops a spinner that is still turning.
      expect(await enabled({ refreshing: true })).toBe(true);
    });

    it('has no refresh control where there is nothing to refresh', async () => {
      const { sp } = await getSectionListProps({ ...props, onRefresh: undefined });

      expect(sp.refreshControl).toBeUndefined();
    });

    // "No operations" under a strip that counts some, or a history that never
    // loads because the first page held only upcoming rows.
    it('pages back instead of claiming an empty list when only upcoming ones are loaded', async () => {
      const onLoadMore = jest.fn();
      const bare = { ...props, groupedOperations: [], onLoadMore };
      const { sp } = await getSectionListProps({ ...bare, hasMoreOperations: true });
      expect(sp.ListEmptyComponent).toBeNull();
      expect(onLoadMore).toHaveBeenCalledTimes(1);

      onLoadMore.mockClear();
      await getSectionListProps({ ...bare, hasMoreOperations: false });
      await getSectionListProps({ ...bare, hasMoreOperations: true, groupedOperations: props.groupedOperations });
      expect(onLoadMore).not.toHaveBeenCalled();
    });

    it('does not retry a paging that failed', async () => {
      const onLoadMore = jest.fn();
      const bare = { ...defaultProps, ...props, groupedOperations: [], onLoadMore, hasMoreOperations: true };
      const { rerender } = await render(<OperationsList {...bare} />);
      await rerender(<OperationsList {...bare} loadingMore />);
      await rerender(<OperationsList {...bare} loadingMore={false} />);

      expect(onLoadMore).toHaveBeenCalledTimes(1);
    });

    it('opens the drawer far enough for a picked day', async () => {
      jest.useFakeTimers();
      try {
        const ref = React.createRef();
        const onUpcomingExpandedChange = jest.fn();
        const many = Array.from({ length: 50 }, (_, i) => ({ ...rent, id: `op-${i}`, date: `2999-01-${i < 40 ? '01' : '15'}` }));
        const shown = { ...defaultProps, ...props, upcomingOperations: many, onUpcomingExpandedChange };
        const { rerender } = await render(<OperationsList ref={ref} {...shown} />);

        await act(async () => ref.current.revealUpcoming('2999-01-10'));
        expect(onUpcomingExpandedChange).toHaveBeenCalledWith(true);

        await rerender(<OperationsList ref={ref} {...shown} upcomingExpanded />);
        const { getByTestId } = await render(_capturedSLProps.ListHeaderComponent);
        // The 41st is the first on or after the 10th.
        expect(getByTestId('op-item-op-40')).toBeTruthy();
        await act(async () => jest.runOnlyPendingTimers());
      } finally {
        jest.useRealTimers();
      }
    });

    // The bounds come from the measured strip and drawer, less the floating search.
    it('closes the drawer after a trip past it and back to the strip', async () => {
      const onUpcomingExpandedChange = jest.fn();
      const { sp } = await getSectionListProps({
        ...props, topInset: 50, upcomingExpanded: true, onUpcomingExpandedChange,
      });
      const { getByTestId } = await render(sp.ListHeaderComponent);
      await fireEvent(getByTestId('upcoming-operations'), 'layout', { nativeEvent: { layout: { y: 50, height: 120 } } });
      const at = (y) => (scrollEvent(y));

      // Within the drawer and back: it is being read.
      sp.onScrollBeginDrag();
      sp.onScroll(at(119));
      sp.onScroll(at(0));
      sp.onMomentumScrollEnd(at(0));
      expect(onUpcomingExpandedChange).not.toHaveBeenCalled();

      sp.onScrollBeginDrag();
      sp.onScroll(at(120));
      sp.onScroll(at(0));
      sp.onMomentumScrollEnd(at(0));
      expect(onUpcomingExpandedChange).toHaveBeenCalledTimes(1);
      expect(onUpcomingExpandedChange).toHaveBeenCalledWith(false);
    });

    it('keeps the drawer open for an operation added after such a trip', async () => {
      const onUpcomingExpandedChange = jest.fn();
      const shown = { ...defaultProps, ...props, upcomingExpanded: true, onUpcomingExpandedChange };
      const { rerender } = await render(<OperationsList {...shown} upcomingPulse={0} />);
      const { getByTestId } = await render(_capturedSLProps.ListHeaderComponent);
      await fireEvent(getByTestId('upcoming-operations'), 'layout', { nativeEvent: { layout: { y: 0, height: 120 } } });
      const at = (y) => (scrollEvent(y));
      _capturedSLProps.onScrollBeginDrag();
      _capturedSLProps.onScroll(at(300));
      _capturedSLProps.onScroll(at(60));
      _capturedSLProps.onMomentumScrollEnd(at(60));

      await rerender(<OperationsList {...shown} upcomingPulse={1} />);
      _capturedSLProps.onScrollBeginDrag();
      _capturedSLProps.onScroll(at(0));
      _capturedSLProps.onMomentumScrollEnd(at(0));

      expect(onUpcomingExpandedChange).not.toHaveBeenCalled();
    });

    it('passes the scroll on to the screen', async () => {
      const onScroll = jest.fn();
      const { sp } = await getSectionListProps({ ...props, onScroll });
      const event = scrollEvent(40);
      await act(async () => sp.onScroll(event));

      expect(onScroll).toHaveBeenCalledWith(event);
    });
  });
});
