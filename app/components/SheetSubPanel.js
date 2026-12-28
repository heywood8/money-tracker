import React from 'react';
import PropTypes from 'prop-types';
import { StyleSheet } from 'react-native';
import { GestureDetector } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackStepProvider, useBackStepHost } from '../contexts/BackStepContext';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { SPACING } from '../styles/designTokens';

const claimTouch = () => true;

/**
 * The surface of a subpanel in `ModalShell`'s `overlayPanel` slot. It moves by
 * `useSheetSubPanel`, whose `panelProps` it takes, and a swipe to the right
 * anywhere on it takes it away.
 */
export default function SheetSubPanel({ gesture, slideStyle, isClosing = false, testID = undefined, children }) {
  const { colors } = useThemeColors();
  // The panel covers the sheet edge to edge, the strip kept for the navigation
  // bar included, so it pads that back in itself.
  const insets = useSafeAreaInsets();
  // Nor does it take the system back then: that is for the form it uncovers.
  const registerBackStep = useBackStepHost();

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        testID={testID}
        // On its way out it takes no taps: a second one is never meant, and on a
        // new operation the category grid saves at once, so it would post twice.
        pointerEvents={isClosing ? 'none' : 'auto'}
        // The backdrop is an ancestor, and a tap between the rows must not reach
        // it: that would close the whole form.
        onStartShouldSetResponder={claimTouch}
        style={[
          styles.panel,
          { backgroundColor: colors.card, paddingBottom: insets.bottom + SPACING.md },
          slideStyle,
        ]}
      >
        <BackStepProvider value={isClosing ? null : registerBackStep}>
          {children}
        </BackStepProvider>
      </Animated.View>
    </GestureDetector>
  );
}

SheetSubPanel.propTypes = {
  gesture: PropTypes.object.isRequired,
  slideStyle: PropTypes.object.isRequired,
  isClosing: PropTypes.bool,
  testID: PropTypes.string,
  children: PropTypes.node,
};

const styles = StyleSheet.create({
  panel: {
    flex: 1,
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
  },
});
