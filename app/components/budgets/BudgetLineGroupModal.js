import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, Keyboard } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useThemeColors } from '../../contexts/ThemeColorsContext';
import { useLocalization } from '../../contexts/LocalizationContext';
import { useDialog } from '../../contexts/DialogContext';
import useDiscardDialog from '../../hooks/useDiscardDialog';
import AmountInput from '../AmountInput';
import FormInput from '../FormInput';
import ModalShell from '../ModalShell';
import Tappable from '../Tappable';
import CurrencyChipRow from '../CurrencyChipRow';
import * as Currency from '../../services/currency';
import { hasFieldChanges } from '../../utils/formChanges';
import { groupAmountText } from '../../utils/groupedAmount';
import { SECTION_LABEL } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, SPACING } from '../../styles/designTokens';

const GROUP_FORM_FIELDS = ['label', 'customBudget', 'amount', 'currency'];

/** What a save would write: the figure and its currency count only when they are set by hand. */
const groupForm = ({ label, customBudget, amount, currency }) => ({
  label: label.trim(),
  customBudget,
  amount: customBudget ? amount : '',
  currency: customBudget ? currency : '',
});

/**
 * BudgetLineGroupModal — editor for a GROUP of budget lines (migration 0022).
 *
 * A group has two properties worth editing and nothing else: its name, and
 * whether its budget is DERIVED (the sum of the lines inside it, which is the
 * default and needs no input at all) or an explicit figure the user sets. The
 * derived sum is printed next to the toggle so the override is typed with the
 * number it replaces in view.
 *
 * Membership is not edited here — a line joins a group from the line's own
 * editor, where the rest of what that line is already lives. Deleting the group
 * therefore only dissolves the envelope: every line inside it survives, ungrouped,
 * which is what the confirmation says.
 */
export default function BudgetLineGroupModal({
  visible = false,
  group = null,
  currency = 'USD',
  currencyOptions = [],
  derivedTotal = null,
  saving = false,
  onSave = () => {},
  onDelete = () => {},
  onClose = () => {},
}) {
  const { colors } = useThemeColors();
  const { t, language } = useLocalization();
  const { showDialog } = useDialog();
  const askToDiscard = useDiscardDialog();
  // The form as it was when the sheet opened, for `confirmDismiss`.
  const initialFormRef = useRef(null);

  const isEditing = group != null;

  const [label, setLabel] = useState('');
  const [customBudget, setCustomBudget] = useState(false);
  const [amount, setAmount] = useState('');
  const [groupCurrency, setGroupCurrency] = useState(currency);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!visible) return;
    const opened = {
      label: group?.label || '',
      customBudget: group ? !group.isDerived : false,
      amount: group?.amount != null ? String(group.amount) : '',
      currency: group?.currency || currency,
    };
    initialFormRef.current = groupForm(opened);
    setError(null);
    setLabel(opened.label);
    setCustomBudget(opened.customBudget);
    setAmount(opened.amount);
    setGroupCurrency(opened.currency);
  }, [visible, group, currency]);

  // The plan's own currency is always offered even when no account uses it, and
  // an existing group keeps its own in the list — the same rule the line editor
  // follows, for the same reason (an account may since have been closed).
  const currencies = useMemo(() => {
    const set = new Set(currencyOptions);
    if (currency) set.add(currency);
    if (group?.currency) set.add(group.currency);
    return [...set];
  }, [currencyOptions, currency, group]);

  const handleAmountChange = useCallback((text) => {
    // Android decimal-pad keyboards emit "," in most locales; every amount field
    // in the app normalizes it the same way.
    setAmount(text.replace(/,/g, '.'));
    setError(null);
  }, []);

  const handleSave = useCallback(() => {
    if (saving) return;
    Keyboard.dismiss();
    if (!label.trim()) {
      setError(t('group_name_required'));
      return;
    }
    if (customBudget) {
      if (!Currency.isValid(amount)) {
        setError(t('valid_amount_required'));
        return;
      }
      if (Currency.compare(amount, '0') <= 0) {
        setError(t('amount_must_be_greater_than_zero'));
        return;
      }
    }
    onSave({
      label: label.trim(),
      // null puts the group back on its derived total — and clears the stored
      // currency with it (see BudgetPlansDB.updateLineGroup).
      amount: customBudget ? String(amount) : null,
      currency: customBudget ? groupCurrency : null,
    });
  }, [saving, label, customBudget, amount, groupCurrency, onSave, t]);

  const handleDelete = useCallback(() => {
    if (!isEditing) return;
    showDialog(
      t('delete_group'),
      t('delete_group_confirm'),
      [
        { text: t('cancel'), style: 'cancel' },
        { text: t('delete'), style: 'destructive', onPress: () => onDelete(group.id) },
      ],
    );
  }, [isEditing, showDialog, t, onDelete, group]);

  // Closing the sheet asks first when the user has changed something.
  const confirmDismiss = useCallback((leave) => {
    // The save already under way carries these values.
    if (saving) return false;
    const current = groupForm({ label, customBudget, amount, currency: groupCurrency });
    if (!hasFieldChanges(initialFormRef.current, current, GROUP_FORM_FIELDS)) return false;
    askToDiscard(leave);
    return true;
  }, [saving, label, customBudget, amount, groupCurrency, askToDiscard]);

  return (
    <ModalShell
      visible={visible}
      onDismiss={onClose}
      onCancel={onClose}
      onSave={handleSave}
      saveDisabled={saving}
      saveTestID="plan-group-save"
      onDelete={isEditing ? handleDelete : null}
      deleteLabel={t('delete_group')}
      deleteTestID="plan-group-delete"
      title={isEditing ? t('edit_group') : t('new_group')}
      showBlurOverlay
      confirmDismiss={confirmDismiss}
    >
      <View testID="plan-group-modal">
        <View style={styles.field}>
          <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
            {t('group_name')}
          </Text>
          <FormInput
            value={label}
            onChangeText={(text) => { setLabel(text); setError(null); }}
            placeholder={t('group_name')}
            accessibilityLabel={t('group_name')}
            testID="plan-group-name"
          />
        </View>

        {/* Derived by default: the group is worth what its lines are
            worth, and that figure keeps itself up to date. The toggle is
            for the case where the envelope has a size of its own. */}
        <Tappable
          style={[styles.toggleRow, { borderColor: colors.border }]}
          onPress={() => { setCustomBudget(v => !v); setError(null); }}
          accessibilityRole="switch"
          accessibilityState={{ checked: customBudget }}
          accessibilityLabel={t('custom_group_budget')}
          testID="plan-group-custom-toggle"
        >
          <View style={styles.toggleLabel}>
            <Icon name="pencil-outline" size={20} color={colors.text} />
            <Text style={[styles.text16, { color: colors.text }]}>
              {t('custom_group_budget')}
            </Text>
          </View>
          <View style={[styles.switchTrack, { backgroundColor: customBudget ? colors.primary : colors.border }]}>
            <View style={[styles.switchThumb, { transform: [{ translateX: customBudget ? 18 : 2 }] }]} />
          </View>
        </Tappable>

        {!customBudget && (
          <Text style={[styles.fieldHint, { color: colors.mutedText }]} testID="plan-group-derived-hint">
            {t('group_budget_derived_hint')}
            {derivedTotal != null ? ` · ${Currency.formatAmount(derivedTotal, currency)} ${currency}` : ''}
          </Text>
        )}

        {customBudget && (
          <>
            {currencies.length > 0 && (
              <View style={styles.field}>
                <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>{t('currency')}</Text>
                <CurrencyChipRow
                  codes={currencies}
                  selectedCode={groupCurrency}
                  onSelect={setGroupCurrency}
                  colors={colors}
                  testIDPrefix="plan-group-currency"
                />
              </View>
            )}
            <View style={styles.field}>
              <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
                {t('amount')}{groupCurrency ? ` · ${groupCurrency}` : ''}
              </Text>
              <AmountInput
                component={FormInput}
                value={amount}
                onChangeText={handleAmountChange}
                placeholder={derivedTotal != null ? groupAmountText(derivedTotal, language) : '0'}
                keyboardType="decimal-pad"
                testID="plan-group-amount"
              />
              <Text style={[styles.fieldHint, { color: colors.mutedText }]}>
                {t('group_budget_override_hint')}
              </Text>
            </View>
          </>
        )}

        <View accessibilityLiveRegion="polite">
          {error && (
            <Text style={[styles.error, { color: colors.danger }]} testID="plan-group-error">
              {error}
            </Text>
          )}
        </View>
      </View>
    </ModalShell>
  );
}

BudgetLineGroupModal.propTypes = {
  visible: PropTypes.bool,
  group: PropTypes.shape({
    id: PropTypes.string,
    label: PropTypes.string,
    amount: PropTypes.string,
    currency: PropTypes.string,
    isDerived: PropTypes.bool,
  }),
  currency: PropTypes.string,
  currencyOptions: PropTypes.arrayOf(PropTypes.string),
  derivedTotal: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  saving: PropTypes.bool,
  onSave: PropTypes.func,
  onDelete: PropTypes.func,
  onClose: PropTypes.func,
};

const styles = StyleSheet.create({
  error: {
    fontSize: 13,
    marginTop: 8,
  },
  field: {
    marginBottom: 16,
  },
  fieldHint: {
    fontSize: FONT_SIZE.caption,
    marginBottom: 12,
    marginTop: 4,
  },
  fieldLabel: {
    ...SECTION_LABEL,
    marginBottom: SPACING.xs,
  },
  switchThumb: {
    backgroundColor: '#fff',
    borderRadius: BORDER_RADIUS.pill,
    height: 16,
    width: 16,
  },
  switchTrack: {
    borderRadius: BORDER_RADIUS.pill,
    height: 20,
    justifyContent: 'center',
    width: 36,
  },
  text16: {
    fontSize: FONT_SIZE.base,
  },
  toggleLabel: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  toggleRow: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.sm,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 12,
    padding: 12,
  },
});
