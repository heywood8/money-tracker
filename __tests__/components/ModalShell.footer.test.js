import React from 'react';
import { Text } from 'react-native';
import { render, fireEvent, act } from '@testing-library/react-native';
import ModalShell from '../../app/components/ModalShell';
import { __setReduceMotionForTests } from '../../app/utils/reducedMotion';

jest.mock('../../app/components/ModalBlurOverlay', () => () => null);

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      text: '#000', mutedText: '#888', border: '#ddd', primary: '#6200ee', card: '#fff', delete: '#f00',
    },
  }),
}));

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (k) => k }),
}));

const setup = (props = {}) => render(
  <ModalShell visible title="Title" onDismiss={jest.fn()} onCancel={jest.fn()} {...props}>
    <Text>body</Text>
  </ModalShell>,
);

describe('ModalShell footer', () => {
  beforeEach(() => {
    __setReduceMotionForTests(true);
  });

  afterEach(() => {
    __setReduceMotionForTests(false);
  });

  it('shows the Cancel / Save row without a footer', async () => {
    const { getByText, queryByText } = await setup({ onSave: jest.fn() });

    expect(getByText('cancel')).toBeTruthy();
    expect(getByText('save')).toBeTruthy();
    expect(queryByText('custom footer')).toBeNull();
  });

  it('replaces the Cancel / Save row with a footer node', async () => {
    const { getByText, queryByText } = await setup({
      onSave: jest.fn(),
      footer: <Text>custom footer</Text>,
    });

    expect(getByText('custom footer')).toBeTruthy();
    expect(queryByText('cancel')).toBeNull();
    expect(queryByText('save')).toBeNull();
  });

  it('hands a function footer a dismiss that plays the exit and then calls onCancel', async () => {
    const onCancel = jest.fn();
    const { getByText } = await setup({
      onCancel,
      footer: (dismiss) => <Text onPress={dismiss}>custom footer</Text>,
    });

    await act(async () => { fireEvent.press(getByText('custom footer')); });

    expect(onCancel).toHaveBeenCalledTimes(1);
  });
});
