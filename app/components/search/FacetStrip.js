import React, { useMemo } from 'react';
import { View, Text, Pressable, ScrollView, StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import { useSwipeNavigationGesture } from '../../contexts/SwipeNavigationContext';
import {
  FACET_STRIP_HEIGHT, FACET_STRIP_PADDING, HEIGHTS, HORIZONTAL_PADDING, ICON_SIZE, PILL_BORDER_ALPHA, PILL_SURFACE_ALPHA, SPACING,
} from '../../styles/designTokens';
import { formatLocalDate } from '../../utils/dateUtils';
import { CHIP, CHIP_TEXT } from '../../styles/componentStyles';
import { withAlpha, selectionTint } from '../../utils/colorUtils';
import { getAppliedFilterParts } from '../../utils/appliedFilters';
import { FACETS, LABEL_FACET } from '../../utils/searchFacets';
import * as haptics from '../../services/haptics';

// A chip is drawn 36 dp tall, but what takes the touch is a 44 dp tall box around
// it: hitSlop cannot be relied on for this, since a child's slop does not reach
// past its parent's bounds. The drawn pill sits behind the touchable parts.
const CHIP_HEIGHT = 36;
const TARGET = HEIGHTS.buttonCompact;

// Dimmed when pressed rather than a Tappable's ripple: the touch box is taller
// than the drawn pill, so a ripple would show outside the chip.
const bodyStyle = ({ pressed }) => [styles.chipBody, pressed && styles.pressed];
const clearStyle = ({ pressed }) => [styles.clear, pressed && styles.pressed];

/**
 * The facet chips under the open search field. Pure: it renders the chips from
 * the search state and reports taps, it never writes the state itself.
 *
 * An empty facet reads as its name. A facet holding a value reads as that value
 * in the selected style with an X at its end, and that X only ever erases the one
 * facet.
 */
const FacetStrip = ({
  searchState,
  onOpenFacet,
  onClearFacet,
  colors,
  t,
  language,
  getCategoryName = null,
  getAccountName = null,
}) => {
  // The period reads against today, so the day is a dependency: past midnight a
  // "This month" that has become last month is worded as the range it is.
  const todayKey = formatLocalDate(new Date());
  const partByField = useMemo(() => {
    const parts = getAppliedFilterParts(searchState, { t, language, getCategoryName, getAccountName });
    return Object.fromEntries(parts.map(part => [part.key, part]));
  }, [searchState, t, language, getCategoryName, getAccountName, todayKey]);

  const facets = partByField.labels ? [...FACETS, LABEL_FACET] : FACETS;
  // The strip floats over the list like the search pill above it, so an empty
  // chip is drawn with the pill's own translucent surface and border (SearchBar);
  // a chip holding a value is opaque enough to read over list text.
  const plainBackground = withAlpha(colors.surface, PILL_SURFACE_ALPHA);
  const plainBorder = withAlpha(colors.border, PILL_BORDER_ALPHA);
  const selectedBackground = selectionTint(colors.primary, colors.surface);

  // The screen-swipe Pan wins a sideways drag unless the strip's native scroll
  // blocks it: with the Native gesture on the ScrollView, a drag that starts
  // anywhere on the strip (chips, gaps, padding) scrolls it instead of switching
  // screens. Same pattern as DescriptionSuggestionRow.
  const swipeGesture = useSwipeNavigationGesture();
  const scrollGesture = useMemo(() => {
    const native = Gesture.Native();
    return swipeGesture ? native.blocksExternalGesture(swipeGesture) : native;
  }, [swipeGesture]);

  return (
    <GestureDetector gesture={scrollGesture}>
      <ScrollView
        testID="facet-strip"
        horizontal
        showsHorizontalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={styles.container}
        contentContainerStyle={styles.content}
      >
        {facets.map(({ key, field, nameKey }) => {
          const part = partByField[field];
          const value = part ? part.label : null;
          const active = value !== null;
          const name = t(nameKey);
          const textColor = active ? colors.primaryStrong || colors.primary : colors.text;
          const chipStyle = {
            backgroundColor: active ? selectedBackground : plainBackground,
            borderColor: active ? colors.primary : plainBorder,
          };
          // The label chip has no sheet to open (a label cannot be picked here), so
          // its body is plain text and only the X acts.
          const opensSheet = key !== 'label';
          // "Food +2": when the name is too long for the chip it is the name that is
          // cut, never the "+2" saying how many more the facet holds.
          const body = active && part.more ? (
            <View style={styles.valueRow}>
              <Text style={[styles.chipText, { color: textColor }]} numberOfLines={1}>{part.name}</Text>
              <Text style={[styles.chipText, styles.more, { color: textColor }]}>{` +${part.more}`}</Text>
            </View>
          ) : (
            <Text style={[styles.chipText, { color: textColor }]} numberOfLines={1}>
              {active ? value : name}
            </Text>
          );

          return (
            <View key={key} testID={`facet-chip-${key}`} style={styles.chip}>
              <View testID={`facet-chip-${key}-pill`} pointerEvents="none" style={[styles.pill, chipStyle]} />
              {opensSheet ? (
                <Pressable
                  testID={`facet-chip-${key}-open`}
                  onPress={() => {
                    haptics.selection();
                    onOpenFacet(key);
                  }}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={active ? `${name}: ${value}` : name}
                  accessibilityHint={t('facet_open_hint').replace('{facet}', name)}
                  style={bodyStyle}
                >
                  {body}
                  {!active && <Icon name="chevron-down" size={ICON_SIZE.xs} color={colors.mutedText} />}
                </Pressable>
              ) : (
                <View
                  testID={`facet-chip-${key}-open`}
                  accessible
                  accessibilityState={{ selected: active }}
                  accessibilityLabel={`${name}: ${value}`}
                  style={styles.chipBody}
                >
                  {body}
                </View>
              )}
              {active && (
                <Pressable
                  testID={`facet-chip-${key}-clear`}
                  onPress={() => {
                    // Dropping a facet is the other half of choosing it.
                    haptics.selection();
                    onClearFacet(key);
                  }}
                  accessibilityRole="button"
                  accessibilityLabel={t('clear_facet').replace('{facet}', name)}
                  style={clearStyle}
                >
                  <Icon name="close" size={ICON_SIZE.xs} color={textColor} />
                </Pressable>
              )}
            </View>
          );
        })}
      </ScrollView>
    </GestureDetector>
  );
};

FacetStrip.propTypes = {
  searchState: PropTypes.shape({
    text: PropTypes.string,
    types: PropTypes.array,
    accountIds: PropTypes.array,
    categoryIds: PropTypes.array,
    labels: PropTypes.array,
    dateRange: PropTypes.shape({
      startDate: PropTypes.string,
      endDate: PropTypes.string,
    }),
    amountRange: PropTypes.shape({
      min: PropTypes.number,
      max: PropTypes.number,
    }),
  }).isRequired,
  // Called with the facet key (`period | category | type | account | amount`).
  onOpenFacet: PropTypes.func.isRequired,
  // Called with the facet key, including `label`.
  onClearFacet: PropTypes.func.isRequired,
  colors: PropTypes.shape({
    surface: PropTypes.string.isRequired,
    border: PropTypes.string.isRequired,
    text: PropTypes.string.isRequired,
    mutedText: PropTypes.string.isRequired,
    primary: PropTypes.string.isRequired,
    primaryStrong: PropTypes.string,
  }).isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
  getCategoryName: PropTypes.func,
  getAccountName: PropTypes.func,
};

const styles = StyleSheet.create({
  // The touch box: 44 dp tall, as wide as its parts. The pill is drawn inside it.
  chip: {
    alignItems: 'center',
    flexDirection: 'row',
    height: TARGET,
  },
  chipBody: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    height: TARGET,
    paddingHorizontal: SPACING.md,
  },
  chipText: {
    ...CHIP_TEXT,
    flexShrink: 1,
    maxWidth: 180,
  },
  clear: {
    alignItems: 'center',
    height: TARGET,
    justifyContent: 'center',
    // Pulls the X close to the value; the width is what makes the 44 dp target.
    marginLeft: -SPACING.md,
    width: TARGET,
  },
  // No background and no border: the strip floats over the list, and what shows
  // around the chips is the list itself (transparent still takes the drag).
  container: {
    flexGrow: 0,
    flexShrink: 0,
    height: FACET_STRIP_HEIGHT,
  },
  content: {
    alignItems: 'center',
    gap: SPACING.sm,
    paddingHorizontal: HORIZONTAL_PADDING,
    // Part of the grab area: the ScrollView owns the drag, so a touch on this
    // padding scrolls the strip. FacetStripReveal's fallback height follows it.
    paddingVertical: FACET_STRIP_PADDING,
  },
  more: {
    flexShrink: 0,
  },
  // The drawn chip, centred in the touch box.
  pill: {
    ...CHIP,
    height: CHIP_HEIGHT,
    left: 0,
    position: 'absolute',
    right: 0,
    top: (TARGET - CHIP_HEIGHT) / 2,
  },
  pressed: {
    opacity: 0.5,
  },
  // The name and its "+N", side by side.
  valueRow: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 1,
  },
});

export default FacetStrip;
