import React, { useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TouchableOpacity, TextInput, StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import DateTimePicker from '@react-native-community/datetimepicker';
import PropTypes from 'prop-types';
import { formatDate } from '../../services/BalanceHistoryDB';
import currencies from '../../../assets/currencies.json';
import { CHIP, CHIP_TEXT, SECTION_LABEL } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, SPACING } from '../../styles/designTokens';
import { selectionTint } from '../../utils/colorUtils';
import * as haptics from '../../services/haptics';

const ExpandableFilters = ({
  filters,
  onFilterChange,
  accounts,
  colors,
  t,
  language,
  isExpanded = true,
  onCloseSearch = null,
}) => {
  const [showStartDatePicker, setShowStartDatePicker] = useState(false);
  const [showEndDatePicker, setShowEndDatePicker] = useState(false);
  const [localMinAmount, setLocalMinAmount] = useState(
    filters.amountRange?.min != null ? String(filters.amountRange.min) : '',
  );
  const [localMaxAmount, setLocalMaxAmount] = useState(
    filters.amountRange?.max != null ? String(filters.amountRange.max) : '',
  );

  // Sync local amount inputs when filters change externally (Clear all, chip clear, etc.)
  useEffect(() => {
    const min = filters.amountRange?.min;
    const newMin = min != null ? String(min) : '';
    const parsedLocalMin = localMinAmount === '' ? null : parseFloat(localMinAmount.replace(',', '.'));
    if ((min == null && localMinAmount !== '')
      || (min != null && parsedLocalMin !== min)) {
      setLocalMinAmount(newMin);
    }
  }, [filters.amountRange?.min]);

  useEffect(() => {
    const max = filters.amountRange?.max;
    const newMax = max != null ? String(max) : '';
    const parsedLocalMax = localMaxAmount === '' ? null : parseFloat(localMaxAmount.replace(',', '.'));
    if ((max == null && localMaxAmount !== '')
      || (max != null && parsedLocalMax !== max)) {
      setLocalMaxAmount(newMax);
    }
  }, [filters.amountRange?.max]);

  // Currency hint for the amount inputs: shown only when every account shares one
  // currency (the common case). Mixed currencies make a single symbol misleading, so
  // we show none rather than guess.
  const currencySymbol = useMemo(() => {
    if (!accounts || accounts.length === 0) return null;
    const first = accounts[0]?.currency;
    if (!first || !accounts.every(a => a.currency === first)) return null;
    const meta = currencies[first];
    return meta?.symbol_native || meta?.symbol || first;
  }, [accounts]);

  if (!isExpanded) {
    return null;
  }

  // Locale-tolerant parse: accept "1,5" as 1.5; reject NaN and negatives.
  const parseAmount = (str) => {
    if (str === '' || str === '-' || str === '.') return null;
    const value = parseFloat(str.replace(',', '.'));
    if (isNaN(value) || value < 0) return null;
    return value;
  };

  // Push the parsed min/max into the shared filter state. Wired to both onBlur and
  // onSubmitEditing so the range applies whether the user taps "done" or moves focus
  // away — previously it only committed on blur (QoL-13).
  const commitMinAmount = () => {
    onFilterChange({ amountRange: { ...filters.amountRange, min: parseAmount(localMinAmount) } });
  };
  const commitMaxAmount = () => {
    onFilterChange({ amountRange: { ...filters.amountRange, max: parseAmount(localMaxAmount) } });
  };

  const toggleType = (type) => {
    haptics.selection();
    const newTypes = filters.types.includes(type)
      ? filters.types.filter(t => t !== type)
      : [...filters.types, type];
    onFilterChange({ types: newTypes });
  };

  const toggleAccount = (accountId) => {
    haptics.selection();
    const newAccountIds = filters.accountIds.includes(accountId)
      ? filters.accountIds.filter(id => id !== accountId)
      : [...filters.accountIds, accountId];
    onFilterChange({ accountIds: newAccountIds });
  };

  // On Android a cancelled picker still calls onChange, with the date it opened
  // on as the "selected" one: today, for a filter with no date yet. Taken at
  // face value, pressing Cancel on "From" set the filter to today and hid the
  // whole history. Only a confirmed pick changes the filter.
  const handleStartDateChange = (event, selectedDate) => {
    setShowStartDatePicker(false);
    if (event?.type === 'dismissed') return;
    if (selectedDate) {
      const dateStr = formatDate(selectedDate);
      onFilterChange({
        dateRange: { ...filters.dateRange, startDate: dateStr },
      });
    }
  };

  const handleEndDateChange = (event, selectedDate) => {
    setShowEndDatePicker(false);
    if (event?.type === 'dismissed') return;
    if (selectedDate) {
      const dateStr = formatDate(selectedDate);
      onFilterChange({
        dateRange: { ...filters.dateRange, endDate: dateStr },
      });
    }
  };

  const formatDateDisplay = (dateStr) => {
    if (!dateStr) return '';
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return '';
    // The APP's language, not the device's — see OperationsList.formatDate.
    return new Date(y, m - 1, d).toLocaleDateString(language || undefined);
  };

  const parseDateLocal = (dateStr) => {
    if (!dateStr) return new Date();
    const [y, m, d] = dateStr.split('-').map(Number);
    if (!y || !m || !d) return new Date();
    const parsed = new Date(y, m - 1, d);
    if (isNaN(parsed.getTime())) return new Date();
    return parsed;
  };

  // Count of active filter facets, surfaced in the sticky footer so the user
  // sees how much is applied without scrolling back through every section.
  const activeCount = (filters.types?.length || 0)
    + (filters.accountIds?.length || 0)
    + (filters.categoryIds?.length || 0)
    + (filters.labels?.length || 0)
    + (filters.dateRange?.startDate || filters.dateRange?.endDate ? 1 : 0)
    + (filters.amountRange?.min != null || filters.amountRange?.max != null ? 1 : 0)
    + (filters.text ? 1 : 0);

  const tileStyle = [styles.section, { backgroundColor: colors.glassSurfaceStrong, borderColor: colors.glassBorder }];
  const selectedBackground = selectionTint(colors.primary, colors.inputBackground);

  return (
    <View testID="expandable-filters" style={styles.container}>
      <ScrollView style={styles.scrollView} contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Type Section */}
        <View style={tileStyle}>
          <Text style={[styles.sectionLabel, { color: colors.mutedText }]}>
            {t('operation_type')}
          </Text>
          <View style={styles.chipContainer}>
            {['expense', 'income', 'transfer'].map(type => {
              const isSelected = filters.types.includes(type);
              // A selected chip is a tint of the accent carrying
              // `colors.primaryStrong` text rather than white on a solid accent:
              // white measures ~4.0:1 on the light accent and ~2.6:1 on the dark
              // one, under WCAG AA for text this size. Same treatment as the
              // category and account grids.
              const chipStyle = {
                backgroundColor: isSelected ? selectedBackground : colors.inputBackground,
                borderColor: isSelected ? colors.primary : colors.glassBorder,
              };
              const chipTextColor = isSelected ? colors.primaryStrong : colors.text;
              return (
                <TouchableOpacity
                  key={type}
                  style={[styles.chip, chipStyle]}
                  onPress={() => toggleType(type)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Icon
                    name={type === 'expense' ? 'minus-circle' : type === 'income' ? 'plus-circle' : 'swap-horizontal'}
                    size={18}
                    color={chipTextColor}
                  />
                  <Text style={[styles.chipText, { color: chipTextColor }]}>
                    {t(type)}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>

        {/* Date Range Section */}
        <View style={tileStyle}>
          <Text style={[styles.sectionLabel, { color: colors.mutedText }]}>
            {t('date_range')}
          </Text>
          <View style={styles.dateRangeContainer}>
            <TouchableOpacity
              style={[styles.dateInput, { backgroundColor: colors.inputBackground, borderColor: colors.glassBorder }]}
              onPress={() => setShowStartDatePicker(true)}
            >
              <Icon name="calendar" size={20} color={colors.mutedText} />
              <Text style={[styles.dateInputText, { color: filters.dateRange.startDate ? colors.text : colors.mutedText }]}>
                {filters.dateRange.startDate ? formatDateDisplay(filters.dateRange.startDate) : t('from_date')}
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.dateInput, { backgroundColor: colors.inputBackground, borderColor: colors.glassBorder }]}
              onPress={() => setShowEndDatePicker(true)}
            >
              <Icon name="calendar" size={20} color={colors.mutedText} />
              <Text style={[styles.dateInputText, { color: filters.dateRange.endDate ? colors.text : colors.mutedText }]}>
                {filters.dateRange.endDate ? formatDateDisplay(filters.dateRange.endDate) : t('to_date')}
              </Text>
            </TouchableOpacity>
          </View>
          {(filters.dateRange.startDate || filters.dateRange.endDate) && (
            <TouchableOpacity
              style={styles.clearDateButton}
              onPress={() => {
                haptics.selection();
                onFilterChange({ dateRange: { startDate: null, endDate: null } });
              }}
            >
              <Text style={[styles.clearDateButtonText, { color: colors.primary }]}>
                {t('clear')}
              </Text>
            </TouchableOpacity>
          )}
        </View>

        {/* Amount Range Section */}
        <View style={tileStyle}>
          <Text style={[styles.sectionLabel, { color: colors.mutedText }]}>
            {t('amount_range')}
          </Text>
          <View style={styles.amountRangeContainer}>
            <View style={[styles.amountInputWrap, { backgroundColor: colors.inputBackground, borderColor: colors.glassBorder }]}>
              {currencySymbol && (
                <Text style={[styles.amountCurrencyHint, { color: colors.mutedText }]}>{currencySymbol}</Text>
              )}
              <TextInput
                style={[styles.amountInputField, { color: colors.text }]}
                value={localMinAmount}
                onChangeText={setLocalMinAmount}
                onBlur={commitMinAmount}
                onSubmitEditing={commitMinAmount}
                returnKeyType="done"
                placeholder={t('min_amount')}
                placeholderTextColor={colors.mutedText}
                keyboardType="numeric"
              />
            </View>
            <Text style={[styles.amountRangeSeparator, { color: colors.mutedText }]}>-</Text>
            <View style={[styles.amountInputWrap, { backgroundColor: colors.inputBackground, borderColor: colors.glassBorder }]}>
              {currencySymbol && (
                <Text style={[styles.amountCurrencyHint, { color: colors.mutedText }]}>{currencySymbol}</Text>
              )}
              <TextInput
                style={[styles.amountInputField, { color: colors.text }]}
                value={localMaxAmount}
                onChangeText={setLocalMaxAmount}
                onBlur={commitMaxAmount}
                onSubmitEditing={commitMaxAmount}
                returnKeyType="done"
                placeholder={t('max_amount')}
                placeholderTextColor={colors.mutedText}
                keyboardType="numeric"
              />
            </View>
          </View>
        </View>

        {/* Accounts Section */}
        <View style={[tileStyle, styles.sectionLast]}>
          <Text style={[styles.sectionLabel, { color: colors.mutedText }]}>
            {t('accounts')}
          </Text>
          <View style={styles.chipContainer}>
            {accounts.map(account => {
              const isSelected = filters.accountIds.includes(account.id);
              const chipTextColor = isSelected ? colors.primaryStrong : colors.text;
              return (
                <TouchableOpacity
                  key={account.id}
                  style={[styles.chip, {
                    backgroundColor: isSelected ? selectedBackground : colors.inputBackground,
                    borderColor: isSelected ? colors.primary : colors.glassBorder,
                  }]}
                  onPress={() => toggleAccount(account.id)}
                  accessibilityRole="button"
                  accessibilityState={{ selected: isSelected }}
                >
                  <Text style={[styles.chipText, { color: chipTextColor }]}>
                    {account.name}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        </View>
      </ScrollView>

      {/* Sticky footer: active-filter count on the left, clear-all + close on
          the right so both stay reachable at the bottom without stretching a
          thumb up to the search pill. */}
      <View style={[styles.footer, { borderTopColor: colors.glassBorder }]}>
        <View style={styles.footerCountWrap}>
          {activeCount > 0 && (
            <>
              <Icon name="filter-variant" size={15} color={colors.mutedText} />
              <Text style={[styles.footerCount, { color: colors.mutedText }]}>
                {activeCount}
              </Text>
            </>
          )}
        </View>
        <View style={styles.footerActions}>
          <TouchableOpacity
            testID="clear-all-button"
            style={[styles.footerButton, activeCount === 0 && styles.footerButtonDisabled]}
            onPress={() => {
              // Nothing to clear means nothing to feel.
              if (activeCount > 0) haptics.selection();
              onFilterChange({
                text: '',
                types: [],
                accountIds: [],
                categoryIds: [],
                labels: [],
                dateRange: { startDate: null, endDate: null },
                amountRange: { min: null, max: null },
              });
            }}
          >
            <Icon name="filter-remove-outline" size={16} color={colors.primary} />
            <Text style={[styles.footerButtonText, { color: colors.primary }]}>
              {t('clear_all')}
            </Text>
          </TouchableOpacity>
          {onCloseSearch && (
            <TouchableOpacity
              testID="close-search-footer-button"
              style={styles.footerButton}
              onPress={onCloseSearch}
            >
              <Icon name="close" size={16} color={colors.primary} />
              <Text style={[styles.footerButtonText, { color: colors.primary }]}>
                {t('close')}
              </Text>
            </TouchableOpacity>
          )}
        </View>
      </View>

      {/* Date Pickers */}
      {showStartDatePicker && (
        <DateTimePicker
          value={parseDateLocal(filters.dateRange.startDate)}
          mode="date"
          display="default"
          onChange={handleStartDateChange}
        />
      )}
      {showEndDatePicker && (
        <DateTimePicker
          value={parseDateLocal(filters.dateRange.endDate)}
          mode="date"
          display="default"
          onChange={handleEndDateChange}
        />
      )}
    </View>
  );
};

ExpandableFilters.propTypes = {
  filters: PropTypes.shape({
    text: PropTypes.string,
    types: PropTypes.array,
    accountIds: PropTypes.array,
    categoryIds: PropTypes.array,
    labels: PropTypes.array,
    dateRange: PropTypes.object,
    amountRange: PropTypes.object,
  }).isRequired,
  onFilterChange: PropTypes.func.isRequired,
  accounts: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string,
    name: PropTypes.string,
    currency: PropTypes.string,
  })).isRequired,
  colors: PropTypes.shape({
    background: PropTypes.string,
    text: PropTypes.string,
    mutedText: PropTypes.string,
    border: PropTypes.string,
    primary: PropTypes.string,
    primaryStrong: PropTypes.string,
    selected: PropTypes.string,
    inputBackground: PropTypes.string,
    inputBorder: PropTypes.string,
    glassSurface: PropTypes.string,
    glassSurfaceStrong: PropTypes.string,
    glassBorder: PropTypes.string,
  }).isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
  isExpanded: PropTypes.bool,
  onCloseSearch: PropTypes.func,
};

const styles = StyleSheet.create({
  amountCurrencyHint: {
    fontSize: FONT_SIZE.md,
    fontWeight: '600',
    marginRight: 6,
  },
  amountInputField: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    paddingVertical: 9,
  },
  amountInputWrap: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    paddingHorizontal: 12,
  },
  amountRangeContainer: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
  },
  amountRangeSeparator: {
    fontSize: FONT_SIZE.base,
  },
  chip: CHIP,
  chipContainer: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 6,
  },
  chipText: CHIP_TEXT,
  clearDateButton: {
    marginTop: 7,
  },
  clearDateButtonText: {
    fontSize: FONT_SIZE.md,
    fontWeight: '500',
  },
  container: {
    flex: 1,
  },
  dateInput: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingHorizontal: 12,
    paddingVertical: 9,
  },
  dateInputText: {
    fontSize: FONT_SIZE.md,
  },
  dateRangeContainer: {
    flexDirection: 'row',
    gap: SPACING.md,
  },
  footer: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingBottom: 12,
    paddingHorizontal: 12,
    paddingTop: 10,
  },
  footerActions: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 18,
  },
  footerButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 6,
    paddingVertical: 6,
  },
  footerButtonDisabled: {
    opacity: 0.4,
  },
  footerButtonText: {
    fontSize: FONT_SIZE.md,
    fontWeight: '600',
  },
  footerCount: {
    fontSize: 13,
    fontWeight: '600',
  },
  footerCountWrap: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 5,
    minHeight: 18,
  },
  scrollContent: {
    paddingBottom: 8,
    paddingHorizontal: 12,
    // Clears the search area that overlaps the panel's tucked-in top edge so the
    // first section label isn't hidden behind the pill (see PANEL_OVERLAP).
    paddingTop: 20,
  },
  scrollView: {
    flex: 1,
  },
  section: {
    borderRadius: 14,
    borderWidth: StyleSheet.hairlineWidth,
    marginBottom: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  sectionLabel: {
    ...SECTION_LABEL,
    marginBottom: SPACING.xs,
  },
  sectionLast: {
    marginBottom: 0,
  },
});

export default ExpandableFilters;
