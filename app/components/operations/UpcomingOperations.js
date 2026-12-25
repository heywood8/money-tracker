import React, { memo, useCallback, useEffect, useRef } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import Animated, { useAnimatedStyle, useSharedValue, withSequence, withTiming } from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import Tappable from '../Tappable';
import * as Currency from '../../services/currency';
import { selectionTint } from '../../utils/colorUtils';
import { pluralForm } from '../../utils/pluralUtils';
import { DURATION_ENTER, TIMING_ENTER, TIMING_EXIT } from '../../utils/motion';
import { BORDER_RADIUS, DURATION, FONT_SIZE, FONT_WEIGHT, HEIGHTS, ICON_SIZE, SPACING } from '../../styles/designTokens';
import { AMOUNT_TEXT } from '../../styles/componentStyles';

// Low enough to read as one line of the list rather than as a card; the touch
// box around it is a full button high.
const STRIP_HEIGHT = 32;
const TOUCH_INSET = (HEIGHTS.buttonCompact - STRIP_HEIGHT) / 2;
const HIT_SLOP = { top: TOUCH_INSET, bottom: TOUCH_INSET };

// The rows are not virtualized: they lie in the header of the list, which cannot
// hold another list. So they mount in portions, and an import dated years ahead
// does not freeze the screen. A closed drawer holds what a pull can show before it
// opens; an open one this many, and as many again for each "Show more".
export const CLOSED_ROW_LIMIT = 12;
export const OPEN_ROW_STEP = 30;

/** How far below the top of the whole block a row of the open drawer starts. */
export const upcomingRowOffset = (index) => (
  HEIGHTS.buttonCompact + SPACING.sm + index * (HEIGHTS.listItem + 1)
);

const FLASH_OPACITY = 0.3;

const LABEL_KEYS = {
  one: 'upcoming_operations_one',
  few: 'upcoming_operations_few',
  many: 'upcoming_operations_many',
};

/**
 * The operations dated after today: a strip above the list that says how many
 * there are and what they will spend, and a drawer under it that holds them.
 *
 * The strip is there whenever such operations are. They already count towards the
 * balance, and when they once vanished from the list without a word, users entered
 * them a second time.
 *
 * Rendered in the list's header, so the list measures it along with the rest. The
 * drawer's height is a shared value (see useUpcomingDrawer): the strip's tap and
 * the pull on the list both move it.
 */
const UpcomingOperations = ({
  operations,
  spendingSums,
  expanded,
  onToggle,
  drawer,
  renderRow,
  rowLimit = OPEN_ROW_STEP,
  onShowMore,
  onLayout,
  pulse = 0,
  language,
  colors,
  t,
}) => {
  const { height, contentHeight, onContentLayout } = drawer;

  const drawerStyle = useAnimatedStyle(() => ({ height: height.value }));
  const chevronStyle = useAnimatedStyle(() => {
    const open = contentHeight.value > 0 ? Math.min(1, height.value / contentHeight.value) : 0;
    return { transform: [{ rotate: `${open * 180}deg` }] };
  });

  // An operation just added with a future date goes in here instead of into the
  // list below, so the strip lights up to say where it went. Not on mount: a
  // strip coming back from a search has nothing new to report.
  const flash = useSharedValue(0);
  const seenPulseRef = useRef(pulse);
  useEffect(() => {
    if (seenPulseRef.current === pulse) return;
    seenPulseRef.current = pulse;
    flash.value = withSequence(
      withTiming(1, { ...TIMING_ENTER, duration: DURATION_ENTER }),
      withTiming(0, { ...TIMING_EXIT, duration: DURATION.slow }),
    );
  }, [pulse, flash]);
  const flashStyle = useAnimatedStyle(() => ({ opacity: flash.value * FLASH_OPACITY }));

  const handlePress = useCallback(() => onToggle(!expanded), [onToggle, expanded]);

  const count = operations.length;
  const label = t(LABEL_KEYS[pluralForm(language, count)]).replace('{count}', String(count));
  const total = Object.entries(spendingSums)
    .map(([currency, amount]) => (
      Currency.formatMoney(Currency.multiply(amount, -1, currency), currency, { language })
    ))
    .join(', ');
  const rows = operations.slice(0, expanded ? rowLimit : CLOSED_ROW_LIMIT);
  const nextPortion = expanded ? Math.min(OPEN_ROW_STEP, count - rows.length) : 0;
  const showMoreLabel = t('upcoming_operations_show_more').replace('{count}', String(nextPortion));

  return (
    <View testID="upcoming-operations" onLayout={onLayout}>
      <View style={styles.stripArea}>
        <Tappable
          testID="upcoming-strip"
          onPress={handlePress}
          hitSlop={HIT_SLOP}
          style={[styles.strip, { backgroundColor: selectionTint(colors.primary, colors.background) }]}
          accessibilityRole="button"
          accessibilityLabel={total ? `${label}, ${total}` : label}
          accessibilityState={{ expanded }}
        >
          <Animated.View
            pointerEvents="none"
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.primary }, flashStyle]}
          />
          <Icon name="calendar-clock" size={ICON_SIZE.xs} color={colors.primaryStrong} />
          <Text style={[styles.label, { color: colors.primaryStrong }]} numberOfLines={1}>
            {label}
          </Text>
          {total !== '' && (
            <Text style={[styles.total, { color: colors.primaryStrong }]} numberOfLines={1} testID="upcoming-total">
              {total}
            </Text>
          )}
          <Animated.View style={chevronStyle}>
            <Icon name="chevron-down" size={ICON_SIZE.sm} color={colors.primaryStrong} />
          </Animated.View>
        </Tappable>
      </View>

      <Animated.View
        testID="upcoming-drawer"
        style={[styles.drawer, drawerStyle]}
        // A closed drawer has no height, which hides it from eyes and fingers but
        // not from TalkBack.
        pointerEvents={expanded ? 'auto' : 'none'}
        importantForAccessibility={expanded ? 'auto' : 'no-hide-descendants'}
      >
        <View style={styles.content} onLayout={onContentLayout} testID="upcoming-content">
          <View style={[styles.card, { backgroundColor: colors.surface }]}>
            {rows.map((operation, index) => renderRow(operation, index, index === rows.length - 1))}
            {nextPortion > 0 && (
              <Tappable
                testID="upcoming-show-more"
                onPress={onShowMore}
                style={styles.showMore}
                accessibilityRole="button"
                accessibilityLabel={showMoreLabel}
              >
                <Text style={[styles.label, styles.showMoreText, { color: colors.primaryStrong }]}>
                  {showMoreLabel}
                </Text>
              </Tappable>
            )}
          </View>
        </View>
      </Animated.View>
    </View>
  );
};

UpcomingOperations.propTypes = {
  // Nearest day first; never empty (the host renders nothing for none).
  operations: PropTypes.arrayOf(PropTypes.object).isRequired,
  // Currency code to the amount spent, as decimal strings.
  spendingSums: PropTypes.objectOf(PropTypes.string).isRequired,
  expanded: PropTypes.bool.isRequired,
  // Called with the state the tap asks for.
  onToggle: PropTypes.func.isRequired,
  drawer: PropTypes.shape({
    height: PropTypes.object.isRequired,
    contentHeight: PropTypes.object.isRequired,
    onContentLayout: PropTypes.func.isRequired,
  }).isRequired,
  // (operation, index, isLast) => element with a key.
  renderRow: PropTypes.func.isRequired,
  // How many rows an open drawer holds; past them it offers to show more.
  rowLimit: PropTypes.number,
  onShowMore: PropTypes.func,
  onLayout: PropTypes.func,
  // Changes when an operation has just joined; the strip flashes once for it.
  pulse: PropTypes.number,
  language: PropTypes.string,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  card: {
    borderRadius: BORDER_RADIUS.md,
    marginBottom: SPACING.xs,
    marginHorizontal: SPACING.lg,
    overflow: 'hidden',
    paddingVertical: SPACING.sm,
  },
  // Out of the drawer's flow, so it keeps its natural height while the drawer
  // around it has another.
  content: {
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  drawer: {
    overflow: 'hidden',
  },
  label: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
  showMore: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: HEIGHTS.listItem,
    paddingHorizontal: SPACING.lg,
  },
  showMoreText: {
    textAlign: 'center',
  },
  strip: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: STRIP_HEIGHT,
    paddingHorizontal: SPACING.md,
  },
  stripArea: {
    marginHorizontal: SPACING.lg,
    paddingVertical: TOUCH_INSET,
  },
  total: {
    ...AMOUNT_TEXT,
    flexShrink: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
});

export default memo(UpcomingOperations);
