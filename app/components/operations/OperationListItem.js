import React, { memo, useMemo, useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator } from 'react-native';
import { TouchableRipple } from 'react-native-paper';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { getCategoryNames } from '../../utils/categoryUtils';
import { parseLabels, visibleListLabels, displayLabel } from '../../utils/labelUtils';
import DescriptionSuggestionRow from './DescriptionSuggestionRow';
import CategoryHintRow from './CategoryHintRow';
import useAnchoredLongPress from '../../hooks/useAnchoredLongPress';
import { SPACING, FONT_SIZE, FONT_WEIGHT, ICON_SIZE, HEIGHTS } from '../../styles/designTokens';
import { AMOUNT_TEXT } from '../../styles/componentStyles';
import currencies from '../../../assets/currencies.json';

const getForeignSymbol = (currencyCode) => {
  if (!currencyCode) return '';
  return currencies[currencyCode]?.symbol || currencyCode;
};

// Cap the chips shown per row so a heavily-labelled operation can't blow up the
// row height; any remainder is summarised as a "+N" chip.
const MAX_VISIBLE_LABELS = 6;

const NOOP = () => {};

const OperationListItem = ({
  operation,
  colors,
  t,
  categories,
  getCategoryInfo,
  getAccountName,
  formatCurrency,
  isLast = false,
  onEdit,
  onLongPress = () => {},
  testID,
  suggestionChips = null,
  onApplySuggestion = () => {},
  onDismissSuggestion = () => {},
  categoryHint = null,
  onApplyCategoryHint = NOOP,
  onDismissCategoryHint = NOOP,
  defaultOffer = null,
  onAcceptDefaultOffer = NOOP,
  onDeclineDefaultOffer = NOOP,
}) => {
  // Bind the operation to the edit handler INSIDE the row so the stable `onEdit`
  // prop can flow down unchanged. This keeps OperationListItem's React.memo
  // compare stable — the list no longer hands each row a fresh inline
  // `() => onEditOperation(item)` closure on every parent render (see #1339).
  const handlePress = useCallback(() => {
    onEdit(operation);
  }, [onEdit, operation]);
  // Measure the row on long-press so the caller can float an action menu / lifted
  // clone exactly over it (see RowActionMenu). The callback is memoized for the
  // same reason `handlePress` is: a fresh one per render would hand the Pressable
  // a new prop on every parent render of a memoized row.
  const [rowRef, handleLongPress] = useAnchoredLongPress(
    useCallback((layout) => onLongPress(operation, layout), [onLongPress, operation]),
  );
  const isExpense = operation.type === 'expense';
  const isIncome = operation.type === 'income';
  const isTransfer = operation.type === 'transfer';

  // A placeholder row for an operation whose write (from a notification
  // suggestion) is still in flight: it shows a spinner in the icon slot, dims,
  // and can't be opened for editing until the persisted row replaces it.
  const isPending = !!operation._pending;

  const isHiddenFromCharts = !!operation.excludeFromCharts;

  const isMultiCurrencyTransfer = isTransfer && operation.exchangeRate && operation.destinationAmount;

  // Foreign currency expense/income: has exchange metadata but is NOT a transfer
  const isForeignCurrencyOp = !isTransfer
    && operation.sourceCurrency
    && operation.destinationCurrency
    && operation.sourceCurrency !== operation.destinationCurrency
    && operation.exchangeRate
    && operation.destinationAmount;

  const categoryInfo = isTransfer
    ? { icon: 'swap-horizontal' }
    : getCategoryInfo(operation.categoryId);

  const { categoryName, parentName } = isTransfer
    ? { categoryName: t('transfer'), parentName: null }
    : getCategoryNames(operation.categoryId, categories, t);

  const accountName = getAccountName(operation.accountId);

  // The description column holds a delimited list of labels (see labelUtils).
  // Memoised so the parse only re-runs when the description string changes,
  // not on every re-render of this memoised row (scroll, theme, selection, …).
  // Imported metadata labels (Account:/Category:/Category group:) are hidden in
  // the list; they remain visible when the operation is opened.
  const labels = useMemo(
    () => visibleListLabels(parseLabels(operation.description)),
    [operation.description],
  );
  const visibleLabels = labels.slice(0, MAX_VISIBLE_LABELS);
  const overflowCount = labels.length - visibleLabels.length;

  // Title is always the category name (or "Transfer"); labels render as chips below.
  const title = categoryName;

  // Subtitle: account context. Labels carry the per-operation detail now.
  let subtitle;
  if (isTransfer) {
    const toAccountName = getAccountName(operation.toAccountId);
    subtitle = `${accountName} → ${toAccountName}`;
  } else if (parentName) {
    subtitle = `${parentName} · ${accountName}`;
  } else {
    subtitle = accountName;
  }

  const formattedAmount = formatCurrency(operation.accountId, operation.amount);
  const displayAmount = formattedAmount;

  const amountColor = isExpense
    ? colors.expense
    : isIncome
      ? colors.income
      : colors.transfer;

  // Build accessibility label
  const typeLabel = isExpense ? t('expense_label') : isIncome ? t('income_label') : t('transfer_label');
  let accessibilityLabel = `${typeLabel}, ${title}, ${displayAmount}`;
  if (isMultiCurrencyTransfer && operation.toAccountId) {
    accessibilityLabel += ` → ${formatCurrency(operation.toAccountId, operation.destinationAmount)}`;
  }
  if (labels.length > 0) {
    accessibilityLabel += `, ${t('labels')}: ${labels.map(displayLabel).join(', ')}`;
  }
  if (isHiddenFromCharts) {
    accessibilityLabel += `, ${t('hidden_from_charts')}`;
  }

  return (
    <>
      <TouchableRipple
        testID={testID}
        onPress={isPending ? undefined : handlePress}
        onLongPress={isPending ? undefined : handleLongPress}
        disabled={isPending}
        rippleColor={colors.ripple}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={t('operation_row_hint')}
        accessibilityState={{ disabled: isPending, busy: isPending }}
      >
        <View ref={rowRef} style={[styles.row, isPending && styles.rowPending]}>
          {/* Icon — a spinner while the operation is still being written. */}
          <View style={styles.iconContainer}>
            {isPending ? (
              <ActivityIndicator size="small" color={amountColor} />
            ) : (
              <Icon name={categoryInfo.icon} size={ICON_SIZE.md} color={amountColor} />
            )}
          </View>

          {/* Text */}
          <View style={styles.textContainer}>
            <View style={styles.titleRow}>
              <Text style={[styles.title, { color: colors.text }]}>
                {title}
              </Text>
              {visibleLabels.map((label) => (
                <View
                  key={label}
                  style={[styles.labelChip, { backgroundColor: colors.altRow, borderColor: colors.border }]}
                  testID={`op-label-${label}`}
                >
                  <Text style={[styles.labelChipText, { color: colors.mutedText }]} numberOfLines={1}>
                    {displayLabel(label)}
                  </Text>
                </View>
              ))}
              {overflowCount > 0 && (
                <View style={[styles.labelChip, { backgroundColor: colors.altRow, borderColor: colors.border }]}>
                  <Text style={[styles.labelChipText, { color: colors.mutedText }]}>{`+${overflowCount}`}</Text>
                </View>
              )}
              {/* Marks an operation the user hid from the charts — otherwise the
                  flag is invisible until the graphs are opened and a total looks
                  wrong. Muted on purpose: it is a state, not a warning. */}
              {isHiddenFromCharts && (
                <Icon
                  name="eye-off-outline"
                  size={ICON_SIZE.xs}
                  color={colors.mutedText}
                  testID="op-hidden-from-charts"
                />
              )}
            </View>
            <Text style={[styles.subtitle, { color: colors.mutedText }]} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>

          {/* Amount */}
          <View style={styles.amountContainer}>
            {isMultiCurrencyTransfer && operation.toAccountId ? (
              // Across currencies the two sides are different numbers, so each is
              // tinted by its direction: what leaves the source reads as an
              // expense, what lands on the destination as income. The landed
              // amount leads; the source is the secondary figure. The row icon
              // keeps the transfer colour.
              <Text style={[styles.amount, { color: colors.mutedText }]} numberOfLines={1}>
                <Text style={[styles.sourceAmount, { color: colors.expense }]} testID="op-transfer-source-amount">
                  {displayAmount}
                </Text>
                <Text style={styles.sourceAmount}>{' → '}</Text>
                <Text style={{ color: colors.income }} testID="op-transfer-destination-amount">
                  {formatCurrency(operation.toAccountId, operation.destinationAmount)}
                </Text>
              </Text>
            ) : (
              <Text style={[styles.amount, { color: amountColor }]} numberOfLines={1}>
                {displayAmount}
              </Text>
            )}
            {isForeignCurrencyOp && (
              <Text style={[styles.foreignAmount, { color: colors.mutedText }]} numberOfLines={1}>
                {getForeignSymbol(operation.sourceCurrency)}{operation.destinationAmount}
              </Text>
            )}
          </View>
        </View>
      </TouchableRipple>

      {/* Label suggestions render directly beneath the just-added operation. The
          undo affordance is no longer inline here — it floats above the tab bar
          (see OperationsScreen), out of the virtualized list. */}
      {suggestionChips && suggestionChips.length > 0 && (
        <DescriptionSuggestionRow
          chips={suggestionChips}
          colors={colors}
          t={t}
          onApply={onApplySuggestion}
          onDismiss={onDismissSuggestion}
        />
      )}

      {/* The other categories an automatically booked purchase may belong to
          (a shop that spans several), or, once one of them has become the
          shop's usual category, the offer to make it the default. OperationsList
          decides which rows show a strip, since it lays the rows out with the
          strip's height included. */}
      {categoryHint && categoryHint.length > 0 ? (
        <CategoryHintRow
          operationId={operation.id}
          alternatives={categoryHint}
          categories={categories}
          getCategoryInfo={getCategoryInfo}
          colors={colors}
          t={t}
          onApply={onApplyCategoryHint}
          onDismiss={onDismissCategoryHint}
        />
      ) : defaultOffer ? (
        <CategoryHintRow
          operationId={operation.id}
          defaultCategoryId={defaultOffer}
          categories={categories}
          getCategoryInfo={getCategoryInfo}
          colors={colors}
          t={t}
          onMakeDefault={onAcceptDefaultOffer}
          onDismiss={onDeclineDefaultOffer}
        />
      ) : null}

      {/* Separator line between items (not after the last one). Inset to where
          the text starts and drawn in `divider`, one step off the card fill, so
          it parts the rows without competing with them. */}
      {!isLast && (
        <View
          testID="op-row-separator"
          style={[styles.separator, { backgroundColor: colors.divider || colors.border }]}
        />
      )}
    </>
  );
};

OperationListItem.propTypes = {
  operation: PropTypes.shape({
    id: PropTypes.string.isRequired,
    type: PropTypes.string.isRequired,
    accountId: PropTypes.string.isRequired,
    categoryId: PropTypes.string,
    amount: PropTypes.string.isRequired,
    date: PropTypes.string.isRequired,
    toAccountId: PropTypes.string,
    exchangeRate: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    destinationAmount: PropTypes.string,
    sourceCurrency: PropTypes.string,
    destinationCurrency: PropTypes.string,
    description: PropTypes.string,
    excludeFromCharts: PropTypes.oneOfType([PropTypes.bool, PropTypes.number]),
    _pending: PropTypes.bool,
  }).isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  categories: PropTypes.array.isRequired,
  getCategoryInfo: PropTypes.func.isRequired,
  getAccountName: PropTypes.func.isRequired,
  formatCurrency: PropTypes.func.isRequired,
  isLast: PropTypes.bool,
  onEdit: PropTypes.func.isRequired,
  onLongPress: PropTypes.func,
  testID: PropTypes.string,
  suggestionChips: PropTypes.arrayOf(PropTypes.string),
  onApplySuggestion: PropTypes.func,
  onDismissSuggestion: PropTypes.func,
  categoryHint: PropTypes.arrayOf(PropTypes.string),
  onApplyCategoryHint: PropTypes.func,
  onDismissCategoryHint: PropTypes.func,
  defaultOffer: PropTypes.string,
  onAcceptDefaultOffer: PropTypes.func,
  onDeclineDefaultOffer: PropTypes.func,
};

const styles = StyleSheet.create({
  amount: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.semibold,
    includeFontPadding: false,
    textAlign: 'right',
  },
  amountContainer: {
    alignItems: 'flex-end',
    marginLeft: SPACING.md,
  },
  foreignAmount: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.regular,
    marginTop: 2,
    textAlign: 'right',
  },
  iconContainer: {
    alignItems: 'center',
    marginRight: SPACING.md,
    width: 32,
  },
  labelChip: {
    borderRadius: 10,
    borderWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: 1,
  },
  labelChipText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: FONT_WEIGHT.medium,
    maxWidth: 140,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: HEIGHTS.listItem,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
  },
  rowPending: {
    opacity: 0.6,
  },
  // Starts under the title: row padding + icon slot + the icon's margin. Kept
  // at 1dp, which OperationsList's getItemLayout counts per row.
  separator: {
    height: 1,
    marginLeft: SPACING.lg + 32 + SPACING.md,
  },
  sourceAmount: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.regular,
  },
  subtitle: {
    fontSize: FONT_SIZE.sm,
    includeFontPadding: false,
    marginTop: 2,
  },
  textContainer: {
    flex: 1,
    justifyContent: 'center',
    minWidth: 0,
  },
  title: {
    flexShrink: 1,
    fontSize: FONT_SIZE.md + 1,
    fontWeight: FONT_WEIGHT.medium,
    includeFontPadding: false,
  },
  titleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
});

export default memo(OperationListItem);
