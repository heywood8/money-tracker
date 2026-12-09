import React, { useState } from 'react';
import { View } from 'react-native';
import PropTypes from 'prop-types';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { BRAND } from '../styles/semanticColors';

// Penny is drawn on the logo concept's 512 artboard, and every number in this
// file is in that space. The navy square the concept sits on is not part of the
// mark and is not drawn, so Penny sits on whatever surface her host has.
//
// The drawing is split in two on purpose. The ponytail is behind the coin and
// is the one part that moves on its own, so it is its own piece: the cold-start
// screen (app/components/startup/PennyMark.js) lays the two pieces in separate
// layers to swing the tail about its base, while everything else draws them
// together through `PennyFace` and never sees the split.

/**
 * The coin: centre, the radius its outline is drawn on and that outline's width,
 * and from those how far the outline reaches from the centre (half its width
 * lies outside the radius).
 */
export const COIN_CENTER = { x: 256, y: 268 };
export const COIN_RADIUS = 148;
export const COIN_STROKE = 10;
export const COIN_REACH = COIN_RADIUS + COIN_STROKE / 2;

/**
 * Where the ponytail is tied on: the middle of its base, on the coin's rim.
 * A tail that swings about anywhere else comes away from the coin.
 */
export const PONYTAIL_PIVOT = { x: 334, y: 143 };

export const PONYTAIL_D = 'M322 134 C362 96 410 112 404 160 C388 142 366 140 346 152 Z';

// The coin and the ponytail, cropped to the mark: the outline on every side plus
// the ponytail, which is the furthest thing from the centre.
const VIEWBOX = '92 92 332 332';

// One gradient id per instance: url(#id) resolves by id, so two faces on screen
// sharing one would each paint with whichever gradient the platform found first,
// and lose it when that one unmounted.
let coinCount = 0;

/** The ponytail, to be drawn first so the coin overlaps its base. */
export const PennyPonytail = () => (
  <Path
    d={PONYTAIL_D}
    fill={BRAND.faceAccent}
    stroke={BRAND.faceInk}
    strokeWidth={8}
    strokeLinejoin="round"
  />
);

/** The coin with its ring, eyes, smile and blush. Brings its own gradient. */
export const PennyCoin = () => {
  const [gradientId] = useState(() => {
    coinCount += 1;
    return `pennyFaceCoin${coinCount}`;
  });

  return (
    <>
      <Defs>
        <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <Stop offset="0" stopColor={BRAND.faceCoinTop} />
          <Stop offset="1" stopColor={BRAND.faceCoinBottom} />
        </LinearGradient>
      </Defs>
      <Circle
        cx={COIN_CENTER.x}
        cy={COIN_CENTER.y}
        r={COIN_RADIUS}
        fill={`url(#${gradientId})`}
        stroke={BRAND.faceInk}
        strokeWidth={COIN_STROKE}
      />
      <Circle
        cx={COIN_CENTER.x}
        cy={COIN_CENTER.y}
        r={124}
        fill="none"
        stroke={BRAND.faceAccent}
        strokeWidth={5}
        opacity={0.7}
      />
      {/* eyes */}
      <Path
        d="M192 252 q20 -24 40 0"
        fill="none"
        stroke={BRAND.faceInk}
        strokeWidth={10}
        strokeLinecap="round"
      />
      <Path
        d="M280 252 q20 -24 40 0"
        fill="none"
        stroke={BRAND.faceInk}
        strokeWidth={10}
        strokeLinecap="round"
      />
      {/* smile */}
      <Path
        d="M230 300 q26 26 52 0"
        fill="none"
        stroke={BRAND.faceInk}
        strokeWidth={10}
        strokeLinecap="round"
      />
      {/* blush */}
      <Circle cx={190} cy={294} r={17} fill={BRAND.faceAccent} opacity={0.75} />
      <Circle cx={322} cy={294} r={17} fill={BRAND.faceAccent} opacity={0.75} />
    </>
  );
};

/**
 * Penny's face: the coin with a ponytail, a smile and a blush, with no disc
 * behind it.
 *
 * Purely decorative. The words next to her say everything she does, so she is
 * hidden from screen readers rather than announced as an unlabelled image.
 */
const PennyFace = ({ size = 120, testID }) => (
  <View
    testID={testID}
    style={{ height: size, width: size }}
    pointerEvents="none"
    accessible={false}
    importantForAccessibility="no-hide-descendants"
    accessibilityElementsHidden
  >
    <Svg width={size} height={size} viewBox={VIEWBOX}>
      <PennyPonytail />
      <PennyCoin />
    </Svg>
  </View>
);

PennyFace.propTypes = {
  size: PropTypes.number,
  testID: PropTypes.string,
};

export default PennyFace;
