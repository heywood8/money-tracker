/**
 * The way back from a jump: a tap that took the user somewhere else, to another tab
 * (a budget line's operations) or to another search ("Find by" in an operation's menu).
 *
 * The tabs keep no history: back on any of them leads to Operations, and there it
 * closes the app. So whoever makes a jump leaves a step here, and system back undoes
 * the steps, newest first, before it does anything else (see SimpleTabs).
 *
 * The steps belong to the tab the jump led to. Once the user goes to another tab on
 * their own, by the bar or a swipe, or a notification takes them, there is nothing left
 * to go back to: the navigator clears the trail.
 */
let steps = [];

/**
 * @param {object} step
 * @param {string} [step.tab]  The tab the jump was made from, if it was another one.
 * @param {() => boolean} [step.undo]  Puts back what the jump changed. False means there
 *   was nothing left to put back, and the step before this one is taken instead.
 */
export const pushReturn = (step) => { steps = [...steps, step]; };

export const clearReturns = () => { steps = []; };

/**
 * Undo the last jump that still can be.
 * @returns {{ tab?: string } | null} the step undone, or null with nothing to go back to
 */
export const takeReturn = () => {
  while (steps.length > 0) {
    const step = steps.at(-1);
    steps = steps.slice(0, -1);
    if (!step.undo || step.undo()) return step;
  }
  return null;
};
