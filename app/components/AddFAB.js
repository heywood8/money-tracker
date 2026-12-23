import React, { useCallback, useContext, useLayoutEffect, useRef } from 'react';
import { StyleSheet } from 'react-native';
import { FAB } from 'react-native-paper';
import PropTypes from 'prop-types';
import { TabSlotContext } from '../contexts/TabBarContext';
import { SHARED_FAB_TABS, useTabFabControl } from '../contexts/TabFabContext';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import * as haptics from '../services/haptics';
import { BORDER_RADIUS, FAB_ANCHOR_BOTTOM, SPACING } from '../styles/designTokens';

/**
 * Distance from the bottom of the FAB's parent to the bottom of the button
 * (its `bottom` offset plus its own margin). Exported so a screen that floats
 * something else down there — an undo bar, a banner — can work out whether the
 * two overlap instead of guessing at the number.
 */
export const FAB_BOTTOM_OFFSET = FAB_ANCHOR_BOTTOM + SPACING.lg;

/** The button itself, wherever it is drawn: in a screen or in <TabFabHost />. */
export const FabButton = ({ onPress, testID, accessibilityLabel, accessibilityHint, icon = 'plus' }) => {
  const { colors } = useThemeColors();

  // Every host's add (or close) press gets the same light tap, so no screen has
  // to remember to ask for it.
  const handlePress = useCallback((event) => {
    haptics.tapLight();
    onPress(event);
  }, [onPress]);

  // Filled with the accent while it adds: on the card colour it read as one more
  // card. Closing is not the screen's main action, so 'close' stays neutral. The
  // border is there in both states, so the button does not change size.
  const isAdd = icon !== 'close';

  return (
    <FAB
      testID={testID}
      icon={icon}
      style={[
        styles.fab,
        isAdd
          ? { backgroundColor: colors.primaryFill, borderColor: colors.primaryFill }
          : { backgroundColor: colors.surface, borderColor: colors.border },
      ]}
      color={isAdd ? colors.onPrimaryFill : colors.text}
      onPress={handlePress}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
    />
  );
};

FabButton.propTypes = {
  onPress: PropTypes.func.isRequired,
  testID: PropTypes.string,
  accessibilityLabel: PropTypes.string,
  accessibilityHint: PropTypes.string,
  icon: PropTypes.string,
};

/**
 * A screen's add button. On a tab that shares the navigator's button (see
 * TabFabContext) this draws nothing and only describes it, for as long as it is
 * mounted; anywhere else it is the button.
 */
const AddFAB = ({ onPress, testID, accessibilityLabel, accessibilityHint, icon = 'plus', lift }) => {
  const control = useTabFabControl();
  const tabKey = useContext(TabSlotContext);
  const isShared = Boolean(control) && SHARED_FAB_TABS.includes(tabKey);

  // Through a ref, so a handler that changes on every render of its screen does
  // not register the button again each time.
  const onPressRef = useRef(onPress);
  useLayoutEffect(() => { onPressRef.current = onPress; }, [onPress]);
  const handleSharedPress = useCallback((event) => onPressRef.current(event), []);

  useLayoutEffect(() => {
    if (!isShared) return undefined;
    return control.register(tabKey, {
      onPress: handleSharedPress, testID, accessibilityLabel, accessibilityHint, icon, lift,
    });
  }, [isShared, control, tabKey, handleSharedPress, testID, accessibilityLabel, accessibilityHint, icon, lift]);

  if (isShared) return null;

  return (
    <FabButton
      testID={testID}
      icon={icon}
      onPress={onPress}
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
    />
  );
};

AddFAB.propTypes = {
  onPress: PropTypes.func.isRequired,
  testID: PropTypes.string,
  accessibilityLabel: PropTypes.string,
  accessibilityHint: PropTypes.string,
  // Defaults to the plus this component is named for; a host that toggles a
  // surface open and closed with the same button passes 'close' for the open
  // state, so the button says what the next tap does.
  icon: PropTypes.string,
  // Shared value: a vertical offset that moves the shared button out of the way
  // of something its screen floats in the same corner (negative is up). A button
  // the screen draws itself is not moved.
  lift: PropTypes.shape({ value: PropTypes.number }),
};

const styles = StyleSheet.create({
  fab: {
    borderRadius: BORDER_RADIUS.xl,
    borderWidth: 1,
    bottom: FAB_ANCHOR_BOTTOM,
    elevation: 8,
    margin: SPACING.lg,
    position: 'absolute',
    right: 0,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.3,
    shadowRadius: 8,
  },
});

export default AddFAB;
