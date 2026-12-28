import React from 'react';
import { Text, StyleSheet } from 'react-native';
import { render, fireEvent, act, within } from '@testing-library/react-native';
import ModalShell from '../../app/components/ModalShell';

jest.mock('../../app/components/ModalBlurOverlay', () => () => null);

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      text: '#000', mutedText: '#888', border: '#ddd', primary: '#6200ee', card: '#fff', delete: '#f00', destructive: '#f00',
      primaryFill: '#4fd1a1', onPrimaryFill: '#04261a',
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
  it('shows the Cancel / Save row without a footer', async () => {
    const { getByText, queryByText } = await setup({ onSave: jest.fn() });

    expect(getByText('cancel')).toBeTruthy();
    expect(getByText('save')).toBeTruthy();
    expect(queryByText('custom footer')).toBeNull();
  });

  it('writes Save in the colour made for the accent fill', async () => {
    const { getByText } = await setup({ onSave: jest.fn() });
    expect(StyleSheet.flatten(getByText('save').props.style).color).toBe('#04261a');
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

  it('says an error over the buttons, outside the body, and aloud', async () => {
    const { getByTestId, queryByTestId, rerender } = await setup({ onSave: jest.fn(), error: 'wrong', errorTestID: 'why' });
    expect(getByTestId('why').props.children).toBe('wrong');
    expect(getByTestId('modal-shell-error').props.accessibilityLiveRegion).toBe('polite');
    expect(within(getByTestId('modal-shell-scroll')).queryByTestId('modal-shell-error')).toBeNull();

    await rerender(
      <ModalShell visible title="Title" onDismiss={jest.fn()} onCancel={jest.fn()} onSave={jest.fn()}>
        <Text>body</Text>
      </ModalShell>,
    );
    expect(queryByTestId('why')).toBeNull();
    // Stays, empty: a screen reader is told of a change in it, not of its own coming.
    expect(getByTestId('modal-shell-error')).toBeTruthy();
  });

  describe('divider above the footer', () => {
    const LINE = '#ddd'; // colors.border in the mock above
    const lineColor = (utils, testID) => {
      const style = StyleSheet.flatten(utils.getByTestId(testID).props.style);
      return style.borderTopColor;
    };
    // Sizes the scroll area and its content the way the native side reports them.
    const measure = async (utils, { viewport, content }) => {
      const scroll = utils.getByTestId('modal-shell-scroll');
      await fireEvent(scroll, 'layout', { nativeEvent: { layout: { height: viewport } } });
      await fireEvent(scroll, 'contentSizeChange', 300, content);
    };

    it('keeps the line above Cancel / Save', async () => {
      const utils = await setup({ onSave: jest.fn() });
      expect(lineColor(utils, 'modal-shell-actions')).toBe(LINE);
    });

    it('draws the line above a custom footer by default', async () => {
      const utils = await setup({ footer: <Text>custom footer</Text> });
      expect(lineColor(utils, 'modal-shell-footer')).toBe(LINE);
    });

    it('draws no line when footerDivider is false', async () => {
      const utils = await setup({ footer: <Text>custom footer</Text>, footerDivider: false });
      expect(lineColor(utils, 'modal-shell-footer')).toBe('transparent');
    });

    it('with footerDivider="auto", draws no line while the body fits', async () => {
      const utils = await setup({ footer: <Text>custom footer</Text>, footerDivider: 'auto' });
      expect(lineColor(utils, 'modal-shell-footer')).toBe('transparent');

      await measure(utils, { viewport: 300, content: 200 });
      expect(lineColor(utils, 'modal-shell-footer')).toBe('transparent');
    });

    it('with footerDivider="auto", draws the line only while the body overflows', async () => {
      const utils = await setup({ footer: <Text>custom footer</Text>, footerDivider: 'auto' });

      await measure(utils, { viewport: 300, content: 600 });
      expect(lineColor(utils, 'modal-shell-footer')).toBe(LINE);

      await measure(utils, { viewport: 300, content: 250 });
      expect(lineColor(utils, 'modal-shell-footer')).toBe('transparent');
    });

    it('keeps the line the same width either way, so showing it never resizes the body', async () => {
      const utils = await setup({ footer: <Text>custom footer</Text>, footerDivider: 'auto' });
      const width = () => StyleSheet.flatten(utils.getByTestId('modal-shell-footer').props.style).borderTopWidth;
      const before = width();

      await measure(utils, { viewport: 300, content: 600 });
      expect(width()).toBe(before);
    });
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
