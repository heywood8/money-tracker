import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Gesture } from 'react-native-gesture-handler';
import {
  cancelAnimation, runOnJS, useAnimatedReaction, useDerivedValue, useReducedMotion, useSharedValue,
  withDecay, withDelay, withRepeat, withSequence, withSpring, withTiming,
} from 'react-native-reanimated';
import * as haptics from '../services/haptics';
import { trackAt } from '../components/onboarding/monthCurve';

// She rights herself like a tumbler toy: past upright once, and back.
const UPRIGHT_SPRING = { duration: 620, dampingRatio: 0.5 };
// A flick carries her on for a while, as it would a coin.
const ROLL_DECELERATION = 0.9965;
// The invitation: she rocks on the spot until she is touched.
const ROCK = 11;
const ROCK_MS = 240;
const ROCK_AFTER_MS = 900;
const ROCK_EVERY_MS = 2600;

/**
 * Penny rolled along a page by a finger. The way is divided into steps (a day, a slice of
 * the budget): the page is told about the steps, and everything between them stays on the
 * UI thread.
 *
 * The finger does not have to be on her. It can drag anywhere on the panel the gesture is
 * given to, which moves her by as much as it moves itself.
 *
 * @param {Object} options
 * @param {number} options.stepWidth In dp.
 * @param {number} options.start The step she stands on when the page comes, which is
 *   where the page's spot for her has to be.
 * @param {number} options.first The range she can be rolled in, in steps.
 * @param {number} options.last
 * @param {number} options.radius Of the coin, in dp.
 * @param {number[]|null} [options.track] The height of the coin's middle over the way, one
 *   value per dp from step 0; none for a flat one.
 * @param {boolean} options.isCurrent Whether her page is the one on screen.
 * @param {Object} options.pager The gesture that turns the pages, which has to wait.
 * @returns {{ride, rolled, startStep: number, step: number, isTouched: boolean, gesture, moveTo}}
 *   `rolled` is how far she is from the start, in steps and parts of them; `ride` the same in
 *   dp and degrees, for whoever draws her.
 */
const usePennyRoll = ({ stepWidth, start, first, last, radius, track = null, isCurrent, pager }) => {
  const reduced = useReducedMotion();
  const [step, setStep] = useState(start);
  const [isTouched, setIsTouched] = useState(false);

  const startX = start * stepWidth;
  const degreesPerDp = 180 / (Math.PI * radius);
  const degreesPerStep = stepWidth * degreesPerDp;

  // How far she has been rolled from where she started. In steps, so that a change of
  // layout (a fold, a split screen) leaves her on the same place of the way.
  const rolled = useSharedValue(0);
  const rock = useSharedValue(0);
  const upright = useSharedValue(0);
  const grabbedAt = useSharedValue(0);

  const x = useDerivedValue(() => rolled.value * stepWidth + rock.value);
  const y = useDerivedValue(() => (track ? trackAt(track, startX + x.value) - trackAt(track, startX) : 0));
  const turn = useDerivedValue(() => x.value * degreesPerDp + upright.value);
  const ride = useMemo(() => ({ x, y, turn }), [x, y, turn]);

  /** Puts her down on her feet, that many steps from the start, even if she is rolling. */
  const standAt = useCallback((place) => {
    const total = place * degreesPerStep;
    rolled.value = place;
    upright.value = Math.round(total / 360) * 360 - total;
  }, [degreesPerStep, rolled, upright]);
  // With steps of another length the same place is another part of a turn away. Only then:
  // reading where she is makes this thread wait for the other.
  const stoodForRef = useRef(degreesPerStep);
  useEffect(() => {
    if (stoodForRef.current === degreesPerStep) return;
    stoodForRef.current = degreesPerStep;
    standAt(rolled.value);
  }, [degreesPerStep, standAt, rolled]);

  const report = useCallback((next) => {
    haptics.selection();
    setStep(next);
  }, []);
  useAnimatedReaction(
    () => Math.round(start + rolled.value),
    (next, previous) => {
      if (previous !== null && next !== previous) runOnJS(report)(next);
    },
  );

  const isWaiting = isCurrent && !isTouched && !reduced;
  useEffect(() => {
    if (!isWaiting) return undefined;
    const swing = (to) => withTiming(to, { duration: ROCK_MS });
    rock.value = withDelay(ROCK_AFTER_MS, withRepeat(withSequence(
      swing(ROCK), swing(-ROCK / 2), swing(ROCK / 2), swing(0),
      withDelay(ROCK_EVERY_MS, withTiming(0, { duration: 0 })),
    ), -1, false));
    return () => {
      rock.value = withTiming(0, { duration: ROCK_MS });
    };
  }, [isWaiting, rock]);

  const gesture = useMemo(() => {
    const settle = () => {
      'worklet';
      const total = rolled.value * degreesPerStep + upright.value;
      const nearest = Math.round(total / 360) * 360;
      upright.value = withSpring(upright.value + nearest - total, UPRIGHT_SPRING);
    };
    const pan = Gesture.Pan()
      .activeOffsetX([-6, 6])
      .failOffsetY([-24, 24])
      .onStart(() => {
        cancelAnimation(rolled);
        cancelAnimation(upright);
        grabbedAt.value = rolled.value;
        runOnJS(setIsTouched)(true);
      })
      .onUpdate(({ translationX }) => {
        rolled.value = Math.min(last - start, Math.max(first - start, grabbedAt.value + translationX / stepWidth));
      })
      .onEnd(({ velocityX }) => {
        if (reduced) {
          settle();
          return;
        }
        rolled.value = withDecay(
          { velocity: velocityX / stepWidth, deceleration: ROLL_DECELERATION, clamp: [first - start, last - start] },
          (isFinished) => {
            if (isFinished) settle();
          },
        );
      });
    return pager ? pan.blocksExternalGesture(pager) : pan;
  }, [rolled, upright, grabbedAt, stepWidth, degreesPerStep, start, first, last, reduced, pager]);

  // For whoever does not drag: a screen reader steps along the same way.
  const moveTo = useCallback((target) => {
    const next = Math.min(last, Math.max(first, target));
    standAt(next - start);
    setIsTouched(true);
    setStep(next);
  }, [first, last, start, standAt]);

  return { ride, rolled, startStep: start, step, isTouched, gesture, moveTo };
};

export default usePennyRoll;
