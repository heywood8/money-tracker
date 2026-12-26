import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import PropTypes from 'prop-types';

/**
 * Whether the tour is being shown again to someone who has the app already. It covers the
 * whole app, tab bar included, so TourHost draws it from App.js and the settings only ask
 * for it. (The first launch is not this: see OnboardingScreen.)
 *
 * Two contexts, so that the row that opens it does not render when it opens. Without the
 * provider (an isolated render in a test) the actions do nothing.
 */
const noop = () => {};
const TourStateContext = createContext(false);
const TourActionsContext = createContext({ openTour: noop, closeTour: noop });

export const TourProvider = ({ children }) => {
  const [isOpen, setIsOpen] = useState(false);
  const openTour = useCallback(() => setIsOpen(true), []);
  const closeTour = useCallback(() => setIsOpen(false), []);
  const actions = useMemo(() => ({ openTour, closeTour }), [openTour, closeTour]);
  return (
    <TourActionsContext.Provider value={actions}>
      <TourStateContext.Provider value={isOpen}>
        {children}
      </TourStateContext.Provider>
    </TourActionsContext.Provider>
  );
};

TourProvider.propTypes = { children: PropTypes.node };

export const useTourState = () => useContext(TourStateContext);

/** Stable `{ openTour, closeTour }`. */
export const useTourActions = () => useContext(TourActionsContext);
