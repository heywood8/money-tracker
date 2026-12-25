import React, { memo, useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Tappable from '../Tappable';
import { AMOUNT_TEXT, CARD_SURFACE } from '../../styles/componentStyles';
import { FONT_SIZE, FONT_WEIGHT, HEIGHTS, ICON_SIZE, SPACING } from '../../styles/designTokens';
import { formatMonthLabel } from '../../utils/monthUtils';
import { groupByDirection } from './suggestionDirections';

/**
 * The way into BudgetSuggestionsSheet: which month the advice is for, and how many
 * budgets it would raise, lower and remove.
 */
const BudgetSuggestionsCard = ({ suggestions, targetMonth, onPress, colors, t, language }) => {
  const kinds = useMemo(() => groupByDirection(suggestions), [suggestions]);
  const month = formatMonthLabel(targetMonth, language);
  const spoken = [t('budget_suggestions'), month, ...kinds.map(k => `${t(k.titleKey)}: ${k.items.length}`)].join(', ');

  return (
    <Tappable
      testID="budget-suggestions-card"
      style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={spoken}
    >
      <Icon name="lightbulb-on-outline" size={ICON_SIZE.md} color={colors.primary} />
      <View style={styles.texts}>
        <Text style={[styles.title, { color: colors.text }]}>{t('budget_suggestions')}</Text>
        <Text style={[styles.month, { color: colors.mutedText }]}>{month}</Text>
      </View>
      {kinds.map(({ key, icon, color, items }) => (
        <View key={key} style={styles.count} testID={`budget-suggestions-count-${key}`}>
          <Icon name={icon} size={ICON_SIZE.xs} color={colors[color]} />
          <Text style={[styles.countText, { color: colors.text }]}>{items.length}</Text>
        </View>
      ))}
      <Icon name="chevron-right" size={ICON_SIZE.md} color={colors.mutedText} />
    </Tappable>
  );
};

BudgetSuggestionsCard.propTypes = {
  suggestions: PropTypes.array.isRequired,
  targetMonth: PropTypes.string.isRequired,
  onPress: PropTypes.func.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
};

const styles = StyleSheet.create({
  card: {
    ...CARD_SURFACE,
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
    marginBottom: SPACING.md,
    minHeight: HEIGHTS.listItem,
    padding: SPACING.md,
  },
  count: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  countText: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.semibold,
  },
  month: {
    fontSize: FONT_SIZE.sm,
  },
  texts: {
    flex: 1,
  },
  title: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.semibold,
  },
});

export default memo(BudgetSuggestionsCard);
