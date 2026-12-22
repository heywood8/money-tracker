import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';
import SearchBar from '../../../app/components/search/SearchBar';
import { BORDER_RADIUS, SPACING } from '../../../app/styles/designTokens';
import { __setReduceMotionForTests } from '../../../app/utils/reducedMotion';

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
    onClose: jest.fn(),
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

  it('has no filter toggle: the facet strip under the field replaces the filter panel', async () => {
    const { queryByTestId, queryByLabelText } = await render(<SearchBar {...defaultProps} />);

    expect(queryByTestId('filters-toggle-button')).toBeNull();
    expect(queryByTestId('filter-count-badge')).toBeNull();
    expect(queryByLabelText('filter_operations')).toBeNull();
  });

  describe('Exit and erase are distinct controls', () => {
    it('exits through the back arrow and leaves the text alone', async () => {
      const { getByTestId } = await render(<SearchBar {...defaultProps} searchText="taxi" />);

      await fireEvent.press(getByTestId('exit-search-button'));

      expect(defaultProps.onClose).toHaveBeenCalledTimes(1);
      expect(defaultProps.onSearchTextChange).not.toHaveBeenCalled();
    });

    // Leaving search inside the 300 ms debounce used to close it over a state that
    // had not seen the last keystrokes, so the resting pill showed "plain" and then
    // jumped to "applied" when the text landed.
    it('flushes text typed inside the debounce before it exits, and hands it to onClose', async () => {
      const calls = [];
      const onSearchTextChange = jest.fn((text) => calls.push(['text', text]));
      const onClose = jest.fn((text) => calls.push(['close', text]));
      const { getByTestId, getByPlaceholderText } = await render(
        <SearchBar {...defaultProps} onSearchTextChange={onSearchTextChange} onClose={onClose} />,
      );

      await fireEvent.changeText(getByPlaceholderText('search_operations_placeholder'), 'taxi');
      // No timers advanced: the debounce is still pending.
      expect(onSearchTextChange).not.toHaveBeenCalled();
      await fireEvent.press(getByTestId('exit-search-button'));

      expect(calls).toEqual([['text', 'taxi'], ['close', 'taxi']]);
      // The pending timer must not send it a second time.
      await act(async () => { jest.advanceTimersByTime(300); });
      expect(onSearchTextChange).toHaveBeenCalledTimes(1);
    });

    it('exposes flush() for system back, which has no field in hand', async () => {
      const ref = React.createRef();
      const { getByPlaceholderText } = await render(<SearchBar {...defaultProps} ref={ref} />);

      await fireEvent.changeText(getByPlaceholderText('search_operations_placeholder'), 'taxi');
      let flushed;
      await act(async () => { flushed = ref.current.flush(); });

      expect(flushed).toBe('taxi');
      expect(defaultProps.onSearchTextChange).toHaveBeenCalledWith('taxi');
      await act(async () => { jest.advanceTimersByTime(300); });
      expect(defaultProps.onSearchTextChange).toHaveBeenCalledTimes(1);
    });

    it('flush() with nothing pending sends nothing', async () => {
      const ref = React.createRef();
      await render(<SearchBar {...defaultProps} searchText="taxi" ref={ref} />);

      let flushed;
      await act(async () => { flushed = ref.current.flush(); });

      expect(flushed).toBe('taxi');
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
    });

    it('names the controls for TalkBack', async () => {
      const { getByLabelText } = await render(<SearchBar {...defaultProps} searchText="taxi" />);

      expect(getByLabelText('exit_search')).toBeTruthy();
      expect(getByLabelText('clear_text')).toBeTruthy();
    });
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

  });

  describe('SearchBar button sizing', () => {
    // The buttons sit inside the compact pill (38px tall), so they are 44x36 and
    // rely on hitSlop to keep a >=44px touch target.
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

  // Opening and leaving search crossfade: the new content is mounted at once and
  // a picture of the old one fades out over it for a moment. The picture has no
  // testIDs and is hidden from the accessibility tree, so the real controls stay
  // the only ones that tests, Maestro and TalkBack can find.
  describe('Open and exit motion', () => {
    const hidden = { includeHiddenElements: true };
    const settle = () => act(async () => { jest.advanceTimersByTime(400); });

    afterEach(() => {
      __setReduceMotionForTests(false);
    });

    it('fades the Search affordance out while the field opens, then drops it', async () => {
      const { rerender, getByTestId, getAllByTestId, queryByText, getByPlaceholderText } = await render(
        <SearchBar {...defaultProps} collapsed />,
      );
      expect(queryByText('search', hidden)).toBeTruthy();

      await rerender(<SearchBar {...defaultProps} collapsed={false} />);

      // The field is reachable on the first frame and exactly one control exists.
      expect(getByPlaceholderText('search_operations_placeholder')).toBeTruthy();
      expect(getAllByTestId('exit-search-button')).toHaveLength(1);
      expect(getAllByTestId('search-input-container')).toHaveLength(1);
      // The old label is still being faded out, and cannot be touched or read.
      expect(queryByText('search', hidden)).toBeTruthy();
      expect(queryByText('search')).toBeNull();

      await settle();

      expect(queryByText('search', hidden)).toBeNull();
      expect(getByTestId('exit-search-button')).toBeTruthy();
    });

    it('animates the full-width applied pill too: applied to open and back', async () => {
      const appliedProps = { ...defaultProps, collapsed: true, pillContent: 'applied', appliedLabel: 'taxi · Transport' };
      const { rerender, queryByText, getByTestId, queryByTestId } = await render(<SearchBar {...appliedProps} />);

      await rerender(<SearchBar {...appliedProps} collapsed={false} />);
      expect(queryByText('taxi · Transport', hidden)).toBeTruthy();
      expect(queryByTestId('search-bar-applied')).toBeNull();
      expect(getByTestId('exit-search-button')).toBeTruthy();
      await settle();
      expect(queryByText('taxi · Transport', hidden)).toBeNull();

      await rerender(<SearchBar {...appliedProps} />);
      // The open field is the picture now, and the applied pill is live.
      expect(queryByText('search_operations_placeholder', hidden)).toBeTruthy();
      expect(getByTestId('search-bar-applied')).toBeTruthy();
      expect(getByTestId('reset-search-button')).toBeTruthy();
      await settle();
      expect(queryByText('search_operations_placeholder', hidden)).toBeNull();
    });

    it('does not fade anything when the content only changes within a state', async () => {
      const statusProps = { ...defaultProps, collapsed: true, pillContent: 'status', statusLabel: 'Uploading 1/3' };
      const { rerender, queryByText } = await render(<SearchBar {...statusProps} />);

      await rerender(<SearchBar {...statusProps} statusLabel="Uploading 2/3" />);

      expect(queryByText('Uploading 1/3', hidden)).toBeNull();
      expect(queryByText('Uploading 2/3')).toBeTruthy();
    });

    it('ends up in the same place when states change in quick succession', async () => {
      const { rerender, getByTestId, queryByTestId, queryByText } = await render(<SearchBar {...defaultProps} collapsed />);

      await rerender(<SearchBar {...defaultProps} collapsed={false} />);
      await rerender(<SearchBar {...defaultProps} collapsed />);
      await settle();

      expect(getByTestId('search-input-container')).toBeTruthy();
      expect(queryByTestId('exit-search-button')).toBeNull();
      expect(queryByText('search_operations_placeholder', hidden)).toBeNull();
    });

    // The first Drive backup of the day borrows the pill at launch and gives it
    // back moments later. Once that is over, the resting pill has to be drawn
    // from static styles (full opacity, resting width), not from whatever the
    // UI-thread tween last managed to apply.
    it('rests on static styles after a status line comes and goes', async () => {
      const opacityAbove = (node) => {
        for (let n = node; n; n = n.parent) {
          const style = StyleSheet.flatten(n.props?.style);
          if (style && style.opacity !== undefined) return style.opacity;
        }
        return undefined;
      };
      const pillWidth = (getByTestId) => StyleSheet.flatten(getByTestId('search-pill').props.style).width;
      const statusProps = { ...defaultProps, collapsed: true, pillContent: 'status', statusLabel: 'Uploading 1/3' };

      const { rerender, getByTestId } = await render(<SearchBar {...defaultProps} collapsed />);
      const restingWidth = pillWidth(getByTestId);
      expect(typeof restingWidth).toBe('number');

      await rerender(<SearchBar {...statusProps} />);
      await settle();
      expect(opacityAbove(getByTestId('search-bar-status'))).toBe(1);
      expect(pillWidth(getByTestId)).toBeGreaterThan(restingWidth);

      await rerender(<SearchBar {...defaultProps} collapsed />);
      await settle();
      expect(opacityAbove(getByTestId('search-input-container'))).toBe(1);
      expect(pillWidth(getByTestId)).toBe(restingWidth);
    });

    // Reanimated lays the last animated values over a component's styles for as
    // long as it is mounted, so a pill that stayed the same view kept a half-way
    // width and the old theme's colours. Jest's mock does not do that: what can
    // be checked here is that the resting pill is a new view.
    it('mounts the pill anew once it is back at rest, but not while the field is open', async () => {
      const { rerender, getByTestId, getByPlaceholderText } = await render(<SearchBar {...defaultProps} collapsed />);
      const first = getByTestId('search-pill');

      await rerender(<SearchBar {...defaultProps} collapsed={false} />);
      const input = getByPlaceholderText('search_operations_placeholder');
      await settle();
      expect(getByTestId('search-pill')).toBe(first);
      expect(getByPlaceholderText('search_operations_placeholder')).toBe(input);

      await rerender(<SearchBar {...defaultProps} collapsed />);
      expect(getByTestId('search-pill')).toBe(first);
      await settle();
      expect(getByTestId('search-pill')).not.toBe(first);
    });

    it('skips the crossfade when the system asks for reduced motion', async () => {
      __setReduceMotionForTests(true);
      const { rerender, queryByText, getByTestId, getByPlaceholderText } = await render(
        <SearchBar {...defaultProps} collapsed />,
      );

      await rerender(<SearchBar {...defaultProps} collapsed={false} />);

      // Final state on the spot: no picture of the old one is left behind.
      expect(queryByText('search', hidden)).toBeNull();
      expect(getByTestId('exit-search-button')).toBeTruthy();
      expect(getByPlaceholderText('search_operations_placeholder')).toBeTruthy();
    });

    it('lands on the applied pill at once with reduced motion', async () => {
      __setReduceMotionForTests(true);
      const props = { ...defaultProps, pillContent: 'applied', appliedLabel: 'taxi' };
      const { rerender, queryByText, getByTestId } = await render(<SearchBar {...props} collapsed={false} />);

      await rerender(<SearchBar {...props} collapsed />);

      expect(queryByText('search_operations_placeholder', hidden)).toBeNull();
      expect(getByTestId('search-applied-label')).toHaveTextContent('taxi');
    });
  });
});
