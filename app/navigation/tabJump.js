// Closer than this to a page, the strip counts as resting on it. A settling
// spring spends its last frames within a pixel of the page; reading that as "two
// pages in view" would send the next jump around the invisible one.
const AT_PAGE = 0.02;

/**
 * Where to put the target of a jump over several tabs, given what is on screen.
 *
 * A jump does not travel through the pages in between: the target is parked right
 * next to the page being left, the pages in between are hidden, and the strip
 * slides over. `slots` says where every page is parked: its slot on the strip, or
 * null for a hidden one ([0, 1, 2, …] with the strip at rest).
 *
 * The strip can already be between two pages, in an earlier jump the user has
 * changed their mind about or in a switch still sliding. Both pages in view stay
 * where they are, so nothing on screen vanishes, and the target goes past them.
 * If the target is one of the two, the strip simply heads for it.
 *
 * @param {number} position - the strip, in pages
 * @param {Array<number|null>} slots - by page index
 * @param {number} to - index of the target page
 * @param {boolean} forward - which way the strip is heading now. Decides the side
 *   for a target that lies between the two pages in view, so it need not turn back.
 * @returns {{ slot: number, slots: Array<number|null> }} the target's slot, and
 *   where every page is parked for the slide
 */
export const planJump = (position, slots, to, forward) => {
  'worklet';
  const nearest = Math.round(position);
  const atPage = Math.abs(position - nearest) < AT_PAGE;
  let low = atPage ? nearest : Math.floor(position);
  let high = atPage ? nearest : Math.ceil(position);
  // Pulled past the first or the last page, the strip shows only one.
  if (slots.indexOf(low) === -1) low = high;
  if (slots.indexOf(high) === -1) high = low;
  const left = slots.indexOf(low);
  const right = slots.indexOf(high);

  let slot;
  if (to === left) {
    slot = low;
  } else if (to === right) {
    slot = high;
  } else {
    const isAfter = to > Math.max(left, right);
    const isBefore = to < Math.min(left, right);
    slot = isAfter || (!isBefore && forward) ? high + 1 : low - 1;
  }

  return {
    slot,
    slots: slots.map((current, index) => {
      if (index === to) return slot;
      return index === left || index === right ? current : null;
    }),
  };
};
