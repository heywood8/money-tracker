import React, { useCallback, useRef } from 'react';
import { StyleSheet, View } from 'react-native';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import PropTypes from 'prop-types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import { locateFocusedField } from '../utils/focusedField';

/**
 * Fills its parent and ends above the keyboard while a field inside it is being typed
 * into. For a form on a screen; a sheet lifts itself (`useSheetMotion`). The form in it
 * scrolls in a `FormScrollView`, which then brings the field into what is left.
 *
 * It must reach the bottom of the screen. Keep sheets out of it: a field in one would
 * count as its own. Other tabs stay mounted, so a keyboard for a field elsewhere is
 * none of its business.
 */
export default function KeyboardAvoider({ hasFooter = false, testID = undefined, children }) {
  const insets = useSafeAreaInsets();
  const contentRef = useRef(null);
  const whenFocusIsHere = useCallback((follow) => locateFocusedField(contentRef.current, follow), []);
  const keyboardHeight = useKeyboardHeight({ when: whenFocusIsHere });

  // The height does not count the navigation bar, which the keyboard covers too.
  const navigationBar = hasFooter ? 0 : insets.bottom;
  const roomStyle = useAnimatedStyle(() => ({
    paddingBottom: keyboardHeight.value + Math.min(keyboardHeight.value, navigationBar),
  }));

  return (
    <Animated.View testID={testID} style={[styles.fill, roomStyle]}>
      <View ref={contentRef} collapsable={false} style={styles.fill}>
        {children}
      </View>
    </Animated.View>
  );
}

KeyboardAvoider.propTypes = {
  // The content ends in a footer that keeps the inset of the navigation bar under it.
  hasFooter: PropTypes.bool,
  testID: PropTypes.string,
  children: PropTypes.node,
};

const styles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
