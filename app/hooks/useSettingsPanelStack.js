import { useCallback, useMemo, useReducer } from 'react';

// The settings subpanel navigation, modelled as a stack instead of a flat
// (panel, step) pair.
//
// It used to be four independent state slots — `activeSubPanel`, `exportStep`,
// `importStep`, `notificationView` — and every question the screen asks about
// navigation ("can we go back?", "what's the title?", "what does the back arrow
// do?", "what renders?") was answered by its own chain of conditionals over all
// four. Adding a panel meant editing every chain, and forgetting one produced a
// silent bug in exactly one of the three back paths (header arrow, hardware
// back, swipe). The dead `import` → `'cloud'` step was one of those: it had no
// render branch and no back branch, so reaching it would have shown a blank
// panel with no way out.
//
// A stack answers all four questions from one place: the top entry is where the
// user is, and `length > 1` means there is somewhere to go back to.
//
// Entries are `{ panel, step, params }`. `step` is the panel's nested view, or
// `null` for panels that have none. `panel` is the same for the whole stack but
// for one case: a panel that sent the user to another one lies under it at its
// root step, so that back returns there. `params` carries whatever else describes
// *this* visit to the step; the header reads it for a title that a step name alone
// cannot give (the template editor is "New template" or "Edit template" depending
// on how it was opened).

// The step each panel starts on. A panel absent from this map has no nested
// steps and sits at `step: null` for its whole life.
export const PANEL_ROOT_STEP = {
  export: 'list',
  import: 'source',
  notificationProcessing: 'main',
  graphs: 'list',
};

export const EMPTY_STACK = [];

const rootEntry = (panel) => ({ panel, step: PANEL_ROOT_STEP[panel] ?? null, params: null });

export function settingsPanelStackReducer(stack, action) {
  switch (action.type) {
  // Open a panel from the settings list: the stack always starts fresh at that
  // panel's root step.
  case 'open':
    return [rootEntry(action.panel)];

  // Go from the open panel to another one, which back leaves for the first. Used
  // by the "set up Sheets export" CTA that dead-ends the Sheets import. The
  // first is kept at its root step only: a step of it may still be sliding away.
  case 'openOver':
    return [...stack.slice(0, 1), rootEntry(action.panel)];

  // The way back from such a panel.
  case 'closeOver':
    return selectIsOverPanel(stack) ? stack.slice(0, -1) : stack;

  // Step into a nested view of the current panel.
  case 'push':
    if (stack.length === 0) return stack;
    return [...stack, { panel: stack[stack.length - 1].panel, step: action.step, params: action.params ?? null }];

  // Replace the current view without deepening the stack — the step the user
  // lands on takes the place of the one they came from.
  case 'replace':
    if (stack.length === 0) return stack;
    return [
      ...stack.slice(0, -1),
      { panel: stack[stack.length - 1].panel, step: action.step, params: action.params ?? null },
    ];

  // Step back one level. Popping the last entry is not this reducer's call:
  // the screen dismisses the panel (with its slide-away animation) instead, so
  // a pop at depth 1 is a no-op. So is one at the root of a panel opened over
  // another: a late pop of a step that is already gone must not leave the panel.
  case 'pop':
    return stack.length > 1 && !selectIsOverPanel(stack) ? stack.slice(0, -1) : stack;

  // Close the subpanel entirely.
  case 'close':
    return EMPTY_STACK;

  default:
    return stack;
  }
}

export const selectPanel = (stack) => (stack.length ? stack[stack.length - 1].panel : null);
export const selectStep = (stack) => (stack.length ? stack[stack.length - 1].step : null);
export const selectParentStep = (stack) => (stack.length > 1 ? stack[stack.length - 2].step : null);
export const selectParams = (stack) => (stack.length ? stack[stack.length - 1].params : null);

// Whether the user is at the root of a panel that another one sent them to.
export const selectIsOverPanel = (stack) => (
  stack.length > 1 && stack[stack.length - 2].panel !== stack[stack.length - 1].panel
);

// Whether a back gesture should step up within the panel rather than dismiss it.
export const selectCanStepBack = (stack) => stack.length > 1;

// The step a panel is currently on, or its root step when the panel isn't open.
// Lets the screen read `stepOf('import')` wherever it used to read `importStep`,
// so the render body keeps working unchanged.
export const selectStepOf = (stack, panel) => (
  selectPanel(stack) === panel ? selectStep(stack) : (PANEL_ROOT_STEP[panel] ?? null)
);

export default function useSettingsPanelStack() {
  const [stack, dispatch] = useReducer(settingsPanelStackReducer, EMPTY_STACK);

  const open = useCallback((panel) => dispatch({ type: 'open', panel }), []);
  const openOver = useCallback((panel) => dispatch({ type: 'openOver', panel }), []);
  const closeOver = useCallback(() => dispatch({ type: 'closeOver' }), []);
  const push = useCallback((step, params) => dispatch({ type: 'push', step, params }), []);
  const replace = useCallback((step, params) => dispatch({ type: 'replace', step, params }), []);
  const pop = useCallback(() => dispatch({ type: 'pop' }), []);
  const close = useCallback(() => dispatch({ type: 'close' }), []);

  const panel = selectPanel(stack);
  const step = selectStep(stack);
  const canStepBack = selectCanStepBack(stack);
  const isOverPanel = selectIsOverPanel(stack);
  const parentStep = selectParentStep(stack);
  const params = selectParams(stack);

  const stepOf = useCallback((target) => selectStepOf(stack, target), [stack]);

  return useMemo(() => ({
    stack,
    panel,
    step,
    params,
    parentStep,
    canStepBack,
    isOverPanel,
    stepOf,
    open,
    openOver,
    closeOver,
    push,
    replace,
    pop,
    close,
  }), [stack, panel, step, params, parentStep, canStepBack, isOverPanel, stepOf, open, openOver, closeOver, push,
    replace, pop, close]);
}
