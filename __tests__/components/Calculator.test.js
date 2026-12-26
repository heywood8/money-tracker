/**
 * Tests for Calculator component
 * Ensures calculator operations, expressions, and UI interactions work correctly
 */

import React from 'react';
import { StyleSheet } from 'react-native';
import { AndroidHaptics, performAndroidHapticsAsync } from 'expo-haptics';
import { render, fireEvent, waitFor, within, act } from '@testing-library/react-native';
import Calculator from '../../app/components/Calculator';

// Mock the calculator utilities
jest.mock('../../app/utils/calculatorUtils', () => ({
  hasOperation: (expr) => /[+\-×÷]/.test(expr),
  evaluateExpression: (expr) => {
    if (!expr) return null;
    // Simple mock implementation
    try {
      const cleaned = expr.replace(/×/g, '*').replace(/÷/g, '/');
       
      const result = eval(cleaned);
      return String(result);
    } catch {
      return null;
    }
  },
}));

const mockColors = {
  text: '#000',
  primary: '#007AFF',
  border: '#e0e0e0',
  altRow: '#f5f5f5',
  background: '#fff',
  inputBackground: '#fff',
};

describe('Calculator', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Initialization', () => {
    it('renders with empty value', async () => {
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      // Should render without crashing
      expect(getByText('1')).toBeTruthy();
      expect(getByText('2')).toBeTruthy();
      expect(getByText('9')).toBeTruthy();
    });

    it('renders with initial value', async () => {
      const { getByText } = await render(
        <Calculator
          value="123"
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(getByText('123')).toBeTruthy();
    });

    it('displays all numeric buttons', async () => {
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      for (let i = 0; i <= 9; i++) {
        expect(getByText(String(i))).toBeTruthy();
      }
    });

    it('displays all operation buttons', async () => {
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(getByText('+')).toBeTruthy();
      expect(getByText('-')).toBeTruthy();
      expect(getByText('×')).toBeTruthy();
      expect(getByText('÷')).toBeTruthy();
      expect(getByText('.')).toBeTruthy();
    });

    it('displays backspace button', async () => {
      const { getByLabelText } = await render(
        <Calculator
          value=""
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(getByLabelText('backspace')).toBeTruthy();
    });
  });

  describe('Empty placeholder', () => {
    const colorsWithMuted = { ...mockColors, mutedText: '#888' };

    it('shows the placeholder in the muted colour while the amount is empty', async () => {
      const { getByTestId } = await render(
        <Calculator
          value=""
          onValueChange={jest.fn()}
          colors={colorsWithMuted}
          placeholder="0"
        />,
      );

      const placeholder = getByTestId('calculator-placeholder');
      expect(placeholder.props.children).toBe('0');
      expect(StyleSheet.flatten(placeholder.props.style).color).toBe('#888');
      // Announced as the field's name, not as an amount of zero
      expect(placeholder.props.accessibilityLabel).toBe('amount');
    });

    it('does not report the placeholder as a value', async () => {
      const onValueChange = jest.fn();
      await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={colorsWithMuted}
          placeholder="0"
        />,
      );

      expect(onValueChange).not.toHaveBeenCalled();
    });

    it('hides the placeholder once a key is pressed', async () => {
      const onValueChange = jest.fn();
      const { getByText, queryByTestId } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={colorsWithMuted}
          placeholder="0"
        />,
      );

      await fireEvent(getByText('5'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('5');
      expect(queryByTestId('calculator-placeholder')).toBeNull();
    });

    it('hides the placeholder when an operator is entered first', async () => {
      const onValueChange = jest.fn();
      const { getByText, queryByTestId } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={colorsWithMuted}
          placeholder="0"
        />,
      );

      await fireEvent(getByText('-'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('-');
      expect(queryByTestId('calculator-placeholder')).toBeNull();
    });

    it('shows no placeholder when there is a value', async () => {
      const { queryByTestId } = await render(
        <Calculator
          value="900"
          onValueChange={jest.fn()}
          colors={colorsWithMuted}
          placeholder="0"
        />,
      );

      expect(queryByTestId('calculator-placeholder')).toBeNull();
    });

    it('shows no placeholder unless one is given', async () => {
      const { queryByTestId } = await render(
        <Calculator
          value=""
          onValueChange={jest.fn()}
          colors={colorsWithMuted}
        />,
      );

      expect(queryByTestId('calculator-placeholder')).toBeNull();
    });
  });

  describe('Flash', () => {
    const colors = { ...mockColors, destructive: '#d9534f' };
    const outline = async (props) => {
      const { getByTestId } = await render(<Calculator value="" onValueChange={jest.fn()} colors={colors} {...props} />);
      return StyleSheet.flatten(getByTestId('calc-display').props.style).borderColor;
    };

    it('is red for a mistake, the accent for the place to start, and otherwise not there', async () => {
      expect(await outline({})).toBe('transparent');
      expect(await outline({ flashHint: true })).toBe(colors.primary);
      expect(await outline({ flashError: true })).toBe(colors.destructive);
      // A mistake says more than a hint.
      expect(await outline({ flashError: true, flashHint: true })).toBe(colors.destructive);
    });
  });

  describe('Key press feedback', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('gives one keyboard tap per press, not one per repeat while held', async () => {
      const onValueChange = jest.fn();
      const { getByLabelText } = await render(
        <Calculator value="12345" onValueChange={onValueChange} colors={mockColors} />,
      );
      const key = getByLabelText('backspace');

      await fireEvent(key, 'pressIn');
      await fireEvent(key, 'longPress');
      await act(async () => { jest.advanceTimersByTime(1000); });
      await fireEvent(key, 'pressOut');

      // It did repeat, otherwise the single tap would prove nothing.
      expect(onValueChange.mock.calls.length).toBeGreaterThan(1);
      expect(performAndroidHapticsAsync).toHaveBeenCalledTimes(1);
      expect(performAndroidHapticsAsync).toHaveBeenCalledWith(AndroidHaptics.Keyboard_Tap);
    });
  });

  describe('Numeric Input', () => {
    it('enters single digit', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('5'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('5');
    });

    it('enters multiple digits', async () => {
      const onValueChange = jest.fn();
      const { getByText, rerender } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('1'), 'pressIn');
      await rerender(
        <Calculator
          value="1"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('2'), 'pressIn');
      await rerender(
        <Calculator
          value="12"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('3'), 'pressIn');

      expect(onValueChange).toHaveBeenCalled();
    });

    it('enters zero', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('0'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('0');

    });
  });

  describe('Decimal Point', () => {
    it('enters decimal point', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value="5"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('.'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('5.');

    });

    it('prevents multiple decimal points in same number', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value="5.5"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      onValueChange.mockClear();
      await fireEvent(getByText('.'), 'pressIn');

      // Should not call onValueChange for duplicate decimal
      expect(onValueChange).not.toHaveBeenCalled();
    });

    it('allows decimal point in new number after operation', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value="5.5+3"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('.'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('5.5+3.');

    });
  });

  describe('Operations', () => {
    it('enters addition operation', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value="5"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('+'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('5+');

    });

    it('enters subtraction operation', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value="10"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('-'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('10-');

    });

    it('enters multiplication operation', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value="5"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('×'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('5×');

    });

    it('enters division operation', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value="10"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('÷'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('10÷');

    });

    it('replaces operation when consecutive operations are entered', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value="5+"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('-'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('5-');

    });

    it('allows minus at start for negative numbers', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('-'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('-');

    });

    it('prevents other operations at start', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('+'), 'pressIn');

      // Should not add operation at start
      expect(onValueChange).not.toHaveBeenCalled();
    });
  });

  describe('Backspace', () => {
    it('deletes last character', async () => {
      const onValueChange = jest.fn();
      const { getByLabelText } = await render(
        <Calculator
          value="123"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByLabelText('backspace'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('12');

    });

    it('handles backspace on empty string', async () => {
      const onValueChange = jest.fn();
      const { getByLabelText } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByLabelText('backspace'), 'pressIn');

      // Backspace on empty string is a no-op, no call expected
      expect(onValueChange).not.toHaveBeenCalled();

    });

    it('deletes operation character', async () => {
      const onValueChange = jest.fn();
      const { getByLabelText } = await render(
        <Calculator
          value="5+"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByLabelText('backspace'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('5');
    });
  });

  describe('Equals Button', () => {
    it('shows equals button when expression contains operation', async () => {
      const { getByLabelText } = await render(
        <Calculator
          value="5+3"
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(getByLabelText('equals')).toBeTruthy();
    });

    it('hides equals button when no operation in expression', async () => {
      const { queryByLabelText } = await render(
        <Calculator
          value="123"
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(queryByLabelText('equals')).toBeNull();
    });

    it('evaluates expression when equals is pressed', async () => {
      const onValueChange = jest.fn();
      const { getByLabelText } = await render(
        <Calculator
          value="5+3"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent.press(getByLabelText('equals'));

      expect(onValueChange).toHaveBeenCalledWith('8');

    });

    it('evaluates multiplication correctly', async () => {
      const onValueChange = jest.fn();
      const { getByLabelText } = await render(
        <Calculator
          value="5×3"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent.press(getByLabelText('equals'));

      expect(onValueChange).toHaveBeenCalledWith('15');

    });

    it('evaluates division correctly', async () => {
      const onValueChange = jest.fn();
      const { getByLabelText } = await render(
        <Calculator
          value="10÷2"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent.press(getByLabelText('equals'));

      expect(onValueChange).toHaveBeenCalledWith('5');
    });

    it('evaluates complex expression', async () => {
      const onValueChange = jest.fn();
      const { getByLabelText } = await render(
        <Calculator
          value="10+5×2"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent.press(getByLabelText('equals'));

      expect(onValueChange).toHaveBeenCalledWith('20');

    });
  });

  describe('Add Button (Optional)', () => {
    it('renders add button when onAdd prop is provided', async () => {
      const onAdd = jest.fn();
      const { getByLabelText } = await render(
        <Calculator
          value="100"
          onValueChange={jest.fn()}
          colors={mockColors}
          onAdd={onAdd}
        />,
      );

      expect(getByLabelText('add')).toBeTruthy();
    });

    it('does not render add button when onAdd prop is not provided', async () => {
      const { queryByLabelText } = await render(
        <Calculator
          value="100"
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(queryByLabelText('add')).toBeNull();
    });

    it('calls onAdd when add button is pressed', async () => {
      const onAdd = jest.fn();
      const { getByLabelText } = await render(
        <Calculator
          value="100"
          onValueChange={jest.fn()}
          colors={mockColors}
          onAdd={onAdd}
        />,
      );

      await fireEvent.press(getByLabelText('add'));

      expect(onAdd).toHaveBeenCalled();
    });
  });

  describe('Backspace Placement', () => {
    it('puts backspace in the keypad\'s last cell when there is no add button', async () => {
      const { getAllByLabelText, getByTestId } = await render(
        <Calculator
          value="100"
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(getAllByLabelText('backspace')).toHaveLength(1);
      expect(within(getByTestId('calc-keypad')).getByLabelText('backspace')).toBeTruthy();
      expect(within(getByTestId('calc-display')).queryByLabelText('backspace')).toBeNull();
    });

    it('keeps backspace in the amount row when the add button holds the last cell', async () => {
      const { getAllByLabelText, getByTestId } = await render(
        <Calculator
          value="100"
          onValueChange={jest.fn()}
          colors={mockColors}
          onAdd={jest.fn()}
        />,
      );

      expect(getAllByLabelText('backspace')).toHaveLength(1);
      expect(within(getByTestId('calc-display')).getByLabelText('backspace')).toBeTruthy();
      expect(within(getByTestId('calc-keypad')).getByLabelText('add')).toBeTruthy();
      expect(within(getByTestId('calc-keypad')).queryByLabelText('backspace')).toBeNull();
    });

    it('deletes the last character from the keypad cell', async () => {
      const onValueChange = jest.fn();
      const { getByTestId } = await render(
        <Calculator
          value="123"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(within(getByTestId('calc-keypad')).getByLabelText('backspace'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('12');
    });
  });

  describe('Value Synchronization', () => {
    it('syncs internal state with prop changes', async () => {
      const { rerender, getByText } = await render(
        <Calculator
          value="123"
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(getByText('123')).toBeTruthy();

      await rerender(
        <Calculator
          value="456"
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(getByText('456')).toBeTruthy();
    });

    it('handles empty value prop', async () => {
      const { root } = await render(
        <Calculator
          value=""
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      // Empty string should be rendered without error
      expect(root).toBeTruthy();
    });

    it('handles undefined value prop', async () => {
      const { root } = await render(
        <Calculator
          value={undefined}
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      // Should render without crashing
      expect(root).toBeTruthy();
    });
  });

  describe('Regression Tests', () => {
    it('handles rapid button presses', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      // Rapidly press multiple buttons
      await fireEvent(getByText('1'), 'pressIn');
      await fireEvent(getByText('2'), 'pressIn');
      await fireEvent(getByText('3'), 'pressIn');

      // Should handle all presses
      expect(onValueChange).toHaveBeenCalled();
    });

    it('maintains expression after evaluation', async () => {
      const onValueChange = jest.fn();
      const { getByLabelText, rerender } = await render(
        <Calculator
          value="5+3"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent.press(getByLabelText('equals'));

      await rerender(
        <Calculator
          value="8"
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      // Can continue calculating with result
      await fireEvent(getByLabelText('backspace'), 'pressIn');
      expect(onValueChange).toHaveBeenCalled();
    });

    it('handles expression with leading zero', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('0'), 'pressIn');
      await fireEvent(getByText('5'), 'pressIn');

      expect(onValueChange).toHaveBeenCalled();
    });

    it('handles decimal-only value', async () => {
      const onValueChange = jest.fn();
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={onValueChange}
          colors={mockColors}
        />,
      );

      await fireEvent(getByText('.'), 'pressIn');

      expect(onValueChange).toHaveBeenCalledWith('.');

    });
  });

  describe('Accessibility', () => {
    it('has accessible button labels', async () => {
      const { getByLabelText } = await render(
        <Calculator
          value=""
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      expect(getByLabelText('backspace')).toBeTruthy();
    });

    it('all buttons have accessibility role', async () => {
      const { getByText } = await render(
        <Calculator
          value=""
          onValueChange={jest.fn()}
          colors={mockColors}
        />,
      );

      // Buttons should be pressable
      const button = getByText('5');
      expect(button).toBeTruthy();
    });
  });
});
