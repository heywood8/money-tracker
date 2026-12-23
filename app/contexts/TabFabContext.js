import React, { createContext, useCallback, useContext, useMemo, useState } from 'react';
import PropTypes from 'prop-types';

/**
 * The add button the tabs share.
 *
 * Each screen still renders its own <AddFAB />, but on the tabs listed here that
 * only says what the button should do there: the button itself is drawn once, by
 * <TabFabHost /> in the navigator, over the pages rather than inside one. Going
 * from one of these tabs to another leaves it standing where it is, and going
 * to a tab without one fades it.
 *
 * Any other place (a Settings sub-panel, an isolated render in a test) has no
 * shared button, and <AddFAB /> draws its own there.
 */
export const SHARED_FAB_TABS = ['Operations', 'Budget', 'Accounts'];

// Two contexts, so that a button changing re-renders the host alone and not the
// screens that registered it.
const TabFabControlContext = createContext(null);
const TabFabButtonsContext = createContext({});

export function TabFabProvider({ children }) {
  // tabKey → { visible, ...button }. A button that goes away keeps its entry,
  // marked not visible: it still has to look like itself while it fades.
  const [buttons, setButtons] = useState({});

  const register = useCallback((tabKey, button) => {
    setButtons((prev) => ({ ...prev, [tabKey]: { ...button, visible: true } }));
    return () => setButtons((prev) => ({
      ...prev,
      [tabKey]: { ...prev[tabKey], visible: false },
    }));
  }, []);
  const control = useMemo(() => ({ register }), [register]);

  return (
    <TabFabControlContext.Provider value={control}>
      <TabFabButtonsContext.Provider value={buttons}>
        {children}
      </TabFabButtonsContext.Provider>
    </TabFabControlContext.Provider>
  );
}

TabFabProvider.propTypes = { children: PropTypes.node };

export const useTabFabControl = () => useContext(TabFabControlContext);
export const useTabFabButtons = () => useContext(TabFabButtonsContext);
