import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import { Gesture } from 'react-native-gesture-handler';
import FacetStrip from '../../../app/components/search/FacetStrip';
import { SwipeNavigationGestureProvider } from '../../../app/contexts/SwipeNavigationContext';
import { withAlpha } from '../../../app/utils/colorUtils';
import { PILL_BORDER_ALPHA, PILL_SURFACE_ALPHA } from '../../../app/styles/designTokens';
import { resolvePeriodPreset } from '../../../app/utils/periodPresets';

jest.mock('../../../app/services/haptics', () => ({
  selection: jest.fn(),
}));

const colors = {
  background: '#ffffff',
  surface: '#f5f5f5',
  primary: '#2196f3',
  primaryStrong: '#0d47a1',
  text: '#000000',
  mutedText: '#666666',
  border: '#e0e0e0',
};

const BLANK = {
  text: '',
  types: [],
  accountIds: [],
  categoryIds: [],
  labels: [],
  dateRange: { startDate: null, endDate: null },
  amountRange: { min: null, max: null },
};

const t = (key) => key;
const names = {
  getCategoryName: (id) => ({ c1: 'Transport', c2: 'Food' }[id] || null),
  getAccountName: (id) => ({ a1: 'Savings' }[id] || null),
};

const renderStrip = (searchState = BLANK, props = {}) => render(
  <FacetStrip
    searchState={{ ...BLANK, ...searchState }}
    onOpenFacet={jest.fn()}
    onClearFacet={jest.fn()}
    colors={colors}
    t={t}
    language="en"
    {...names}
    {...props}
  />,
);

describe('FacetStrip', () => {
  describe('empty facets', () => {
    it('shows the facet names in order, none selected and none with an X', async () => {
      const { getAllByTestId, getByTestId, queryByTestId } = await renderStrip();

      expect(getAllByTestId(/^facet-chip-[a-z]+$/).map(chip => chip.props.testID)).toEqual([
        'facet-chip-period',
        'facet-chip-category',
        'facet-chip-type',
        'facet-chip-account',
        'facet-chip-amount',
      ]);
      // (The icon mock prints its name, hence the patterns.)
      expect(getByTestId('facet-chip-period-open')).toHaveTextContent(/^facet_period/);
      expect(getByTestId('facet-chip-category-open')).toHaveTextContent(/^category/);
      expect(getByTestId('facet-chip-type-open')).toHaveTextContent(/^operation_type/);
      expect(getByTestId('facet-chip-account-open')).toHaveTextContent(/^account/);
      expect(getByTestId('facet-chip-amount-open')).toHaveTextContent(/^amount/);
      ['period', 'category', 'type', 'account', 'amount'].forEach((key) => {
        expect(getByTestId(`facet-chip-${key}-open`).props.accessibilityState.selected).toBe(false);
        expect(queryByTestId(`facet-chip-${key}-clear`)).toBeNull();
      });
    });

    it('has no Label chip', async () => {
      const { queryByTestId } = await renderStrip();
      expect(queryByTestId('facet-chip-label')).toBeNull();
    });
  });

  describe('active facets', () => {
    it('shows each value in place of the name, selected, with an X', async () => {
      const { getByTestId } = await renderStrip({
        categoryIds: ['c1'],
        types: ['expense'],
        accountIds: ['a1'],
        amountRange: { min: 5, max: null },
        dateRange: resolvePeriodPreset('this_year'),
      });

      expect(getByTestId('facet-chip-category-open')).toHaveTextContent('Transport');
      expect(getByTestId('facet-chip-type-open')).toHaveTextContent('expense');
      expect(getByTestId('facet-chip-account-open')).toHaveTextContent('Savings');
      expect(getByTestId('facet-chip-amount-open')).toHaveTextContent('> 5');
      expect(getByTestId('facet-chip-period-open')).toHaveTextContent('period_this_year');
      ['period', 'category', 'type', 'account', 'amount'].forEach((key) => {
        expect(getByTestId(`facet-chip-${key}-open`).props.accessibilityState.selected).toBe(true);
        expect(getByTestId(`facet-chip-${key}-clear`)).toBeTruthy();
      });
    });

    it('shows a custom period as the formatted range, with the year when it is not this year', async () => {
      const { getByTestId } = await renderStrip({ dateRange: { startDate: '2020-11-01', endDate: '2020-11-30' } });
      expect(getByTestId('facet-chip-period-open')).toHaveTextContent('Nov 1, 2020 – Nov 30, 2020');
    });

    it('colours an active chip in the accent tint and an empty one plain', async () => {
      const { getByTestId } = await renderStrip({ categoryIds: ['c1'] });
      const flat = (id) => require('react-native').StyleSheet.flatten(getByTestId(id).props.style);

      expect(flat('facet-chip-category-pill').borderColor).toBe(colors.primary);
      // An empty chip wears the search pill's translucent surface and border.
      expect(flat('facet-chip-period-pill').borderColor).toBe(withAlpha(colors.border, PILL_BORDER_ALPHA));
      expect(flat('facet-chip-period-pill').backgroundColor).toBe(withAlpha(colors.surface, PILL_SURFACE_ALPHA));
    });

    it('floats over the list: no background and no border of its own', async () => {
      const { getByTestId } = await renderStrip();
      const style = require('react-native').StyleSheet.flatten(getByTestId('facet-strip').props.style);

      expect(style.backgroundColor).toBeUndefined();
      expect(style.borderBottomWidth).toBeUndefined();
    });

    it('summarises several values as the first name and "+N"', async () => {
      const { getByTestId } = await renderStrip({ accountIds: ['a1', 'a2', 'a3'], categoryIds: ['c2', 'c1'] });
      expect(getByTestId('facet-chip-account-open')).toHaveTextContent('Savings +2');
      expect(getByTestId('facet-chip-category-open')).toHaveTextContent('Food +1');
    });

    it('names facet and whole value for TalkBack', async () => {
      const { getByTestId } = await renderStrip({ categoryIds: ['c1', 'c2'] });
      const chip = getByTestId('facet-chip-category-open');
      expect(chip.props.accessibilityLabel).toBe('category: Transport +1');
      expect(chip.props.accessibilityState.selected).toBe(true);
      expect(chip.props.accessibilityHint).toBe('facet_open_hint');
    });

    it('keeps "+N" a separate piece of text, so a long name is cut and the count is not', async () => {
      const { getByText } = await renderStrip({ categoryIds: ['c1', 'c2', 'c3'] });
      expect(getByText('Transport').props.numberOfLines).toBe(1);
      expect(getByText('+2')).toBeTruthy();
    });

    it('counts when the first value cannot be named', async () => {
      const { getByTestId } = await renderStrip({ accountIds: ['x', 'y'] });
      expect(getByTestId('facet-chip-account-open')).toHaveTextContent('accounts: 2');
    });
  });

  describe('Label chip', () => {
    it('appears, last, only while a label filter is active', async () => {
      const { getAllByTestId, getByTestId } = await renderStrip({ labels: ['coffee'] });

      const ids = getAllByTestId(/^facet-chip-[a-z]+$/).map(chip => chip.props.testID);
      expect(ids[ids.length - 1]).toBe('facet-chip-label');
      expect(getByTestId('facet-chip-label-open')).toHaveTextContent('coffee');
    });

    it('has no sheet to open, and its X clears the label', async () => {
      const onOpenFacet = jest.fn();
      const onClearFacet = jest.fn();
      const { getByTestId } = await renderStrip({ labels: ['coffee'] }, { onOpenFacet, onClearFacet });

      await fireEvent.press(getByTestId('facet-chip-label-open'));
      expect(onOpenFacet).not.toHaveBeenCalled();

      await fireEvent.press(getByTestId('facet-chip-label-clear'));
      expect(onClearFacet).toHaveBeenCalledWith('label');
    });
  });

  describe('taps', () => {
    it('opens the facet that was tapped', async () => {
      const onOpenFacet = jest.fn();
      const { getByTestId } = await renderStrip(BLANK, { onOpenFacet });

      await fireEvent.press(getByTestId('facet-chip-amount-open'));

      expect(onOpenFacet).toHaveBeenCalledTimes(1);
      expect(onOpenFacet).toHaveBeenCalledWith('amount');
    });

    it('opens an active facet too (to change or reset it)', async () => {
      const onOpenFacet = jest.fn();
      const { getByTestId } = await renderStrip({ categoryIds: ['c1'] }, { onOpenFacet });

      await fireEvent.press(getByTestId('facet-chip-category-open'));

      expect(onOpenFacet).toHaveBeenCalledWith('category');
    });

    it('clears only that facet with its X, without opening anything', async () => {
      const onOpenFacet = jest.fn();
      const onClearFacet = jest.fn();
      const { getByTestId } = await renderStrip(
        { categoryIds: ['c1'], dateRange: resolvePeriodPreset('this_month') },
        { onOpenFacet, onClearFacet },
      );

      await fireEvent.press(getByTestId('facet-chip-period-clear'));

      expect(onClearFacet).toHaveBeenCalledTimes(1);
      expect(onClearFacet).toHaveBeenCalledWith('period');
      expect(onOpenFacet).not.toHaveBeenCalled();
    });
  });

  describe('accessibility', () => {
    it('gives an empty chip a button role, the facet name and an unselected state', async () => {
      const { getByTestId } = await renderStrip();
      const chip = getByTestId('facet-chip-category-open');

      expect(chip.props.accessibilityRole).toBe('button');
      expect(chip.props.accessibilityLabel).toBe('category');
      expect(chip.props.accessibilityState).toEqual({ selected: false });
      expect(chip.props.accessibilityHint).toBe('facet_open_hint'.replace('{facet}', 'category'));
    });

    it('names the facet and its value on an active chip, and exposes it as selected', async () => {
      const { getByTestId } = await renderStrip({ categoryIds: ['c1'] });
      const chip = getByTestId('facet-chip-category-open');

      expect(chip.props.accessibilityLabel).toBe('category: Transport');
      expect(chip.props.accessibilityState).toEqual({ selected: true });
    });

    it('labels the X with the facet it clears', async () => {
      const { getByTestId } = await renderStrip({ categoryIds: ['c1'] });
      const clear = getByTestId('facet-chip-category-clear');

      expect(clear.props.accessibilityRole).toBe('button');
      // `t` is the identity, so the placeholder stays in the key.
      expect(clear.props.accessibilityLabel).toBe('clear_facet'.replace('{facet}', 'category'));
    });

    // The touch boxes are real boxes, not a hitSlop: a child's slop does not reach
    // past its parent's bounds, so it cannot make a 36 dp chip a 44 dp target.
    it('gives the X a 44 by 44 dp box of its own', async () => {
      const { getByTestId } = await renderStrip({ categoryIds: ['c1'] });
      const { StyleSheet } = require('react-native');
      const style = StyleSheet.flatten(getByTestId('facet-chip-category-clear').props.style);

      expect(style.width).toBeGreaterThanOrEqual(44);
      expect(style.height).toBeGreaterThanOrEqual(44);
    });

    it('gives the chip body a 44 dp tall box, with the drawn pill smaller inside it', async () => {
      const { getByTestId } = await renderStrip();
      const { StyleSheet } = require('react-native');
      const body = StyleSheet.flatten(getByTestId('facet-chip-period-open').props.style);
      const pill = StyleSheet.flatten(getByTestId('facet-chip-period-pill').props.style);

      expect(body.height).toBeGreaterThanOrEqual(44);
      expect(pill.height).toBeLessThan(body.height);
    });

    it('does not let the drawn pill take touches', async () => {
      const { getByTestId } = await renderStrip();
      expect(getByTestId('facet-chip-period-pill').props.pointerEvents).toBe('none');
    });
  });

  describe('Swipe priority', () => {
    it('gives the strip scroll priority over the screen-swipe gesture', async () => {
      const swipeGesture = { __id: 'swipe' };
      Gesture.Native.mockClear();

      await render(
        <SwipeNavigationGestureProvider value={swipeGesture}>
          <FacetStrip
            searchState={BLANK}
            onOpenFacet={jest.fn()}
            onClearFacet={jest.fn()}
            colors={colors}
            t={t}
            language="en"
          />
        </SwipeNavigationGestureProvider>,
      );

      // The native scroll must block the screen-swipe Pan, so a sideways drag
      // anywhere on the strip scrolls it instead of switching screens.
      expect(Gesture.Native).toHaveBeenCalled();
      const nativeInstance = Gesture.Native.mock.results[0].value;
      expect(nativeInstance.blocksExternalGesture).toHaveBeenCalledWith(swipeGesture);
    });

    it('renders without a swipe gesture provider', async () => {
      const { getByTestId } = await renderStrip();
      expect(getByTestId('facet-strip')).toBeTruthy();
    });

    it('keeps chips tappable inside the gesture-wrapped scroll view', async () => {
      const onOpenFacet = jest.fn();
      const { getByTestId } = await renderStrip(BLANK, { onOpenFacet });

      await fireEvent.press(getByTestId('facet-chip-period-open'));
      expect(onOpenFacet).toHaveBeenCalledWith('period');
    });
  });
});
