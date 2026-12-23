import React, { useMemo } from 'react';
import { Pressable, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import { useThemeColors } from '../contexts/ThemeColorsContext';

// A quarter of the text colour: strong enough to see on a solid fill, where the
// theme's ripple (8% black, 12% white) disappears.
const FILL_RIPPLE_ALPHA = '40';

export const rippleColorFor =(style, colors) => {
  const resting = typeof style === 'function' ? style({ pressed: false }) : style;
  const background = StyleSheet.flatten(resting)?.backgroundColor;
  const isFilled = !!background && !!colors?.onPrimaryFill
    && (background === colors.primaryFill || background === colors.destructive);
  return isFilled ? colors.onPrimaryFill + FILL_RIPPLE_ALPHA : colors?.ripple;
};

/**
 * Anything the user taps: a row, a chip, a button. A Pressable that always
 * answers the touch with the theme's ripple.
 *
 * Use it instead of TouchableOpacity (banned by ESLint), which faded some
 * controls almost to nothing and others hardly at all, and instead of a bare
 * Pressable, which does not react. A scrim, or a sheet that only swallows taps,
 * stays a plain Pressable: a ripple there would answer a tap that does nothing.
 *
 * A solid accent or destructive background is recognised from the style and gets
 * a stronger ripple in its text colour, so a chip that fills when selected needs
 * nothing extra. Everything else is Pressable's own API; pass `android_ripple`
 * to choose the colour yourself.
 */
const Tappable = ({ style, android_ripple, ...props }) => {
  // Read loosely: an error screen can render above the theme provider.
  const colors = useThemeColors()?.colors;
  const ripple = useMemo(() => {
    if (android_ripple) return android_ripple;
    const color = rippleColorFor(style, colors);
    return color ? { color } : undefined;
  }, [android_ripple, style, colors]);
  const composedStyle = useMemo(
    () => (typeof style === 'function'
      ? (state) => [styles.clip, style(state)]
      : [styles.clip, style]),
    [style],
  );

  return <Pressable {...props} android_ripple={ripple} style={composedStyle} />;
};

Tappable.propTypes = {
  style: PropTypes.oneOfType([PropTypes.func, PropTypes.object, PropTypes.array, PropTypes.number]),
  android_ripple: PropTypes.object,
};

const styles = StyleSheet.create({
  // The ripple is drawn on the view's own rectangle, so without this it spills
  // past rounded corners.
  clip: {
    overflow: 'hidden',
  },
});

export default Tappable;
