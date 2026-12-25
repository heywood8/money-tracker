import React, { memo, useCallback, useMemo, useState } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import AmountInput from '../AmountInput';
import FormInput from '../FormInput';
import IconButton from '../IconButton';
import Tappable from '../Tappable';
import * as Currency from '../../services/currency';
import { AMOUNT_TEXT } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, ICON_SIZE, SPACING } from '../../styles/designTokens';
import { monthIndexOf, monthShortLabels } from '../../utils/monthUtils';

const BAR_MAX_HEIGHT = 32;
const BAR_MIN_HEIGHT = 3;

/** How far the new amount is from the old, as "+24%" / "−43%". */
const changePercent = (from, to) => {
  const percent = Math.round((parseFloat(to) / parseFloat(from) - 1) * 100);
  return `${percent > 0 ? '+' : '−'}${Math.abs(percent)}%`;
};

/**
 * One suggestion: a checkbox, the budget before and after, and the months that
 * speak for it. `amount` is the figure that will be written, which the user may
 * have changed; null removes the budget.
 */
const BudgetSuggestionRow = ({
  suggestion, name, reason, checked, amount, invalid, onToggle, onChangeAmount, colors, t, language,
}) => {
  const { line, currency, months } = suggestion;
  const [editing, setEditing] = useState(false);

  const handleToggle = useCallback(() => onToggle(line.id), [onToggle, line.id]);
  const handleEdit = useCallback(() => setEditing(true), []);
  const handleChange = useCallback(
    (text) => onChangeAmount(line.id, text.replace(/,/g, '.')),
    [onChangeAmount, line.id],
  );

  const money = useCallback(
    (value) => Currency.formatMoney(value, currency, { language }),
    [currency, language],
  );
  const removes = suggestion.direction === 'remove';
  const difference = removes || invalid ? 0 : Currency.compare(amount, line.amount);

  // Read off the amount as it stands, not off the suggestion: a figure the user
  // typed can turn a cut into a raise.
  let mark = { icon: 'equal', color: colors.mutedText, text: '' };
  if (removes) mark = { icon: 'close-thick', color: colors.mutedText, text: '' };
  else if (difference > 0) mark = { icon: 'arrow-up-bold', color: colors.warning, text: changePercent(line.amount, amount) };
  else if (difference < 0) mark = { icon: 'arrow-down-bold', color: colors.income, text: changePercent(line.amount, amount) };

  let after = t('delete');
  if (!removes) after = invalid ? '…' : money(amount);

  const bars = useMemo(() => {
    const labels = monthShortLabels(language);
    const budget = parseFloat(line.amount);
    const max = Math.max(budget, ...months.map(m => m.amount));
    return {
      budgetHeight: Math.round((budget / max) * BAR_MAX_HEIGHT),
      items: months.map(({ month, amount: spent, estimated }) => ({
        month,
        // The running month is a forecast, and says so.
        label: `${estimated ? '~' : ''}${labels[monthIndexOf(month)]}`,
        height: spent > 0 ? Math.max(BAR_MIN_HEIGHT, Math.round((spent / max) * BAR_MAX_HEIGHT)) : 0,
        over: spent > budget,
        spoken: `${labels[monthIndexOf(month)]} ${money(String(spent))}`,
      })),
    };
  }, [line.amount, months, language, money]);

  return (
    <View style={[styles.row, { borderColor: colors.border }]} testID={`budget-suggestion-${line.id}`}>
      <View style={styles.head}>
        <Tappable
          testID={`budget-suggestion-toggle-${line.id}`}
          style={styles.toggle}
          onPress={handleToggle}
          accessibilityRole="checkbox"
          accessibilityState={{ checked }}
          accessibilityLabel={`${name}, ${money(line.amount)} → ${after}, ${reason}`}
        >
          <Icon
            name={checked ? 'checkbox-marked' : 'checkbox-blank-outline'}
            size={ICON_SIZE.base}
            color={checked ? colors.primary : colors.mutedText}
          />
          <View style={styles.texts}>
            <Text style={[styles.name, { color: colors.text }]} numberOfLines={2}>{name}</Text>
            <View style={styles.amounts}>
              <Text style={[styles.amount, { color: colors.mutedText }]}>{money(line.amount)}</Text>
              <Icon name="arrow-right" size={ICON_SIZE.xs} color={colors.mutedText} />
              <Text
                testID={`budget-suggestion-after-${line.id}`}
                style={[
                  styles.amount,
                  checked ? styles.amountAfter : styles.amountRejected,
                  { color: checked ? colors.text : colors.mutedText },
                ]}
              >
                {after}
              </Text>
              <View style={styles.mark} testID={`budget-suggestion-mark-${line.id}`}>
                <Icon name={mark.icon} size={ICON_SIZE.xs} color={mark.color} />
                <Text style={[styles.amount, { color: colors.text }]}>{mark.text}</Text>
              </View>
            </View>
            <Text style={[styles.reason, { color: colors.mutedText }]}>{reason}</Text>
          </View>
        </Tappable>
        {!removes && !editing && (
          <IconButton
            testID={`budget-suggestion-edit-${line.id}`}
            name="pencil"
            size={ICON_SIZE.sm}
            box={44}
            label={`${t('edit')}: ${name}`}
            color={colors.mutedText}
            onPress={handleEdit}
          />
        )}
      </View>

      {editing && (
        <AmountInput
          component={FormInput}
          testID={`budget-suggestion-amount-${line.id}`}
          value={amount}
          onChangeText={handleChange}
          keyboardType="decimal-pad"
          autoFocus
          accessibilityLabel={`${t('amount')}: ${name}`}
        />
      )}

      <View
        style={styles.bars}
        accessible
        accessibilityRole="image"
        accessibilityLabel={bars.items.map(bar => bar.spoken).join(', ')}
      >
        {bars.items.map(bar => (
          <View key={bar.month} style={styles.column}>
            <View style={styles.track}>
              <View
                style={[styles.bar, bar.over ? styles.barOver : styles.barUnder, {
                  height: bar.height,
                  backgroundColor: bar.over ? colors.overspend : colors.mutedText,
                }]}
              />
              {/* Where the budget is now. */}
              <View style={[styles.budgetLine, { bottom: bars.budgetHeight, backgroundColor: colors.text }]} />
            </View>
            <Text style={[styles.month, { color: colors.mutedText }]} numberOfLines={1}>{bar.label}</Text>
          </View>
        ))}
      </View>
    </View>
  );
};

BudgetSuggestionRow.propTypes = {
  suggestion: PropTypes.shape({
    direction: PropTypes.string.isRequired,
    currency: PropTypes.string.isRequired,
    line: PropTypes.object.isRequired,
    months: PropTypes.array.isRequired,
  }).isRequired,
  name: PropTypes.string.isRequired,
  reason: PropTypes.string.isRequired,
  checked: PropTypes.bool.isRequired,
  amount: PropTypes.string,
  invalid: PropTypes.bool,
  onToggle: PropTypes.func.isRequired,
  onChangeAmount: PropTypes.func.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
};

const styles = StyleSheet.create({
  amount: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.md,
  },
  amountAfter: {
    fontWeight: FONT_WEIGHT.bold,
  },
  amountRejected: {
    textDecorationLine: 'line-through',
  },
  amounts: {
    alignItems: 'center',
    columnGap: SPACING.xs,
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  bar: {
    borderRadius: BORDER_RADIUS.sm,
    width: '100%',
  },
  barOver: {
    opacity: 0.8,
  },
  barUnder: {
    opacity: 0.35,
  },
  bars: {
    flexDirection: 'row',
  },
  budgetLine: {
    height: StyleSheet.hairlineWidth,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  column: {
    alignItems: 'center',
    flex: 1,
    gap: SPACING.xs,
  },
  head: {
    alignItems: 'flex-start',
    flexDirection: 'row',
  },
  mark: {
    alignItems: 'center',
    flexDirection: 'row',
    marginLeft: SPACING.xs,
  },
  month: {
    fontSize: FONT_SIZE.xs,
  },
  name: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.semibold,
  },
  reason: {
    fontSize: FONT_SIZE.sm,
  },
  row: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  texts: {
    flex: 1,
    gap: SPACING.xs,
  },
  toggle: {
    alignItems: 'flex-start',
    borderRadius: BORDER_RADIUS.md,
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  // The bars leave a gap of their own; the budget line runs across it.
  track: {
    height: BAR_MAX_HEIGHT,
    justifyContent: 'flex-end',
    paddingHorizontal: SPACING.sm,
    width: '100%',
  },
});

export default memo(BudgetSuggestionRow);
