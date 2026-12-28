import React, { useCallback, useRef } from 'react';
import { Modal, Pressable, StyleSheet, View } from 'react-native';
import { GestureDetector, GestureHandlerRootView } from 'react-native-gesture-handler';
import Animated from 'react-native-reanimated';
import PropTypes from 'prop-types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BackStepProvider, useBackSteps } from '../contexts/BackStepContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import useSheetMotion from '../hooks/useSheetMotion';
import { BORDER_RADIUS, SPACING } from '../styles/designTokens';
import ModalBlurOverlay from './ModalBlurOverlay';

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

/**
 * BottomSheet — the one bottom sheet: the window, the card with its handle, and
 * how it moves (see `useSheetMotion`). A form with a title and Cancel / Save is
 * `ModalShell`, which sits on this; a picker renders this directly.
 *
 * Dragging the handle or `header` down takes the sheet away. The body does not
 * drag, because it usually scrolls; `dragAnywhere` is for one that never does.
 *
 * System back goes to what is inside first (a folder of the category grid, through
 * `BackStepContext`), then to `onBackIntercept`, and only then closes the sheet.
 *
 * Closing the sheet from the host (`visible={false}`) slides it out showing what
 * it last showed, so a host may clear its state in the same breath.
 */
export default function BottomSheet({
  visible,
  onDismiss,
  confirmDismiss = null,
  onBackIntercept = null,
  heightShare = 0.7,
  scrim = null,
  showBlurOverlay = true,
  dragAnywhere = false,
  header = null,
  overlayPanel = null,
  style = null,
  backdropLabel = undefined,
  testID = undefined,
  cardTestID = undefined,
  children = null,
}) {
  const { colors } = useThemeColors();
  const { t } = useLocalization();
  const insets = useSafeAreaInsets();
  const { register: registerBackStep, stepBack } = useBackSteps();
  const interceptBack = useCallback(
    () => stepBack() || Boolean(onBackIntercept?.()),
    [stepBack, onBackIntercept],
  );
  const {
    isMounted, dismiss, gesture, handleBack, handleCardLayout,
    sheetStyle, shrinkStyle, overlayStyle, cardStyle, scrimStyle,
  } = useSheetMotion({ visible, onDismiss, confirmDismiss, onBackIntercept: interceptBack, heightShare });

  // On the way out the host may already render something else, or nothing.
  const live = { header, overlayPanel, children };
  const shownRef = useRef(live);
  if (visible) shownRef.current = live;
  const shown = shownRef.current;

  const top = (
    <View collapsable={false} style={styles.dragZone} testID="sheet-drag-zone">
      <View style={[styles.handle, { backgroundColor: colors.border }]} />
      {shown.header}
    </View>
  );
  const body = typeof shown.children === 'function' ? shown.children(dismiss) : shown.children;
  const card = (
    <AnimatedPressable
      style={[
        styles.card,
        // The window runs under the navigation bar.
        { backgroundColor: colors.card, paddingBottom: SPACING.md + insets.bottom },
        style,
        cardStyle,
      ]}
      // Swallows the press, so a tap inside the sheet does not dismiss it.
      onPress={() => {}}
      accessible={false}
      onLayout={handleCardLayout}
      testID={cardTestID}
    >
      {dragAnywhere ? top : <GestureDetector gesture={gesture}>{top}</GestureDetector>}
      {body}
    </AnimatedPressable>
  );

  return (
    <BackStepProvider value={registerBackStep}>
      {/* Lifted as the host closes the sheet, not once it has left: a save keeps JS
          busy with the lists, and the screen would stay blurred with nothing on it. */}
      {showBlurOverlay && visible && <ModalBlurOverlay />}
      <Modal
        visible={isMounted}
        animationType="none"
        transparent
        onRequestClose={handleBack}
        testID={testID}
      >
        {/* A Modal is a window of its own, outside the app's gesture root. */}
        <GestureHandlerRootView style={styles.fill} pointerEvents={visible ? 'auto' : 'none'}>
          {scrim ? (
            <Animated.View
              pointerEvents="none"
              style={[StyleSheet.absoluteFill, { backgroundColor: scrim }, scrimStyle]}
            />
          ) : null}
          <AnimatedPressable
            style={[styles.overlay, overlayStyle]}
            onPress={() => dismiss()}
            accessibilityRole="button"
            accessibilityLabel={backdropLabel ?? t('close')}
          >
            <Animated.View style={sheetStyle}>
              <Animated.View style={shrinkStyle}>
                {dragAnywhere ? <GestureDetector gesture={gesture}>{card}</GestureDetector> : card}
                {/* A sibling of the card, so it covers the header and the buttons
                    as well as the form. Rounds its own top corners because it
                    stands in for the card's while it is up. */}
                {shown.overlayPanel ? (
                  <View style={styles.overlayPanel}>{shown.overlayPanel}</View>
                ) : null}
              </Animated.View>
            </Animated.View>
          </AnimatedPressable>
        </GestureHandlerRootView>
      </Modal>
    </BackStepProvider>
  );
}

BottomSheet.propTypes = {
  visible: PropTypes.bool.isRequired,
  // The sheet has left by the user's hand; the host closes it.
  onDismiss: PropTypes.func.isRequired,
  // Both described in `useSheetMotion`.
  confirmDismiss: PropTypes.func,
  onBackIntercept: PropTypes.func,
  // The most of the screen the card takes.
  heightShare: PropTypes.number,
  // Colour laid over the screen behind the sheet, on top of the blur.
  scrim: PropTypes.string,
  showBlurOverlay: PropTypes.bool,
  dragAnywhere: PropTypes.bool,
  // Drags the sheet, together with the handle. Nothing in it may be draggable.
  header: PropTypes.node,
  // The subpanel slot, see "Modal Sub-Navigation" in CLAUDE.md.
  overlayPanel: PropTypes.node,
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  // What the screen reader calls the backdrop, "Close" by default.
  backdropLabel: PropTypes.string,
  testID: PropTypes.string,
  cardTestID: PropTypes.string,
  // A function gets `dismiss(callback)`, which slides the sheet out and then calls
  // `callback` (`onDismiss` by default).
  children: PropTypes.oneOfType([PropTypes.node, PropTypes.func]),
};

const styles = StyleSheet.create({
  card: {
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    overflow: 'hidden',
  },
  dragZone: {
    paddingTop: SPACING.sm,
  },
  fill: {
    flex: 1,
  },
  handle: {
    alignSelf: 'center',
    borderRadius: BORDER_RADIUS.pill,
    height: 4,
    marginBottom: SPACING.md,
    width: 44,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  overlayPanel: {
    ...StyleSheet.absoluteFill,
    borderTopLeftRadius: BORDER_RADIUS.xl,
    borderTopRightRadius: BORDER_RADIUS.xl,
    overflow: 'hidden',
  },
});
