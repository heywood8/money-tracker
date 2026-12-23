import React from 'react';
import { StyleSheet, Text } from 'react-native';
import { fireEvent, render } from '@testing-library/react-native';
import Tappable, { rippleColorFor } from '../../app/components/Tappable';
import IconButton from '../../app/components/IconButton';
import { useThemeColors } from '../../app/contexts/ThemeColorsContext';

const ROUNDED = { borderRadius: 12 };
const styleOf = (node) => StyleSheet.flatten(node.props.style);

describe('Tappable', () => {
  it('reports the tap', async () => {
    const onPress = jest.fn();
    const { getByTestId } = await render(<Tappable testID="row" onPress={onPress}><Text>Row</Text></Tappable>);
    await fireEvent.press(getByTestId('row'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('keeps the ripple inside its own shape', async () => {
    const { getByTestId } = await render(<Tappable testID="row" style={ROUNDED} />);
    expect(styleOf(getByTestId('row'))).toMatchObject({ borderRadius: 12, overflow: 'hidden' });
  });

  it('accepts a style that depends on the pressed state', async () => {
    const { getByTestId } = await render(
      <Tappable testID="row" style={({ pressed }) => ({ opacity: pressed ? 0.5 : 1 })} />,
    );
    expect(styleOf(getByTestId('row'))).toMatchObject({ opacity: 1, overflow: 'hidden' });
  });

  // The error screen can be drawn above the theme provider.
  it('renders without a theme', async () => {
    useThemeColors.mockReturnValueOnce(undefined);
    const { getByTestId } = await render(<Tappable testID="row" />);
    expect(getByTestId('row')).toBeTruthy();
  });
});

describe('rippleColorFor', () => {
  const colors = {
    ripple: 'rgba(0,0,0,0.08)',
    primaryFill: '#0062CC',
    onPrimaryFill: '#ffffff',
    destructive: '#c62828',
  };

  it('uses the theme ripple on an ordinary surface', () => {
    expect(rippleColorFor({ backgroundColor: '#fff' }, colors)).toBe(colors.ripple);
    expect(rippleColorFor(undefined, colors)).toBe(colors.ripple);
  });

  // The theme's 8% black cannot be seen on a dark fill, so a tap on Save looked ignored.
  it('uses the text colour on a solid accent or destructive fill', () => {
    expect(rippleColorFor([ROUNDED, { backgroundColor: '#0062CC' }], colors)).toBe('#ffffff40');
    expect(rippleColorFor({ backgroundColor: '#c62828' }, colors)).toBe('#ffffff40');
    expect(rippleColorFor(() => ({ backgroundColor: '#0062CC' }), colors)).toBe('#ffffff40');
  });

  it('has no colour to give without a theme', () => {
    expect(rippleColorFor({ backgroundColor: '#fff' }, undefined)).toBeUndefined();
  });
});

describe('IconButton', () => {
  it('is a button named by its label', async () => {
    const onPress = jest.fn();
    const { getByRole } = await render(<IconButton name="close" label="Close" onPress={onPress} />);
    await fireEvent.press(getByRole('button', { name: 'Close' }));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('is 48dp by default', async () => {
    const { getByTestId } = await render(<IconButton testID="b" name="close" label="Close" />);
    expect(styleOf(getByTestId('b'))).toMatchObject({ width: 48, height: 48 });
    expect(getByTestId('b').props.hitSlop).toBe(0);
  });

  it('extends a smaller button to 48dp by touch, not by layout', async () => {
    const { getByTestId } = await render(<IconButton testID="b" name="close" label="Close" box={32} />);
    expect(styleOf(getByTestId('b'))).toMatchObject({ width: 32, height: 32 });
    expect(getByTestId('b').props.hitSlop).toBe(8);
  });

  it('does not fire while disabled, and says so', async () => {
    const onPress = jest.fn();
    const { getByTestId } = await render(
      <IconButton testID="b" name="close" label="Close" onPress={onPress} disabled />,
    );
    await fireEvent.press(getByTestId('b'));
    expect(onPress).not.toHaveBeenCalled();
    expect(getByTestId('b').props.accessibilityState).toMatchObject({ disabled: true });
  });
});
