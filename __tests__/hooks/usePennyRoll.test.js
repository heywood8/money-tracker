import { act, renderHook } from '@testing-library/react-native';
import { Gesture } from 'react-native-gesture-handler';
import {
  cancelAnimation, useAnimatedReaction, useReducedMotion, withDecay, withRepeat, withSpring,
} from 'react-native-reanimated';
import usePennyRoll from '../../app/hooks/usePennyRoll';
import * as haptics from '../../app/services/haptics';

jest.mock('../../app/services/haptics', () => ({ selection: jest.fn() }));

// Ten dp are a step, and a quarter of a turn: 2π·r = 40.
const RADIUS = 40 / (2 * Math.PI);
const OPTIONS = { stepWidth: 10, start: 5, first: 2, last: 12, radius: RADIUS, isCurrent: true, pager: { name: 'pager' } };

describe('usePennyRoll', () => {
  let pan;
  beforeEach(() => {
    jest.clearAllMocks();
    useReducedMotion.mockReturnValue(false);
    withSpring.mockImplementation((value) => value);
    withDecay.mockImplementation((value) => value);
    const build = Gesture.Pan.getMockImplementation();
    Gesture.Pan.mockImplementation(() => { pan = build(); return pan; });
    Gesture.Pan.build = build;
  });
  afterEach(() => Gesture.Pan.mockImplementation(Gesture.Pan.build));

  const roll = (options) => renderHook((props) => usePennyRoll({ ...OPTIONS, ...props }), { initialProps: options });
  /** The handlers of the gesture as it is now. */
  const handler = (name) => pan[name].mock.calls[0][0];
  const drag = (result, ...distances) => act(async () => {
    handler('onStart')();
    distances.forEach((translationX) => handler('onUpdate')({ translationX }));
  });

  it('starts where the page has her, untouched', async () => {
    const { result } = await roll();

    expect(result.current).toMatchObject({ step: 5, startStep: 5, isTouched: false });
    expect(result.current.rolled.value).toBe(0);
  });

  it('comes before the gesture that turns the pages, and leaves a vertical one alone', async () => {
    await roll();

    expect(pan.blocksExternalGesture).toHaveBeenCalledWith(OPTIONS.pager);
    expect(pan.failOffsetY).toHaveBeenCalled();
  });

  it('is moved by as much as the finger moves, wherever that is on the panel', async () => {
    const { result } = await roll();
    await drag(result, 8, 23);

    expect(result.current.rolled.value).toBeCloseTo(2.3, 5);
    expect(result.current.isTouched).toBe(true);

    // A second grab goes on from there, and stops her if she is still rolling.
    await drag(result, -10);
    expect(result.current.rolled.value).toBeCloseTo(1.3, 5);
    expect(cancelAnimation).toHaveBeenCalledWith(result.current.rolled);
  });

  it('stops at both ends of the way', async () => {
    const { result } = await roll();
    await drag(result, 5000);
    expect(result.current.rolled.value).toBe(7);

    await drag(result, -5000);
    expect(result.current.rolled.value).toBe(-3);
  });

  it('tells the page about whole steps only, with a tick for each', async () => {
    const { result } = await roll();
    const [stepNow, onStep] = useAnimatedReaction.mock.calls.at(-1);
    result.current.rolled.value = 1.4;
    expect(stepNow()).toBe(6);
    result.current.rolled.value = 1.6;
    expect(stepNow()).toBe(7);

    // The first reading is not a move.
    await act(async () => onStep(5, null));
    expect(haptics.selection).not.toHaveBeenCalled();
    await act(async () => onStep(6, 5));
    await act(async () => onStep(6, 6));
    expect(result.current.step).toBe(6);
    expect(haptics.selection).toHaveBeenCalledTimes(1);
  });

  it('carries her on after a flick, inside the way, and stands her upright when she stops', async () => {
    const { result } = await roll();
    await drag(result, 13);
    await act(async () => handler('onEnd')({ velocityX: 800 }));

    const [{ velocity, clamp }, onStop] = withDecay.mock.calls[0];
    expect(velocity).toBe(80);
    expect(clamp).toEqual([-3, 7]);

    // 1.3 steps are 117 degrees: the nearest upright is behind her.
    result.current.rolled.value = 1.3;
    await act(async () => onStop(true));
    expect(withSpring.mock.calls[0][0]).toBeCloseTo(-117, 5);

    withSpring.mockClear();
    await drag(result, 10);
    await act(async () => handler('onEnd')({ velocityX: 0 }));
    result.current.rolled.value = 2.3;
    await act(async () => withDecay.mock.calls.at(-1)[1](false));
    // Grabbed again before she stopped: nothing to settle.
    expect(withSpring).not.toHaveBeenCalled();
  });

  it('does not roll on by herself with reduced motion', async () => {
    useReducedMotion.mockReturnValue(true);
    const { result } = await roll();
    await drag(result, 13);
    await act(async () => handler('onEnd')({ velocityX: 800 }));

    expect(withDecay).not.toHaveBeenCalled();
    expect(withRepeat).not.toHaveBeenCalled();
    expect(withSpring).toHaveBeenCalledTimes(1);
  });

  it('rocks to invite a touch, only on the page on screen and only until there was one', async () => {
    const { result, rerender } = await roll({ isCurrent: false });
    expect(withRepeat).not.toHaveBeenCalled();

    await rerender({ isCurrent: true });
    expect(withRepeat).toHaveBeenCalledTimes(1);

    await drag(result, 5);
    await rerender({ isCurrent: false });
    await rerender({ isCurrent: true });
    expect(withRepeat).toHaveBeenCalledTimes(1);
  });

  it('turns as she rolls, and rides up and down with the track', async () => {
    // A slope: one dp up for every dp ahead, from a place 50 dp along it.
    const track = Array.from({ length: 121 }, (_, x) => 200 - x);
    // Not on screen, so that she does not rock on top of it.
    const { result, rerender } = await roll({ track, isCurrent: false });
    expect(result.current.ride.y.value).toBe(0);

    result.current.rolled.value = 2;
    await rerender({ track, isCurrent: false });

    expect(result.current.ride.x.value).toBe(20);
    expect(result.current.ride.y.value).toBe(-20);
    expect(result.current.ride.turn.value).toBeCloseTo(180, 5);
  });

  it('stays on the same place, and on her feet, when the page changes its size', async () => {
    const { result, rerender } = await roll({ isCurrent: false });
    await drag(result, 60);
    // The phone is folded: as many steps as before, each of them less than half as long.
    const folded = { isCurrent: false, stepWidth: 4 };
    await rerender(folded);
    // Drawn with what the first one has put right.
    await rerender(folded);

    const [stepNow] = useAnimatedReaction.mock.calls.at(-1);
    expect(stepNow()).toBe(11);
    expect(result.current.ride.x.value).toBe(24);
    expect(result.current.ride.turn.value).toBeCloseTo(360, 5);

    // The end of the way is still the end of it.
    await drag(result, 5000);
    expect(stepNow()).toBe(12);
  });

  describe('for a screen reader', () => {
    it('steps along the same way, and stays inside it', async () => {
      const { result } = await roll();
      await act(async () => result.current.moveTo(8));

      expect(result.current).toMatchObject({ step: 8, isTouched: true });
      expect(result.current.rolled.value).toBe(3);

      await act(async () => result.current.moveTo(40));
      expect(result.current.step).toBe(12);
      await act(async () => result.current.moveTo(-3));
      expect(result.current.step).toBe(2);
    });
  });
});
