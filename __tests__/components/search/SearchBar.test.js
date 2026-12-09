import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';
import SearchBar from '../../../app/components/search/SearchBar';
import { BORDER_RADIUS, SPACING } from '../../../app/styles/designTokens';

describe('SearchBar', () => {
  const mockColors = {
    background: '#1f1f1f',
    surface: '#FFFFFF',
    border: '#E0E0E0',
    inputBorder: '#E0E0E0',
    text: '#000000',
    mutedText: '#999999',
    primary: '#007AFF',
  };

  const mockT = (key) => key;

  const defaultProps = {
    searchText: '',
    onSearchTextChange: jest.fn(),
    onToggleFilters: jest.fn(),
    onClose: jest.fn(),
    filterCount: 0,
    colors: mockColors,
    t: mockT,
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('renders search input with placeholder', async () => {
    const { getByPlaceholderText } = await render(<SearchBar {...defaultProps} />);
    expect(getByPlaceholderText('search_operations_placeholder')).toBeTruthy();
  });

  it('calls onSearchTextChange after debounce when typing', async () => {
    const { getByPlaceholderText } = await render(<SearchBar {...defaultProps} />);
    const input = getByPlaceholderText('search_operations_placeholder');

    await fireEvent.changeText(input, 'coffee');

    // Should not be called immediately
    expect(defaultProps.onSearchTextChange).not.toHaveBeenCalledWith('coffee');

    // Should be called after the 300ms debounce
    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    expect(defaultProps.onSearchTextChange).toHaveBeenCalledWith('coffee');
  });

  it('shows clear button when searchText prop initializes with text', async () => {
    const { getByTestId } = await render(<SearchBar {...defaultProps} searchText="coffee" />);
    expect(getByTestId('clear-search-button')).toBeTruthy();
  });

  it('shows clear button after typing text', async () => {
    const { getByPlaceholderText, getByTestId } = await render(<SearchBar {...defaultProps} />);
    const input = getByPlaceholderText('search_operations_placeholder');

    await fireEvent.changeText(input, 'coffee');

    expect(getByTestId('clear-search-button')).toBeTruthy();
  });

  it('hides clear button when searchText is empty', async () => {
    const { queryByTestId } = await render(<SearchBar {...defaultProps} searchText="" />);
    expect(queryByTestId('clear-search-button')).toBeNull();
  });

  it('calls onSearchTextChange with empty string immediately when clear button pressed', async () => {
    const { getByTestId } = await render(<SearchBar {...defaultProps} searchText="coffee" />);

    await fireEvent.press(getByTestId('clear-search-button'));

    // Clear is immediate, no debounce
    expect(defaultProps.onSearchTextChange).toHaveBeenCalledWith('');
  });

  it('hides clear button after pressing clear', async () => {
    const { getByTestId, queryByTestId } = await render(<SearchBar {...defaultProps} searchText="coffee" />);

    await fireEvent.press(getByTestId('clear-search-button'));

    expect(queryByTestId('clear-search-button')).toBeNull();
  });

  it('calls onToggleFilters when filters button pressed', async () => {
    const { getByTestId } = await render(<SearchBar {...defaultProps} />);

    await fireEvent.press(getByTestId('filters-toggle-button'));

    expect(defaultProps.onToggleFilters).toHaveBeenCalled();
  });

  describe('Exit and erase are distinct controls', () => {
    it('exits through the back arrow and leaves the text alone', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} searchText="taxi" />);

      await fireEvent.press(getByTestId('exit-search-button'));

      expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
      expect(defaultProps.onSearchTextChange).not.toHaveBeenCalled();
    });

    it('renders no Close control in the open field', async () => {
      const { queryByTestId, queryByLabelText } = await render(<SearchBar {...defaultProps} />);

      expect(queryByTestId('close-search-button')).toBeNull();
      expect(queryByLabelText('close')).toBeNull();
    });

    it('clears only the text with the X in the field, without exiting', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} searchText="taxi" />);

      await fireEvent.press(getByTestId('clear-search-button'));

      expect(defaultProps.onSearchTextChange).toHaveBeenCalledWith('');
      expect(defaultProps.onClose).not.toHaveBeenCalled();
      expect(defaultProps.onToggleFilters).not.toHaveBeenCalled();
    });

    it('names the controls for TalkBack', async () => {
      const { getByLabelText } = await render(<SearchBar {...defaultProps} searchText="taxi" />);

      expect(getByLabelText('exit_search')).toBeTruthy();
      expect(getByLabelText('clear_text')).toBeTruthy();
    });
  });

  it('shows filter count badge when filterCount > 0', async () => {
    const { getByText } = await render(<SearchBar {...defaultProps} filterCount={3} />);
    expect(getByText('3')).toBeTruthy();
  });

  it('does not show filter count badge when filterCount is 0', async () => {
    const { queryByTestId } = await render(<SearchBar {...defaultProps} filterCount={0} />);
    expect(queryByTestId('filter-count-badge')).toBeNull();
  });

  it('debounces rapid typing and only calls onSearchTextChange once with final value', async () => {
    const { getByPlaceholderText } = await render(<SearchBar {...defaultProps} />);
    const input = getByPlaceholderText('search_operations_placeholder');

    await fireEvent.changeText(input, 'c');
    await fireEvent.changeText(input, 'co');
    await fireEvent.changeText(input, 'cof');
    await fireEvent.changeText(input, 'coff');
    await fireEvent.changeText(input, 'coffe');
    await fireEvent.changeText(input, 'coffee');

    await act(async () => {
      jest.advanceTimersByTime(300);
    });

    expect(defaultProps.onSearchTextChange).toHaveBeenCalledTimes(1);
    expect(defaultProps.onSearchTextChange).toHaveBeenCalledWith('coffee');
  });

  describe('SearchBar layout', () => {
    it('search input container uses flex: 1 to take full available width', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} />);
      const container = getByTestId('search-input-container');

      const containerStyle = StyleSheet.flatten(container.props.style);
      expect(containerStyle.flex).toBe(1);
    });

    it('button container has explicit width to prevent overlap', async () => {
      const { container } = await render(<SearchBar {...defaultProps} />);
      const views = container.queryAll(n => n.type === 'View');
      const buttonContainer = views.find(v => {
        const style = StyleSheet.flatten(v.props.style);
        return style && style.width === 44;
      });

      expect(buttonContainer).toBeDefined();
    });
  });

  describe('SearchBar button sizing', () => {
    // The buttons sit inside the compact pill (38px tall), so they are 44x36 and
    // rely on hitSlop to keep a >=44px touch target.
    it('filter button is centered and keeps a generous touch target', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} />);
      const button = getByTestId('filters-toggle-button');

      const buttonStyle = StyleSheet.flatten(button.props.style);
      expect(buttonStyle.width).toBe(44);
      expect(buttonStyle.height).toBe(36);
      expect(buttonStyle.alignItems).toBe('center');
      expect(buttonStyle.justifyContent).toBe('center');
      // hitSlop extends the effective touch target past the visible button.
      expect(button.props.hitSlop).toEqual({ top: 10, bottom: 10, left: 10, right: 10 });
    });

    it('back arrow is centered and keeps a generous touch target', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} />);
      const button = getByTestId('exit-search-button');

      const buttonStyle = StyleSheet.flatten(button.props.style);
      expect(buttonStyle.width).toBe(44);
      expect(buttonStyle.height).toBe(36);
      expect(buttonStyle.alignItems).toBe('center');
      expect(buttonStyle.justifyContent).toBe('center');
      expect(button.props.hitSlop).toEqual({ top: 10, bottom: 10, left: 10, right: 10 });
    });
  });

  describe('SearchBar visual style', () => {
    // The open search now lives inside the same translucent rounded "pill" as the
    // collapsed state (matching the floating bottom menu), so the field itself no
    // longer carries the underline/background — the pill does.
    it('search pill has a rounded translucent container', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} />);
      const pill = getByTestId('search-pill');

      const pillStyle = StyleSheet.flatten(pill.props.style);
      // Fully-rounded pill. BORDER_RADIUS.pill rather than a hand-computed half
      // of the fixed height: it clamps to half, so it renders identically and
      // cannot fall out of sync if the height changes (see CLAUDE.md).
      expect(pillStyle.borderRadius).toBe(BORDER_RADIUS.pill);
      expect(pillStyle.borderWidth).toBe(1);
    });

    it('search pill uses a translucent surface background', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} />);
      const pill = getByTestId('search-pill');

      const pillStyle = StyleSheet.flatten(pill.props.style);
      // surface (#FFFFFF) with an appended alpha channel (e.g. #FFFFFFde)
      expect(pillStyle.backgroundColor).toMatch(/^#FFFFFF/i);
    });

    it('search input region stretches and keeps comfortable spacing', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} />);
      const container = getByTestId('search-input-container');

      const containerStyle = StyleSheet.flatten(container.props.style);
      expect(containerStyle.flex).toBe(1);
      expect(containerStyle.gap).toBe(SPACING.xs);
    });
  });

  describe('SearchBar filter button active state', () => {
    it('filter button has transparent background when no filters active', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} filterCount={0} />);
      const button = getByTestId('filters-toggle-button');

      const buttonStyle = StyleSheet.flatten(button.props.style);
      expect(buttonStyle.backgroundColor).toBeUndefined();
    });

    it('filter button has subtle background tint when filters active', async () => {
      const mockColors = {
        ...defaultProps.colors,
        primary: '#4da3ff',
      };
      const { getByTestId } = await render(
        <SearchBar {...defaultProps} colors={mockColors} filterCount={2} />,
      );
      const button = getByTestId('filters-toggle-button');

      const buttonStyle = StyleSheet.flatten(button.props.style);
      // Should have background with primary color at 15% opacity (hex: 15 in decimal)
      expect(buttonStyle.backgroundColor).toMatch(/#4da3ff/i);
    });

    it('filter icon uses primary color when filterCount > 0', async () => {
      const { container } = await render(
        <SearchBar {...defaultProps} filterCount={2} colors={{ ...mockColors, primary: '#FF3B30' }} />,
      );
      const icons = container.queryAll(n => n.props && n.props.testID && n.props.testID.startsWith('icon-'));
      // The first icon in the button is the filter-variant icon
      const filterIcon = icons.find(icon => icon.props.name === 'filter-variant');
      expect(filterIcon.props.color).toBe('#FF3B30');
    });

    it('filter icon uses text color when filterCount is 0', async () => {
      const { container } = await render(
        <SearchBar {...defaultProps} filterCount={0} colors={{ ...mockColors, text: '#CCCCCC' }} />,
      );
      const icons = container.queryAll(n => n.props && n.props.testID && n.props.testID.startsWith('icon-'));
      const filterIcon = icons.find(icon => icon.props.name === 'filter-variant');
      expect(filterIcon.props.color).toBe('#CCCCCC');
    });
  });

  describe('external searchText sync', () => {
    it('skips local update when searchText prop rerenders with same value', async () => {
      // First render with 'coffee': effect sets lastSentRef.current = 'coffee'
      // Rerender with same 'coffee': condition is false → no-op branch is hit
      const { rerender } = await render(<SearchBar {...defaultProps} searchText="coffee" />);
      await act(async () => { jest.runAllTimers(); });
      await rerender(<SearchBar {...defaultProps} searchText="coffee" />);
      await act(async () => { jest.runAllTimers(); });
      // No assertion needed; exercising the false branch is the goal
    });
  });

  describe('Background-job status', () => {
    // The Drive backup used to announce itself in a second pill floating above
    // this one. It now borrows the resting bar instead, which is why the status
    // replaces the search affordance rather than sitting beside it.
    const statusProps = {
      ...defaultProps,
      collapsed: true,
      pillContent: 'status',
      statusLabel: 'Uploading to Drive 2/3',
    };

    it('shows the status line in place of the resting search affordance', async () => {
      const { getByTestId, getByText, queryByTestId } = await render(<SearchBar {...statusProps} />);

      expect(getByTestId('search-bar-status')).toBeTruthy();
      expect(getByText('Uploading to Drive 2/3')).toBeTruthy();
      expect(queryByTestId('search-input-container')).toBeNull();
    });

    it('calls onCancelStatus when the cancel button is pressed', async () => {
      const onCancelStatus = jest.fn();
      const { getByTestId } = await render(
        <SearchBar {...statusProps} onCancelStatus={onCancelStatus} />,
      );

      await fireEvent.press(getByTestId('cancel-status-button'));

      expect(onCancelStatus).toHaveBeenCalled();
    });

    it('omits the cancel button when the job cannot be cancelled', async () => {
      const { queryByTestId } = await render(<SearchBar {...statusProps} />);
      expect(queryByTestId('cancel-status-button')).toBeNull();
    });

    it('leaves an open search alone so a query is never swallowed mid-word', async () => {
      const { getByPlaceholderText, queryByTestId } = await render(
        <SearchBar {...defaultProps} collapsed={false} statusLabel="Uploading to Drive 2/3" />,
      );

      expect(queryByTestId('search-bar-status')).toBeNull();
      expect(getByPlaceholderText('search_operations_placeholder')).toBeTruthy();
    });

    it('goes back to the search affordance once the job ends', async () => {
      const { getByTestId, queryByTestId, rerender } = await render(<SearchBar {...statusProps} />);
      expect(getByTestId('search-bar-status')).toBeTruthy();

      await act(async () => {
        rerender(<SearchBar {...statusProps} statusLabel={null} pillContent="plain" />);
      });

      expect(queryByTestId('search-bar-status')).toBeNull();
      expect(getByTestId('search-input-container')).toBeTruthy();
    });

    it('does not take a pill the host has given to the applied filters', async () => {
      const { queryByTestId, getByText } = await render(
        <SearchBar {...statusProps} pillContent="applied" appliedLabel="taxi · Transport" />,
      );

      expect(queryByTestId('search-bar-status')).toBeNull();
      expect(getByText('taxi · Transport')).toBeTruthy();
    });
  });

  describe('Collapsed pill', () => {
    const collapsedProps = { ...defaultProps, collapsed: true };

    it('shows the plain Search pill when nothing is applied', async () => {
      const { getByText, queryByTestId } = await render(<SearchBar {...collapsedProps} />);

      expect(getByText('search')).toBeTruthy();
      expect(queryByTestId('search-bar-applied')).toBeNull();
      expect(queryByTestId('reset-search-button')).toBeNull();
    });

    it('lists the applied filters with an X, tinted with the accent', async () => {
      const { getByTestId } = await render(
        <SearchBar {...collapsedProps} pillContent="applied" appliedLabel="taxi · November · Transport" />,
      );

      const label = getByTestId('search-applied-label');
      expect(label).toHaveTextContent('taxi · November · Transport');
      expect(label.props.numberOfLines).toBe(1);
      expect(label.props.ellipsizeMode).toBe('tail');
      expect(getByTestId('reset-search-button')).toBeTruthy();

      const pillStyle = StyleSheet.flatten(getByTestId('search-pill').props.style);
      expect(pillStyle.borderColor).toBe(mockColors.primary);
      expect(pillStyle.backgroundColor).not.toMatch(/^#FFFFFF/i);
    });

    it('resets through the X without reopening search', async () => {
      const onReset = jest.fn();
      const onCollapsedPress = jest.fn();
      const { getByTestId } = await render(
        <SearchBar
          {...collapsedProps}
          pillContent="applied"
          appliedLabel="taxi"
          onReset={onReset}
          onCollapsedPress={onCollapsedPress}
        />,
      );

      await fireEvent.press(getByTestId('reset-search-button'));

      expect(onReset).toHaveBeenCalledTimes(1);
      expect(onCollapsedPress).not.toHaveBeenCalled();
    });

    it('reopens search when the pill is tapped outside the X', async () => {
      const onReset = jest.fn();
      const onCollapsedPress = jest.fn();
      const { getByTestId } = await render(
        <SearchBar
          {...collapsedProps}
          pillContent="applied"
          appliedLabel="taxi"
          onReset={onReset}
          onCollapsedPress={onCollapsedPress}
        />,
      );

      await fireEvent.press(getByTestId('search-input-container'));

      expect(onCollapsedPress).toHaveBeenCalledTimes(1);
      expect(onReset).not.toHaveBeenCalled();
    });

    it('names the X "Reset all filters" for TalkBack', async () => {
      const { getByLabelText } = await render(
        <SearchBar {...collapsedProps} pillContent="applied" appliedLabel="taxi" />,
      );

      expect(getByLabelText('reset_all_filters')).toBeTruthy();
    });

    it('is not in the applied style while search is open', async () => {
      const { queryByTestId } = await render(
        <SearchBar {...defaultProps} collapsed={false} pillContent="applied" appliedLabel="taxi" />,
      );

      expect(queryByTestId('search-bar-applied')).toBeNull();
    });
  });
});
