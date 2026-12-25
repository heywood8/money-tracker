import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, StyleSheet, Keyboard } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useThemeColors } from '../../contexts/ThemeColorsContext';
import { useLocalization } from '../../contexts/LocalizationContext';
import useDiscardDialog from '../../hooks/useDiscardDialog';
import usePlanLineAmounts from '../../hooks/usePlanLineAmounts';
import * as Currency from '../../services/currency';
import { AMOUNT_TEXT, CHIP, CHIP_TEXT, SECTION_HEADING } from '../../styles/componentStyles';
import { FONT_SIZE, FONT_WEIGHT, ICON_SIZE, SPACING } from '../../styles/designTokens';
import { formatMonthLabel } from '../../utils/monthUtils';
import { groupAmountSources, planTotals } from '../../utils/planTotals';
import ModalShell from '../ModalShell';
import Tappable from '../Tappable';
import BudgetSuggestionRow from './BudgetSuggestionRow';
import { groupByDirection } from './suggestionDirections';

const NOTHING = { lines: [], groups: [], suggestions: [], planCurrency: null };
const changedKey = (lineId) => `changed:${lineId}`;
const isAmount = (text) => Currency.isValid(text) && Currency.compare(text, '0') > 0;

/**
 * Where the user goes through the month's budget suggestions and says which to take.
 *
 * Every suggestion has its own checkbox and may be given another amount; "select
 * all" and "clear all" cover the two ends. Raising and lowering are listed apart,
 * and the total at the bottom follows the choice. Everything starts ticked but the
 * removals: ending a budget is asked for, not assumed.
 *
 * `data` is loadBudgetSuggestions' answer. With `data.copyFrom` the same sheet stands
 * before the copy of last month's plan, and saving always copies.
 *
 * `onApply` gets the ticked ones as `changes` ({ lineId, amount }, null to remove),
 * and as `rejected` the suggestions not taken: the unticked, and the ones given
 * another amount.
 */
export default function BudgetSuggestionsSheet({
  visible = false,
  data = null,
  currency,
  lineName,
  saving = false,
  onApply,
  onClose,
}) {
  const { colors } = useThemeColors();
  const { t, language } = useLocalization();
  const askToDiscard = useDiscardDialog();
  const { lines, groups, suggestions, planCurrency } = data ?? NOTHING;

  const [checkedIds, setCheckedIds] = useState(() => new Set());
  // Only the amounts the user typed; the rest are the suggestions' own.
  const [typed, setTyped] = useState({});

  useEffect(() => {
    if (!visible) return;
    setTyped({});
    setCheckedIds(new Set(suggestions.filter(s => s.direction !== 'remove').map(s => s.line.id)));
  }, [visible, suggestions]);

  const amountOf = useCallback(
    (suggestion) => (suggestion.direction === 'remove' ? null : typed[suggestion.line.id] ?? suggestion.amount),
    [typed],
  );

  const toggle = useCallback((lineId) => {
    setCheckedIds(prev => {
      const next = new Set(prev);
      if (!next.delete(lineId)) next.add(lineId);
      return next;
    });
  }, []);
  const changeAmount = useCallback((lineId, text) => {
    setTyped(prev => ({ ...prev, [lineId]: text }));
    // Typing an amount is asking for it.
    setCheckedIds(prev => (prev.has(lineId) ? prev : new Set(prev).add(lineId)));
  }, []);
  const selectAll = useCallback(() => setCheckedIds(new Set(suggestions.map(s => s.line.id))), [suggestions]);
  const clearAll = useCallback(() => setCheckedIds(new Set()), []);

  const isInvalid = useCallback((suggestion) => {
    const amount = amountOf(suggestion);
    return amount !== null && !isAmount(amount);
  }, [amountOf]);
  const checked = suggestions.filter(s => checkedIds.has(s.line.id));
  const hasInvalid = checked.some(isInvalid);

  /* ── The month before and after ─────────────────────────────────────────── */

  const sources = useMemo(() => [
    ...lines,
    ...groupAmountSources(groups, currency),
    ...suggestions
      .filter(s => s.direction !== 'remove' && !isInvalid(s))
      .map(s => ({ id: changedKey(s.line.id), amount: amountOf(s), currency: s.currency })),
  ], [lines, groups, currency, suggestions, amountOf, isInvalid]);
  const { amountById, converting } = usePlanLineAmounts(sources, currency, planCurrency);

  const totals = useMemo(() => {
    const before = planTotals(lines, groups, amountById, currency);
    const removed = new Set(
      suggestions.filter(s => s.direction === 'remove' && checkedIds.has(s.line.id)).map(s => s.line.id),
    );
    const amounts = new Map(amountById);
    for (const id of checkedIds) {
      if (amountById.has(changedKey(id))) amounts.set(id, amountById.get(changedKey(id)));
    }
    const after = planTotals(lines.filter(line => !removed.has(line.id)), groups, amounts, currency);
    return { before, after };
  }, [lines, groups, suggestions, amountById, checkedIds, currency]);

  const summary = [
    { key: 'allocated', label: t('allocated'), before: totals.before.allocated, after: totals.after.allocated },
    totals.before.hasIncomeLine && {
      key: 'remainder',
      label: t('remainder'),
      before: Currency.subtract(totals.before.income, totals.before.allocated, currency),
      after: Currency.subtract(totals.after.income, totals.after.allocated, currency),
    },
  ].filter(Boolean);

  /* ── Leaving ────────────────────────────────────────────────────────────── */

  const handleSave = () => {
    if (saving || hasInvalid) return;
    Keyboard.dismiss();
    onApply({
      changes: checked.map(s => ({ lineId: s.line.id, amount: amountOf(s) })),
      rejected: suggestions.filter(s => !checkedIds.has(s.line.id)
        || (s.amount !== null && Currency.compare(amountOf(s), s.amount) !== 0)),
    });
  };

  const confirmDismiss = useCallback((leave) => {
    if (Object.keys(typed).length === 0) return false;
    askToDiscard(leave);
    return true;
  }, [typed, askToDiscard]);

  let saveLabel = t('budget_suggestions_apply').replace('{count}', String(checked.length));
  if (data?.copyFrom) saveLabel = t('budget_suggestions_copy');
  else if (checked.length === 0) saveLabel = t('budget_keep_as_is');

  return (
    <ModalShell
      visible={visible}
      title={t('budget_suggestions')}
      subtitle={data ? formatMonthLabel(data.targetMonth, language) : null}
      onDismiss={onClose}
      onCancel={onClose}
      confirmDismiss={confirmDismiss}
      onSave={handleSave}
      saveLabel={saveLabel}
      saveDisabled={saving || hasInvalid}
      saveTestID="budget-suggestions-save"
    >
      {data?.copyFrom && (
        <Text style={[styles.hint, { color: colors.mutedText }]} testID="budget-suggestions-copy-hint">
          {t('budget_suggestions_copy_hint')}
        </Text>
      )}
      <View style={styles.chips}>
        {[
          { key: 'all', label: t('select_all'), onPress: selectAll, disabled: checked.length === suggestions.length },
          { key: 'none', label: t('clear_selection'), onPress: clearAll, disabled: checked.length === 0 },
        ].map(({ key, label, onPress, disabled }) => (
          <Tappable
            key={key}
            testID={`budget-suggestions-${key}`}
            style={[styles.chip, { borderColor: colors.border }, disabled && styles.chipDisabled]}
            onPress={onPress}
            disabled={disabled}
            accessibilityRole="button"
            accessibilityState={{ disabled }}
            accessibilityLabel={label}
          >
            <Text style={[styles.chipText, { color: colors.text }]}>{label}</Text>
          </Tappable>
        ))}
      </View>

      {groupByDirection(suggestions).map(({ key, icon, color, titleKey, reasonKey, items }) => (
        <View key={key} style={styles.section} testID={`budget-suggestions-${key}`}>
          <View style={styles.sectionHeader}>
            <Icon name={icon} size={ICON_SIZE.sm} color={colors[color]} />
            <Text accessibilityRole="header" style={[styles.sectionTitle, { color: colors.text }]}>{t(titleKey)}</Text>
          </View>
          {items.map(suggestion => (
            <BudgetSuggestionRow
              key={suggestion.line.id}
              suggestion={suggestion}
              name={lineName(suggestion.line)}
              reason={t(reasonKey)
                .replace('{count}', String(suggestion.monthsOff))
                .replace('{total}', String(suggestion.monthsSeen))}
              checked={checkedIds.has(suggestion.line.id)}
              amount={amountOf(suggestion)}
              invalid={isInvalid(suggestion)}
              onToggle={toggle}
              onChangeAmount={changeAmount}
              colors={colors}
              t={t}
              language={language}
            />
          ))}
        </View>
      ))}

      <View style={[styles.summary, { borderColor: colors.border }]} testID="budget-suggestions-summary">
        {!converting && summary.map(({ key, label, before, after }) => (
          <View key={key} style={styles.summaryRow}>
            <Text style={[styles.summaryLabel, { color: colors.mutedText }]}>{label}</Text>
            <Text
              testID={`budget-suggestions-${key}-total`}
              style={[styles.summaryAmount, {
                color: key === 'remainder' && Currency.isNegative(after) ? colors.overspend : colors.text,
              }]}
            >
              {Currency.compare(before, after) === 0 ? '' : `${Currency.formatMoney(before, currency, { language })} → `}
              {Currency.formatMoney(after, currency, { language })}
            </Text>
          </View>
        ))}
      </View>
    </ModalShell>
  );
}

BudgetSuggestionsSheet.propTypes = {
  visible: PropTypes.bool,
  data: PropTypes.shape({
    targetMonth: PropTypes.string.isRequired,
    copyFrom: PropTypes.string,
    planCurrency: PropTypes.string,
    lines: PropTypes.array.isRequired,
    groups: PropTypes.array.isRequired,
    suggestions: PropTypes.array.isRequired,
  }),
  currency: PropTypes.string.isRequired,
  lineName: PropTypes.func.isRequired,
  saving: PropTypes.bool,
  onApply: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  chip: CHIP,
  chipDisabled: {
    opacity: 0.4,
  },
  chipText: CHIP_TEXT,
  chips: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  hint: {
    fontSize: FONT_SIZE.sm,
    marginBottom: SPACING.md,
  },
  section: {
    marginTop: SPACING.lg,
  },
  sectionHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    paddingBottom: SPACING.xs,
  },
  sectionTitle: SECTION_HEADING,
  summary: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: SPACING.xs,
    marginTop: SPACING.sm,
    paddingVertical: SPACING.md,
  },
  summaryAmount: {
    ...AMOUNT_TEXT,
    flexShrink: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.semibold,
    textAlign: 'right',
  },
  summaryLabel: {
    fontSize: FONT_SIZE.md,
  },
  summaryRow: {
    columnGap: SPACING.sm,
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
});
