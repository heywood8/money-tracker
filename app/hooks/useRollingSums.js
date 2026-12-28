import { useLayoutEffect, useState } from 'react';
import { isReduceMotionEnabled } from '../utils/reducedMotion';

export const ROLL_DURATION = 300;

const between = (from, to, progress) => Object.fromEntries(
  Object.entries(to).map(([currency, amount]) => {
    const start = parseFloat(from[currency] ?? '0');
    // No currency has more than 2 decimals; the header rounds further where it needs to.
    return [currency, (start + (parseFloat(amount) - start) * progress).toFixed(2)];
  }),
);

/**
 * Sums that count up to their new value when it comes while `rolls` is set, and simply
 * change otherwise. The figures on the way are only for the eye; the last one is `sums`
 * itself.
 *
 * @param {Object<string, string>} sums - Currency code to amount
 * @param {boolean} rolls
 * @returns {Object<string, string>}
 */
export default function useRollingSums(sums, rolls) {
  const [roll, setRoll] = useState({ to: sums, from: null, shown: sums });
  let current = roll;
  // During the render, so that the new figure is never on the screen before its count.
  if (roll.to !== sums) {
    const counts = rolls && !isReduceMotionEnabled();
    current = { to: sums, from: counts ? roll.shown : null, shown: counts ? roll.shown : sums };
    setRoll(current);
  }

  const { from } = current;
  useLayoutEffect(() => {
    if (!from) return undefined;
    const startedAt = Date.now();
    let frame;
    const step = () => {
      const left = 1 - (Date.now() - startedAt) / ROLL_DURATION;
      const isOver = left <= 0;
      setRoll((prev) => (prev.to === sums
        ? { ...prev, shown: isOver ? sums : between(from, sums, 1 - left ** 3) }
        : prev));
      if (!isOver) frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, [from, sums]);

  return current.shown;
}
