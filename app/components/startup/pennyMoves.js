import { useMemo } from 'react';
import {
  Easing,
  cancelAnimation,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { COLD_START } from '../../styles/designTokens';
import {
  CROUCH_SCALE,
  HOP_LIFT,
  IDLE_BOB,
  LAND_SCALE,
  STRETCH_SCALE,
  TAIL_DRAG,
  TAIL_SPRING,
  TAIL_SWAY,
} from './pennyPose';

/**
 * How Penny moves: the poses of `pennyPose.js` put on a timeline. Every move is handed
 * to the UI thread whole, delays included, so that none of them waits for a render.
 *
 * With reduced motion she does not move at all: a host asks `useReducedMotion` and calls
 * nothing here.
 */

const T = COLD_START;

// The hop is a throw: quick off the ground, slowing towards the top, and
// quicker again coming down.
const RISE_EASING = Easing.out(Easing.quad);
const FALL_EASING = Easing.in(Easing.quad);
// The idle motions are rocking, so they want to be slow at both ends of every
// swing.
const IDLE_EASING = Easing.inOut(Easing.sin);

/** From the start of a hop until the tail has stopped ringing and she can idle. */
export const HOP_LENGTH = T.crouch + T.rise + T.fall + T.tailSettle;

/**
 * The shared values `PennyMark` is drawn from, at rest. Rest is the identity for every
 * one of them, which is what makes the first frame the native splash's.
 */
export const usePennyPose = () => {
  const lift = useSharedValue(0);
  const bob = useSharedValue(0);
  const squash = useSharedValue(1);
  const tail = useSharedValue(0);
  const sway = useSharedValue(0);
  return useMemo(() => ({ lift, bob, squash, tail, sway }), [lift, bob, squash, tail, sway]);
};

/** One hop: press down, spring off the ground, come back down, land. */
export const hop = ({ lift, squash, tail }, delay = 0) => {
  const leavesGroundAt = delay + T.crouch;
  lift.value = withDelay(leavesGroundAt, withSequence(
    withTiming(HOP_LIFT, { duration: T.rise, easing: RISE_EASING }),
    withTiming(0, { duration: T.fall, easing: FALL_EASING }),
  ));
  // The squash is its own timeline, which has to add up to the lift's: the
  // flight is whatever is left of rise + fall once the stretch is out of it.
  squash.value = withDelay(delay, withSequence(
    withTiming(CROUCH_SCALE, { duration: T.crouch, easing: IDLE_EASING }),
    withTiming(STRETCH_SCALE, { duration: T.stretch, easing: RISE_EASING }),
    withTiming(1, { duration: T.rise + T.fall - T.stretch, easing: IDLE_EASING }),
    withTiming(LAND_SCALE, { duration: T.landSquash, easing: FALL_EASING }),
    withTiming(1, { duration: T.landRecover, easing: RISE_EASING }),
  ));
  // The ponytail is left behind on the way up and held there until she is
  // down, then springs back past rest — a spring rather than a timing, so
  // how far it overshoots and how long it takes to settle are the
  // spring's to say.
  tail.value = withDelay(leavesGroundAt, withSequence(
    withTiming(TAIL_DRAG, { duration: T.rise + T.fall, easing: RISE_EASING }),
    withSpring(0, TAIL_SPRING),
  ));
};

/**
 * A slow bob and a swaying ponytail, for as long as it takes. They have values of their
 * own, so a hop can run on top. Each starts from rest, so its first half-swing is the
 * ramp in.
 */
export const idle = ({ bob, sway }, delay = 0) => {
  bob.value = withDelay(delay, withRepeat(withSequence(
    withTiming(IDLE_BOB, { duration: T.bobHalf, easing: IDLE_EASING }),
    withTiming(0, { duration: T.bobHalf, easing: IDLE_EASING }),
  ), -1, false));
  sway.value = withDelay(delay, withRepeat(withSequence(
    withTiming(TAIL_SWAY, { duration: T.swayHalf, easing: IDLE_EASING }),
    withTiming(-TAIL_SWAY, { duration: T.swayHalf, easing: IDLE_EASING }),
  ), -1, false));
};

/**
 * Back to rest from wherever a hop or the idle had got to. A new animation replaces
 * whatever the value was running, the endless repeats and a hop still waiting to start
 * included, so there is nothing to cancel first.
 */
export const settle = ({ lift, bob, squash, tail, sway }, duration) => {
  const timing = { duration, easing: RISE_EASING };
  lift.value = withTiming(0, timing);
  bob.value = withTiming(0, timing);
  squash.value = withTiming(1, timing);
  tail.value = withTiming(0, timing);
  sway.value = withTiming(0, timing);
};

/** Stops every move where it is; for a host that is going away. */
export const freeze = (pose) => Object.values(pose).forEach(cancelAnimation);
