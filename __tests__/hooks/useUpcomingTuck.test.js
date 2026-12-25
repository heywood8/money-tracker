import { renderHook } from '@testing-library/react-native';
import { scrollTo, useScrollOffset } from 'react-native-reanimated';
import { useUpcomingTuck } from '../../app/hooks/useUpcomingTuck';

const DRAWER = 100;
const BOUNDS = { shownUpTo: 20, hiddenFrom: 164 };

describe('useUpcomingTuck', () => {
  let drawer;
  let onTuck;
  let offsetOnUI;
  let scrollView;

  const start = (props = {}) => renderHook((overrides) => useUpcomingTuck(drawer, {
    expanded: true, refreshable: true, getScrollView, getBounds, onTuck, ...props, ...overrides,
  }), { initialProps: {} });
  const getScrollView = () => scrollView;
  const getBounds = () => BOUNDS;
  // The list goes through `offsets` and stops at the last one.
  const scroll = (result, offsets, { drag = true, rest = true } = {}) => {
    if (drag) result.current.onDragStart();
    offsets.forEach((offset) => {
      offsetOnUI.value = offset;
      result.current.onScroll(offset);
    });
    if (rest) result.current.onRest(offsets.at(-1));
  };

  beforeEach(() => {
    scrollTo.mockClear();
    drawer = { height: { value: DRAWER }, heading: { value: 1 } };
    onTuck = jest.fn();
    offsetOnUI = { value: 0 };
    scrollView = { native: true };
    useScrollOffset.mockImplementation(() => offsetOnUI);
  });

  it('closes out of sight and moves the scroll up by as much', async () => {
    const { result } = await start();

    scroll(result, [80, 400]);

    expect(scrollTo).toHaveBeenCalledTimes(1);
    expect(scrollTo.mock.calls[0].slice(1)).toEqual([0, 400 - DRAWER, false]);
    // The scroll goes to the view the list has now.
    expect(scrollTo.mock.calls[0][0]).toHaveBeenLastCalledWith(scrollView);
    expect(drawer.height.value).toBe(0);
    expect(drawer.heading.value).toBe(0);
    expect(onTuck).toHaveBeenCalledTimes(1);
  });

  it('waits for the list to rest', async () => {
    const { result } = await start();

    scroll(result, [80, 400], { rest: false });

    expect(drawer.height.value).toBe(DRAWER);
    expect(onTuck).not.toHaveBeenCalled();
  });

  it('leaves the list alone when it has moved on since the rest was reported', async () => {
    const { result } = await start();
    scroll(result, [400], { rest: false });

    offsetOnUI.value = 430;
    result.current.onRest(400);

    expect(scrollTo).not.toHaveBeenCalled();
    expect(drawer.height.value).toBe(DRAWER);
    expect(onTuck).not.toHaveBeenCalled();

    result.current.onRest(430);
    expect(onTuck).toHaveBeenCalledTimes(1);
  });

  it('folds in view after a trip down and back without a stop', async () => {
    const { result } = await start();

    scroll(result, [80, 400, 80, BOUNDS.shownUpTo]);

    // The drawer animates to the host's new state, so nothing jumps here.
    expect(scrollTo).not.toHaveBeenCalled();
    expect(drawer.height.value).toBe(DRAWER);
    expect(onTuck).toHaveBeenCalledTimes(1);
  });

  it('stays open while its own rows are being read', async () => {
    const { result } = await start();

    scroll(result, [80, 163]);
    scroll(result, [80, 0]);
    // Back from further down, but stopped among the rows.
    scroll(result, [400, 80]);

    expect(onTuck).not.toHaveBeenCalled();
  });

  it('stays open when the list scrolled by itself', async () => {
    const { result } = await start();

    scroll(result, [400], { drag: false });
    scroll(result, [0], { drag: false });

    expect(onTuck).not.toHaveBeenCalled();
  });

  it('does not count a scroll of its own after a drag that has ended', async () => {
    const { result } = await start();
    scroll(result, [30]);

    scroll(result, [400, 0], { drag: false });

    expect(onTuck).not.toHaveBeenCalled();
  });

  // Two fractions measured apart: 48.38095 for the strip, 48.38096 for the search.
  it('folds at the very top even when the strip measures a hair above it', async () => {
    const { result } = await start({ getBounds: () => ({ shownUpTo: -0.00001, hiddenFrom: 164 }) });

    scroll(result, [400, 0]);

    expect(onTuck).toHaveBeenCalledTimes(1);
  });

  it('forgets an earlier trip when asked, and with every opening', async () => {
    const { result, rerender } = await start();
    scroll(result, [400, 80]);
    result.current.forget();
    scroll(result, [0], { drag: false });
    expect(onTuck).not.toHaveBeenCalled();

    scroll(result, [400, 80]);
    await rerender({ expanded: false });
    await rerender({ expanded: true });
    scroll(result, [0], { drag: false });
    expect(onTuck).not.toHaveBeenCalled();
  });

  it('does nothing while the drawer is closed', async () => {
    const { result } = await start({ expanded: false });

    scroll(result, [400]);
    scroll(result, [0]);

    expect(onTuck).not.toHaveBeenCalled();
    expect(useScrollOffset).toHaveBeenLastCalledWith(null);
  });

  // The refresh control goes with a search, and the ScrollView is mounted anew.
  it('finds the ScrollView again when the refresh control comes or goes', async () => {
    const { result, rerender } = await start();
    scrollView = { native: 'second' };
    await rerender({ refreshable: false });

    scroll(result, [400]);

    expect(scrollTo.mock.calls[0][0]).toHaveBeenLastCalledWith(scrollView);
  });
});
