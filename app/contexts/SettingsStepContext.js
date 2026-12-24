import { createContext, useContext } from 'react';

const noop = () => {};

/**
 * What a nested step of a Settings panel (`SettingsStep`) needs from the screen
 * around it. The defaults let a panel render on its own, as in its tests.
 */
const SettingsStepContext = createContext({
  // The panel's own swipe, which waits for the step's.
  hostGesture: null,
  // A long operation is running: nothing may be swiped away.
  isLocked: false,
  // Takes `{ close, requestClose }` of a step that has opened and returns the
  // function that takes them back.
  registerStep: () => noop,
  // The step has started to slide away / is out of sight.
  onStepLeaving: noop,
  onStepClosed: noop,
  onUnsavedChange: noop,
});

export const useSettingsStepHost = () => useContext(SettingsStepContext);

export default SettingsStepContext;
