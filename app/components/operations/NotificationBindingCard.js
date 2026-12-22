import React, { useCallback, useMemo, useRef } from 'react';
import PropTypes from 'prop-types';
import {
  AccessibilityInfo,
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import SimplePicker from '../SimplePicker';
import FormInput from '../FormInput';
import LabelInput from './LabelInput';
import CategoryGridSelector from '../CategoryGridSelector';
import SkipCategoryBindingToggle from '../SkipCategoryBindingToggle';
import { useLocalization } from '../../contexts/LocalizationContext';
import useTopCategoryIds from '../../hooks/useTopCategoryIds';
import useSourceCategoryIds from '../../hooks/useSourceCategoryIds';
import useLabelSuggestions from '../../hooks/useLabelSuggestions';
import {
  getSuggestionMissingField,
  getSuggestionType,
  MISSING_FIELD_MESSAGE_KEYS,
} from '../../hooks/usePendingOperationSuggestions';
import useFieldFlash from '../../hooks/useFieldFlash';
import { kindRequiresCategory } from '../../services/notifications/parseBankNotification';
import { getCategoryDisplayName } from '../../utils/categoryUtils';
import { normalizeMerchantLabel, hasLabel } from '../../utils/labelUtils';
import * as Currency from '../../services/currency';
import { BORDER_RADIUS, FONT_SIZE, SPACING } from '../../styles/designTokens';
import { BUTTON_COMPACT, BUTTON_TEXT, CHIP, CHIP_TEXT, SECTION_LABEL } from '../../styles/componentStyles';

// The types a card can be switched between, in the order the chips show them.
const TYPE_OPTIONS = [
  { value: 'expense', labelKey: 'expense', fallback: 'Expense' },
  { value: 'income', labelKey: 'income', fallback: 'Income' },
  { value: 'transfer', labelKey: 'transfer', fallback: 'Transfer' },
];

// "Jun 28" for an ISO YYYY-MM-DD date, localized to the app's language. The
// T00:00:00 anchors the bare string to local midnight (a bare date parses as UTC
// and shifts a day west of Greenwich). Mirrors the deleted SuggestedOperationsStack.
const formatSuggestionDate = (isoDate, language) => {
  if (!isoDate) return null;
  const parsed = new Date(`${isoDate}T00:00:00`);
  if (Number.isNaN(parsed.getTime())) return isoDate;
  return parsed.toLocaleDateString(language || undefined, { month: 'short', day: 'numeric' });
};

/**
 * Full inline binding panel for one pending bank notification — the front card
 * of the deck stacked over the quick-add form. Replicates the review card from
 * Settings → Notification processing: custom-name input (the primary label,
 * remembered for the merchant), secondary labels for this operation only
 * (expense/income), account picker, then a category grid (expense/income) or a
 * target-account picker (ATM transfers), with Dismiss/Save actions pinned to the
 * card's bottom edge.
 *
 * The card sizes to its content between two bounds: `minHeight` (the quick-add
 * form's height, so the list does not jump when the form comes back) and
 * `maxHeight` (a share of the screen). Only past `maxHeight` does the body
 * scroll, and the actions stay pinned below it either way.
 */
const NotificationBindingCard = ({
  item,
  choice = {},
  colors,
  t,
  accounts,
  categories,
  saveError = false,
  minHeight,
  maxHeight,
  onChoiceChange,
  onSave,
  onDismiss,
}) => {
  const { language } = useLocalization();
  // The type the card will book: what the user switched it to, else what the
  // notification was parsed as. A bank's wording cannot tell a payment from a move
  // between the user's own accounts, so the card lets them say which it is.
  const type = getSuggestionType(item, choice);
  const isTransfer = type === 'transfer';
  // Save stays tappable, as the quick-add form's add button does: a tap with a
  // field still missing flashes that field red instead of booking.
  // The flash goes out as soon as its field is filled in, rather than outliving
  // the fix by the rest of its beat.
  const [flashing, flashField] = useFieldFlash();
  const missingField = getSuggestionMissingField(item, choice);
  const flashingField = flashing.card && flashing.card === missingField ? flashing.card : null;
  const flashBorder = (field) => (flashingField === field ? colors.destructive : colors.border);
  // "Don't bind to category": a kind that never learns a category (C2C, DEBIT
  // ACCOUNT) is never bound, so its box shows ticked and locked. Any other kind
  // needs a merchant to key the rule on.
  const neverBindsCategory = !isTransfer && kindRequiresCategory(item.kind, item.packageName);
  const showSkipCategory = !isTransfer && (neverBindsCategory || !!item.merchant);
  // Most-frequent categories drive the QuickAdd-style shortcut grid below, so the
  // card's category picker matches the quick-add form it sits over — ranked, like
  // the form, by the account the operation is booked from first.
  const accountTopCategoryIds = useTopCategoryIds(10, choice.accountId);
  // With "don't bind to category" ticked nothing is pre-selected, so shortcuts
  // come from what this source was booked under before; the account ranking only
  // fills in behind them (and stands alone for a source with no history).
  const skipChecked = showSkipCategory && (neverBindsCategory || !!choice.skipCategoryBinding);
  const sourceCategoryIds = useSourceCategoryIds(
    item,
    choice.labelDirty ? '' : (choice.labelOverride ?? ''),
    skipChecked,
  );
  const topCategoryIds = useMemo(
    () => (skipChecked && sourceCategoryIds.length > 0
      ? [...new Set([...sourceCategoryIds, ...accountTopCategoryIds])]
      : accountTopCategoryIds),
    [skipChecked, sourceCategoryIds, accountTopCategoryIds],
  );

  // Secondary labels: booked after the name on this operation only, never
  // remembered for the merchant (they describe this purchase, not the shop).
  // Suggestions are labels already in use (ranked by the chosen category), minus
  // the name itself, which is booked first anyway.
  const secondaryLabelsRef = useRef(null);
  const primaryLabel = (choice.labelOverride ?? '').trim() || normalizeMerchantLabel(item.merchant) || '';
  const rawLabelSuggestions = useLabelSuggestions(choice.categoryId || null, !isTransfer);
  const labelSuggestions = useMemo(
    () => rawLabelSuggestions.filter((label) => !hasLabel([primaryLabel], label)),
    [rawLabelSuggestions, primaryLabel],
  );
  const handleTypeChange = useCallback((nextType) => {
    if (nextType === type) return;
    const patch = { type: nextType };
    // A category belongs to one type: keep the pick only when it is still valid.
    if (nextType !== 'transfer' && choice.categoryId) {
      const picked = categories.find((c) => c.id === choice.categoryId);
      if (picked && picked.categoryType !== nextType) patch.categoryId = null;
    }
    onChoiceChange(patch);
  }, [type, choice.categoryId, categories, onChoiceChange]);

  // Save commits a label still being typed: tapping Save neither blurs the field
  // nor waits for the state update the commit fires, so the flushed set rides on
  // the save itself whenever it differs from what the choice holds.
  const handleSave = useCallback(() => {
    if (missingField) {
      flashField('card', missingField);
      AccessibilityInfo.announceForAccessibility(t(MISSING_FIELD_MESSAGE_KEYS[missingField]));
      return;
    }
    const flushed = secondaryLabelsRef.current ? secondaryLabelsRef.current.flush() : null;
    if (flushed != null && flushed !== (choice.secondaryLabels ?? '')) {
      onSave({ secondaryLabels: flushed });
    } else {
      onSave();
    }
  }, [missingField, choice.secondaryLabels, flashField, onSave, t]);

  const accountItems = useMemo(
    () => accounts.map((a) => ({ label: a.name, subLabel: a.currency, value: a.id })),
    [accounts],
  );
  // A transfer must move money between two different accounts.
  const targetAccountItems = useMemo(
    () => accountItems.filter((a) => a.value !== choice.accountId),
    [accountItems, choice.accountId],
  );

  // Preview the converted amount when the chosen account's currency differs from
  // the charge currency — the booking happens in the account currency, so show
  // an offline-rate estimate up front for a sanity check.
  const chosenAccount = accounts.find((a) => a.id === choice.accountId);
  const convertedPreview =
    chosenAccount && item.currency && chosenAccount.currency !== item.currency
      ? Currency.convertAmount(item.amount, item.currency, chosenAccount.currency)
      : null;

  const frameStyle = {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderLeftColor: colors.primary,
    // Bounds, not a height. A frame pinned to the quick-add height clipped the
    // category chips whenever that form had not been measured yet (the deck
    // then fell back to its 260dp floor, shorter than this card's content).
    minHeight,
    maxHeight,
  };

  // A screen reader hears each card's identical buttons ("Dismiss"/"Save")
  // otherwise; naming the merchant + amount disambiguates them.
  const itemContext = `${item.merchant || item.kind}, ${item.amount} ${item.currency}`;

  return (
    <View testID="notification-binding-card" style={[styles.card, frameStyle]}>
      <ScrollView
        testID="binding-card-body"
        style={styles.body}
        nestedScrollEnabled
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator
      >
        <View style={styles.cardHeader}>
          <View style={styles.cardHeaderLeft}>
            <Ionicons name="card" size={15} color={colors.primary} />
            <Text
              style={[styles.sourceLabel, { color: colors.mutedText }]}
              numberOfLines={1}
            >
              {t('suggested_from_notification') || 'From notification'}
              {/* Date + card mask ride on the same line but in normal case — the
                  sourceLabel's textTransform:'uppercase' would otherwise shout the
                  localized date (e.g. "15 ИЮЛ."). A nested Text resets the case. */}
              <Text testID="binding-card-meta" style={styles.sourceMeta}>
                {[formatSuggestionDate(item.date, language), item.cardMask]
                  .filter(Boolean)
                  .map((part) => ` · ${part}`)
                  .join('')}
              </Text>
            </Text>
          </View>
          <View style={styles.amountColumn}>
            <Text style={[styles.amount, { color: colors.text }]}>
              {item.amount} {item.currency}
            </Text>
            {convertedPreview && (
              <Text style={[styles.conversionText, { color: colors.mutedText }]}>
                ≈ {convertedPreview} {chosenAccount.currency}
              </Text>
            )}
          </View>
        </View>
        <Text style={[styles.merchant, { color: colors.text }]} numberOfLines={1}>
          {item.merchant || item.kind}
        </Text>

        <View
          testID="binding-card-type"
          style={styles.typeRow}
          accessibilityRole="radiogroup"
          accessibilityLabel={t('operation_type') || 'Type'}
        >
          {TYPE_OPTIONS.map(({ value, labelKey, fallback }) => {
            const selected = value === type;
            const label = t(labelKey) || fallback;
            const chipColors = selected
              ? { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill }
              : { backgroundColor: 'transparent', borderColor: colors.border };
            const textColor = { color: selected ? colors.onPrimaryFill : colors.text };
            return (
              <TouchableOpacity
                key={value}
                testID={`binding-card-type-${value}`}
                onPress={() => handleTypeChange(value)}
                style={[styles.typeChip, chipColors]}
                accessibilityRole="radio"
                accessibilityState={{ selected }}
                accessibilityLabel={label}
              >
                <Text style={[styles.typeChipText, textColor]} numberOfLines={1}>
                  {label}
                </Text>
              </TouchableOpacity>
            );
          })}
        </View>

        <FormInput
          value={choice.labelOverride ?? ''}
          onChangeText={(v) => onChoiceChange({ labelOverride: v })}
          // The suggested label matches what a blank field books: the raw shop
          // name tidied from ALL CAPS ("GURMAN" -> "Gurman").
          placeholder={normalizeMerchantLabel(item.merchant) || ''}
          style={styles.nameInput}
        />

        {!isTransfer && (
          <LabelInput
            ref={secondaryLabelsRef}
            value={choice.secondaryLabels ?? ''}
            onChangeText={(v) => onChoiceChange({ secondaryLabels: v })}
            suggestions={labelSuggestions}
            placeholder={t('bank_notifications_secondary_labels') || 'Secondary labels'}
            colors={colors}
            t={t}
            containerStyle={styles.secondaryLabels}
            suggestionsStyle={styles.secondaryLabelSuggestions}
            testID="binding-card-secondary-labels"
          />
        )}

        {isTransfer && (
          <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
            {(t('bank_notifications_transfer_from') || 'From account').toUpperCase()}
          </Text>
        )}
        <View
          testID="binding-card-account"
          style={[styles.pickerWrap, styles.accountPicker, { borderColor: flashBorder('account') }]}
          accessibilityLabel={isTransfer
            ? (t('bank_notifications_transfer_from') || 'From account')
            : (t('account') || 'Account')}
        >
          <SimplePicker
            value={choice.accountId}
            onValueChange={(v) => onChoiceChange({ accountId: v })}
            items={accountItems}
            colors={colors}
            closeLabel={t('close') || 'Close'}
          />
        </View>

        {isTransfer ? (
          <>
            {/* ATM withdrawals move money from the card account into a cash
                account. The chosen target is bound and reused next time. */}
            <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
              {(t('bank_notifications_transfer_to') || 'To account').toUpperCase()}
              {' *'}
            </Text>
            <View
              testID="binding-card-target-account"
              style={[styles.pickerWrap, { borderColor: flashBorder('toAccount') }]}
            >
              <SimplePicker
                value={choice.toAccountId}
                onValueChange={(v) => onChoiceChange({ toAccountId: v })}
                items={targetAccountItems}
                colors={colors}
                closeLabel={t('close') || 'Close'}
              />
            </View>
          </>
        ) : (
          /* The section owns the gap under the account picker so the grid keeps
             its distance whether or not a category is already bound — an income
             notification arrives unbound, and the selected-category row used to
             be the only thing holding the chips off the picker. */
          <View testID="binding-card-category-section" style={styles.categorySection}>
            {choice.categoryId ? (
              <View testID="binding-card-selected-category" style={styles.selectedCategoryRow}>
                <Ionicons name="pricetag" size={12} color={colors.primary} />
                <Text style={[styles.selectedCategoryText, { color: colors.text }]} numberOfLines={1}>
                  {getCategoryDisplayName(choice.categoryId, categories, t)}
                </Text>
              </View>
            ) : null}
            {showSkipCategory ? (
              <SkipCategoryBindingToggle
                checked={neverBindsCategory || !!choice.skipCategoryBinding}
                locked={neverBindsCategory || !!choice.skipCategoryLocked}
                lockReason={neverBindsCategory ? 'kind' : 'saved'}
                onChange={(skipCategoryBinding) => onChoiceChange({ skipCategoryBinding })}
                colors={colors}
                t={t}
                testID="binding-card-skip-category"
              />
            ) : null}
            <CategoryGridSelector
              categories={categories}
              categoryType={type}
              selectedCategoryId={choice.categoryId || null}
              onSelect={(categoryId) => onChoiceChange({ categoryId })}
              colors={colors}
              t={t}
              topCategoryIds={topCategoryIds}
              flashError={flashingField === 'category'}
            />
          </View>
        )}
      </ScrollView>

      {/* Pinned outside the scroll body so Save (and any error) is always
          reachable without scrolling the form. */}
      {saveError ? (
        <Text style={[styles.errorText, { color: colors.destructive }]} numberOfLines={2}>
          {t('bank_notifications_save_error')
            || 'Couldn’t add this operation. Check the account and try again.'}
        </Text>
      ) : null}
      <View style={styles.actions}>
        <TouchableOpacity
          onPress={onDismiss}
          style={styles.actionButton}
          accessibilityRole="button"
          accessibilityLabel={`${t('dismiss') || 'Dismiss'}: ${itemContext}`}
        >
          <Text style={[styles.actionLabel, { color: colors.mutedText }]}>
            {t('dismiss') || 'Dismiss'}
          </Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleSave}
          style={[
            styles.actionButton,
            styles.actionButtonPrimary,
            { backgroundColor: colors.primaryFill },
          ]}
          accessibilityRole="button"
          accessibilityLabel={`${t('save') || 'Save'}: ${itemContext}`}
        >
          <Text style={[styles.actionLabel, { color: colors.onPrimaryFill }]}>
            {t('save') || 'Save'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
};

NotificationBindingCard.propTypes = {
  item: PropTypes.object.isRequired,
  choice: PropTypes.object,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  accounts: PropTypes.array.isRequired,
  categories: PropTypes.array.isRequired,
  saveError: PropTypes.bool,
  minHeight: PropTypes.number.isRequired,
  maxHeight: PropTypes.number.isRequired,
  onChoiceChange: PropTypes.func.isRequired,
  onSave: PropTypes.func.isRequired,
  onDismiss: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  accountPicker: {
    marginTop: SPACING.xs,
  },
  actionButton: BUTTON_COMPACT,
  actionButtonPrimary: {
    minWidth: 88,
  },
  actionLabel: BUTTON_TEXT,
  actions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'flex-end',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  amount: {
    fontSize: 15,
    fontWeight: '700',
  },
  amountColumn: {
    alignItems: 'flex-end',
  },
  body: {
    // Never `flex: 1`: that sets a zero basis, so the body would only ever get
    // the card's minHeight and the content past it would be cut off again. These
    // two match ScrollView's own defaults and are spelled out so the contract
    // (start from the content's height, fill up to minHeight, shrink under
    // maxHeight) does not hinge on React Native internals.
    flexGrow: 1,
    flexShrink: 1,
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.md,
  },
  card: {
    borderLeftWidth: 3,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  cardHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 2,
  },
  cardHeaderLeft: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.xs,
    marginRight: SPACING.sm,
  },
  categorySection: {
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
  conversionText: {
    fontSize: FONT_SIZE.sm,
    fontStyle: 'italic',
    marginTop: 2,
  },
  errorText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '500',
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.xs,
  },
  fieldLabel: {
    ...SECTION_LABEL,
    marginBottom: SPACING.xs,
    marginTop: SPACING.sm,
  },
  merchant: {
    fontSize: 15,
    fontWeight: '700',
  },
  nameInput: {
    marginTop: SPACING.sm,
  },
  pickerWrap: {
    borderRadius: BORDER_RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
  },
  secondaryLabelSuggestions: {
    marginBottom: 0,
  },
  secondaryLabels: {
    marginBottom: 0,
    marginTop: SPACING.sm,
  },
  selectedCategoryRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
    gap: SPACING.xs,
  },
  selectedCategoryText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '600',
  },
  sourceLabel: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  sourceMeta: {
    fontWeight: '400',
    letterSpacing: 0,
    textTransform: 'none',
  },
  typeChip: {
    ...CHIP,
    flex: 1,
    justifyContent: 'center',
  },
  typeChipText: CHIP_TEXT,
  typeRow: {
    flexDirection: 'row',
    gap: SPACING.xs,
    marginTop: SPACING.sm,
  },
});

export default NotificationBindingCard;
