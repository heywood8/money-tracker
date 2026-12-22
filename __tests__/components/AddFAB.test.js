import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent } from '@testing-library/react-native';
import AddFAB from '../../app/components/AddFAB';
import * as haptics from '../../app/services/haptics';

jest.mock('../../app/services/haptics', () => ({
  selection: jest.fn(),
  tapLight: jest.fn(),
  success: jest.fn(),
  warning: jest.fn(),
  error: jest.fn(),
  longPress: jest.fn(),
}));

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      surface: '#FFFFFF', border: '#DDDDDD', text: '#000000',
      primaryFill: '#0057B8', onPrimaryFill: '#FEFEFE',
    },
  }),
}));

describe('AddFAB', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it('taps lightly and then runs the host handler when pressed', async () => {
    const order = [];
    haptics.tapLight.mockImplementation(() => order.push('haptic'));
    const onPress = jest.fn(() => order.push('press'));
    const { getByTestId } = await render(<AddFAB testID="fab" onPress={onPress} />);

    await fireEvent.press(getByTestId('fab'));

    expect(haptics.tapLight).toHaveBeenCalledTimes(1);
    expect(onPress).toHaveBeenCalledTimes(1);
    expect(order).toEqual(['haptic', 'press']);
  });

  const fillOf = (node) => {
    for (let current = node; current; current = current.parent) {
      const { backgroundColor } = StyleSheet.flatten(current.props.style) || {};
      if (backgroundColor) return backgroundColor;
    }
    return undefined;
  };

  it('is filled with the accent while it adds', async () => {
    const { getByTestId } = await render(<AddFAB testID="fab" onPress={jest.fn()} />);

    expect(fillOf(getByTestId('fab'))).toBe('#0057B8');
  });

  it('is neutral while it closes', async () => {
    const { getByTestId } = await render(<AddFAB testID="fab" icon="close" onPress={jest.fn()} />);

    expect(fillOf(getByTestId('fab'))).toBe('#FFFFFF');
  });

  it('does not fire on mount', async () => {
    await render(<AddFAB testID="fab" onPress={jest.fn()} />);

    expect(haptics.tapLight).not.toHaveBeenCalled();
  });
});
