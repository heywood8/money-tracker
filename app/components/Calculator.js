import React, { useState, useEffect, useCallback, useMemo, memo, useRef } from 'react';
import { View, Text, Pressable, StyleSheet, ActivityIndicator } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import Tappable from './Tappable';
import { BORDER_RADIUS, FONT_SIZE, HEIGHTS, SPACING } from '../styles/designTokens';
import { AMOUNT_TEXT } from '../styles/componentStyles';
import { hasOperation as checkHasOperation, evaluateExpression as evalExpr } from '../utils/calculatorUtils';
import { groupAmountText } from '../utils/groupedAmount';
import { getDecimalPlaces } from '../services/currency';
import * as haptics from '../services/haptics';
import { useLocalization } from '../contexts/LocalizationContext';

/**
 * Calculator button component - Memoized for performance
 * Executes on press down and repeats during long holds
 */
const CalcButton = memo(({ value = '', onPress = () => {}, style = null, textStyle = null, icon = null, colors = {} }) => {
  const timeoutRef = useRef(null);
  const intervalRef = useRef(null);
  const isPressedRef = useRef(false);
  const intervalActiveRef = useRef(false);
  const stopRequestedRef = useRef(false);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
      if (intervalRef.current) clearInterval(intervalRef.current);
    };
  }, []);

  const clearTimers = useCallback(() => {
    // If interval is active, request stop instead of clearing directly
    if (intervalActiveRef.current) {
      stopRequestedRef.current = true;
      return;
    }

    // Normal release (for short presses)
    isPressedRef.current = false;

    // Clear timeout if exists
    if (timeoutRef.current) {
      clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    // Clear interval if exists
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  // Press down - execute immediately for instant feedback
  const handlePressIn = useCallback(() => {
    isPressedRef.current = true;
    intervalActiveRef.current = false; // Reset interval flag
    stopRequestedRef.current = false; // Reset stop flag
    // Once per press: a held key that repeats does not buzz on every repeat.
    haptics.keyPress();
    // Execute immediately on press down
    onPress(value);
  }, [onPress, value]);

  // Long press - start repeating after 500ms hold
  const handleLongPress = useCallback(() => {
    // Mark interval as active - this blocks onPressOut from interfering
    intervalActiveRef.current = true;
    isPressedRef.current = true;

    // Clear any existing interval first
    if (intervalRef.current) {
      clearInterval(intervalRef.current);
      intervalRef.current = null;
    }

    // Execute once immediately when long press triggers
    onPress(value);

    // Safety counter to prevent infinite loop if onPressOut never fires
    let tickCount = 0;
    const maxTicks = 200; // 20 seconds max (200 * 100ms)

    // Start repeating - checks stopRequestedRef to know when to stop
    intervalRef.current = setInterval(() => {
      tickCount++;

      // Check if stop was requested (user released button)
      if (stopRequestedRef.current) {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        intervalActiveRef.current = false;
        stopRequestedRef.current = false;
        isPressedRef.current = false;
        return;
      }

      // Safety: auto-stop after max iterations
      if (tickCount >= maxTicks) {
        if (intervalRef.current) {
          clearInterval(intervalRef.current);
          intervalRef.current = null;
        }
        intervalActiveRef.current = false;
        isPressedRef.current = false;
        return;
      }

      // Execute the action
      onPress(value);
    }, 100); // Repeat every 100ms
  }, [onPress, value]);

  const buttonStyle = useMemo(() => [
    styles.button,
    style,
  ], [style]);

  const finalTextStyle = useMemo(() => [
    styles.buttonText,
    textStyle,
  ], [textStyle]);

  return (
    <Pressable
      style={({ pressed }) => [
        buttonStyle,
        pressed && [styles.buttonPressed, { backgroundColor: colors.selected }],
      ]}
      onPressIn={handlePressIn}
      onLongPress={handleLongPress}
      onPressOut={clearTimers}
      delayLongPress={500}
      unstable_pressDelay={0}
      android_disableSound={true}
      accessibilityRole="button"
      accessibilityLabel={value}
      testID={`calc-btn-${value}`}
    >
      {icon ? (
        <Icon name={icon} size={24} color={textStyle?.color || colors.text} />
      ) : (
        <Text style={finalTextStyle}>{value}</Text>
      )}
    </Pressable>
  );
});
CalcButton.displayName = 'CalcButton';

CalcButton.propTypes = {
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onPress: PropTypes.func,
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  textStyle: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  icon: PropTypes.string,
  colors: PropTypes.object,
};

/**
 * Calculator component for amount input
 * Features:
 * - Numeric keypad (0-9)
 * - Basic operations (+, -, x, %)
 * - Decimal point support
 * - Backspace: in the amount row next to the ✓ when `onAdd` is given (quick add),
 *   otherwise in the keypad's bottom-right cell, which would else be empty
 * - Shows "=" button when expression contains operations
 * - Evaluates expression and replaces with result
 * - Optional muted `placeholder` in the amount's place while nothing is typed
 *   (display only: it never becomes the value)
 */
export default function Calculator({ t = (key) => key, value = '', onValueChange = () => {}, colors, placeholder = '', onAdd = null, addDisabled = false, containerBackground = null, compact = false, currencyCode, currencyLabel = currencyCode, onCurrencyPress, flashError = false, flashHint = false }) {
  const { language } = useLocalization();
  const [expression, setExpression] = useState(value || '');
  const syncedFromPropRef = useRef(false);

  // Sync internal state with prop changes (only when prop changes, not when user types)
  useEffect(() => {
    syncedFromPropRef.current = true;
    setExpression(value || '');
  }, [value]);

  // Notify parent of expression changes (only for user-driven changes)
  // Skip notification if update came from prop sync (to prevent feedback loop)
  useEffect(() => {
    if (syncedFromPropRef.current) {
      syncedFromPropRef.current = false;
      return;
    }
    
    const propValue = value || '';
    if (expression !== propValue) {
      onValueChange(expression);
    }
  }, [expression, value, onValueChange]);

  // Check if expression contains a mathematical operation - Memoized
  const hasOperation = useMemo(() => checkHasOperation(expression), [expression]);

  // Get the last number in the expression - Memoized
  const getLastNumber = useCallback((expr) => {
    const match = expr.match(/[+\-×÷]?([0-9.]+)$/);
    return match ? match[1] : expr;
  }, []);

  // Handle button press - Wrapped with useCallback for performance
  const handlePress = useCallback((key) => {
    // Use functional setState to avoid stale closure issues during rapid updates
    setExpression((prevExpression) => {
      let newExpression = prevExpression;

      if (key === 'backspace') {
        newExpression = prevExpression.slice(0, -1);
      } else if (key === '=') {
        // Evaluate with the active currency's decimal places so pressing '='
        // yields the same amount the save path would compute (e.g. 3 decimals
        // for BHD/KWD, 0 for JPY) instead of the default 2.
        const result = evalExpr(prevExpression, getDecimalPlaces(currencyCode));
        if (result !== null) {
          newExpression = result;
        }
      } else if (key === '.') {
        // Only allow one decimal point per number
        const lastNumber = getLastNumber(prevExpression);
        if (!lastNumber.includes('.')) {
          newExpression = prevExpression + key;
        }
      } else if (['+', '-', '×', '÷'].includes(key)) {
        // Don't allow operation at the start (except minus for negative numbers)
        if (prevExpression.length === 0 && key !== '-') {
          return prevExpression; // No change
        }
        // Don't allow consecutive operations
        if (/[+\-×÷]$/.test(prevExpression)) {
          newExpression = prevExpression.slice(0, -1) + key;
        } else {
          newExpression = prevExpression + key;
        }
      } else {
        // Numeric key
        newExpression = prevExpression + key;
      }

      return newExpression;
    });
  }, [getLastNumber, currencyCode]);

  // Handle equals button press - Wrapped with useCallback
  const handleEqualsPress = useCallback(() => {
    handlePress('=');
  }, [handlePress]);

  // Memoize display text style
  const displayTextStyle = useMemo(() => [
    styles.displayText,
    { color: colors.text },
  ], [colors.text]);

  // Muted stand-in shown where the amount will appear, in the amount's own
  // font and size, until the first key press. Display only: the expression
  // (and therefore the value handed to the parent) stays empty.
  const placeholderTextStyle = useMemo(() => [
    styles.displayText,
    { color: colors.mutedText },
  ], [colors.mutedText]);

  const showPlaceholder = expression === '' && !!placeholder;

  // Memoize equals button text style
  const equalsButtonTextStyle = useMemo(() => [
    styles.equalsButtonText,
    { color: colors.text },
  ], [colors.text]);

  // Memoize button styles for better performance
  // Use a single background for all calculator buttons
  const buttonBackground = colors.calcButtonBackground || colors.inputBackground || colors.background;

  const sharedButtonStyle = useMemo(() => ({
    backgroundColor: buttonBackground,
    ...(compact && { height: 38 }),
  }), [buttonBackground, compact]);

  const operationTextStyle = useMemo(() => ({
    color: colors.mutedText,
    fontSize: FONT_SIZE.xxl,
    fontWeight: 'bold',
  }), [colors.mutedText]);

  const numberTextStyle = useMemo(() => ({
    color: colors.text,
    fontSize: FONT_SIZE.xl,
  }), [colors.text]);

  const decimalTextStyle = useMemo(() => ({
    color: colors.text,
    fontSize: FONT_SIZE.xxl,
    fontWeight: 'bold',
  }), [colors.text]);

  return (
    // Use provided containerBackground or fallback to altRow for compatibility
    <View style={[styles.container, compact && styles.containerCompact, { backgroundColor: containerBackground || colors.altRow }]}>
      {/* Display */}
      <View
        style={[
          styles.display,
          flashHint && { borderColor: colors.primary },
          flashError && { borderColor: colors.destructive },
        ]}
        testID="calc-display"
      >
        {onCurrencyPress ? (
          <Tappable
            onPress={onCurrencyPress}
            style={styles.currencyChip}
            accessibilityRole="button"
            accessibilityLabel={currencyCode}
          >
            <Text style={[styles.currencyChipText, { color: colors.text }]}>{currencyLabel}</Text>
            <Icon name="chevron-down" size={12} color={colors.mutedText} />
          </Tappable>
        ) : (
          <View style={styles.displayLeftSpacer} />
        )}
        {showPlaceholder ? (
          <Text
            style={placeholderTextStyle}
            numberOfLines={1}
            // Read as the field's name, not as an amount of zero.
            accessibilityLabel={t('amount')}
            testID="calculator-placeholder"
          >
            {placeholder}
          </Text>
        ) : (
          <Text style={displayTextStyle} numberOfLines={1}>
            {groupAmountText(expression, language)}
          </Text>
        )}
        <View style={styles.displayButtonsContainer}>
          {hasOperation && (
            <Tappable
              style={styles.equalsButton}
              onPress={handleEqualsPress}
              accessibilityRole="button"
              accessibilityLabel={t('equals')}
            >
              <Text style={equalsButtonTextStyle}>=</Text>
            </Tappable>
          )}
          {/* With no ✓ the keypad's last cell holds ⌫ instead; this container
              keeps its width either way so the amount stays centred. */}
          {onAdd && (
            <CalcButton
              value="backspace"
              onPress={handlePress}
              style={[sharedButtonStyle, styles.deleteButtonInDisplay]}
              icon="backspace-outline"
              colors={colors}
            />
          )}
        </View>
      </View>

      {/* Keypad */}
      <View style={styles.keypad} testID="calc-keypad">
        {/* Row 1: + 1 2 3 */}
        <View style={styles.row}>
          <CalcButton
            value="+"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={operationTextStyle}
            colors={colors}
          />
          <CalcButton
            value="1"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
          <CalcButton
            value="2"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
          <CalcButton
            value="3"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
        </View>

        {/* Row 2: - 4 5 6 */}
        <View style={styles.row}>
          <CalcButton
            value="-"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={operationTextStyle}
            colors={colors}
          />
          <CalcButton
            value="4"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
          <CalcButton
            value="5"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
          <CalcButton
            value="6"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
        </View>

        {/* Row 3: × 7 8 9 */}
        <View style={styles.row}>
          <CalcButton
            value="×"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={operationTextStyle}
            colors={colors}
          />
          <CalcButton
            value="7"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
          <CalcButton
            value="8"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
          <CalcButton
            value="9"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
        </View>

        {/* Row 4: ÷ . 0 ✓ (quick add) or ÷ . 0 ⌫ */}
        <View style={styles.row}>
          <CalcButton
            value="÷"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={operationTextStyle}
            colors={colors}
          />
          <CalcButton
            value="."
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={decimalTextStyle}
            colors={colors}
          />
          <CalcButton
            value="0"
            onPress={handlePress}
            style={sharedButtonStyle}
            textStyle={numberTextStyle}
            colors={colors}
          />
          {onAdd ? (
            <Pressable
              style={({ pressed }) => [
                styles.button,
                sharedButtonStyle,
                { backgroundColor: colors.selected },
                pressed && styles.buttonPressed,
                addDisabled && styles.buttonDisabled,
              ]}
              // While a save is in flight the press is dropped here as well as in the
              // handler, so the button also *looks* unavailable instead of silently
              // swallowing taps.
              onPress={addDisabled ? undefined : () => onAdd()}
              disabled={addDisabled}
              accessibilityRole="button"
              accessibilityLabel={t('add')}
              accessibilityState={{ disabled: addDisabled, busy: addDisabled }}
            >
              {addDisabled ? (
                <ActivityIndicator size="small" color={colors.text} />
              ) : (
                <Icon name="check" size={24} color={colors.text} />
              )}
            </Pressable>
          ) : (
            <CalcButton
              value="backspace"
              onPress={handlePress}
              style={sharedButtonStyle}
              icon="backspace-outline"
              colors={colors}
            />
          )}
        </View>
      </View>
    </View>
  );
}

Calculator.displayName = 'Calculator';

Calculator.propTypes = {
  t: PropTypes.func,
  value: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  onValueChange: PropTypes.func,
  colors: PropTypes.object.isRequired,
  placeholder: PropTypes.string,
  onAdd: PropTypes.func,
  addDisabled: PropTypes.bool,
  containerBackground: PropTypes.oneOfType([PropTypes.string, PropTypes.object]),
  compact: PropTypes.bool,
  currencyCode: PropTypes.string,
  // What the currency chip prints; the code itself decides the decimals.
  currencyLabel: PropTypes.string,
  onCurrencyPress: PropTypes.func,
  flashError: PropTypes.bool,
  // The same outline in the accent: this is where to begin.
  flashHint: PropTypes.bool,
};

const styles = StyleSheet.create({
  button: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.sm,
    elevation: 2,
    flex: 1,
    height: HEIGHTS.calculator,
    justifyContent: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
  },
  buttonDisabled: {
    opacity: 0.5,
  },
  // Shrinks in place, so the keypad keeps its height.
  buttonPressed: {
    transform: [{ scale: 0.96 }],
  },
  buttonText: {
    fontSize: FONT_SIZE.base,
    fontWeight: '500',
  },
  container: {
    marginBottom: SPACING.md,
    width: '100%',
  },
  containerCompact: {
    marginBottom: SPACING.xs,
  },
  currencyChip: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.sm,
    flexDirection: 'row',
    gap: 2,
    justifyContent: 'center',
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
    width: 80,
  },
  currencyChipText: {
    fontSize: 13,
    fontWeight: '600',
  },
  deleteButtonInDisplay: {
    backgroundColor: 'transparent',
    borderWidth: 0,
    elevation: 0,
    flex: 0,
    height: 46,
    shadowOpacity: 0,
    width: 58,
  },
  display: {
    alignItems: 'center',
    // Transparent border reserved so the flash (a red or an accent border) can
    // toggle in without shifting the keypad below by a pixel.
    borderColor: 'transparent',
    borderRadius: BORDER_RADIUS.sm,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.xs,
    minHeight: 40,
    width: '100%',
  },
  displayButtonsContainer: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    justifyContent: 'flex-end',
    width: 80,
  },
  displayLeftSpacer: {
    width: 80,
  },
  displayText: {
    ...AMOUNT_TEXT,
    flex: 1,
    fontSize: FONT_SIZE.xl,
    fontWeight: '600',
    textAlign: 'center',
  },
  equalsButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.sm,
    justifyContent: 'center',
    paddingHorizontal: SPACING.xs,
  },
  equalsButtonText: {
    fontSize: FONT_SIZE.lg,
    fontWeight: 'bold',
  },
  keypad: {
    gap: SPACING.xs,
    width: '100%',
  },
  row: {
    flexDirection: 'row',
    gap: SPACING.xs,
    width: '100%',
  },
});
