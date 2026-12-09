import React from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import ExpandableFilters from '../../../app/components/search/ExpandableFilters';
import * as haptics from '../../../app/services/haptics';

jest.mock('../../../app/services/haptics', () => ({
  selection: jest.fn(),
  tapLight: jest.fn(),
  success: jest.fn(),
  warning: jest.fn(),
  error: jest.fn(),
  longPress: jest.fn(),
}));

// The global mock renders a bare host element and drops its props; this one
// hands the change handler back so the date pickers can be driven.
let pickerProps = null;
jest.mock('@react-native-community/datetimepicker', () => {
  const ReactLib = require('react');
  return {
    __esModule: true,
    default: (props) => {
      pickerProps = props;
      return ReactLib.createElement('DateTimePicker');
    },
  };
});

describe('ExpandableFilters', () => {
  const mockColors = {
    background: '#FFFFFF',
    text: '#000000',
    mutedText: '#999999',
    border: '#E0E0E0',
    primary: '#007AFF',
    inputBackground: '#F5F5F5',
    inputBorder: '#DDDDDD',
  };

  const mockT = (key) => key;

  const defaultFilters = {
    types: [],
    accountIds: [],
    categoryIds: [],
    dateRange: { startDate: null, endDate: null },
    amountRange: { min: null, max: null },
  };

  const mockAccounts = [
    { id: 'acc-1', name: 'Checking Account' },
    { id: 'acc-2', name: 'Savings Account' },
  ];

  const defaultProps = {
    filters: defaultFilters,
    onFilterChange: jest.fn(),
    accounts: mockAccounts,
    colors: mockColors,
    t: mockT,
    isExpanded: true,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    pickerProps = null;
  });

  // On Android a cancelled picker still calls onChange, passing the date it
  // opened on: today, for a filter with no date yet. Pressing Cancel on "From"
  // used to set the filter to today and hide the whole history.
  describe('date range pickers', () => {
    it('leaves the filter alone when the From picker is cancelled', async () => {
      const onFilterChange = jest.fn();
      const { getByText } = await render(<ExpandableFilters {...defaultProps} onFilterChange={onFilterChange} />);
      await fireEvent.press(getByText('from_date'));
      expect(pickerProps).not.toBeNull();

      pickerProps.onChange({ type: 'dismissed' }, new Date());

      expect(onFilterChange).not.toHaveBeenCalled();
    });

    it('leaves the filter alone when the To picker is cancelled', async () => {
      const onFilterChange = jest.fn();
      const { getByText } = await render(<ExpandableFilters {...defaultProps} onFilterChange={onFilterChange} />);
      await fireEvent.press(getByText('to_date'));

      pickerProps.onChange({ type: 'dismissed' }, new Date());

      expect(onFilterChange).not.toHaveBeenCalled();
    });

    it('sets the date the user confirms', async () => {
      const onFilterChange = jest.fn();
      const { getByText } = await render(<ExpandableFilters {...defaultProps} onFilterChange={onFilterChange} />);
      await fireEvent.press(getByText('from_date'));

      pickerProps.onChange({ type: 'set' }, new Date(2026, 2, 5));

      expect(onFilterChange).toHaveBeenCalledWith({
        dateRange: { startDate: '2026-03-05', endDate: null },
      });
    });
  });

  it('does not render when isExpanded is false', async () => {
    const { queryByTestId } = await render(
      <ExpandableFilters {...defaultProps} isExpanded={false} />,
    );
    expect(queryByTestId('expandable-filters')).toBeNull();
  });

  it('renders when isExpanded is true', async () => {
    const { getByTestId } = await render(<ExpandableFilters {...defaultProps} />);
    expect(getByTestId('expandable-filters')).toBeTruthy();
  });

  it('renders type filter chips', async () => {
    const { getByText } = await render(<ExpandableFilters {...defaultProps} />);
    expect(getByText('expense')).toBeTruthy();
    expect(getByText('income')).toBeTruthy();
    expect(getByText('transfer')).toBeTruthy();
  });

  it('calls onFilterChange when type chip is pressed', async () => {
    const { getByText } = await render(<ExpandableFilters {...defaultProps} />);

    await fireEvent.press(getByText('expense'));

    expect(defaultProps.onFilterChange).toHaveBeenCalledWith({
      types: ['expense'],
    });
  });

  it('ticks when a type chip or an account chip is toggled, not when a date is picked', async () => {
    const { getByText } = await render(<ExpandableFilters {...defaultProps} />);

    await fireEvent.press(getByText('expense'));
    await fireEvent.press(getByText('Checking Account'));
    expect(haptics.selection).toHaveBeenCalledTimes(2);

    await fireEvent.press(getByText('from_date'));
    expect(haptics.selection).toHaveBeenCalledTimes(2);
  });

  it('renders account checkboxes', async () => {
    const { getByText } = await render(<ExpandableFilters {...defaultProps} />);
    expect(getByText('Checking Account')).toBeTruthy();
    expect(getByText('Savings Account')).toBeTruthy();
  });

  it('calls onFilterChange when account checkbox is pressed', async () => {
    const { getByText } = await render(<ExpandableFilters {...defaultProps} />);

    await fireEvent.press(getByText('Checking Account'));

    expect(defaultProps.onFilterChange).toHaveBeenCalledWith({
      accountIds: ['acc-1'],
    });
  });

  it('renders clear all button', async () => {
    const { getByTestId } = await render(<ExpandableFilters {...defaultProps} />);
    expect(getByTestId('clear-all-button')).toBeTruthy();
  });

  it('calls onFilterChange with all groups reset when clear all is pressed', async () => {
    const { getByTestId } = await render(<ExpandableFilters {...defaultProps} />);
    await fireEvent.press(getByTestId('clear-all-button'));
    expect(defaultProps.onFilterChange).toHaveBeenCalledWith({
      text: '',
      types: [],
      accountIds: [],
      categoryIds: [],
      labels: [],
      dateRange: { startDate: null, endDate: null },
      amountRange: { min: null, max: null },
    });
  });

  describe('Close button', () => {
    it('does not render the close button when onCloseSearch is not provided', async () => {
      const { queryByTestId } = await render(<ExpandableFilters {...defaultProps} />);
      expect(queryByTestId('close-search-footer-button')).toBeNull();
    });

    it('renders the close button when onCloseSearch is provided', async () => {
      const { getByTestId } = await render(
        <ExpandableFilters {...defaultProps} onCloseSearch={jest.fn()} />,
      );
      expect(getByTestId('close-search-footer-button')).toBeTruthy();
    });

    it('calls onCloseSearch when the close button is pressed', async () => {
      const onCloseSearch = jest.fn();
      const { getByTestId } = await render(
        <ExpandableFilters {...defaultProps} onCloseSearch={onCloseSearch} />,
      );
      await fireEvent.press(getByTestId('close-search-footer-button'));
      expect(onCloseSearch).toHaveBeenCalledTimes(1);
    });

    it('does not clear filters when the close button is pressed', async () => {
      const onCloseSearch = jest.fn();
      const { getByTestId } = await render(
        <ExpandableFilters {...defaultProps} onCloseSearch={onCloseSearch} />,
      );
      await fireEvent.press(getByTestId('close-search-footer-button'));
      expect(defaultProps.onFilterChange).not.toHaveBeenCalled();
    });
  });

  describe('Amount range input', () => {
    it('preserves decimal point mid-typing without calling onFilterChange', async () => {
      const { getByPlaceholderText } = await render(<ExpandableFilters {...defaultProps} />);
      const minInput = getByPlaceholderText('min_amount');

      await fireEvent.changeText(minInput, '1.');

      // onFilterChange should NOT be called while still typing
      expect(defaultProps.onFilterChange).not.toHaveBeenCalled();
      // Input should still show '1.'
      expect(minInput.props.value).toBe('1.');
    });

    it('calls onFilterChange with parsed float on blur', async () => {
      const { getByPlaceholderText } = await render(<ExpandableFilters {...defaultProps} />);
      const minInput = getByPlaceholderText('min_amount');

      await fireEvent.changeText(minInput, '1.5');
      fireEvent(minInput, 'blur');

      expect(defaultProps.onFilterChange).toHaveBeenCalledWith({
        amountRange: { min: 1.5, max: null },
      });
    });

    it('calls onFilterChange with null on blur when input cleared', async () => {
      const { getByPlaceholderText } = await render(
        <ExpandableFilters {...defaultProps} filters={{ ...defaultFilters, amountRange: { min: 5, max: null } }} />,
      );
      const minInput = getByPlaceholderText('min_amount');

      await fireEvent.changeText(minInput, '');
      fireEvent(minInput, 'blur');

      expect(defaultProps.onFilterChange).toHaveBeenCalledWith({
        amountRange: { min: null, max: null },
      });
    });
  });
});
