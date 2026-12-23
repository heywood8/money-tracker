import React, { useState, useCallback, useMemo } from 'react';
import PropTypes from 'prop-types';
import { View, Text, StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { SPACING, BORDER_RADIUS, HEIGHTS, FONT_SIZE, ICON_SIZE } from '../../styles/designTokens';
import AmountInput from '../AmountInput';
import CategoryGridSelector from '../CategoryGridSelector';
import Tappable from '../Tappable';
import * as Currency from '../../services/currency';
import { BUTTON, BUTTON_TEXT } from '../../styles/componentStyles';

/**
 * The "Split transaction" form: an amount and a category for the part taken out
 * of an operation. OperationModal shows it in its subpanel, so the panel's
 * header (title and back arrow) and its scroll view belong to the host.
 *
 * The category grid takes the form's place while `pickingCategory` is set. The
 * host holds that flag because its back arrow and the Android back button have
 * to leave the grid before they leave the split; the typed amount stays here.
 *
 * The amount must be positive and below the original, and a category is required.
 */
export default function SplitOperationForm({
  onConfirm,
  originalAmount,
  currency = null,
  language,
  operationType,
  categories,
  pickingCategory = false,
  onPickingCategoryChange,
  colors,
  t,
}) {
  const [splitAmount, setSplitAmount] = useState('');
  const [selectedCategoryId, setSelectedCategoryId] = useState('');
  const [error, setError] = useState('');

  const selectedCategoryName = useMemo(() => {
    const category = categories.find(cat => cat.id === selectedCategoryId);
    if (!category) return t('select_category');
    return category.nameKey ? t(category.nameKey) : category.name;
  }, [selectedCategoryId, categories, t]);

  // A plain positive number, below the original. `parseFloat` read "5-" as 5,
  // and the split then formatted the unparseable string to a 0.00 row.
  const validateSplitAmount = useCallback((amount) => {
    if (!Currency.isPositiveAmount(amount)) {
      return t('valid_amount_required');
    }

    if (!Currency.isPositiveAmount(originalAmount) || Currency.compare(amount, originalAmount) >= 0) {
      return t('split_amount_error');
    }

    return null;
  }, [originalAmount, t]);

  // Normalize a locale decimal comma to a dot: Android decimal-pad keyboards
  // emit "," in many locales, and downstream currency parsing coerces comma
  // strings to garbage (parseFloat("1,5") === 1, and Decimal reads them as 0).
  const handleAmountChange = useCallback((text) => {
    setSplitAmount(text.replace(',', '.'));
    setError('');
  }, []);

  const openCategoryPicker = useCallback(() => onPickingCategoryChange(true), [onPickingCategoryChange]);

  const handleCategorySelect = useCallback((categoryId) => {
    setSelectedCategoryId(categoryId);
    setError('');
    onPickingCategoryChange(false);
  }, [onPickingCategoryChange]);

  const handleConfirm = useCallback(async () => {
    const amountError = validateSplitAmount(splitAmount);
    if (amountError) {
      setError(amountError);
      return;
    }

    if (!selectedCategoryId) {
      setError(t('category_required'));
      return;
    }

    const result = await onConfirm(splitAmount, selectedCategoryId);
    if (result && !result.success && result.error) {
      setError(result.error);
    }
  }, [splitAmount, selectedCategoryId, validateSplitAmount, onConfirm, t]);

  if (pickingCategory) {
    return (
      <CategoryGridSelector
        categories={categories}
        categoryType={operationType}
        selectedCategoryId={selectedCategoryId || null}
        onSelect={handleCategorySelect}
        colors={colors}
        t={t}
        testIDPrefix="category-option"
      />
    );
  }

  return (
    <View testID="split-form">
      <Text style={[styles.infoText, { color: colors.mutedText }]}>
        {t('amount')}: {currency ? Currency.formatMoney(originalAmount, currency, { language }) : originalAmount}
      </Text>

      <Text style={[styles.label, { color: colors.text }]}>
        {t('split_amount')}
      </Text>
      <AmountInput
        style={[
          styles.input,
          { color: colors.text, backgroundColor: colors.inputBackground, borderColor: colors.inputBorder },
        ]}
        value={splitAmount}
        onChangeText={handleAmountChange}
        placeholder="0"
        placeholderTextColor={colors.mutedText}
        keyboardType="decimal-pad"
        accessibilityLabel={t('split_amount')}
        testID="split-amount-input"
      />

      <Text style={[styles.label, { color: colors.text }]}>
        {t('category')}
      </Text>
      <Tappable
        style={[
          styles.pickerButton,
          { backgroundColor: colors.inputBackground, borderColor: colors.inputBorder },
        ]}
        onPress={openCategoryPicker}
        accessibilityRole="button"
        testID="category-picker-button"
      >
        <Text style={[styles.pickerButtonText, { color: selectedCategoryId ? colors.text : colors.mutedText }]}>
          {selectedCategoryName}
        </Text>
        <Icon name="chevron-right" size={ICON_SIZE.base} color={colors.mutedText} />
      </Tappable>

      {error ? (
        <Text style={[styles.errorText, { color: colors.destructive }]} testID="error-message">{error}</Text>
      ) : null}

      {/* No Cancel: the panel's back arrow is the way out. */}
      <Tappable
        style={[styles.button, { backgroundColor: colors.primaryFill }]}
        onPress={handleConfirm}
        accessibilityRole="button"
        testID="confirm-button"
      >
        <Text style={[styles.buttonText, { color: colors.onPrimaryFill }]}>
          {t('split')}
        </Text>
      </Tappable>
    </View>
  );
}

const styles = StyleSheet.create({
  button: {
    ...BUTTON,
    marginTop: SPACING.lg,
  },
  buttonText: BUTTON_TEXT,
  errorText: {
    fontSize: FONT_SIZE.sm,
    marginTop: SPACING.sm,
  },
  infoText: {
    fontSize: FONT_SIZE.md,
    marginBottom: SPACING.lg,
  },
  input: {
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    fontSize: FONT_SIZE.base,
    marginBottom: SPACING.md,
    minHeight: HEIGHTS.input,
    padding: SPACING.md,
  },
  label: {
    fontSize: FONT_SIZE.md,
    fontWeight: '500',
    marginBottom: SPACING.sm,
  },
  pickerButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: HEIGHTS.input,
    padding: SPACING.md,
  },
  pickerButtonText: {
    flex: 1,
    fontSize: FONT_SIZE.base,
  },
});

SplitOperationForm.propTypes = {
  // Resolves to `{ success, error }`; an error is shown under the form.
  onConfirm: PropTypes.func.isRequired,
  originalAmount: PropTypes.string.isRequired,
  // The account's currency, for printing the original amount.
  currency: PropTypes.string,
  language: PropTypes.string,
  operationType: PropTypes.oneOf(['expense', 'income']).isRequired,
  categories: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    name: PropTypes.string,
    nameKey: PropTypes.string,
    icon: PropTypes.string,
    categoryType: PropTypes.string,
    type: PropTypes.string,
    isShadow: PropTypes.bool,
  })).isRequired,
  pickingCategory: PropTypes.bool,
  onPickingCategoryChange: PropTypes.func.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
};
