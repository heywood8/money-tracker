import React from 'react';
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

  it('does not fire on mount', async () => {
    await render(<AddFAB testID="fab" onPress={jest.fn()} />);

    expect(haptics.tapLight).not.toHaveBeenCalled();
  });
});
