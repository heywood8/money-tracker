/**
 * The example month of the tour: a balance, the line it draws and the way a coin takes
 * along that line. Plain numbers, in dp from the corner of the chart.
 *
 * It is the month it is now, as long as that one is: who minds their money knows when it
 * ends. The line is the same in all of them, stretched to the days there are.
 */

/** The day of it that is today, with as much behind it as is still to come. */
export const TODAY = 18;

/** How many days the month has that `now` is in. */
export const daysInMonth = (now = new Date()) => new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate();

/** What is on the account over a month of 30 days, in cups of coffee. Payday is the 10th. */
const KNOTS = [[1, 196], [5, 158], [8, 134], [12, 318], [15, 302], [18, 262], [22, 198], [26, 142], [30, 104]];
const LAST_KNOT = 30;

/**
 * The slope of the line at every knot: Fritsch–Carlson, which never swings past a knot
 * the way a plain spline does. A balance that dips below what it has ever been would be
 * a lie, and a bump on the way down would stop her.
 */
const SLOPES = (() => {
  const steps = KNOTS.slice(1).map(([day, value], index) => (value - KNOTS[index][1]) / (day - KNOTS[index][0]));
  return KNOTS.map((_, index) => {
    const before = steps[index - 1];
    const after = steps[index];
    if (before === undefined) return after;
    if (after === undefined) return before;
    return before * after <= 0 ? 0 : (2 * before * after) / (before + after);
  });
})();

/** The balance in cups, at any part of the month: 0 is its first day, 1 the last. */
export const balanceAt = (part) => {
  const day = 1 + part * (LAST_KNOT - 1);
  const next = Math.max(1, KNOTS.findIndex(([knot]) => knot >= day));
  const [x0, y0] = KNOTS[next - 1];
  const [x1, y1] = KNOTS[next];
  const span = x1 - x0;
  const at = (day - x0) / span;
  const rest = 1 - at;
  return (1 + 2 * at) * rest * rest * y0
    + at * rest * rest * span * SLOPES[next - 1]
    + at * at * (3 - 2 * at) * y1
    - at * at * rest * span * SLOPES[next];
};

const PEAK = Math.max(...KNOTS.map(([, value]) => value));

/** The height of the line over a chart `width` wide and `height` high: one y per dp. */
export const curveHeights = (width, height) => Array.from({ length: Math.round(width) + 1 }, (_, x) => (
  height * (1 - balanceAt(Math.min(x, width) / width) / PEAK)
));

/**
 * Where the middle of a coin is as it rolls over the line: as low as it can be with no
 * part of the line inside it. One y per dp, like `heights`.
 */
export const coinTrack = (heights, radius) => heights.map((_, x) => {
  let highest = Infinity;
  const reach = Math.floor(radius);
  for (let u = Math.max(-reach, -x); u <= reach && x + u < heights.length; u += 1) {
    highest = Math.min(highest, heights[x + u] - Math.sqrt(radius * radius - u * u));
  }
  return highest;
});

/** The line between two places of it, as the path of an SVG. */
export const curvePath = (heights, from, to) => {
  const points = [];
  // Every second dp is as smooth as every one, and half the path.
  for (let x = Math.round(from); x < Math.round(to); x += 2) points.push(x);
  points.push(Math.round(to));
  return points.map((x, index) => `${index ? 'L' : 'M'}${x} ${heights[x].toFixed(1)}`).join(' ');
};

/** The value of a track at a place between two of its points. */
export const trackAt = (track, x) => {
  'worklet';
  const last = track.length - 1;
  const at = Math.min(last, Math.max(0, x));
  const from = Math.min(last - 1, Math.floor(at));
  return track[from] + (track[from + 1] - track[from]) * (at - from);
};
