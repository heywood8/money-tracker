import React from 'react';
import { Text } from 'react-native';
import { render, fireEvent, act, within } from '@testing-library/react-native';
import { withSpring } from 'react-native-reanimated';
import BottomSheet from '../../app/components/BottomSheet';
import ModalShell from '../../app/components/ModalShell';

jest.mock('../../app/components/ModalBlurOverlay', () => {
  const { View } = require('react-native');
  const { createElement } = require('react');
  const MockBlur = () => createElement(View, { testID: 'blur' });
  return MockBlur;
});

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      text: '#000', mutedText: '#888', border: '#ddd', primary: '#6200ee',
      card: '#fff', delete: '#f00',
    },
  }),
}));

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (k) => k }),
}));

const sheet = (props = {}) => (
  <BottomSheet
    visible
    onDismiss={jest.fn()}
    backdropLabel="backdrop"
    cardTestID="card"
    header={<Text>Title</Text>}
    {...props}
  >
    {props.children ?? <Text>body</Text>}
  </BottomSheet>
);

const press = (element) => act(async () => { fireEvent.press(element); });

// Springs that stay under way until the test lets them arrive.
let pending;
const holdSprings = () => {
  pending = [];
  withSpring.mockImplementation((value, _config, onEnd) => {
    pending.push(onEnd);
    return value;
  });
};
const arrive = () => act(async () => { pending[pending.length - 1]?.(true); });

describe('BottomSheet', () => {
  const defaultSpring = withSpring.getMockImplementation();

  afterEach(() => {
    withSpring.mockImplementation(defaultSpring);
  });

  it('renders nothing while closed', async () => {
    const { queryByText, queryByTestId } = await render(sheet({ visible: false }));
    expect(queryByText('body')).toBeNull();
    expect(queryByTestId('blur')).toBeNull();
  });

  it('takes the drag on the handle and the header, not on the body', async () => {
    const { getByTestId } = await render(sheet());
    const zone = within(getByTestId('sheet-drag-zone'));
    expect(zone.getByText('Title')).toBeTruthy();
    expect(zone.queryByText('body')).toBeNull();
  });

  it('closes on a tap on the backdrop, once it has left', async () => {
    holdSprings();
    const onDismiss = jest.fn();
    const { getByLabelText } = await render(sheet({ onDismiss }));
    await press(getByLabelText('backdrop'));
    expect(onDismiss).not.toHaveBeenCalled();
    await arrive();
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('stays open on a tap inside', async () => {
    const onDismiss = jest.fn();
    const { getByTestId } = await render(sheet({ onDismiss }));
    await press(getByTestId('card'));
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('closes on the system back', async () => {
    const onDismiss = jest.fn();
    const { getByTestId } = await render(sheet({ onDismiss }));
    await act(async () => { fireEvent(getByTestId('card'), 'requestClose'); });
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  // A host clears its state as it closes the sheet: the picker that forgets which
  // list it was showing would otherwise change under the user's eyes on the way out.
  it('leaves showing what it last showed', async () => {
    holdSprings();
    const { rerender, queryByText } = await render(sheet());
    await rerender(sheet({
      visible: false, header: <Text>Other title</Text>, children: <Text>other body</Text>,
    }));
    expect(queryByText('Title')).toBeTruthy();
    expect(queryByText('body')).toBeTruthy();
    expect(queryByText('other body')).toBeNull();

    await arrive();
    expect(queryByText('body')).toBeNull();
  });

  // A save keeps JS busy, so what waits for the end of the exit comes late.
  it('lifts the blur as soon as the host closes it', async () => {
    holdSprings();
    const { rerender, queryByText, queryByTestId } = await render(sheet());
    expect(queryByTestId('blur')).toBeTruthy();
    await rerender(sheet({ visible: false }));
    expect(queryByTestId('blur')).toBeNull();
    expect(queryByText('body')).toBeTruthy();
  });

  it('hands a function body a dismiss that calls back once the sheet has left', async () => {
    holdSprings();
    const onDone = jest.fn();
    const onDismiss = jest.fn();
    const { getByText } = await render(sheet({
      onDismiss,
      children: (dismiss) => <Text onPress={() => dismiss(onDone)}>done</Text>,
    }));
    await press(getByText('done'));
    expect(onDone).not.toHaveBeenCalled();
    await arrive();
    expect(onDone).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });
});

describe('ModalShell', () => {
  const setup = (props = {}) => render(
    <ModalShell visible title="Title" onDismiss={jest.fn()} onCancel={jest.fn()} {...props}>
      <Text>body</Text>
    </ModalShell>,
  );

  // Regression: the card's Pressable took the touch first, and the header drag
  // was never asked, so no sheet could be swiped away.
  it('can be dragged by its title', async () => {
    const { getByTestId } = await setup();
    expect(within(getByTestId('sheet-drag-zone')).getByText('Title')).toBeTruthy();
  });

  it('calls onCancel, not onDismiss, from Cancel', async () => {
    const onCancel = jest.fn();
    const onDismiss = jest.fn();
    const { getByText } = await setup({ onCancel, onDismiss });
    await press(getByText('cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onDismiss).not.toHaveBeenCalled();
  });

  it('holds Cancel until the host lets the sheet go', async () => {
    const onCancel = jest.fn();
    const confirmDismiss = jest.fn(() => true);
    const { getByText } = await setup({ onCancel, confirmDismiss });
    await press(getByText('cancel'));
    expect(confirmDismiss).toHaveBeenCalledTimes(1);
    expect(onCancel).not.toHaveBeenCalled();

    await act(async () => { confirmDismiss.mock.calls[0][0](); });
    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
