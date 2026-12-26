import { sliceKey } from './chartSlices';

/**
 * The geometry of the Graphs donut: which slice stands where, how one ring turns
 * into the next, and what a tap landed on.
 *
 * Angles are Skia's: 0° at 3 o'clock, growing clockwise (screen y grows down).
 */

// The box the donut takes in the layout. The ring is a little smaller, so a
// slice that is picked has room to move out.
export const CHART_SIZE = 140;
export const CENTER = CHART_SIZE / 2;
export const RING_RADIUS = 66;
export const HOLE_RADIUS = 42;
// How far the picked slice moves out, and how much is left of the others.
export const PICKED_SHIFT = 5;
export const DIMMED_OPACITY = 0.4;

// Icons sit on the middle of the band, on slices wide enough to hold one.
export const ICON_RADIUS = (RING_RADIUS + HOLE_RADIUS) / 2;
export const ICON_THRESHOLD = 0.1;

// A finger lands a little past the rim as often as on it.
const TAP_SLOP = 10;

const RAD = Math.PI / 180;

/**
 * The ring for a set of figures: every slice's share, in the order they go round.
 *
 * The order is the category's own (`order`, its palette slot) and never the
 * amount: between two months the slices then only grow and shrink in place, where
 * sorted ones would have to pass through each other. The legend is what ranks.
 *
 * @param {Array} data - Slices ({ amount, color, categoryId, name, order })
 * @param {string|null} pickedKey - The slice that stands out, null for none
 * @returns {Array<{ key: string, order: number, color: string, share: number, icon: number, out: number, dim: number }>}
 *   `icon`, `out` and `dim` are 0 or 1 here and anything between on the way to
 *   another ring: an icon fades there, at rest it is shown or it is not.
 */
export const buildRing = (data, pickedKey = null) => {
  const total = data.reduce((sum, item) => sum + item.amount, 0);
  if (!(total > 0)) return [];
  const ring = data.map((item, index) => {
    const key = sliceKey(item, index);
    return {
      key,
      order: item.order ?? index,
      color: item.color,
      share: item.amount / total,
      icon: item.amount / total >= ICON_THRESHOLD ? 1 : 0,
      out: key === pickedKey ? 1 : 0,
      dim: pickedKey !== null && key !== pickedKey ? 1 : 0,
    };
  });
  return ring.sort((a, b) => a.order - b.order || (a.key < b.key ? -1 : 1));
};

/**
 * Pairs two rings for the way from one to the other. A category only one of them
 * has grows from nothing, or shrinks to it, in its own place.
 *
 * @param {Array} from - The ring as it is drawn now
 * @param {Array} to - The ring to arrive at
 * @returns {Array<{ from: Object, to: Object }>}
 */
export const pairRings = (from, to) => {
  'worklet';
  const pairs = to.map((slice) => ({
    from: from.find((other) => other.key === slice.key) ?? { ...slice, share: 0, icon: 0, out: 0 },
    to: slice,
  }));
  from.forEach((slice) => {
    if (slice.share > 0 && !to.some((other) => other.key === slice.key)) {
      pairs.push({ from: slice, to: { ...slice, share: 0, icon: 0, out: 0 } });
    }
  });
  return pairs.sort((a, b) => a.to.order - b.to.order || (a.to.key < b.to.key ? -1 : 1));
};

/**
 * The ring `progress` of the way between the two sides of `pairs`, laid out.
 *
 * @param {Array} pairs - See pairRings
 * @param {number} progress - 0..1
 * @returns {Array} buildRing's slices with `start` and `sweep`, in degrees
 */
export const ringAt = (pairs, progress) => {
  'worklet';
  const mix = (a, b) => a + (b - a) * progress;
  let start = 0;
  const slices = [];
  pairs.forEach(({ from, to }) => {
    const share = mix(from.share, to.share);
    if (share <= 0) return;
    const sweep = share * 360;
    slices.push({
      key: to.key,
      order: to.order,
      color: to.color,
      share,
      icon: mix(from.icon, to.icon),
      out: mix(from.out, to.out),
      dim: mix(from.dim, to.dim),
      start,
      sweep,
    });
    start += sweep;
  });
  return slices;
};

/**
 * How far a slice stands off its place. The only one there is stays put: a whole
 * ring has no side to move to.
 *
 * @param {{ start: number, sweep: number, out: number }} slice
 * @returns {{ x: number, y: number }}
 */
export const sliceShift = (slice) => {
  'worklet';
  if (slice.sweep >= 359.9) return { x: 0, y: 0 };
  const middle = (slice.start + slice.sweep / 2) * (Math.PI / 180);
  const distance = slice.out * PICKED_SHIFT;
  return { x: Math.cos(middle) * distance, y: Math.sin(middle) * distance };
};

/** How opaque a slice is: the others fade while one is picked. */
export const sliceOpacity = (slice) => {
  'worklet';
  return 1 - slice.dim * (1 - DIMMED_OPACITY);
};

/**
 * Where a slice's icon goes (its centre) and how visible it is.
 *
 * @param {Object|undefined} slice - From ringAt; undefined while it is not drawn
 * @returns {{ x: number, y: number, opacity: number }}
 */
export const iconPlace = (slice) => {
  'worklet';
  if (!slice) return { x: CENTER, y: CENTER, opacity: 0 };
  const middle = (slice.start + slice.sweep / 2) * (Math.PI / 180);
  const shift = sliceShift(slice);
  return {
    x: CENTER + ICON_RADIUS * Math.cos(middle) + shift.x,
    y: CENTER + ICON_RADIUS * Math.sin(middle) + shift.y,
    opacity: slice.icon * sliceOpacity(slice),
  };
};

/**
 * Gradient endpoints for a slice: from halfway out along its leading edge to the
 * outer rim of its midline.
 *
 * @param {{ start: number, sweep: number }} slice
 * @returns {{ start: {x: number, y: number}, end: {x: number, y: number} }}
 */
export const sliceGradient = (slice) => {
  'worklet';
  const edge = slice.start * (Math.PI / 180);
  const middle = (slice.start + slice.sweep / 2) * (Math.PI / 180);
  return {
    start: {
      x: CENTER + RING_RADIUS * 0.5 * Math.cos(edge),
      y: CENTER + RING_RADIUS * 0.5 * Math.sin(edge),
    },
    end: {
      x: CENTER + RING_RADIUS * Math.cos(middle),
      y: CENTER + RING_RADIUS * Math.sin(middle),
    },
  };
};

/**
 * What a tap on the donut's box landed on.
 *
 * @param {Array} ring - See buildRing
 * @param {number} x
 * @param {number} y
 * @returns {{ zone: 'center'|'slice'|'outside', key: string|null }}
 */
export const tapTarget = (ring, x, y) => {
  const dx = x - CENTER;
  const dy = y - CENTER;
  const distance = Math.hypot(dx, dy);
  if (distance < HOLE_RADIUS) return { zone: 'center', key: null };
  if (distance > RING_RADIUS + TAP_SLOP) return { zone: 'outside', key: null };

  const angle = ((Math.atan2(dy, dx) / RAD) + 360) % 360;
  let end = 0;
  for (const slice of ring) {
    end += slice.share * 360;
    if (angle < end) return { zone: 'slice', key: slice.key };
  }
  // The last slice ends at 360° less a rounding error.
  const last = ring[ring.length - 1];
  return last ? { zone: 'slice', key: last.key } : { zone: 'outside', key: null };
};
