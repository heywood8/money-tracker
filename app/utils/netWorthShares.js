import * as Currency from '../services/currency';
import { MAX_CATEGORY_SLICES, otherSliceColor, seriesColorForSlot } from '../styles/chartPalette';

/**
 * What the accounts' assets are made of: the segments of the net worth bar and
 * the share each account row prints.
 *
 * Only money the user has counts. A credit card's debt is not a part of a whole,
 * and against the net worth itself the shares would add up past 100%, so the
 * whole here is the sum of the positive balances and an account at zero or below
 * has no share.
 *
 * The bar runs in the order of the rows under it, and the palette's slots are
 * handed out along it: neighbouring slots are the pairs the palette is validated
 * on. Past the palette's eight colours the smallest accounts share one neutral
 * segment at the end, together with whatever counts towards the net worth but has
 * no row (archived accounts while they are hidden).
 *
 * @param {Object|null} byAccount - computeNetWorthSummary's: id to
 *   `{ value, movement }`, `value` in the display currency
 * @param {Array<{id: string}>} rows - the accounts on screen, in their order
 * @param {Object} colors - theme colours; only the surface is read
 * @returns {{ segments: Array<{key: string, color: string, weight: number}>,
 *   shares: Map<string, {percent: string, color: string}> }} Both empty with
 *   fewer than two accounts to compare: one full bar says nothing.
 */
export const computeNetWorthShares = (byAccount, rows, colors) => {
  const nothing = { segments: [], shares: new Map() };
  const assets = Object.entries(byAccount || {})
    .filter(([, { value }]) => value !== null && Currency.compare(value, '0') > 0)
    .map(([id, { value }]) => ({ id, value }));
  if (assets.length < 2) return nothing;

  const total = assets.reduce((sum, { value }) => Currency.add(sum, value), '0');
  const valueById = new Map(assets.map(({ id, value }) => [id, value]));
  const shown = rows.map(({ id }) => String(id)).filter((id) => valueById.has(id));
  const coloured = new Set(
    [...shown]
      .sort((a, b) => Currency.compare(valueById.get(b), valueById.get(a)))
      .slice(0, MAX_CATEGORY_SLICES),
  );

  const segments = [];
  const shares = new Map();
  shown.forEach((id) => {
    const isColoured = coloured.has(id);
    const color = isColoured ? seriesColorForSlot(segments.length, colors) : otherSliceColor(colors);
    if (isColoured) segments.push({ key: id, color, weight: parseFloat(valueById.get(id)) });
    const percent = Currency.formatFillPercent(valueById.get(id), total);
    shares.set(id, { percent: percent === '0%' ? '<1%' : percent, color });
  });

  const rest = assets
    .filter(({ id }) => !coloured.has(id))
    .reduce((sum, { value }) => Currency.add(sum, value), '0');
  if (Currency.compare(rest, '0') > 0) {
    segments.push({ key: 'other', color: otherSliceColor(colors), weight: parseFloat(rest) });
  }
  return { segments, shares };
};
