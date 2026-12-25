import { renderHook, act } from '@testing-library/react-native';
import { Gesture } from 'react-native-gesture-handler';
import { cancelAnimation, useAnimatedReaction, withSpring } from 'react-native-reanimated';
import { useSwipeDismiss } from '../../app/hooks/useSwipeDismiss';

// react-native-reanimated and react-native-gesture-handler are mocked globally
// in jest.setup.js:
//  - useSharedValue(v) -> { value: v }
//  - useAnimatedStyle(fn) -> {}
//  - withTiming(value, cfg, cb) -> value (callback is not invoked under the mock)
//  - Gesture.Pan() -> chainable mock whose builder methods return `this`

describe('useSwipeDismiss', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Shape', () => {
    it('exposes the documented API', async () => {
      const { result } = await renderHook(() =>
        useSwipeDismiss({ onDismiss: jest.fn() }),
      );

      expect(result.current.gesture).toBeDefined();
      expect(result.current.animatedStyle).toBeDefined();
      expect(typeof result.current.open).toBe('function');
      expect(typeof result.current.dismiss).toBe('function');
    });
  });

  describe('Gesture construction', () => {
    it('builds a Pan gesture', async () => {
      await renderHook(() => useSwipeDismiss({ onDismiss: jest.fn() }));
      expect(Gesture.Pan).toHaveBeenCalled();
    });

    it('configures rightward-only activation and vertical fail offsets', async () => {
      const panBuilder = Gesture.Pan();
      Gesture.Pan.mockClear();
      Gesture.Pan.mockReturnValueOnce(panBuilder);

      await renderHook(() => useSwipeDismiss({ onDismiss: jest.fn() }));

      expect(panBuilder.activeOffsetX).toHaveBeenCalledWith(16);
      expect(panBuilder.failOffsetY).toHaveBeenCalledWith([-18, 18]);
    });

    it('does not throw when disabled (gating is via a shared value, not .enabled())', async () => {
      const { result } = await renderHook(() =>
        useSwipeDismiss({ onDismiss: jest.fn(), enabled: false }),
      );
      expect(result.current.gesture).toBeDefined();
    });

    it('accepts an edgeWidth for edge-only dismissal', async () => {
      const { result } = await renderHook(() =>
        useSwipeDismiss({ onDismiss: jest.fn(), edgeWidth: 48 }),
      );
      expect(result.current.gesture).toBeDefined();
    });

    it('accepts canStepBack / onStepBack for one-level-up navigation', async () => {
      const onStepBack = jest.fn();
      const { result } = await renderHook(() =>
        useSwipeDismiss({ onDismiss: jest.fn(), canStepBack: true, onStepBack }),
      );
      expect(result.current.gesture).toBeDefined();
    });
  });

  describe('A panel lying in another one', () => {
    it('makes the outer gesture wait for its own', async () => {
      const outer = { name: 'outer' };
      const panBuilder = Gesture.Pan();
      Gesture.Pan.mockReturnValueOnce(panBuilder);

      await renderHook(() => useSwipeDismiss({ onDismiss: jest.fn(), overGesture: outer }));

      expect(panBuilder.blocksExternalGesture).toHaveBeenCalledWith(outer);
    });

    it('is off the edge from the first frame when it opens itself as it mounts', async () => {
      const { result } = await renderHook(() => useSwipeDismiss({ width: 400, startsAway: true }));

      expect(result.current.translateX.value).toBe(400);
      await act(() => result.current.open());
      expect(result.current.translateX.value).toBe(0);
    });
  });

  describe('Caught while it is still moving', () => {
    const grabAt = async (position) => {
      const panBuilder = Gesture.Pan();
      Gesture.Pan.mockReturnValueOnce(panBuilder);
      const { result } = await renderHook(() => useSwipeDismiss({ onDismiss: jest.fn(), width: 400 }));
      result.current.translateX.value = position;
      const [onStart, onUpdate, onEnd] = ['onStart', 'onUpdate', 'onEnd']
        .map((name) => panBuilder[name].mock.calls.at(-1)[0]);
      // The finger has already travelled the activation slop.
      await act(() => onStart({ x: 116, translationX: 16 }));
      return { result, onUpdate, onEnd };
    };

    it('stops where the finger took it and moves on from there', async () => {
      const { result, onUpdate } = await grabAt(150);
      expect(cancelAnimation).toHaveBeenCalledWith(result.current.translateX);

      await act(() => onUpdate({ translationX: 16 }));
      expect(result.current.translateX.value).toBe(150);

      await act(() => onUpdate({ translationX: 56 }));
      expect(result.current.translateX.value).toBe(190);
    });

    it('decides by where the panel is, not by how far the finger went', async () => {
      const { result, onEnd } = await grabAt(150);
      await act(() => onEnd({ translationX: 36, velocityX: 0 }));

      expect(result.current.translateX.value).toBe(400);
    });
  });

  describe('Controls', () => {
    it('open() runs without throwing', async () => {
      const { result } = await renderHook(() =>
        useSwipeDismiss({ onDismiss: jest.fn() }),
      );
      await act(() => result.current.open());
    });

    it('waits off the edge until the panel is mounted, then slides in', async () => {
      const { result } = await renderHook(() => useSwipeDismiss({ width: 400 }));
      let atTap;
      await act(() => {
        result.current.open();
        atTap = result.current.translateX.value;
      });
      expect(atTap).toBe(400);
      expect(result.current.translateX.value).toBe(0);
    });

    it('stays away when it is told to leave before it got to move', async () => {
      const { result } = await renderHook(() => useSwipeDismiss({ width: 400 }));
      // The spring is on its way, so the panel still counts as leaving.
      withSpring.mockImplementationOnce((value) => value);
      await act(() => {
        result.current.open();
        result.current.dismiss();
      });
      expect(result.current.translateX.value).toBe(400);
    });

    it('dismiss() runs without throwing and accepts an onDismiss', async () => {
      const onDismiss = jest.fn();
      const { result } = await renderHook(() => useSwipeDismiss({ onDismiss }));
      await act(() => result.current.dismiss());
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('is done as soon as the panel is off the edge, and once', async () => {
      const onDismiss = jest.fn();
      const { result } = await renderHook(() => useSwipeDismiss({ onDismiss, width: 400 }));
      const [isGone, react] = useAnimatedReaction.mock.calls.at(-1);
      let end;
      withSpring.mockImplementationOnce((_value, _config, onEnd) => { end = onEnd; return 200; });
      await act(() => result.current.dismiss());
      expect(isGone()).toBe(false);

      // The spring is still creeping towards its target.
      result.current.translateX.value = 399.2;
      expect(isGone()).toBe(true);
      await act(() => react(true, false));
      expect(onDismiss).toHaveBeenCalledTimes(1);

      await act(() => end(true));
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it.each(['open', 'reset'])('ignores the late end of a dismissal once %s() has brought the panel back', async (bringBack) => {
      const onDismiss = jest.fn();
      const { result } = await renderHook(() => useSwipeDismiss({ onDismiss }));
      let end;
      withSpring.mockImplementationOnce((value, _config, onEnd) => { end = onEnd; return value; });
      await act(() => result.current.dismiss());

      await act(() => result.current[bringBack]());
      await act(() => end(true));
      expect(onDismiss).not.toHaveBeenCalled();

      // The next dismissal is its own.
      await act(() => result.current.dismiss());
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });
  });

  describe('Release behaviour', () => {
    const WIDTH = 400;
    // useSwipeDismiss defaults `width` to the window width; pass it explicitly so
    // the distance threshold (32% of width) is predictable here.
    const PAST_THRESHOLD = WIDTH * 0.5;
    const SHORT_OF_THRESHOLD = WIDTH * 0.1;

    // Drives a full gesture against the mocked Pan builder and returns every
    // withSpring call it produced.
    const release = async ({ translationX, velocityX, ...options }) => {
      const panBuilder = Gesture.Pan();
      Gesture.Pan.mockClear();
      Gesture.Pan.mockReturnValueOnce(panBuilder);

      await renderHook(() =>
        useSwipeDismiss({ onDismiss: jest.fn(), width: WIDTH, ...options }),
      );

      const onStart = panBuilder.onStart.mock.calls.at(-1)[0];
      const onEnd = panBuilder.onEnd.mock.calls.at(-1)[0];
      withSpring.mockClear();

      const event = { x: 0, translationX, velocityX };
      await act(() => {
        onStart({ ...event, translationX: 0 });
        onEnd(event);
      });

      return withSpring.mock.calls;
    };

    it('hands the release velocity to the spring instead of a fixed curve', async () => {
      const calls = await release({ translationX: PAST_THRESHOLD, velocityX: 1500 });

      expect(calls).toHaveLength(1);
      expect(calls[0][1]).toMatchObject({ velocity: 1500 });
    });

    it('slides the panel off when the drag passes the distance threshold', async () => {
      const calls = await release({ translationX: PAST_THRESHOLD, velocityX: 0 });

      expect(calls[0][0]).toBe(WIDTH);
    });

    it('springs back to rest when the drag falls short', async () => {
      const calls = await release({ translationX: SHORT_OF_THRESHOLD, velocityX: 0 });

      expect(calls[0][0]).toBe(0);
    });

    it('dismisses on a flick even when the drag distance is short', async () => {
      const calls = await release({ translationX: SHORT_OF_THRESHOLD, velocityX: 2000 });

      expect(calls[0][0]).toBe(WIDTH);
    });

    it('carries the velocity into a spring-back too, so a recalled panel keeps moving', async () => {
      const calls = await release({ translationX: SHORT_OF_THRESHOLD, velocityX: -400 });

      expect(calls[0][0]).toBe(0);
      expect(calls[0][1]).toMatchObject({ velocity: -400 });
    });

    describe('held (the host asks before letting the panel go)', () => {
      it('springs back and reports a completed swipe instead of dismissing', async () => {
        const onHeld = jest.fn();
        const calls = await release({ translationX: PAST_THRESHOLD, velocityX: 0, held: true, onHeld });

        expect(calls).toHaveLength(1);
        expect(calls[0][0]).toBe(0);
        expect(onHeld).toHaveBeenCalledTimes(1);
      });

      it('reports nothing for a drag that falls short', async () => {
        const onHeld = jest.fn();
        await release({ translationX: SHORT_OF_THRESHOLD, velocityX: 0, held: true, onHeld });

        expect(onHeld).not.toHaveBeenCalled();
      });

      it('does not report a swipe that dismisses', async () => {
        const onHeld = jest.fn();
        const calls = await release({ translationX: PAST_THRESHOLD, velocityX: 0, onHeld });

        expect(calls[0][0]).toBe(WIDTH);
        expect(onHeld).not.toHaveBeenCalled();
      });
    });

    describe('Regression: direction of travel outranks distance travelled', () => {
      it('recalls a panel released while heading back, despite being past the threshold', async () => {
        const calls = await release({ translationX: PAST_THRESHOLD, velocityX: -2000 });

        // Position alone said "dismiss"; the finger was moving the other way.
        expect(calls[0][0]).toBe(0);
      });

      it('does not step back either when the panel is being pulled home', async () => {
        const onStepBack = jest.fn();
        await release({
          translationX: PAST_THRESHOLD,
          velocityX: -2000,
          canStepBack: true,
          onStepBack,
        });

        expect(onStepBack).not.toHaveBeenCalled();
      });

      it('still steps back on a genuine completed swipe', async () => {
        const onStepBack = jest.fn();
        await release({
          translationX: PAST_THRESHOLD,
          velocityX: 0,
          canStepBack: true,
          onStepBack,
        });

        expect(onStepBack).toHaveBeenCalled();
      });
    });
  });
});
