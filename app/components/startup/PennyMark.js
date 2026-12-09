import React from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, { useAnimatedStyle } from 'react-native-reanimated';
import Svg from 'react-native-svg';
import { PennyCoin, PennyPonytail } from '../PennyFace';
import { MARK_VIEWBOX, groundOrigin, squashWidth, tailOrigin } from './pennyPose';

const VIEWBOX = `${MARK_VIEWBOX.x} ${MARK_VIEWBOX.y} ${MARK_VIEWBOX.size} ${MARK_VIEWBOX.size}`;

/**
 * Penny, drawn through the window the native splash image is rendered through
 * and in two layers that move on their own: the ponytail, behind, swinging about
 * its base, and the coin in front. Both sit inside a body layer that hops and
 * squashes about the coin's lowest point.
 *
 * At rest every transform is the identity, so what is on screen is the same
 * drawing as `assets/splash-icon.png`: nothing here redraws her, it only moves
 * layers about.
 *
 * The inputs are shared values, not numbers. This runs while the JS thread is
 * blocked on the first database reads, so the transforms are built from them on
 * the UI thread and nothing about the motion waits on a render. Two are sums —
 * the hop and the idle bob, the tail's drag and its sway — so that each can run
 * its own animation without ever having to know about the other.
 *
 *   lift     hop height in dp (negative is up)
 *   bob      idle bob in dp, added to `lift`
 *   squash   scaleY of the body; its width follows
 *   tail     ponytail rotation in degrees
 *   sway     idle ponytail sway in degrees, added to `tail`
 *
 * The layers are sized explicitly rather than stretched with absolute-fill:
 * under Reanimated 4 / RN 0.85's Yoga a stretch on an animated view can be
 * dropped (see SettingsScreen).
 */
const PennyMark = ({ size, lift, bob, squash, tail, sway }) => {
  const bodyStyle = useAnimatedStyle(() => ({
    transform: [
      { translateY: lift.value + bob.value },
      { scaleX: squashWidth(squash.value) },
      { scaleY: squash.value },
    ],
  }));
  const tailStyle = useAnimatedStyle(() => ({
    transform: [{ rotate: `${tail.value + sway.value}deg` }],
  }));

  const box = { height: size, width: size };

  return (
    <View style={box} pointerEvents="none">
      <Animated.View
        testID="penny-hop"
        style={[styles.layer, box, { transformOrigin: groundOrigin(size) }, bodyStyle]}
      >
        <Animated.View
          testID="penny-tail"
          style={[styles.layer, box, { transformOrigin: tailOrigin(size) }, tailStyle]}
        >
          <Svg width={size} height={size} viewBox={VIEWBOX}>
            <PennyPonytail />
          </Svg>
        </Animated.View>
        <View style={[styles.layer, box]}>
          <Svg width={size} height={size} viewBox={VIEWBOX}>
            <PennyCoin />
          </Svg>
        </View>
      </Animated.View>
    </View>
  );
};

const sharedValue = PropTypes.shape({ value: PropTypes.number });

PennyMark.propTypes = {
  size: PropTypes.number.isRequired,
  lift: sharedValue.isRequired,
  bob: sharedValue.isRequired,
  squash: sharedValue.isRequired,
  tail: sharedValue.isRequired,
  sway: sharedValue.isRequired,
};

const styles = StyleSheet.create({
  layer: {
    left: 0,
    position: 'absolute',
    top: 0,
  },
});

export default PennyMark;
