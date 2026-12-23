import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Animated, {
  runOnJS,
  useAnimatedReaction,
  useAnimatedStyle,
  useDerivedValue,
  useSharedValue,
  withTiming,
} from 'react-native-reanimated';
import { FabButton } from './AddFAB';
import { useTabFabButtons } from '../contexts/TabFabContext';
import { FAB_CLEARANCE, HEIGHTS, SPACING } from '../styles/designTokens';
import { DURATION_ENTER, DURATION_EXIT, TIMING_ENTER, TIMING_EXIT } from '../utils/motion';

// Below this the button is as good as gone: see `isGone` in the host.
const MIN_OPACITY = 0.01;

/**
 * The one button between two pages, each given as { key, shown, lift } with
 * `shown` from 0 (that page has no button) to 1.
 *
 * With a button on both sides it stays fully there. `owner` is the page whose
 * button it looks like: the nearer one, or the only one that has any.
 */
export const blendFab = (from, to, progress) => {
  'worklet';
  const opacity = from.shown + (to.shown - from.shown) * progress;
  if (opacity < MIN_OPACITY) return { opacity: 0, lift: 0, owner: null };
  // The lift belongs to a page's button. A page without one has no say in it:
  // the button fades where it stands instead of sinking as it goes.
  if (to.shown === 0) return { opacity, lift: from.lift, owner: from.key };
  if (from.shown === 0) return { opacity, lift: to.lift, owner: to.key };
  return {
    opacity,
    lift: from.lift + (to.lift - from.lift) * progress,
    owner: progress < 0.5 ? from.key : to.key,
  };
};

/** The button with the strip at `position`, in pages; `pages` in strip order. */
export const fabOnStrip = (pages, position) => {
  'worklet';
  const last = pages.length - 1;
  const clamped = Math.min(last, Math.max(0, position));
  const from = Math.floor(clamped);
  return blendFab(pages[from], pages[Math.min(last, from + 1)], clamped - from);
};

/**
 * The button during a jump over several tabs. That is not a trip through the
 * pages in between: the navigator parks the target next to the page being left
 * and slides the strip from `start` to `end`, then puts it on page `to`. Reading
 * the position alone would fade the button on the way from Operations to
 * Budgets, because Graphs sits between them.
 *
 * A tap on another tab halfway sends the strip elsewhere, so a jump is a list of
 * such legs. Each sets out from the button as the one before left it, and the
 * first from the button as it was on the strip, which is between two pages when
 * the jump cuts in on a switch still sliding. So the button never skips.
 */
export const fabOnJump = (pages, position, legs) => {
  'worklet';
  let fab = fabOnStrip(pages, legs[0].start);
  legs.forEach(({ start, end, to }, i) => {
    const at = i < legs.length - 1 ? legs[i + 1].start : position;
    const distance = end - start;
    const progress = Math.abs(distance) < 0.01
      ? 1
      : Math.min(1, Math.max(0, (at - start) / distance));
    fab = blendFab(
      { key: fab.owner, shown: fab.opacity, lift: fab.lift },
      // Clamped: a tab can be switched off while a jump is still in flight.
      pages[Math.min(to, pages.length - 1)],
      progress,
    );
  });
  return fab;
};

// 0..1, following a page's button as it comes and goes on that page itself
// (search opening, a form covering the screen).
const useShown = (button) => {
  const visible = Boolean(button?.visible);
  const shown = useSharedValue(0);
  useEffect(() => {
    shown.value = visible
      ? withTiming(1, { ...TIMING_ENTER, duration: DURATION_ENTER })
      : withTiming(0, { ...TIMING_EXIT, duration: DURATION_EXIT });
  }, [visible, shown]);
  return shown;
};

/**
 * The add button of every tab that has one, drawn once over the pages (see
 * TabFabContext). It does not travel with them: its opacity follows the strip,
 * under the finger during a swipe and with the spring after a tap.
 *
 * The strip's values are the navigator's own shared values.
 */
export default function TabFabHost({
  tabKeys, translateX, pageWidth, activeIndex, jumpLegs,
}) {
  const buttons = useTabFabButtons();
  const operationsShown = useShown(buttons.Operations);
  const budgetShown = useShown(buttons.Budget);
  const accountsShown = useShown(buttons.Accounts);

  const operationsLift = buttons.Operations?.lift;
  const budgetLift = buttons.Budget?.lift;
  const accountsLift = buttons.Accounts?.lift;
  const sources = useMemo(() => ({
    Operations: { shown: operationsShown, lift: operationsLift },
    Budget: { shown: budgetShown, lift: budgetLift },
    Accounts: { shown: accountsShown, lift: accountsLift },
  }), [operationsShown, budgetShown, accountsShown, operationsLift, budgetLift, accountsLift]);

  const fab = useDerivedValue(() => {
    const position = -translateX.value / (pageWidth.value || 1);
    const pages = tabKeys.map((key) => {
      const source = sources[key];
      return { key, shown: source?.shown.value ?? 0, lift: source?.lift?.value ?? 0 };
    });
    return jumpLegs.value.length > 0
      ? fabOnJump(pages, position, jumpLegs.value)
      : fabOnStrip(pages, position);
  });

  // Whose button it looks like. It keeps the last look after it is gone, and
  // stays mounted: mounting it again would wait for the JS thread, busy with the
  // tab switch just then, and the button would pop in halfway through its fade.
  const [owner, setOwner] = useState(null);
  // Gone, it must neither catch taps nor be read out by TalkBack.
  const [isGone, setIsGone] = useState(true);
  const showOwner = useCallback((next) => {
    setIsGone(next === null);
    if (next !== null) setOwner(next);
  }, []);
  useAnimatedReaction(
    () => fab.value.owner,
    (next, previous) => {
      if (next !== previous) runOnJS(showOwner)(next);
    },
  );

  const animatedStyle = useAnimatedStyle(() => ({
    opacity: fab.value.opacity,
    transform: [{ translateY: fab.value.lift }],
  }));

  // A tap goes to the tab the strip is on or heading for, not to `owner`: the
  // finger can land while the button still looks like the page being left. On a
  // tab without a button it is a tap on something already fading, and is dropped.
  const handlePress = useCallback((event) => {
    const button = buttons[tabKeys[activeIndex.value]];
    if (button?.visible) button.onPress(event);
  }, [buttons, tabKeys, activeIndex]);

  const button = owner && buttons[owner];
  if (!button) return null;

  return (
    <Animated.View
      style={[styles.corner, animatedStyle]}
      pointerEvents={isGone ? 'none' : 'box-none'}
      importantForAccessibility={isGone ? 'no-hide-descendants' : 'auto'}
      accessibilityElementsHidden={isGone}
      // Fade the button as one picture. Android otherwise applies the opacity to
      // the fill, the icon and the shadow separately, and they show through
      // each other.
      needsOffscreenAlphaCompositing
      testID="tab-fab-host"
    >
      <FabButton
        testID={button.testID}
        icon={button.icon}
        onPress={handlePress}
        accessibilityLabel={button.accessibilityLabel}
        accessibilityHint={button.accessibilityHint}
      />
    </Animated.View>
  );
}

const sharedValueShape = (type) => PropTypes.shape({ value: type }).isRequired;

TabFabHost.propTypes = {
  tabKeys: PropTypes.arrayOf(PropTypes.string).isRequired,
  translateX: sharedValueShape(PropTypes.number),
  pageWidth: sharedValueShape(PropTypes.number),
  activeIndex: sharedValueShape(PropTypes.number),
  jumpLegs: sharedValueShape(PropTypes.arrayOf(PropTypes.shape({
    start: PropTypes.number,
    end: PropTypes.number,
    to: PropTypes.number,
  }))),
};

const styles = StyleSheet.create({
  // Only as big as the button with its margins and shadow: this is what is
  // composited off screen while it fades.
  corner: {
    bottom: 0,
    height: FAB_CLEARANCE + SPACING.lg,
    position: 'absolute',
    right: 0,
    width: HEIGHTS.fab + SPACING.lg * 3,
  },
});
