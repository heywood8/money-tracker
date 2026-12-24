/**
 * A nested step of a Settings panel: how it opens, the three ways it closes, and
 * what it tells the screen on the way.
 */

import React from 'react';
import { Text } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import { withSpring } from 'react-native-reanimated';
import { render, act } from '@testing-library/react-native';
import SettingsStep, { SettingsStepParent } from '../../../app/components/settings/SettingsStep';
import SettingsStepContext from '../../../app/contexts/SettingsStepContext';

jest.mock('../../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: { background: '#ffffff' } }),
}));
const mockAskToDiscard = jest.fn();
jest.mock('../../../app/hooks/useDiscardDialog', () => ({
  __esModule: true,
  default: () => mockAskToDiscard,
}));

const HIDDEN = { includeHiddenElements: true };

describe('SettingsStep', () => {
  const build = Gesture.Pan.getMockImplementation();
  let pans;
  let handle;
  let log;
  let host;

  beforeEach(() => {
    jest.clearAllMocks();
    pans = [];
    Gesture.Pan.mockImplementation(() => {
      const pan = build();
      pans.push(pan);
      return pan;
    });
    handle = null;
    log = [];
    host = {
      hostGesture: { name: 'panel' },
      isLocked: false,
      registerStep: (registered) => {
        handle = registered;
        return () => { handle = null; };
      },
      onStepLeaving: () => log.push('leaving'),
      onStepClosed: () => log.push('popped'),
      onUnsavedChange: jest.fn(),
    };
  });

  afterEach(() => {
    Gesture.Pan.mockImplementation(build);
  });

  const setup = (props = {}) => render(
    <SettingsStepContext.Provider value={host}>
      <SettingsStep testID="step" onClosed={() => log.push('cleaned')} {...props}>
        <Text>content</Text>
      </SettingsStep>
    </SettingsStepContext.Provider>,
  );

  const swipeAway = () => act(async () => {
    const pan = pans.at(-1);
    pan.onStart.mock.calls[0][0]({ x: 0, translationX: 0 });
    pan.onEnd.mock.calls[0][0]({ x: 0, translationX: 2000, velocityX: 0 });
  });

  it('pops the stack once it is out of sight, and only then drops what it showed', async () => {
    await setup();
    let land;
    withSpring.mockImplementationOnce((value, _config, onEnd) => { land = onEnd; return value; });

    await act(async () => { handle.close(); });
    expect(log).toEqual(['leaving']);

    await act(async () => { land(true); });
    expect(log).toEqual(['leaving', 'popped', 'cleaned']);
  });

  it('closes once however many times it is asked to', async () => {
    await setup();
    withSpring.mockImplementationOnce((value) => value);

    await act(async () => {
      handle.requestClose();
      handle.requestClose();
      handle.close();
    });

    expect(log).toEqual(['leaving']);
  });

  it('leaves with the finger, ahead of the panel it lies in', async () => {
    await setup();
    expect(pans.at(-1).blocksExternalGesture).toHaveBeenCalledWith(host.hostGesture);

    await swipeAway();

    expect([...log].sort()).toEqual(['cleaned', 'leaving', 'popped']);
  });

  it('stays while a long operation runs', async () => {
    host.isLocked = true;
    await setup();
    await swipeAway();

    expect(log).toEqual([]);
  });

  it.each([
    ['going back', () => act(async () => { handle.requestClose(); })],
    ['a swipe', () => swipeAway()],
  ])('asks on %s before it drops unsaved input', async (_name, leave) => {
    await setup({ isDirty: true });
    expect(host.onUnsavedChange).toHaveBeenLastCalledWith(true);

    await leave();
    expect(mockAskToDiscard).toHaveBeenCalledTimes(1);
    expect(log).toEqual([]);

    await act(async () => { mockAskToDiscard.mock.calls[0][0](); });
    expect(log).toEqual(['leaving', 'popped', 'cleaned']);
    expect(host.onUnsavedChange).toHaveBeenLastCalledWith(false);
  });

  it('does not ask when its input has been saved', async () => {
    await setup({ isDirty: true });
    await act(async () => { handle.close(); });

    expect(mockAskToDiscard).not.toHaveBeenCalled();
    expect(log).toEqual(['leaving', 'popped', 'cleaned']);
  });

  it('does not pop a stack that went away while it was sliding', async () => {
    const { unmount } = await setup();
    let land;
    withSpring.mockImplementationOnce((value, _config, onEnd) => { land = onEnd; return value; });
    await act(async () => { handle.close(); });

    await unmount();
    await act(async () => { land(true); });

    expect(log).toEqual(['leaving']);
  });

  it('hides the step under it from taps and screen readers', async () => {
    const { queryByText, rerender } = await render(
      <SettingsStepParent isCovered><Text>parent</Text></SettingsStepParent>,
    );
    expect(queryByText('parent')).toBeNull();
    expect(queryByText('parent', HIDDEN)).toBeTruthy();

    await rerender(<SettingsStepParent isCovered={false}><Text>parent</Text></SettingsStepParent>);
    expect(queryByText('parent')).toBeTruthy();
  });
});
