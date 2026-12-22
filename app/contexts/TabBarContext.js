import { createContext, useContext, useEffect } from 'react';

/**
 * Lets a full-screen form inside a tab take the bottom tab bar away while it is
 * open, the way Telegram drops its tab bar on a nested screen: the form's own
 * Cancel / Save then sit at the bottom edge instead of on top of the bar.
 *
 * Three contexts, all provided by SimpleTabs:
 *   - the control, `requestHide(tabKey)` and `claimFade(tabKey)`, each of which
 *     returns its own release;
 *   - the state, the bar's measured height and the open requests per tab, read
 *     by the fade behind the bar (see TabBarFade);
 *   - the slot, the key of the tab page a component is rendered in, so a screen
 *     that is reused in more than one place (Accounts is both a tab and a
 *     Settings sub-panel) asks for the right tab without being told.
 *
 * The request is per tab: the bar is hidden only while the tab that asked is the
 * one on screen. A deep link that switches tabs under an open form brings the
 * bar back there, and it goes away again when the user returns to the form.
 *
 * Outside the navigator (an isolated render in a test) the control and the slot
 * are null and the hook does nothing.
 */
export const TabBarControlContext = createContext(null);
export const TabBarStateContext = createContext({ barHeight: 0, hideRequests: {}, fadeClaims: {} });
export const TabSlotContext = createContext(null);

export const TabBarControlProvider = TabBarControlContext.Provider;
export const TabBarStateProvider = TabBarStateContext.Provider;
export const TabSlotProvider = TabSlotContext.Provider;

/**
 * Hide the bottom tab bar while `hidden` is true and this component's tab is
 * the one on screen. Released on unmount, so a form that disappears with its
 * screen never leaves the bar gone.
 *
 * @param {boolean} hidden
 */
export const useHideTabBar = (hidden) => {
  const control = useContext(TabBarControlContext);
  const tabKey = useContext(TabSlotContext);
  useEffect(() => {
    if (!hidden || !control || !tabKey) return undefined;
    return control.requestHide(tabKey);
  }, [hidden, control, tabKey]);
};
