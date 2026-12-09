import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, TextInput, StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import DateTimePicker from '@react-native-community/datetimepicker';
import PropTypes from 'prop-types';
import ModalShell from '../ModalShell';
import AccountGridSelector from '../AccountGridSelector';
import currencies from '../../../assets/currencies.json';
import { formatDate } from '../../services/BalanceHistoryDB';
import * as haptics from '../../services/haptics';
import { BUTTON, BUTTON_TEXT, CHIP, CHIP_TEXT, SECTION_LABEL } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, HEIGHTS, SPACING } from '../../styles/designTokens';
import { selectionTint } from '../../utils/colorUtils';
import { matchPeriodPreset, PERIOD_PRESETS, resolvePeriodPreset } from '../../utils/periodPresets';
import { FACET_CLEARS, isFacetActive, parseAmountBound } from '../../utils/searchFacets';

// Quiet time after the last keystroke in an amount field before it is applied to
// the search. The fields apply as they are typed (the sheet has no "apply" step),
// and a query per digit would be wasted work.
const AMOUNT_APPLY_DELAY = 300;

const TITLE_KEYS = {
  period: 'facet_period',
  category: 'category',
  type: 'operation_type',
  account: 'account',
  amount: 'amount',
};

const TYPES = [
  { key: 'expense', icon: 'minus-circle' },
  { key: 'income', icon: 'plus-circle' },
  { key: 'transfer', icon: 'swap-horizontal' },
];

const parseDateLocal = (dateStr) => {
  if (!dateStr) return new Date();
  const [y, m, d] = dateStr.split('-').map(Number);
  if (!y || !m || !d) return new Date();
  const parsed = new Date(y, m - 1, d);
  return isNaN(parsed.getTime()) ? new Date() : parsed;
};

// An option the user picks one of (a preset, a type): 44 dp tall, tinted accent
// when selected. Selected text is `primaryStrong` on the tint rather than white on
// a solid accent, which does not clear WCAG AA (same treatment as the grids).
const useOptionStyle = (colors) => useCallback((selected) => ({
  backgroundColor: selected ? selectionTint(colors.primary, colors.inputBackground) : colors.inputBackground,
  borderColor: selected ? colors.primary : colors.glassBorder,
}), [colors]);

const PeriodBody = ({ dateRange, onChange, colors, t, language }) => {
  const [picking, setPicking] = useState(null); // null | 'start' | 'end'
  const optionStyle = useOptionStyle(colors);
  const selectedPreset = matchPeriodPreset(dateRange);

  const formatDay = (dateStr) => {
    const [y, m, d] = dateStr.split('-').map(Number);
    // The APP's language, not the device's — see OperationsList.formatDate.
    return new Date(y, m - 1, d).toLocaleDateString(language || undefined);
  };

  // On Android a cancelled picker still calls onChange, with the date it opened
  // on as the "selected" one: today, for a range with no date yet. Only a
  // confirmed pick changes the range.
  const handlePick = (event, selectedDate) => {
    const side = picking;
    setPicking(null);
    if (event?.type === 'dismissed' || !selectedDate || !side) return;
    onChange({
      dateRange: { ...dateRange, [side === 'start' ? 'startDate' : 'endDate']: formatDate(selectedDate) },
    });
  };

  const dateButton = (side, value, placeholder) => (
    <Pressable
      testID={`period-custom-${side}`}
      onPress={() => setPicking(side)}
      accessibilityRole="button"
      accessibilityLabel={`${placeholder}${value ? `: ${formatDay(value)}` : ''}`}
      style={[styles.dateInput, { backgroundColor: colors.inputBackground, borderColor: colors.glassBorder }]}
    >
      <Icon name="calendar" size={20} color={colors.mutedText} />
      <Text style={[styles.dateInputText, { color: value ? colors.text : colors.mutedText }]} numberOfLines={1}>
        {value ? formatDay(value) : placeholder}
      </Text>
    </Pressable>
  );

  return (
    <View>
      <View style={styles.optionGrid}>
        {PERIOD_PRESETS.map((preset) => {
          const selected = selectedPreset === preset;
          return (
            <Pressable
              key={preset}
              testID={`period-preset-${preset}`}
              onPress={() => {
                haptics.selection();
                onChange({ dateRange: resolvePeriodPreset(preset) });
              }}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              style={[styles.option, styles.presetOption, optionStyle(selected)]}
            >
              <Text style={[styles.optionText, { color: selected ? colors.primaryStrong : colors.text }]}>
                {t(`period_${preset}`)}
              </Text>
            </Pressable>
          );
        })}
      </View>

      <Text style={[styles.sectionLabel, { color: colors.mutedText }]}>{t('period_custom')}</Text>
      <View style={styles.dateRow}>
        {dateButton('start', dateRange.startDate, t('from_date'))}
        {dateButton('end', dateRange.endDate, t('to_date'))}
      </View>

      {picking && (
        <DateTimePicker
          value={parseDateLocal(picking === 'start' ? dateRange.startDate : dateRange.endDate)}
          mode="date"
          display="default"
          onChange={handlePick}
        />
      )}
    </View>
  );
};

PeriodBody.propTypes = {
  dateRange: PropTypes.shape({ startDate: PropTypes.string, endDate: PropTypes.string }).isRequired,
  onChange: PropTypes.func.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
};

const TypeBody = ({ types, onChange, colors, t }) => {
  const optionStyle = useOptionStyle(colors);
  return (
    <View style={styles.optionGrid}>
      {TYPES.map(({ key, icon }) => {
        const selected = types.includes(key);
        const color = selected ? colors.primaryStrong : colors.text;
        return (
          <Pressable
            key={key}
            testID={`type-option-${key}`}
            onPress={() => {
              haptics.selection();
              onChange({ types: selected ? types.filter(type => type !== key) : [...types, key] });
            }}
            accessibilityRole="button"
            accessibilityState={{ selected }}
            style={[styles.option, styles.typeOption, optionStyle(selected)]}
          >
            <Icon name={icon} size={18} color={color} />
            <Text style={[styles.optionText, { color }]}>{t(key)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
};

TypeBody.propTypes = {
  types: PropTypes.array.isRequired,
  onChange: PropTypes.func.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
};

const AmountBody = ({ amountRange, onChange, accounts, colors, t }) => {
  const [minText, setMinText] = useState(amountRange.min != null ? String(amountRange.min) : '');
  const [maxText, setMaxText] = useState(amountRange.max != null ? String(amountRange.max) : '');

  // Latest committed range and the latest typing, readable from the debounce
  // timer and from the unmount flush without re-arming them.
  const rangeRef = useRef(amountRange);
  rangeRef.current = amountRange;
  const textRef = useRef({ minText, maxText });
  textRef.current = { minText, maxText };
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  // Applies whatever the fields hold, when it differs from what is applied.
  const commit = useCallback(() => {
    const min = parseAmountBound(textRef.current.minText);
    const max = parseAmountBound(textRef.current.maxText);
    const current = rangeRef.current;
    if ((current.min ?? null) === min && (current.max ?? null) === max) return;
    onChangeRef.current({ amountRange: { min, max } });
  }, []);

  useEffect(() => {
    const timer = setTimeout(commit, AMOUNT_APPLY_DELAY);
    return () => clearTimeout(timer);
  }, [minText, maxText, commit]);

  // Closing the sheet inside the delay must not drop the last keystrokes.
  useEffect(() => commit, [commit]);

  // The range changed from outside (the facet's reset, the chip's X): show it.
  useEffect(() => {
    const min = amountRange.min;
    if ((min ?? null) !== parseAmountBound(textRef.current.minText)) setMinText(min != null ? String(min) : '');
  }, [amountRange.min]);
  useEffect(() => {
    const max = amountRange.max;
    if ((max ?? null) !== parseAmountBound(textRef.current.maxText)) setMaxText(max != null ? String(max) : '');
  }, [amountRange.max]);

  // Currency hint: shown only when every account shares one currency (the common
  // case). Mixed currencies make a single symbol misleading, so none is shown.
  const currencySymbol = useMemo(() => {
    if (!accounts || accounts.length === 0) return null;
    const first = accounts[0]?.currency;
    if (!first || !accounts.every(a => a.currency === first)) return null;
    const meta = currencies[first];
    return meta?.symbol_native || meta?.symbol || first;
  }, [accounts]);

  const field = (testID, value, onChangeText, placeholder) => (
    <View style={[styles.amountInputWrap, { backgroundColor: colors.inputBackground, borderColor: colors.glassBorder }]}>
      {currencySymbol && (
        <Text style={[styles.amountCurrencyHint, { color: colors.mutedText }]}>{currencySymbol}</Text>
      )}
      <TextInput
        testID={testID}
        style={[styles.amountInputField, { color: colors.text }]}
        value={value}
        onChangeText={onChangeText}
        onBlur={commit}
        onSubmitEditing={commit}
        returnKeyType="done"
        placeholder={placeholder}
        placeholderTextColor={colors.mutedText}
        keyboardType="numeric"
        accessibilityLabel={placeholder}
      />
    </View>
  );

  return (
    <View style={styles.amountRow}>
      {field('amount-min-input', minText, setMinText, t('min_amount'))}
      <Text style={[styles.amountSeparator, { color: colors.mutedText }]}>-</Text>
      {field('amount-max-input', maxText, setMaxText, t('max_amount'))}
    </View>
  );
};

AmountBody.propTypes = {
  amountRange: PropTypes.shape({ min: PropTypes.number, max: PropTypes.number }).isRequired,
  onChange: PropTypes.func.isRequired,
  accounts: PropTypes.array,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
};

const NO_ACCOUNTS = [];

const FacetSheet = ({
  facet = null,
  onClose,
  searchState,
  onChange,
  resultCount,
  hasActiveSearch,
  accounts = NO_ACCOUNTS,
  colors,
  t,
  language = undefined,
}) => {
  const visible = facet !== null;
  const active = visible && isFacetActive(searchState, facet);

  const handleReset = useCallback(() => {
    if (!facet) return;
    haptics.selection();
    onChange(FACET_CLEARS[facet]);
  }, [facet, onChange]);

  const toggleAccount = useCallback((accountId) => {
    const ids = searchState.accountIds;
    onChange({ accountIds: ids.includes(accountId) ? ids.filter(id => id !== accountId) : [...ids, accountId] });
  }, [searchState.accountIds, onChange]);

  let body = <View />;
  if (facet === 'period') {
    body = <PeriodBody dateRange={searchState.dateRange} onChange={onChange} colors={colors} t={t} language={language} />;
  } else if (facet === 'type') {
    body = <TypeBody types={searchState.types} onChange={onChange} colors={colors} t={t} />;
  } else if (facet === 'amount') {
    body = <AmountBody amountRange={searchState.amountRange} onChange={onChange} accounts={accounts} colors={colors} t={t} />;
  } else if (facet === 'account') {
    body = (
      <AccountGridSelector
        accounts={accounts}
        selectedAccountIds={searchState.accountIds}
        onSelect={toggleAccount}
        colors={colors}
        t={t}
        testIDPrefix="facet-account-option"
      />
    );
  } else if (facet === 'category') {
    // The category picker (the shared grid) comes with the Category sheet; until
    // then a category is chosen with "Find by" in an operation's long-press menu,
    // and this sheet shows and resets what that set.
    body = (
      <Text testID="facet-category-hint" style={[styles.hint, { color: colors.mutedText }]}>
        {t('facet_category_hint')}
      </Text>
    );
  }

  const showLabel = hasActiveSearch
    ? t('facet_show_count').replace('{count}', String(resultCount))
    : t('facet_show');

  const renderFooter = (dismiss) => (
    <>
      <Pressable
        testID="facet-reset"
        onPress={active ? handleReset : undefined}
        disabled={!active}
        accessibilityRole="button"
        accessibilityState={{ disabled: !active }}
        accessibilityLabel={t('reset')}
        style={[styles.button, styles.resetButton, !active && styles.disabled]}
      >
        <Text style={[styles.buttonText, { color: colors.primaryStrong || colors.primary }]}>{t('reset')}</Text>
      </Pressable>
      <Pressable
        testID="facet-show"
        onPress={dismiss}
        accessibilityRole="button"
        accessibilityLabel={showLabel}
        accessibilityLiveRegion="polite"
        style={[styles.button, styles.showButton, { backgroundColor: colors.primaryFill || colors.primary }]}
      >
        <Text style={[styles.buttonText, { color: colors.onPrimaryFill || '#fff' }]}>{showLabel}</Text>
      </Pressable>
    </>
  );

  return (
    <ModalShell
      visible={visible}
      onDismiss={onClose}
      onCancel={onClose}
      title={visible ? t(TITLE_KEYS[facet]) : ''}
      footer={renderFooter}
    >
      {body}
    </ModalShell>
  );
};

FacetSheet.propTypes = {
  // The open facet (`period | category | type | account | amount`), or null.
  facet: PropTypes.oneOf(['period', 'category', 'type', 'account', 'amount', null]),
  onClose: PropTypes.func.isRequired,
  searchState: PropTypes.shape({
    types: PropTypes.array.isRequired,
    accountIds: PropTypes.array.isRequired,
    categoryIds: PropTypes.array.isRequired,
    dateRange: PropTypes.shape({ startDate: PropTypes.string, endDate: PropTypes.string }).isRequired,
    amountRange: PropTypes.shape({ min: PropTypes.number, max: PropTypes.number }).isRequired,
  }).isRequired,
  // Applies a partial search state right away (`updateSearchFilters`).
  onChange: PropTypes.func.isRequired,
  // How many operations match now; the primary button says so.
  resultCount: PropTypes.number.isRequired,
  // Without an active search nothing "matches", so the button says plain "Show".
  hasActiveSearch: PropTypes.bool.isRequired,
  accounts: PropTypes.array,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
};

const styles = StyleSheet.create({
  amountCurrencyHint: {
    fontSize: FONT_SIZE.md,
    fontWeight: '600',
    marginRight: SPACING.sm,
  },
  amountInputField: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    minHeight: HEIGHTS.buttonCompact,
    paddingVertical: SPACING.sm,
  },
  amountInputWrap: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    paddingHorizontal: SPACING.md,
  },
  amountRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
  },
  amountSeparator: {
    fontSize: FONT_SIZE.base,
  },
  button: {
    ...BUTTON,
  },
  buttonText: {
    ...BUTTON_TEXT,
  },
  dateInput: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: HEIGHTS.buttonCompact,
    paddingHorizontal: SPACING.md,
  },
  dateInputText: {
    flexShrink: 1,
    fontSize: FONT_SIZE.md,
  },
  dateRow: {
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  disabled: {
    opacity: 0.4,
  },
  hint: {
    fontSize: FONT_SIZE.md,
    paddingVertical: SPACING.md,
  },
  option: {
    ...CHIP,
    borderRadius: BORDER_RADIUS.md,
    justifyContent: 'center',
    minHeight: HEIGHTS.buttonCompact,
  },
  optionGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.sm,
  },
  optionText: {
    ...CHIP_TEXT,
    fontSize: FONT_SIZE.md,
  },
  presetOption: {
    flexBasis: '47%',
    flexGrow: 1,
  },
  resetButton: {
    flex: 1,
  },
  sectionLabel: {
    ...SECTION_LABEL,
    marginBottom: SPACING.sm,
    marginTop: SPACING.lg,
  },
  showButton: {
    flex: 1.4,
  },
  typeOption: {
    flexGrow: 1,
  },
});

export default FacetSheet;
