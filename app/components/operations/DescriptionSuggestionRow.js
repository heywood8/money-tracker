import React, { memo, useEffect, useMemo, useRef } from 'react';
import { View, Text, Animated, ScrollView, StyleSheet } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { GestureDetector, Gesture } from 'react-native-gesture-handler';
import Tappable from '../Tappable';
import { SPACING, DURATION, ICON_SIZE } from '../../styles/designTokens';
import { useSwipeNavigationGesture } from '../../contexts/SwipeNavigationContext';
import { displayLabel } from '../../utils/labelUtils';
import { motionDuration } from '../../utils/reducedMotion';
import { CHIP, CHIP_TEXT } from '../../styles/componentStyles';

// How long the row stays on screen before it dismisses itself. The suggestions
// are an offer, not a task: once the user has moved on to the next entry (or put
// the phone down), a stale strip of chips pinned under an old operation is just
// clutter. Two minutes is long enough to finish typing the next operation and
// come back to tag this one. Shared with OperationsScreen, which owns the state
// the timer clears.
export const SUGGESTION_TIMEOUT_MS = 120000;

const DescriptionSuggestionRow = ({ chips, colors, t = (key) => key, onApply, onDismiss }) => {
  // Entry polish only (rise into place). Like UndoSnackbar, this row is
  // inserted into an already-mounted virtualized list cell, where a
  // native-driver animation can fail to attach — so visibility must never
  // depend on an animation running. The row mounts fully opaque.
  const entryAnim = useRef(new Animated.Value(0)).current;

  // Give horizontal scrolling over the chips priority over the screen-swipe
  // gesture: the native scroll blocks the external Pan until it fails, so a
  // sideways drag on the chips scrolls the strip instead of switching screens.
  const swipeGesture = useSwipeNavigationGesture();
  const scrollGesture = useMemo(() => {
    const native = Gesture.Native();
    return swipeGesture ? native.blocksExternalGesture(swipeGesture) : native;
  }, [swipeGesture]);

  useEffect(() => {
    Animated.timing(entryAnim, {
      toValue: 1,
      duration: motionDuration(DURATION.fast),
      useNativeDriver: true,
    }).start();
  }, []);

  const translateY = entryAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [6, 0],
  });

  return (
    <Animated.View
      style={[styles.container, { transform: [{ translateY }] }]}
    >
      <View style={styles.row}>
        <View style={styles.xSlot}>
          <Tappable
            onPress={onDismiss}
            style={[styles.chip, styles.dismissChip, { borderColor: colors.border, backgroundColor: colors.surface }]}
            accessibilityRole="button"
            accessibilityLabel={t('dismiss_suggestion')}
          >
            <Icon name="close" size={ICON_SIZE.xs} color={colors.mutedText} />
          </Tappable>
        </View>
        <GestureDetector gesture={scrollGesture}>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.chipRow}
            style={styles.chipScroll}
          >
            {chips.map((chip) => (
              <Tappable
                key={chip}
                onPress={() => onApply(chip)}
                style={[styles.chip, { borderColor: colors.border, backgroundColor: colors.surface }]}
                accessibilityRole="button"
                accessibilityLabel={`${t('label')}: ${displayLabel(chip)}`}
              >
                <Text style={[styles.chipText, { color: colors.primaryStrong }]} numberOfLines={1}>{displayLabel(chip)}</Text>
              </Tappable>
            ))}
          </ScrollView>
        </GestureDetector>
      </View>
    </Animated.View>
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
    paddingBottom: SPACING.md,
    paddingTop: SPACING.sm,
  },
  dismissChip: {
    paddingHorizontal: SPACING.sm,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.lg,
  },
  xSlot: {
    alignItems: 'flex-start',
    marginRight: SPACING.md,
    width: 32,
  },
});

DescriptionSuggestionRow.propTypes = {
  t: PropTypes.func,
  chips: PropTypes.arrayOf(PropTypes.string).isRequired,
  colors: PropTypes.shape({
    border: PropTypes.string.isRequired,
    primaryStrong: PropTypes.string,
    mutedText: PropTypes.string.isRequired,
    surface: PropTypes.string.isRequired,
  }).isRequired,
  onApply: PropTypes.func.isRequired,
  onDismiss: PropTypes.func.isRequired,
};

export default memo(DescriptionSuggestionRow);
