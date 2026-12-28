// app/utils/motion.js
/**
 * Shared motion primitives for gesture-driven UI.
 *
 * Two ideas from Apple's "Designing Fluid Interfaces" that every draggable
 * surface in the app needs, and that a fixed-duration timing curve cannot give:
 *
 *   1. Velocity handoff — when a gesture ends, the animation continues at the
 *      finger's exact release speed, so there is no seam between dragging and
 *      animating. A `withTiming(..., { duration })` release always starts from
 *      zero speed, which is why a hard flick and a slow drag used to look
 *      identical (and why a nearly-completed drag appeared to brake before the
 *      finish).
 *
 *   2. Rubber-banding — at a boundary, resist progressively instead of stopping
 *      dead. A hard clamp reads as "the touch broke"; resistance reads as
 *      "responsive, but there is nothing more this way".
 *
 * Springs are used rather than easing curves because they are the only form
 * that accepts an initial velocity and stays continuous when re-targeted
 * mid-flight (i.e. when the user grabs a moving surface again).
 */

import { Easing } from 'react-native-reanimated';

/**
 * Critically damped spring for releasing a gesture (Reanimated).
 *
 * No bounce, deliberately: every draggable surface here is a full-bleed layer
 * (the tab strip, a bottom sheet, a side panel), so travelling past the resting
 * place would expose empty background behind it. The liveliness comes from the
 * handed-off `velocity`, not from overshoot.
 *
 * `dampingRatio: 1` alone does not guarantee that. Critical damping rules out
 * *oscillation*, but a spring launched at a high enough initial velocity still
 * crosses its target once before easing back — exactly what a hard flick
 * produces. `overshootClamping` is what actually pins the surface at rest.
 *
 * `duration` is Apple's "response", not a hard runtime — the spring settles when
 * it settles, and a re-target mid-flight keeps its current velocity, unless that
 * points away from the new target: Reanimated then starts from a standstill.
 *
 * `reduceMotion: 'system'` makes Reanimated honour the OS "Remove animations"
 * accessibility setting for free (it jumps to the target instead of animating).
 *
 * Spread it and add `velocity` at the call site:
 *   withSpring(target, { ...SPRING_SETTLE, velocity: event.velocityX })
 */
export const SPRING_SETTLE = {
  duration: 350,
  dampingRatio: 1,
  overshootClamping: true,
  reduceMotion: 'system',
};

/**
 * The app's entry curve, for the surfaces that arrive on a timing rather than
 * off a gesture: decelerating, so a thing slows into place instead of stopping.
 *
 * Carries no duration — arrival distances differ (a dialog is not a month of
 * plan), so each caller states its own and spreads this in for the rest:
 *   withTiming(1, { ...TIMING_ENTER, duration: 280 })
 *
 * `reduceMotion: 'system'` is Reanimated's own default, so spreading this does
 * not switch the behaviour on. What it does is state it: a call site that opts
 * out (`reduceMotion: 'never'`) then reads as a deliberate exception rather than
 * as the norm. The legacy `Animated` API has no equivalent at all — surfaces on
 * that API need the `useReducedMotion` hook to honour the OS setting.
 */
export const TIMING_ENTER = {
  easing: Easing.out(Easing.cubic),
  reduceMotion: 'system',
};

/**
 * The mirror of TIMING_ENTER, for a surface leaving on a timing.
 *
 * Accelerating, not decelerating: a thing on its way out has nothing to settle
 * into, and easing *into* the exit gets it off the screen while the eye is still
 * on it. This is the curve CLAUDE.md's subpanel convention already names; having
 * it here is what stops the next panel from silently inheriting React Native's
 * `Easing.inOut(Easing.ease)` default, which is what an `Animated.timing` with no
 * `easing` key gets — a symmetric curve that reads as slow at both ends.
 */
export const TIMING_EXIT = {
  easing: Easing.in(Easing.quad),
  reduceMotion: 'system',
};

/**
 * The two durations the app's panels travel on.
 *
 * Asymmetric on purpose: arriving is the part the user waits for and watches, so
 * it gets room to decelerate; leaving is a thing they have already decided on, so
 * it gets out of the way. Both sit inside the 300ms budget UI motion has before
 * it starts reading as latency.
 *
 * Surfaces with their own travel distance (a full-screen sheet, a dialog that
 * barely moves) still state their own duration — these are the default for the
 * ordinary case of a panel sliding over another panel.
 */
export const DURATION_ENTER = 260;
export const DURATION_EXIT = 200;

/**
 * Spring for a small badge or glyph confirming that an action landed.
 *
 * The deliberate opposite of SPRING_SETTLE on the one point that matters:
 * overshoot is welcome here. SPRING_SETTLE clamps it because every surface it
 * drives is a full-bleed layer, and travelling past the resting place would
 * expose empty background behind it. A 13dp badge sitting on top of a row has
 * nothing behind it to expose, and the small bounce is what makes the moment
 * read as "done" rather than as a re-render.
 *
 * `dampingRatio: 0.55` is under-damped enough to see once and not enough to
 * wobble; `duration` is the response, as in SPRING_SETTLE.
 */
export const SPRING_BADGE_POP = {
  duration: 320,
  dampingRatio: 0.55,
  reduceMotion: 'system',
};

/**
 * iOS's resistance constant. It sets how closely the surface follows the finger
 * at the very start of the over-drag (movement/drag → `constant` as the
 * overshoot approaches zero); lower is stiffer. The travel is bounded by
 * `dimension` regardless of the constant.
 *
 * NEVER put this (or any other module-level binding) in a DEFAULT PARAMETER of a
 * worklet — see the note on `rubberband` below. It cost the app every horizontal
 * swipe it has.
 */
export const RUBBERBAND_CONSTANT = 0.55;

/**
 * Progressive resistance past a boundary.
 *
 * Returns how far a surface should actually move when the finger has travelled
 * `overshoot` px beyond the edge. Starts at ~55% of the finger's movement and
 * falls off from there, approaching (but never reaching) `dimension` — so the
 * surface never quite runs away and never freezes either. Sign-preserving, so
 * it works for both edges.
 *
 * The default is resolved in the BODY rather than in a default parameter, and
 * that is not a style choice. Reanimated serializes a worklet with its captured
 * closure unpacked by the first statement of the body:
 *
 *   function rubberband(overshoot, dimension, constant = RUBBERBAND_CONSTANT) {
 *     const { RUBBERBAND_CONSTANT } = this.__closure;   // <- injected
 *
 * A default parameter is evaluated in the parameter scope, which is outside that
 * body — so it reads a binding that does not exist there yet, and on the UI
 * thread the call dies with `ReferenceError: Property 'RUBBERBAND_CONSTANT'
 * doesn't exist`. That killed the app on every tab swipe until it was found. The
 * crash is invisible in Jest (worklets run as plain JS there, where the module
 * scope IS visible) and invisible to any caller that passes the argument.
 *
 * @param {number} overshoot  Signed distance dragged past the boundary.
 * @param {number} dimension  Size of the container the drag happens in.
 * @param {number} [constant] Resistance constant; lower = stiffer.
 * @returns {number} Signed distance the surface should move.
 */
export function rubberband(overshoot, dimension, constant) {
  'worklet';
  const resistance = constant ?? RUBBERBAND_CONSTANT;
  if (!dimension || dimension <= 0) return 0;
  const magnitude = Math.abs(overshoot);
  const resisted = (magnitude * dimension * resistance) / (dimension + resistance * magnitude);
  return overshoot < 0 ? -resisted : resisted;
}

/**
 * Clamp `value` into [min, max], but let it travel past either end with
 * rubber-band resistance instead of stopping hard.
 *
 * @param {number} value      Raw (unclamped) position the finger asks for.
 * @param {number} min        Lower bound.
 * @param {number} max        Upper bound.
 * @param {number} dimension  Size of the container (sets the resistance scale).
 * @param {number} [constant] Resistance constant; lower = stiffer. Omitted, it
 *   is `rubberband`'s own default — passed through as `undefined` rather than
 *   defaulted here, for the closure-capture reason documented on that function.
 * @returns {number} Position to render.
 */
export function clampWithRubberband(value, min, max, dimension, constant) {
  'worklet';
  if (value > max) return max + rubberband(value - max, dimension, constant);
  if (value < min) return min + rubberband(value - min, dimension, constant);
  return value;
}

// How far a pager's strip has to be dragged, or how fast let go, to turn the page.
const PAGE_DISTANCE = 50;
const PAGE_VELOCITY = 500;
// Let go while moving back at least this fast, the page has been given up on.
// Above what a finger does by itself as it lifts.
const PAGE_RECALL_VELOCITY = 150;
// Nearer to the start than this there is nothing to give up on: a quick flick can
// begin with a wobble the other way.
const PAGE_RECALL_DISTANCE = 10;

/**
 * The page a swipe over a strip of pages lands on. A strip let go on its way back
 * stays where it was: the direction of travel outranks the distance, as in
 * `useSwipeDismiss`.
 *
 * @param {number} current    Index of the page the swipe started on.
 * @param {number} travelled  Signed distance of the finger; leftward is negative
 *   and brings the next page.
 * @param {number} velocity   Signed release speed, px/s.
 * @param {number} last       Index of the last page.
 * @returns {number} Index of the page to settle on.
 */
export function swipePageTarget(current, travelled, velocity, last) {
  'worklet';
  const isRecalled = travelled * velocity < 0
    && Math.abs(travelled) > PAGE_RECALL_DISTANCE && Math.abs(velocity) > PAGE_RECALL_VELOCITY;
  if (isRecalled) return current;
  if (travelled < -PAGE_DISTANCE || velocity < -PAGE_VELOCITY) return Math.min(current + 1, last);
  if (travelled > PAGE_DISTANCE || velocity > PAGE_VELOCITY) return Math.max(current - 1, 0);
  return current;
}

/**
 * Re-commit a shared value's current target, so the view it drives is painted
 * with it. Moves nothing: the value ends where it already stood.
 *
 * Reanimated pushes a shared value to a view by committing the props its
 * animated style derives, and it does that when the value CHANGES. Two things
 * follow from that, and this function exists between them.
 *
 * The first is the failure. A change written while the Android activity is
 * stopped — the app in the background, its window gone — has no frame to commit
 * into, and nothing re-issues it when the window comes back. The value is right
 * on the JS side and the pixels are the ones from before the app was paused,
 * and they stay that way until something moves the value again. The review deck
 * hit this: a bank notification queued a suggestion while the user was away, the
 * quick-add clip opened for the deck behind a stopped activity, and when they
 * tapped the alert the panel was still collapsed over cards that were in the
 * tree (the + button had already stood down for them). Opening and closing
 * search moved the value, and the panel they had been sent to appeared.
 *
 * The second is why the repair cannot be a plain re-write of the target:
 * `valueSetter` drops a write of the value already held precisely so that
 * mappers do not re-run for a non-change. `modify()` is Reanimated's own way
 * past that — it re-runs the setter with `forceUpdate`, so the mappers fire and
 * the props are committed again with the value unchanged. Nothing passes through
 * an in-between value, so there is no stray frame to be lucky about.
 *
 * Call it where a surface comes back into view (an AppState return, a deep link
 * arriving at a surface whose state says it is already open), not on a state
 * change — a change commits itself.
 *
 * @param {{ value: number, modify?: (modifier?: unknown, forceUpdate?: boolean) => void }} sharedValue
 * @param {number} target The value it should hold, and end up holding.
 */
export function recommitSharedValue(sharedValue, target) {
  if (!sharedValue || typeof target !== 'number') return;
  // Lands the target when it has actually moved...
  sharedValue.value = target;
  // ...and forces the commit when it has not. Optional so a plain `{ value }`
  // stand-in (tests, a non-Reanimated caller) still gets the assignment.
  sharedValue.modify?.();
}

/**
 * SPRING_SETTLE's twin for React Native's own `Animated` API with the native driver,
 * for one view pushing another away: critically damped, about 285ms of response.
 *
 * A spring rather than a timing for a reason of its own. The native driver plays an
 * `Animated.timing` from a table of 60 values a second, so on a 120Hz screen it moves
 * on every second frame at best; a spring is computed for the time of each frame.
 *
 * The thresholds end it within half a point of rest on a full-width slide. The
 * defaults keep it running for a quarter second more with nothing left to see.
 */
export const SPRING_PUSH_NATIVE = {
  stiffness: 484,
  damping: 44,
  mass: 1,
  overshootClamping: true,
  restDisplacementThreshold: 0.001,
  restSpeedThreshold: 0.05,
  useNativeDriver: true,
};
