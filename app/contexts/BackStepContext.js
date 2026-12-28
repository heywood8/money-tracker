import { createContext, useContext, useEffect, useRef, useState } from 'react';

/**
 * Lets something deep inside a sheet or a card take the system back for a level of its
 * own, without its host knowing about it: the category grid leaves the folder it is in
 * before the sheet around it closes.
 *
 * The host is whoever hears the system back there (`BottomSheet`, a `Modal`, a card with
 * its own `BackHandler`). It keeps the steps (`useBackSteps`), hands `register` down
 * through `BackStepProvider`, and asks `stepBack()` before it does anything else.
 *
 * With no host around, or a null one, nothing is registered.
 */
const BackStepContext = createContext(null);

export const BackStepProvider = BackStepContext.Provider;

/** What the host around provides, for passing on or holding back. */
export const useBackStepHost = () => useContext(BackStepContext);

const createBackSteps = () => {
  let steps = [];
  return {
    register: (step) => {
      steps = [...steps, step];
      return () => { steps = steps.filter((other) => other !== step); };
    },
    // Undoes the newest step. False means there was none, and back is the host's.
    stepBack: () => {
      const step = steps.at(-1);
      if (!step) return false;
      step();
      return true;
    },
  };
};

/**
 * For a host.
 * @returns {{ register: (step: () => void) => (() => void), stepBack: () => boolean }}
 */
export const useBackSteps = () => useState(createBackSteps)[0];

/**
 * Take the system back while `isActive`.
 *
 * @param {boolean} isActive there is a level to leave
 * @param {() => void} onBack leaves it
 */
export const useBackStep = (isActive, onBack) => {
  const register = useBackStepHost();
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;
  useEffect(() => {
    if (!isActive || !register) return undefined;
    return register(() => onBackRef.current());
  }, [isActive, register]);
};
