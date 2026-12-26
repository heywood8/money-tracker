import { useEffect, useState } from 'react';

/**
 * A scene that plays itself: a counter that goes from 0 to `delays.length`, waiting
 * `delays[n]` ms before step n + 1. It stands still while `isRunning` is false and goes
 * on from where it was.
 *
 * @param {number[]} delays
 * @param {Object} options
 * @param {boolean} options.isRunning
 * @param {boolean} [options.isInstant] Be at the end from the start (reduced motion).
 * @returns {number}
 */
const useTimedSteps = (delays, { isRunning, isInstant = false }) => {
  const [step, setStep] = useState(0);
  const last = delays.length;
  const delay = delays[step];
  useEffect(() => {
    if (!isRunning || isInstant || step >= last) return undefined;
    const timer = setTimeout(() => setStep(step + 1), delay);
    return () => clearTimeout(timer);
  }, [isRunning, isInstant, step, last, delay]);
  return isInstant ? last : step;
};

export default useTimedSteps;
