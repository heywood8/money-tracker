import React, { memo, useCallback, useMemo } from 'react';
import { View, Text, TouchableOpacity, ScrollView, StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import { useSwipeNavigationGesture } from '../../contexts/SwipeNavigationContext';
import { getCategoryNames } from '../../utils/categoryUtils';
import { SPACING, FONT_SIZE, ICON_SIZE } from '../../styles/designTokens';
import { CHIP, CHIP_TEXT } from '../../styles/componentStyles';

/**
 * The strip's height. Fixed, because the list lays rows out before they render
 * (getItemLayout in OperationsList adds this for every row showing a strip).
 */
export const CATEGORY_HINT_ROW_HEIGHT = 40;

/**
 * One alternative: its icon and name, moving the operation there on a tap.
 * Its own memoized component so the press handler is bound once per chip
 * rather than recreated on every render of the strip.
 */
const HintChip = memo(({ operationId, categoryId, name, icon, colors, t, onApply }) => {
  const handlePress = useCallback(() => onApply(operationId, categoryId), [onApply, operationId, categoryId]);
  return (
    <TouchableOpacity
      onPress={handlePress}
      style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.surface }]}
      accessibilityRole="button"
      accessibilityLabel={t('category_hint_apply').replace('{name}', name)}
      testID={`category-hint-apply-${categoryId}`}
    >
      <Icon name={icon} size={ICON_SIZE.xs} color={colors.primaryStrong} />
      <Text style={[styles.chipText, { color: colors.primaryStrong }]} numberOfLines={1}>
        {name}
      </Text>
    </TouchableOpacity>
  );
});

HintChip.displayName = 'HintChip';

HintChip.propTypes = {
  operationId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
  categoryId: PropTypes.string.isRequired,
  name: PropTypes.string,
  icon: PropTypes.string.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  onApply: PropTypes.func.isRequired,
};

/**
 * "Make default": rebinds the shop to the category the row was just moved to.
 */
const MakeDefaultChip = memo(({ operationId, name, colors, t, onMakeDefault }) => {
  const handlePress = useCallback(() => onMakeDefault(operationId), [onMakeDefault, operationId]);
  return (
    <TouchableOpacity
      onPress={handlePress}
      style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.surface }]}
      accessibilityRole="button"
      accessibilityLabel={t('category_default_offer_apply').replace('{name}', name)}
      testID={`category-default-offer-accept-${operationId}`}
    >
      <Icon name="check" size={ICON_SIZE.xs} color={colors.primaryStrong} />
      <Text style={[styles.chipText, { color: colors.primaryStrong }]} numberOfLines={1}>
        {t('category_default_offer_accept')}
      </Text>
    </TouchableOpacity>
  );
});

MakeDefaultChip.displayName = 'MakeDefaultChip';

MakeDefaultChip.propTypes = {
  operationId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
  name: PropTypes.string,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  onMakeDefault: PropTypes.func.isRequired,
};

/**
 * The other categories an automatically booked operation may belong to, under
 * its row: "✕  Or maybe: [Restaurants] [Fast food]".
 *
 * Shown for a purchase from a shop that spans several categories (see
 * services/notifications/categoryHints.js): the booking went to the shop's
 * default, and the shop's history says it is often one of these instead. A tap
 * on a chip moves the operation there; ✕ keeps it where it is. Either answer
 * removes the strip, and so does changing the category any other way.
 *
 * Given `defaultCategoryId` instead of `alternatives`, the same strip asks the
 * follow-up (services/notifications/defaultCategoryOffers.js): the row was just
 * moved to a category that has become the shop's usual one, so "✕  Always book
 * as Restaurants? [✓ Make default]". The chip rebinds the shop; ✕ keeps its
 * default.
 *
 * Laid out like the label suggestions under a freshly added row
 * (DescriptionSuggestionRow), so the two read as the same kind of offer.
 */
const CategoryHintRow = ({
  operationId,
  alternatives = null,
  defaultCategoryId = null,
  categories,
  getCategoryInfo,
  colors,
  t,
  onApply = null,
  onMakeDefault = null,
  onDismiss,
}) => {
  // Sideways drags on the chips scroll the strip rather than switch tabs.
  const swipeGesture = useSwipeNavigationGesture();
  const scrollGesture = useMemo(() => {
    const native = Gesture.Native();
    return swipeGesture ? native.blocksExternalGesture(swipeGesture) : native;
  }, [swipeGesture]);

  const offering = !(alternatives && alternatives.length > 0) && defaultCategoryId != null;

  const chips = useMemo(() => (alternatives || []).map((categoryId) => ({
    categoryId,
    name: getCategoryNames(categoryId, categories, t).categoryName,
    icon: getCategoryInfo(categoryId)?.icon || 'shape-outline',
  })), [alternatives, categories, getCategoryInfo, t]);

  const defaultName = useMemo(
    () => (offering ? getCategoryNames(defaultCategoryId, categories, t).categoryName : null),
    [offering, defaultCategoryId, categories, t],
  );

  const handleDismiss = useCallback(() => onDismiss(operationId), [onDismiss, operationId]);

  return (
    <View
      style={styles.container}
      testID={offering ? `category-default-offer-${operationId}` : `category-hint-${operationId}`}
    >
      <View style={styles.xSlot}>
        <TouchableOpacity
          onPress={handleDismiss}
          style={[styles.chip, styles.dismissChip, { borderColor: colors.border, backgroundColor: colors.surface }]}
          accessibilityRole="button"
          accessibilityLabel={t(offering ? 'category_default_offer_keep' : 'category_hint_keep')}
          testID={offering ? `category-default-offer-dismiss-${operationId}` : `category-hint-dismiss-${operationId}`}
        >
          <Text style={[styles.chipText, { color: colors.mutedText }]}>✕</Text>
        </TouchableOpacity>
      </View>
      <GestureDetector gesture={scrollGesture}>
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="always"
          contentContainerStyle={styles.chipRow}
          style={styles.chipScroll}
        >
          <Text style={[styles.lead, { color: colors.mutedText }]} numberOfLines={1}>
            {offering
              ? t('category_default_offer_lead').replace('{name}', defaultName || '')
              : t('category_hint_lead')}
          </Text>
          {offering && onMakeDefault && (
            <MakeDefaultChip
              operationId={operationId}
              name={defaultName}
              colors={colors}
              t={t}
              onMakeDefault={onMakeDefault}
            />
          )}
          {!offering && onApply && chips.map((chip) => (
            <HintChip
              key={chip.categoryId}
              operationId={operationId}
              categoryId={chip.categoryId}
              name={chip.name}
              icon={chip.icon}
              colors={colors}
              t={t}
              onApply={onApply}
            />
          ))}
        </ScrollView>
      </GestureDetector>
    </View>
  );
};

const styles = StyleSheet.create({
  chip: CHIP,
  chipRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    paddingRight: SPACING.lg,
  },
  chipScroll: {
    flex: 1,
  },
  chipText: CHIP_TEXT,
  container: {
    alignItems: 'center',
    flexDirection: 'row',
    height: CATEGORY_HINT_ROW_HEIGHT,
    paddingBottom: SPACING.xs,
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.lg,
  },
  dismissChip: {
    paddingHorizontal: SPACING.sm,
  },
  lead: {
    fontSize: FONT_SIZE.sm,
    marginRight: SPACING.xs,
  },
  xSlot: {
    alignItems: 'flex-start',
    marginRight: SPACING.md,
    width: 32,
  },
});

CategoryHintRow.propTypes = {
  // The database hands back integer ids; a hint is keyed by their string form.
  operationId: PropTypes.oneOfType([PropTypes.string, PropTypes.number]).isRequired,
  // One of the two: the alternatives (a hint), or the category to make the
  // shop's default (an offer). Alternatives win when both are given.
  alternatives: PropTypes.arrayOf(PropTypes.string),
  defaultCategoryId: PropTypes.string,
  categories: PropTypes.array.isRequired,
  getCategoryInfo: PropTypes.func.isRequired,
  colors: PropTypes.shape({
    border: PropTypes.string.isRequired,
    primary: PropTypes.string.isRequired,
    mutedText: PropTypes.string.isRequired,
    surface: PropTypes.string.isRequired,
  }).isRequired,
  t: PropTypes.func.isRequired,
  onApply: PropTypes.func,
  onMakeDefault: PropTypes.func,
  onDismiss: PropTypes.func.isRequired,
};

export default memo(CategoryHintRow);
