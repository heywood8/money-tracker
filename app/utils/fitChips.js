/**
 * Which chips stay on a single line, when the rest go behind a "more" chip.
 *
 * All of them when they fit without it. Otherwise the leading ones that leave
 * room for "more", and always the selected one: when it is not among the leading
 * chips it takes the last place before "more", so the row never hides what is
 * chosen. The chips keep their order. On a row too narrow for the selected chip
 * and "more" together only "more" is left, since every option is behind it.
 *
 * @param {Object} params
 * @param {number[]} params.widths Width of each chip, in order.
 * @param {number} params.moreWidth Width of the "more" chip.
 * @param {number} params.gap Space between two chips.
 * @param {number} params.available Width of the row.
 * @param {number} [params.selectedIndex] -1 when nothing is selected.
 * @returns {number[]} Indexes of the chips to show, ascending.
 */
export const fitChips = ({ widths, moreWidth, gap, available, selectedIndex = -1 }) => {
  const all = widths.map((_, index) => index);
  // Every chip is followed by a gap here, so the row gets one more gap to match.
  const total = widths.reduce((sum, width) => sum + width + gap, 0);
  if (total <= available + gap) return all;

  let room = available - moreWidth;
  if (selectedIndex >= 0) room -= widths[selectedIndex] + gap;
  if (room < 0) return [];

  const shown = new Set(selectedIndex >= 0 ? [selectedIndex] : []);
  for (const index of all) {
    if (index !== selectedIndex) {
      room -= widths[index] + gap;
      if (room < 0) break;
      shown.add(index);
    }
  }
  return all.filter((index) => shown.has(index));
};
