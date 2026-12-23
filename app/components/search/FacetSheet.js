import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import DateTimePicker from '@react-native-community/datetimepicker';
import PropTypes from 'prop-types';
import ModalShell from '../ModalShell';
import AccountGridSelector from '../AccountGridSelector';
import CategoryGridSelector from '../CategoryGridSelector';
import EmptyState from '../EmptyState';
import FormInput from '../FormInput';
import Tappable from '../Tappable';
import currencies from '../../../assets/currencies.json';
import { formatDate } from '../../services/BalanceHistoryDB';
import * as haptics from '../../services/haptics';
import { BUTTON, BUTTON_TEXT, CHIP, CHIP_TEXT, SECTION_LABEL } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, HEIGHTS, SPACING } from '../../styles/designTokens';
import { selectionTint } from '../../utils/colorUtils';
import { matchPeriodPresets, PERIOD_PRESETS, resolvePeriodPreset } from '../../utils/periodPresets';
import {
  FACET_CLEARS,
  isFacetActive,
  orderAmountRange,
  parseAmountBound,
  setDateBound,
} from '../../utils/searchFacets';

// Quiet time after the last keystroke in an amount field, or the last tap in a
// category or account grid, before it is applied to the search. The sheets apply as
// they are used (there is no "apply" step), and a reload per digit or per tap would
// be wasted work.
const AMOUNT_APPLY_DELAY = 300;
const SELECTION_APPLY_DELAY = 300;

// Below this many categories on a side the grid is short enough to read at a
// glance, so no search field is offered (as in the operation picker).
const CATEGORY_SEARCH_THRESHOLD = 8;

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
  // Every preset the range equals: on some days two coincide, and the one tapped
  // must stay marked.
  const selectedPresets = matchPeriodPresets(dateRange);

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
    // A From after the To (or the reverse) would match nothing: the other end
    // follows the pick.
    onChange({ dateRange: setDateBound(dateRange, side, formatDate(selectedDate)) });
  };

  const dateButton = (side, value, placeholder) => (
    <Tappable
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
    </Tappable>
  );

  return (
    <View>
      <View style={styles.optionGrid}>
        {PERIOD_PRESETS.map((preset) => {
          const selected = selectedPresets.includes(preset);
          return (
            <Tappable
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
            </Tappable>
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
          <Tappable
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
          </Tappable>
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

  // Applies whatever the fields hold, when it differs from what is applied. A
  // minimum above the maximum matches nothing, so once the user has finished (left
  // the field, pressed done, closed the sheet) the two trade places and the fields
  // follow. While typing, the pause alone does not swap: "100" typed as a maximum
  // over a minimum of 50 passes through "1".
  const commit = useCallback((finished = false) => {
    const typed = { min: parseAmountBound(textRef.current.minText), max: parseAmountBound(textRef.current.maxText) };
    const { min, max } = finished ? orderAmountRange(typed) : typed;
    const current = rangeRef.current;
    if ((current.min ?? null) === min && (current.max ?? null) === max) return;
    onChangeRef.current({ amountRange: { min, max } });
  }, []);
  const commitFinished = useCallback(() => commit(true), [commit]);
  const commitTyped = useCallback(() => commit(false), [commit]);

  useEffect(() => {
    const timer = setTimeout(commitTyped, AMOUNT_APPLY_DELAY);
    return () => clearTimeout(timer);
  }, [minText, maxText, commitTyped]);

  // Closing the sheet inside the delay must not drop the last keystrokes.
  useEffect(() => commitFinished, [commitFinished]);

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
        onBlur={commitFinished}
        onSubmitEditing={commitFinished}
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

const SIDES = ['expense', 'income'];

// The side the category switch opens on: the Type facet's side when it holds
// exactly one of Expense / Income. Otherwise the side of the first pick (a search
// started from "Find by" on an income category must not open on an empty
// Expense grid), and Expense when nothing is picked.
const initialCategorySide = (types, selectedIds, categories) => {
  const sides = types.filter(type => SIDES.includes(type));
  if (sides.length === 1) return sides[0];
  for (const id of selectedIds) {
    const picked = categories.find(category => category.id === id)?.categoryType;
    if (SIDES.includes(picked)) return picked;
  }
  return 'expense';
};

// Transfers have no category, so a Type facet holding only Transfer leaves nothing
// to pick.
const isTransferOnly = (types) => types.length > 0 && types.every(type => type === 'transfer');

const CategoryBody = ({ categories, selectedIds, onToggle, types, colors, t }) => {
  const [side, setSide] = useState(() => initialCategorySide(types, selectedIds, categories));
  const [query, setQuery] = useState('');
  const optionStyle = useOptionStyle(colors);

  // How many of the picked categories sit on each side: switching sides never
  // drops a pick, so the switch says where the others are.
  const pickedBySide = useMemo(() => {
    const sideById = new Map(categories.map(category => [category.id, category.categoryType]));
    const counts = { expense: 0, income: 0 };
    selectedIds.forEach((id) => {
      const picked = sideById.get(id);
      if (picked in counts) counts[picked] += 1;
    });
    return counts;
  }, [categories, selectedIds]);

  const sideSize = useMemo(
    () => categories.filter(category => !category.isShadow && category.categoryType === side).length,
    [categories, side],
  );

  const switchSide = (next) => {
    if (next === side) return;
    haptics.selection();
    setQuery('');
    setSide(next);
  };

  return (
    <View>
      <View style={styles.optionGrid}>
        {SIDES.map((key) => {
          const selected = side === key;
          const picked = pickedBySide[key];
          const label = picked > 0 ? `${t(key)} · ${picked}` : t(key);
          return (
            <Tappable
              key={key}
              testID={`category-side-${key}`}
              onPress={() => switchSide(key)}
              accessibilityRole="button"
              accessibilityState={{ selected }}
              accessibilityLabel={label}
              style={[styles.option, styles.typeOption, optionStyle(selected)]}
            >
              <Text style={[styles.optionText, { color: selected ? colors.primaryStrong : colors.text }]}>
                {label}
              </Text>
            </Tappable>
          );
        })}
      </View>

      {sideSize >= CATEGORY_SEARCH_THRESHOLD && (
        <View style={styles.categorySearch}>
          <FormInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('search')}
            leftIcon="magnify"
            testID="facet-category-search"
          />
        </View>
      )}

      <View style={styles.categoryGrid}>
        {/* One grid per side: the grid keeps the folder it is standing in, and
            carrying that folder over to the other side would show only its Back
            and "whole category" chips. */}
        <CategoryGridSelector
          key={side}
          categories={categories}
          categoryType={side}
          selectedCategoryIds={selectedIds}
          onSelect={onToggle}
          colors={colors}
          t={t}
          selectableFolders
          query={query}
          onQueryChange={setQuery}
          testIDPrefix="facet-category-option"
        />
      </View>
    </View>
  );
};

CategoryBody.propTypes = {
  categories: PropTypes.array.isRequired,
  selectedIds: PropTypes.array.isRequired,
  onToggle: PropTypes.func.isRequired,
  types: PropTypes.array.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
};

/**
 * A list of picked ids that shows each tap at once and tells the search about it
 * after a pause. A grid of chips is tapped several times in a row, and every change
 * to the search reloads the list from the database: one reload for the last tap of
 * a burst is enough.
 *
 * `ids` is what the grid shows. `flush` applies a pending change now (the sheet
 * calls it when it closes, and the hook does on unmount, so the last taps are never
 * lost); `reset` drops a pending change and shows nothing picked. A change that
 * arrives from outside (the chip's X) is shown unless a tap of the user's is still
 * waiting to be applied.
 */
const useDebouncedIds = (committed, apply) => {
  const [ids, setIds] = useState(committed);
  const idsRef = useRef(committed);
  const timerRef = useRef(null);
  const applyRef = useRef(apply);
  applyRef.current = apply;
  const committedRef = useRef(committed);
  committedRef.current = committed;

  const flush = useCallback(() => {
    if (timerRef.current === null) return;
    clearTimeout(timerRef.current);
    timerRef.current = null;
    // Taps that cancelled each other out leave the search as it was: a reload for
    // nothing would also blank the "Show N" count while it ran.
    const picked = idsRef.current;
    const applied = committedRef.current;
    if (picked.length === applied.length && picked.every(id => applied.includes(id))) return;
    applyRef.current(picked);
  }, []);

  const toggle = useCallback((id) => {
    // From the ref, not from state: two taps before a render must both count.
    const current = idsRef.current;
    idsRef.current = current.includes(id) ? current.filter(other => other !== id) : [...current, id];
    setIds(idsRef.current);
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(flush, SELECTION_APPLY_DELAY);
  }, [flush]);

  const reset = useCallback(() => {
    if (timerRef.current !== null) clearTimeout(timerRef.current);
    timerRef.current = null;
    idsRef.current = [];
    setIds(idsRef.current);
  }, []);

  useEffect(() => {
    if (timerRef.current !== null) return;
    idsRef.current = committed;
    setIds(committed);
  }, [committed]);

  useEffect(() => flush, [flush]);

  return { ids, toggle, flush, reset };
};

const NO_ACCOUNTS = [];
const NO_CATEGORIES = [];

const FacetSheet = ({
  facet = null,
  onClose,
  searchState,
  onChange,
  resultCount,
  hasActiveSearch,
  accounts = NO_ACCOUNTS,
  categories = NO_CATEGORIES,
  colors,
  t,
  language = undefined,
}) => {
  const visible = facet !== null;

  // Category and account picks are applied after a pause (see useDebouncedIds), so
  // what the grids show and what "reset" is enabled by come from the picks, which
  // are ahead of `searchState` by up to a pause.
  const applyCategories = useCallback((categoryIds) => onChange({ categoryIds }), [onChange]);
  const applyAccounts = useCallback((accountIds) => onChange({ accountIds }), [onChange]);
  const pickedCategories = useDebouncedIds(searchState.categoryIds, applyCategories);
  const pickedAccounts = useDebouncedIds(searchState.accountIds, applyAccounts);
  const flushCategories = pickedCategories.flush;
  const flushAccounts = pickedAccounts.flush;

  // Closing the sheet by any route keeps the last taps.
  useEffect(() => {
    if (visible) return;
    flushCategories();
    flushAccounts();
  }, [visible, flushCategories, flushAccounts]);

  const active = visible && isFacetActive(
    { ...searchState, categoryIds: pickedCategories.ids, accountIds: pickedAccounts.ids },
    facet,
  );

  const resetCategories = pickedCategories.reset;
  const resetAccounts = pickedAccounts.reset;
  const handleReset = useCallback(() => {
    if (!facet) return;
    haptics.selection();
    if (facet === 'category') resetCategories();
    if (facet === 'account') resetAccounts();
    // Taps not yet applied are dropped above; the search itself is only told when
    // it holds something to clear.
    if (isFacetActive(searchState, facet)) onChange(FACET_CLEARS[facet]);
  }, [facet, onChange, searchState, resetCategories, resetAccounts]);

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
        selectedAccountIds={pickedAccounts.ids}
        onSelect={pickedAccounts.toggle}
        colors={colors}
        t={t}
        testIDPrefix="facet-account-option"
      />
    );
  } else if (facet === 'category') {
    body = isTransferOnly(searchState.types) ? (
      // Nothing to pick: the sheet still resets a category filter that is set, so
      // a search that now matches nothing can be cleared from here.
      <EmptyState
        testID="facet-category-transfer-only"
        icon="swap-horizontal"
        message={t('facet_category_transfer_only')}
        fill={false}
      />
    ) : (
      <CategoryBody
        categories={categories}
        selectedIds={pickedCategories.ids}
        onToggle={pickedCategories.toggle}
        types={searchState.types}
        colors={colors}
        t={t}
      />
    );
  }

  const showLabel = hasActiveSearch
    ? t('facet_show_count').replace('{count}', String(resultCount))
    : t('facet_show');

  const renderFooter = (dismiss) => (
    <>
      <Tappable
        testID="facet-reset"
        onPress={active ? handleReset : undefined}
        disabled={!active}
        accessibilityRole="button"
        accessibilityState={{ disabled: !active }}
        accessibilityLabel={t('reset')}
        style={[styles.button, styles.resetButton, !active && styles.disabled]}
      >
        <Text style={[styles.buttonText, { color: colors.primaryStrong || colors.primary }]}>{t('reset')}</Text>
      </Tappable>
      <Tappable
        testID="facet-show"
        onPress={dismiss}
        accessibilityRole="button"
        accessibilityLabel={showLabel}
        accessibilityLiveRegion="polite"
        style={[styles.button, styles.showButton, { backgroundColor: colors.primaryFill || colors.primary }]}
      >
        <Text style={[styles.buttonText, { color: colors.onPrimaryFill || '#fff' }]}>{showLabel}</Text>
      </Tappable>
    </>
  );

  return (
    <ModalShell
      visible={visible}
      onDismiss={onClose}
      onCancel={onClose}
      title={visible ? t(TITLE_KEYS[facet]) : ''}
      footer={renderFooter}
      footerDivider="auto"
    >
      <View testID="facet-sheet-body" style={styles.body}>{body}</View>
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
  // Every category (folders too): the Category sheet's grid slices the tree itself.
  categories: PropTypes.array,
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
  // The shell's scroll area has no bottom padding of its own, so without this the
  // last input or button is cut off flush at the bottom edge of the body.
  body: {
    paddingBottom: SPACING.md,
  },
  button: {
    ...BUTTON,
  },
  buttonText: {
    ...BUTTON_TEXT,
  },
  categoryGrid: {
    marginTop: SPACING.md,
  },
  categorySearch: {
    marginTop: SPACING.md,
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
