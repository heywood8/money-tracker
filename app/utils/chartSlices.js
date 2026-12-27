import { categoricalPalette, MAX_CATEGORY_SLICES, otherSliceColor } from '../styles/chartPalette';

/**
 * Fold everything past the palette's capacity into a single "Other" slice.
 *
 * Cycling the palette for a ninth category hands two different categories the
 * same colour in the same chart, which is worse than not colouring them apart at
 * all — the reader has no way to know the repeat is a repeat. The tail is
 * summed instead, and the legend still carries the exact figure.
 *
 * Expects `data` sorted by amount descending; returns it untouched when it fits.
 *
 * @param {Array} data - Slice objects ({ name, amount, color, ... })
 * @param {Object} colors - Theme colours (picks the neutral for the current mode)
 * @param {string} label - Translated label for the folded slice
 * @returns {Array} Slices, at most MAX_CATEGORY_SLICES of them
 */
export const foldSliceTail = (data, colors, label) => {
  if (data.length <= MAX_CATEGORY_SLICES) return data;

  const head = data.slice(0, MAX_CATEGORY_SLICES - 1);
  const tail = data.slice(MAX_CATEGORY_SLICES - 1);

  return [
    ...head,
    {
      name: label,
      amount: tail.reduce((sum, item) => sum + item.amount, 0),
      color: otherSliceColor(colors),
      legendFontColor: colors.text,
      legendFontSize: 13,
      icon: null,
      // No categoryId: "Other" is an aggregate, so it must not be drillable.
      foldedCount: tail.length,
      order: FOLDED_TAIL_ORDER,
    },
  ];
};

// Where the two slices that are no category stand on the ring: after all of them.
export const ADJUSTMENTS_ORDER = 1e6;
export const FOLDED_TAIL_ORDER = ADJUSTMENTS_ORDER + 1;

/**
 * What a slice is, whatever its amount or place: how the ring and the legend
 * recognise a category in the next month. Two slices are no category (balance
 * adjustments, the folded tail) and go by their name.
 *
 * @param {{ categoryId?: string, name?: string }} item
 * @param {number} index - Tells apart slices with neither
 * @returns {string}
 */
export const sliceKey = (item, index) => String(item.categoryId ?? `~${item.name ?? index}`);

/**
 * Give every category in one chart a colour of its own.
 *
 * A category's colour is its palette slot among ALL its siblings, wrapped into
 * eight, so with nine or more of them two can land on the same colour in the
 * same chart. The larger slice keeps its own; the smaller one takes the first
 * colour nobody in this chart uses. Only a clashing category ever moves, so the
 * rest keep the colour the reader has learned from other months.
 *
 * Runs after foldSliceTail, which guarantees there is a colour for everyone.
 *
 * @param {Array} data - Slices sorted by amount descending
 * @param {Object} colors - Theme colours
 * @returns {Array} The same slices, with repeats recoloured
 */
export const separateSliceColors = (data, colors) => {
  const own = new Set(data.map((item) => item.color));
  const free = categoricalPalette(colors).filter((color) => !own.has(color));
  const seen = new Set();
  return data.map((item) => {
    if (!seen.has(item.color)) {
      seen.add(item.color);
      return item;
    }
    const color = free.shift();
    return color ? { ...item, color } : item;
  });
};
