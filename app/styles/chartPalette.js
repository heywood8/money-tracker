/**
 * Chart colour system.
 *
 * Every colour a chart uses for *data* comes from here — never from an ad-hoc
 * hex in a component. Two rules make this file worth having:
 *
 * 1. **Both modes are selected, not flipped.** The dark column is the same eight
 *    hues re-stepped against the dark chart surface. An automatic lighten/darken
 *    of the light column does not survive the contrast + lightness-band checks.
 * 2. **The slot ORDER is the colourblind-safety mechanism, not cosmetics.**
 *    Adjacent slots are the pairs a reader actually has to tell apart (touching
 *    donut slices, stacked segments), and the order below is one of the
 *    enumerated orderings that clears every adjacent gate in both modes. Do not
 *    reorder, extend, or "improve" a hue without re-running the validator over
 *    the whole set — a single re-step can break a pair three slots away.
 *
 * Measured with the dataviz validator against Penny's own surfaces
 * (light #ffffff, dark #1a1a1a):
 *   categorical, adjacent pairs — worst CVD ΔE 9.1 light / 8.4 dark (target 8),
 *   worst normal-vision ΔE 19.6 light / 19.3 dark (floor 15).
 *   balance-history lines, ALL pairs — worst CVD ΔE 16.2 light / 6.9 dark,
 *   worst normal-vision ΔE 19.6 light / 19.3 dark.
 * The dark CVD figure sits in the 6–8 warn band, which is legal only because
 * every line is also named and numbered in the legend table under the chart.
 *
 * Sub-3:1 contrast on some light steps is likewise covered by that table (the
 * "relief" rule): a colour never carries meaning on its own here.
 */

// Eight categorical slots. Index = slot; a category keeps its slot across
// periods, so "Groceries is blue" stays true when the month changes.
const CATEGORICAL = {
  light: ['#2a78d6', '#eb6834', '#1baf7a', '#eda100', '#e87ba4', '#008300', '#4a3aa7', '#e34948'],
  dark: ['#3987e5', '#d95926', '#199e70', '#c98500', '#d55181', '#008300', '#9085e9', '#e66767'],
};

// Non-category slices. Grey on purpose: "Other" and balance adjustments are not
// identities competing with the real categories, they are the remainder. The two
// greys are far enough apart (ΔE ≈ 16) to survive sitting next to each other.
const NEUTRAL = {
  light: { other: '#8a8a8a', adjustment: '#5f5f5f' },
  dark: { other: '#9c9c9c', adjustment: '#6f6f6f' },
};

// The colour of the "main" series: the actual balance line, the trends bars, the
// exchange-rate line, the spent segment of the budget bar. It is the default
// blue, written out here as a fixed value rather than read off `colors.primary`,
// because `colors.primary` is the user's accent and a data colour must not move
// with it: the comparison lines below were validated as a set with THIS blue,
// and an amber or emerald accent would land on the yellow and green members of
// that set. Accent is UI chrome; charts draw the same colours whatever is
// picked. A test pins these to the default accent preset's `primary`.
const PRIMARY_SERIES = { light: '#007AFF', dark: '#4da3ff' };

// Balance-history comparison lines. Picked as a set with PRIMARY_SERIES:
// yellow + magenta + green is the only trio out of the eight that clears the
// all-pairs separation gates alongside that blue in both modes.
const BALANCE_LINES = {
  light: { norm: '#eda100', prevMonth: '#e87ba4', yearAvg: '#008300' },
  dark: { norm: '#c98500', prevMonth: '#d55181', yearAvg: '#008300' },
};

// Second series in the trends card (the "vs" comparison). Slot 2, which is the
// validated neighbour of the brand blue the primary bars use. Used whenever the
// two series are NOT opposite sides of the ledger — comparing two expense
// categories is a categorical question, and red/green would say nothing.
const COMPARISON = { light: '#eb6834', dark: '#d95926' };

// Income against expenses. These two are not categorical slots: money in and
// money out is the one comparison this app has a convention for, and the
// convention is green and red. Matched to the arrow badges on the summary cards
// at the top of the same screen, so the red bar and the red ↗ are the same red.
//
// Red/green is normally the pair to avoid, and it survives here only because of
// the lightness gap between these particular steps. Measured with the same
// method as the rest of this file: worst dichromat ΔE 40.0 (protanopia, light)
// / 56.6 (dark), against the file's target of 8 — the two never collapse into
// each other. Contrast against the chart surfaces, income then expense:
// 4.18 / 4.77 light, 6.22 / 3.65 dark — the dark red is the tight one, with
// little headroom over the 3:1 floor. Re-measure before restepping either.
//
// The steps are copies of the summary badges rather than references to them, so
// that the measurements above stay true to what is actually drawn; a test pins
// the two together, and it is that test, not this comment, that keeps them
// honest if the theme's green is ever re-tuned.
const LEDGER = {
  light: { income: '#4a8a4a', expense: '#d93025' },
  dark: { income: '#66aa66', expense: '#d93025' },
};

// Past this many slices the tail is folded into a single "Other" — eight colour
// classes is already the ceiling at which adjacent hues stay tellable apart.
export const MAX_CATEGORY_SLICES = 8;

const parseHex = (hex) => {
  const match = /^#?([0-9a-f]{6})$/i.exec(typeof hex === 'string' ? hex.trim() : '');
  if (!match) return null;
  const int = parseInt(match[1], 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
};

// WCAG relative luminance. Used both to pick the chart mode off the theme and to
// pick readable ink on top of a slice.
export const relativeLuminance = (hex) => {
  const rgb = parseHex(hex);
  if (!rgb) return 1;
  const [r, g, b] = rgb.map((channel) => {
    const c = channel / 255;
    return c <= 0.03928 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/**
 * Which set of steps to use. Derived from the surface the charts are drawn on
 * rather than from a theme flag, so any caller holding a `colors` object can ask
 * without threading the theme mode through half the screen.
 */
export const chartMode = (colors) =>
  relativeLuminance(colors?.surface ?? '#ffffff') < 0.5 ? 'dark' : 'light';

export const categoricalPalette = (colors) => CATEGORICAL[chartMode(colors)];

export const seriesColorForSlot = (slot, colors) => {
  const palette = categoricalPalette(colors);
  const index = Number.isFinite(slot) ? ((slot % palette.length) + palette.length) % palette.length : 0;
  return palette[index];
};

export const otherSliceColor = (colors) => NEUTRAL[chartMode(colors)].other;

export const adjustmentSliceColor = (colors) => NEUTRAL[chartMode(colors)].adjustment;

export const balanceLineColors = (colors) => BALANCE_LINES[chartMode(colors)];

/**
 * The main data series colour. Fixed per mode, independent of the accent: pass
 * any `colors` object, only its surface is read (to pick the mode).
 */
export const primarySeriesColor = (colors) => PRIMARY_SERIES[chartMode(colors)];

export const comparisonSeriesColor = (colors) => COMPARISON[chartMode(colors)];

/**
 * The income/expense pair, keyed by operation type so a caller can index it
 * with the series' own `type` field.
 */
export const ledgerSeriesColors = (colors) => LEDGER[chartMode(colors)];

const DARK_INK = '#1a1a1a';
const LIGHT_INK = '#ffffff';

export const contrastRatio = (a, b) => {
  const la = relativeLuminance(a);
  const lb = relativeLuminance(b);
  return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
};

/**
 * Readable ink for a glyph drawn on top of a filled mark — whichever of the two
 * inks actually contrasts more against that fill. Hardcoded white was the bug
 * this replaces: on the yellow slot it measured ~1.4:1, where dark ink gets 8.9.
 */
export const inkOn = (fill) =>
  (contrastRatio(fill, DARK_INK) >= contrastRatio(fill, LIGHT_INK) ? DARK_INK : LIGHT_INK);
