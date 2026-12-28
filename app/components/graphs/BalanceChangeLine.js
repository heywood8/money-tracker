import React from 'react';
import { Text, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { compare, formatAmount } from '../../services/currency';
import { AMOUNT_TEXT } from '../../styles/componentStyles';
import { FONT_SIZE, FONT_WEIGHT } from '../../styles/designTokens';
import { formatLocalDate, relativeDayLabel } from '../../utils/dateUtils';
import { signedMoney } from '../accounts/signedMoney';

const LINE_HEIGHT = 16;
const MAX_FONT_SCALE = 1.3;

/**
 * The line under the balance: what the day on show changed, and what has changed
 * since the period began. It keeps its height with nothing to say, on the first
 * day of the period, so the chart does not move under the finger.
 */
const BalanceChangeLine = ({ change, currency, selectedYear, selectedMonth, colors, t, language }) => {
  const tone = (amount) => {
    const direction = compare(amount, '0');
    if (direction === 0) return colors.mutedText;
    return direction > 0 ? colors.income : colors.expense;
  };
  const money = (amount) => signedMoney(amount, currency, language, { compact: true });

  let content = null;
  let label;
  if (change) {
    const { sinceDay } = change;
    // As printed: a sliver that rounds away has no sign and no colour.
    const sinceStart = formatAmount(change.sinceStart, currency);
    const inDay = change.inDay === null ? null : formatAmount(change.inDay, currency);
    // A year's days are counted from January 1.
    const since = formatLocalDate(new Date(selectedYear, selectedMonth ?? 0, sinceDay));
    const sinceText = `${money(sinceStart)} ${t('net_worth_since')
      .replace('{date}', relativeDayLabel(since, { t, language, withWeekday: false }))}`;
    const dayText = inDay === null ? null : t('balance_change_day').replace('{amount}', money(inDay));
    const direction = compare(sinceStart, '0');
    label = [dayText, sinceText].filter(Boolean).join(', ');
    content = (
      <>
        {dayText !== null && (
          <>
            <Text style={{ color: tone(inDay) }}>{dayText}</Text>
            <Text>{' · '}</Text>
          </>
        )}
        <Text style={{ color: tone(sinceStart) }}>
          {direction !== 0 && (
            <Icon name={direction > 0 ? 'arrow-up' : 'arrow-down'} size={FONT_SIZE.sm} color={tone(sinceStart)} />
          )}
          {direction !== 0 ? ' ' : ''}
          {sinceText}
        </Text>
      </>
    );
  }

  return (
    <Text
      testID="balance-change"
      style={[styles.line, { color: colors.mutedText }]}
      numberOfLines={1}
      adjustsFontSizeToFit
      minimumFontScale={0.75}
      maxFontSizeMultiplier={MAX_FONT_SCALE}
      accessibilityLabel={label}
    >
      {content}
    </Text>
  );
};

BalanceChangeLine.propTypes = {
  // balanceChange's; null where there is nothing to compare with.
  change: PropTypes.shape({
    sinceDay: PropTypes.number.isRequired,
    sinceStart: PropTypes.string.isRequired,
    inDay: PropTypes.string,
  }),
  currency: PropTypes.string.isRequired,
  selectedYear: PropTypes.number.isRequired,
  // null for the whole year.
  selectedMonth: PropTypes.number,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
};

const styles = StyleSheet.create({
  line: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.medium,
    minHeight: LINE_HEIGHT,
    textAlign: 'right',
  },
});

export default BalanceChangeLine;
