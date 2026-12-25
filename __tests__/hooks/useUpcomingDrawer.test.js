import { act, renderHook } from '@testing-library/react-native';
import { Gesture } from 'react-native-gesture-handler';
import * as haptics from '../../app/services/haptics';
import {
  PULL_ACTIVATION, PULL_FOLLOW, PULL_TRAVEL_MAX, REFRESH_EXTRA, useUpcomingDrawer, useUpcomingPull,
} from '../../app/hooks/useUpcomingDrawer';

jest.mock('../../app/services/haptics', () => ({ selection: jest.fn() }));

const layout = (height) => ({ nativeEvent: { layout: { height } } });

describe('useUpcomingDrawer', () => {
  const start = (expanded = false) => renderHook((props) => useUpcomingDrawer(props.expanded), {
    initialProps: { expanded },
  });

  it('starts closed and opens to the height of what it holds', async () => {
    const { result, rerender } = await start();
    await act(async () => result.current.onContentLayout(layout(116.4)));
    expect(result.current.height.value).toBe(0);

    await rerender({ expanded: true });
    expect(result.current.height.value).toBe(117);

    await rerender({ expanded: false });
    expect(result.current.height.value).toBe(0);
  });

  it('follows its content while open: a row added, deleted, or measured late', async () => {
    const { result, rerender } = await start();
    await rerender({ expanded: true });
    await act(async () => result.current.onContentLayout(layout(116)));
    expect(result.current.height.value).toBe(116);

    await act(async () => result.current.onContentLayout(layout(67)));
    expect(result.current.height.value).toBe(67);
  });

  it('stays closed when its content changes before the host hears it was tucked away', async () => {
    const { rerender, result: open } = await start(true);
    await act(async () => open.current.onContentLayout(layout(116)));
    // What useUpcomingTuck leaves behind.
    open.current.heading.value = 0;
    open.current.height.value = 0;

    await act(async () => open.current.onContentLayout(layout(67)));
    await rerender({ expanded: false });

    expect(open.current.height.value).toBe(0);
  });

  it('leaves a drawer the pull is already opening alone', async () => {
    const { result, rerender } = await start();
    await act(async () => result.current.onContentLayout(layout(116)));
    // What the end of a pull leaves behind before the host hears of it.
    result.current.heading.value = 1;
    result.current.height.value = 90;

    await rerender({ expanded: true });

    expect(result.current.height.value).toBe(90);
  });
});

describe('useUpcomingPull', () => {
  const FULL = 100;
  const TRAVEL = FULL / PULL_FOLLOW;
  let pan;
  let drawer;
  let onReveal;
  let onRefresh;

  const start = async (props = {}) => {
    pan = Gesture.Pan();
    Gesture.Pan.mockReturnValue(pan);
    return renderHook((overrides) => useUpcomingPull(drawer, {
      enabled: true, onReveal, onRefresh, ...props, ...overrides,
    }), { initialProps: {} });
  };
  const handler = (name) => pan[name].mock.calls.at(-1)[0];
  // A pull whose finger ends `distance` past the point where the gesture took over.
  const pull = (distance, { release = true, success = true } = {}) => {
    handler('onStart')({ translationY: PULL_ACTIVATION });
    for (const part of [0.25, 0.5, 0.75, 1]) {
      handler('onUpdate')({ translationY: PULL_ACTIVATION + distance * part });
    }
    if (release) handler('onEnd')({}, success);
  };

  beforeEach(() => {
    haptics.selection.mockClear();
    drawer = { height: { value: 0 }, contentHeight: { value: FULL }, heading: { value: 0 } };
    onReveal = jest.fn();
    onRefresh = jest.fn();
  });

  it('takes the touch before the ScrollView does, and never a drag up or sideways', async () => {
    await start();

    // Android's touch slop is 8dp; at that distance the ScrollView cancels us.
    expect(PULL_ACTIVATION).toBeLessThan(8);
    expect(pan.activeOffsetY).toHaveBeenCalledWith(PULL_ACTIVATION);
    expect(pan.failOffsetY).toHaveBeenCalledWith(-PULL_ACTIVATION);
    expect(pan.failOffsetX).toHaveBeenCalledWith([-10, 10]);
  });

  it('is off wherever the host says so', async () => {
    const { rerender } = await start();
    expect(pan.enabled).toHaveBeenLastCalledWith(true);

    await rerender({ enabled: false });
    expect(pan.enabled).toHaveBeenLastCalledWith(false);
  });

  it('opens the drawer under the finger, never past its content', async () => {
    await start();

    pull(TRAVEL / 2, { release: false });
    expect(drawer.height.value).toBeCloseTo(FULL / 2);

    pull(TRAVEL * 1.5, { release: false });
    expect(drawer.height.value).toBe(FULL);

    // Back above where it began: closed, not negative.
    handler('onUpdate')({ translationY: -20 });
    expect(drawer.height.value).toBe(0);
  });

  it('opens a long drawer whole within a comfortable pull', async () => {
    drawer.contentHeight.value = 590;
    await start();

    pull(PULL_TRAVEL_MAX, { release: false });

    expect(drawer.height.value).toBe(590);
  });

  it('stays open past the threshold, without a refresh', async () => {
    await start();
    pull(TRAVEL * 0.6);

    expect(drawer.height.value).toBe(FULL);
    expect(drawer.heading.value).toBe(1);
    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onRefresh).not.toHaveBeenCalled();
    expect(haptics.selection).not.toHaveBeenCalled();
  });

  it('snaps back after a small pull', async () => {
    await start();
    pull(TRAVEL * 0.2);

    expect(drawer.height.value).toBe(0);
    expect(drawer.heading.value).toBe(0);
    expect(onReveal).not.toHaveBeenCalled();
  });

  it('refreshes as well when pulled well past the open drawer, with one tick on the way', async () => {
    await start();
    pull(TRAVEL + REFRESH_EXTRA + 40);

    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onRefresh).toHaveBeenCalledTimes(1);
    expect(haptics.selection).toHaveBeenCalledTimes(1);
  });

  it('does not refresh when the finger comes back before letting go', async () => {
    await start();
    pull(TRAVEL + REFRESH_EXTRA + 40, { release: false });
    handler('onUpdate')({ translationY: PULL_ACTIVATION + TRAVEL });
    handler('onEnd')({}, true);

    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onRefresh).not.toHaveBeenCalled();
  });

  it('promises no refresh where there is none', async () => {
    onRefresh = null;
    await start();
    pull(TRAVEL + REFRESH_EXTRA + 40);

    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(haptics.selection).not.toHaveBeenCalled();
  });

  it('closes again when the pull is taken away midway', async () => {
    await start();
    pull(TRAVEL, { success: false });

    expect(drawer.height.value).toBe(0);
    expect(onReveal).not.toHaveBeenCalled();
  });

  it('does nothing before the drawer is measured', async () => {
    drawer.contentHeight.value = 0;
    await start();
    pull(300);

    expect(drawer.height.value).toBe(0);
    expect(onReveal).not.toHaveBeenCalled();
    expect(onRefresh).not.toHaveBeenCalled();
  });
});
