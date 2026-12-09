/**
 * The geometry and poses of Penny's cold-start motion.
 *
 * Everything here is either a point on the logo's 512 artboard (the space
 * `PennyFace.js` draws in) turned into dp for a mark of a given size, or a pose
 * as a plain number. None of it knows about Reanimated, which is what lets it
 * be checked against real numbers.
 */

import { COIN_CENTER, COIN_REACH, PONYTAIL_PIVOT } from '../PennyFace';

/**
 * The window of the artboard the mark is drawn through: a square centred on
 * Penny's bounding box, wide enough that the ponytail's tip stays inside the
 * circle Android 12+ masks the splash icon to (two thirds of the 288 dp canvas
 * the icon sits in, so 192 dp of a 200 dp image).
 *
 * `assets/splash-icon.png` is the artboard rendered through this same window,
 * which is what makes the native splash and `PennyMark` one picture. It was
 * exported by hand (headless Chrome, 1024 px, the shapes of `PennyFace.js` in an
 * SVG with `viewBox="26 35 460 460"` and no background); there is no render
 * script in the repo. Change the window and the PNG has to be exported again —
 * `brandAssets.test.js` checks where the coin lands and fails if they drift.
 */
export const MARK_VIEWBOX = { x: 26, y: 35, size: 460 };

/**
 * An artboard point as dp inside a mark `size` dp wide.
 *
 * @param {{x: number, y: number}} point
 * @param {number} size
 * @returns {[number, number]}
 */
export const toMarkDp = (point, size) => [
  ((point.x - MARK_VIEWBOX.x) / MARK_VIEWBOX.size) * size,
  ((point.y - MARK_VIEWBOX.y) / MARK_VIEWBOX.size) * size,
];

/**
 * React Native's `transformOrigin` takes exactly three values — x, y and a z
 * offset — and a two-value array throws in dev and is silently dropped in
 * release, which puts the pivot back at the middle of the mark.
 */
const withDepth = ([x, y]) => [x, y, 0];

/**
 * Where the hop pivots: the lowest point of the coin. The squash scales about
 * it, so she presses into the ground instead of shrinking towards her middle.
 */
export const groundOrigin = (size) => withDepth(toMarkDp(
  { x: COIN_CENTER.x, y: COIN_CENTER.y + COIN_REACH },
  size,
));

/** Where the ponytail swings from, in the mark's dp. */
export const tailOrigin = (size) => withDepth(toMarkDp(PONYTAIL_PIVOT, size));

/**
 * Squashing a coin is not squashing a sprite: she keeps her volume, so what she
 * loses in height she gains in width, by half as much (a full-volume cartoon
 * squash on a face this simple reads as jelly).
 *
 * A worklet: it runs on the UI thread, every frame of the hop.
 *
 * @param {number} scaleY
 * @returns {number} the matching scaleX
 */
export const squashWidth = (scaleY) => {
  'worklet';
  return 1 + (1 - scaleY) * 0.5;
};

/** How high the hop goes, in dp (negative is up). */
export const HOP_LIFT = -18;

/** The squashes as scaleY: pressing down to jump, stretching off the ground, and landing. */
export const CROUCH_SCALE = 0.92;
export const STRETCH_SCALE = 1.04;
export const LAND_SCALE = 0.9;

/**
 * Rotation of the ponytail, in degrees (positive is clockwise, which for a tail
 * pointing out to the right is down).
 *
 * It trails behind her: on the way up the hair is left behind, hanging down,
 * and on landing it springs back past rest and settles. The idle sway is
 * smaller, and ramps in from rest so it does not step.
 */
export const TAIL_DRAG = 22;
export const TAIL_SWAY = 6;

/**
 * The spring the tail settles with on landing: a few degrees of overshoot and
 * under half a degree of swing left `COLD_START.tailSettle` (500 ms) after
 * landing, which is when the idle sway starts, so it starts from a tail that has
 * all but stopped. Change the spring and that token together; pennyPose.test.js
 * checks the pair.
 */
export const TAIL_SPRING = { mass: 1, stiffness: 240, damping: 16 };

/** The idle bob, in dp; she rises this far and returns, over and over. */
export const IDLE_BOB = -3;
