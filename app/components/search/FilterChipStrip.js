import React from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { HORIZONTAL_PADDING } from '../../styles/designTokens';
import { CHIP, CHIP_TEXT } from '../../styles/componentStyles';
import { getAppliedFilterParts } from '../../utils/appliedFilters';
import * as haptics from '../../services/haptics';

const FilterChipStrip = ({ searchState, onClearGroup, colors, t, language, getCategoryName = null }) => {
  // The wording is shared with the collapsed pill (see appliedFilters). A single
  // category is named; the name comes from the host, which holds the category
  // tree (and its translations).
  const chips = getAppliedFilterParts(searchState, { t, language, getCategoryName }).map((part) => {
    if (part.key !== 'text') return part;
    const display = part.label.length > 24 ? `${part.label.slice(0, 24)}…` : part.label;
    return { key: 'text', label: `"${display}"` };
  });

  if (chips.length === 0) {
    return null;
  }

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      style={[styles.container, { backgroundColor: colors.background, borderBottomColor: colors.border }]}
      contentContainerStyle={styles.content}
    >
      {chips.map(({ key, label }) => (
        <View
          key={key}
          testID={`chip-${key}`}
          style={[
            styles.chip,
            { backgroundColor: `${colors.primary}20`, borderColor: colors.primary },
          ]}
        >
          <Text style={[styles.chipText, { color: colors.primary }]}>{label}</Text>
          <TouchableOpacity
            testID={`clear-chip-${key}`}
            onPress={() => {
              // Dropping a chip is the other half of toggling its filter.
              haptics.selection();
              onClearGroup(key);
            }}
            hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
          >
            <Icon name="close" size={13} color={colors.primary} />
          </TouchableOpacity>
        </View>
      ))}
    </ScrollView>
  );
};

FilterChipStrip.propTypes = {
  language: PropTypes.string,
  searchState: PropTypes.shape({
    text: PropTypes.string,
    types: PropTypes.array.isRequired,
    accountIds: PropTypes.array.isRequired,
    categoryIds: PropTypes.array.isRequired,
    labels: PropTypes.array,
    dateRange: PropTypes.shape({
      startDate: PropTypes.string,
      endDate: PropTypes.string,
    }).isRequired,
    amountRange: PropTypes.shape({
      min: PropTypes.number,
      max: PropTypes.number,
    }).isRequired,
  }).isRequired,
  onClearGroup: PropTypes.func.isRequired,
  // Resolves a category id to the name to show; without it a category filter
  // reads as a count.
  getCategoryName: PropTypes.func,
  colors: PropTypes.shape({
    background: PropTypes.string.isRequired,
    primary: PropTypes.string.isRequired,
    border: PropTypes.string.isRequired,
  }).isRequired,
  t: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  chip: CHIP,
  chipText: CHIP_TEXT,
  container: {
    borderBottomWidth: 1,
  },
  content: {
    gap: 7,
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: 7,
  },
});

export default FilterChipStrip;
