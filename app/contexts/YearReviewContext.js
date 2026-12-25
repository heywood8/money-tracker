import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import PropTypes from 'prop-types';

/**
 * What of the Year in Review is on screen: a year's story, the album of years, or
 * nothing.
 *
 * It opens from two tabs and covers both of them with the tab bar, so it belongs
 * to neither: YearReviewHost draws it over the whole app (see App.js), and a
 * screen only asks for it. The state and the actions are separate contexts, so a
 * screen that can open a story does not render when one opens.
 *
 * Without the provider (an isolated render in a test) the actions do nothing.
 */
const noop = () => {};
const YearReviewStateContext = createContext(null);
const YearReviewActionsContext = createContext({
  openStory: noop, openAlbum: noop, close: noop, leave: noop,
});

export const YearReviewProvider = ({ children }) => {
  // { screen: 'story' | 'album', year, currency, fromAlbum } or null.
  const [shown, setShown] = useState(null);

  const openStory = useCallback(({ year, currency }) => setShown((current) => ({
    screen: 'story', year, currency, fromAlbum: current?.screen === 'album',
  })), []);
  const openAlbum = useCallback(({ currency }) => setShown({ screen: 'album', currency }), []);
  const close = useCallback(() => setShown((current) => (
    // A story opened from the album goes back to it.
    current?.fromAlbum ? { screen: 'album', currency: current.currency } : null
  )), []);

  // All the way out: something outside the app has sent the user to a tab.
  const leave = useCallback(() => setShown(null), []);

  const actions = useMemo(
    () => ({ openStory, openAlbum, close, leave }),
    [openStory, openAlbum, close, leave],
  );

  return (
    <YearReviewActionsContext.Provider value={actions}>
      <YearReviewStateContext.Provider value={shown}>
        {children}
      </YearReviewStateContext.Provider>
    </YearReviewActionsContext.Provider>
  );
};

YearReviewProvider.propTypes = { children: PropTypes.node };

/** What is shown, or null. Re-renders the caller whenever it changes. */
export const useYearReviewState = () => useContext(YearReviewStateContext);

/** Stable `{ openStory, openAlbum, close, leave }`. */
export const useYearReviewActions = () => useContext(YearReviewActionsContext);
