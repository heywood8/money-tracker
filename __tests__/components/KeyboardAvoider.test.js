import React from 'react';
import { act, render } from '@testing-library/react-native';
import { Keyboard, Text, TextInput } from 'react-native';
import { useAnimatedStyle } from 'react-native-reanimated';
import KeyboardAvoider from '../../app/components/KeyboardAvoider';

// The module itself: an `import *` of a mock is a copy, and a spy on it is never called.
const safeArea = require('react-native-safe-area-context');

let show;
let isInside;

beforeEach(() => {
  isInside = true;
  jest.spyOn(safeArea,'useSafeAreaInsets').mockReturnValue({ top: 0, bottom: 24, left: 0, right: 0 });
  jest.spyOn(Keyboard, 'addListener').mockImplementation((event, handler) => {
    if (event === 'keyboardDidShow') show = handler;
    return { remove: jest.fn() };
  });
  jest.spyOn(TextInput.State, 'currentlyFocusedInput').mockReturnValue({
    measureLayout: (_container, onDone, onFail) => (isInside ? onDone(0, 0, 0, 0) : onFail()),
  });
});

afterEach(() => jest.restoreAllMocks());

// The mock does not run the worklet: read it the way the UI thread would.
const room = () => useAnimatedStyle.mock.calls.at(-1)[0]().paddingBottom;
const setup = async (props) => {
  await render(<KeyboardAvoider {...props}><Text>Form</Text></KeyboardAvoider>);
  await act(async () => { show({ endCoordinates: { height: 312 } }); });
};

describe('KeyboardAvoider', () => {
  it('ends above the keyboard, the strip of the navigation bar included', async () => {
    await setup();
    expect(room()).toBe(312 + 24);
  });

  it('leaves that strip to a footer that has the inset already', async () => {
    await setup({ hasFooter: true });
    expect(room()).toBe(312);
  });

  it('stays as it is when the field is on another screen', async () => {
    isInside = false;
    await setup();
    expect(room()).toBe(0);
  });
});
