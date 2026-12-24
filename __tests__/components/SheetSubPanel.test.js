import React from 'react';
import { Text } from 'react-native';
import { render } from '@testing-library/react-native';
import SheetSubPanel from '../../app/components/SheetSubPanel';

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: { card: '#ffffff' } }),
}));

const renderPanel = (props) => render(
  <SheetSubPanel testID="panel" gesture={{}} slideStyle={{}} {...props}>
    <Text>Pick one</Text>
  </SheetSubPanel>,
);

describe('SheetSubPanel', () => {
  it('shows what the host puts in it and takes taps', async () => {
    const { getByText, getByTestId } = await renderPanel();
    expect(getByText('Pick one')).toBeTruthy();
    expect(getByTestId('panel').props.pointerEvents).toBe('auto');
  });

  it('takes no taps on its way out', async () => {
    const { getByTestId } = await renderPanel({ isClosing: true });
    expect(getByTestId('panel').props.pointerEvents).toBe('none');
  });

  // `fireEvent` does not negotiate the touch, so this checks the claim itself.
  it('claims a tap between its rows, so it does not reach the backdrop', async () => {
    const { getByTestId } = await renderPanel();
    expect(getByTestId('panel').props.onStartShouldSetResponder()).toBe(true);
  });
});
