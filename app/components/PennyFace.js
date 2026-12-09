import React, { useState } from 'react';
import { View } from 'react-native';
import PropTypes from 'prop-types';
import Svg, { Circle, Defs, LinearGradient, Path, Stop } from 'react-native-svg';
import { BRAND } from '../styles/semanticColors';

// The logo concept's 512 artboard, cropped to the mascot: the coin's outline on
// every side plus the ponytail, which is the furthest thing from the centre. The
// navy square the concept sits on is not part of the mark and is not drawn, so
// Penny sits on whatever surface her host has.
const VIEWBOX = '92 92 332 332';

// One gradient id per instance: url(#id) resolves by id, so two faces on screen
// sharing one would each paint with whichever gradient the platform found first,
// and lose it when that one unmounted.
let faceCount = 0;

/**
 * Penny's face: the coin with a ponytail, a smile and a blush, with no disc
 * behind it.
 *
 * Purely decorative. The words next to her say everything she does, so she is
 * hidden from screen readers rather than announced as an unlabelled image.
 */
const PennyFace = ({ size = 120, testID }) => {
  const [gradientId] = useState(() => {
    faceCount += 1;
    return `pennyFaceCoin${faceCount}`;
  });

  return (
    <View
      testID={testID}
      style={{ height: size, width: size }}
      pointerEvents="none"
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      accessibilityElementsHidden
    >
      <Svg width={size} height={size} viewBox={VIEWBOX}>
        <Defs>
          <LinearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={BRAND.faceCoinTop} />
            <Stop offset="1" stopColor={BRAND.faceCoinBottom} />
          </LinearGradient>
        </Defs>
        {/* ponytail */}
        <Path
          d="M322 134 C362 96 410 112 404 160 C388 142 366 140 346 152 Z"
          fill={BRAND.faceAccent}
          stroke={BRAND.faceInk}
          strokeWidth={8}
          strokeLinejoin="round"
        />
        <Circle
          cx={256}
          cy={268}
          r={148}
          fill={`url(#${gradientId})`}
          stroke={BRAND.faceInk}
          strokeWidth={10}
        />
        <Circle
          cx={256}
          cy={268}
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
      </Svg>
    </View>
  );
};

PennyFace.propTypes = {
  size: PropTypes.number,
  testID: PropTypes.string,
};

export default PennyFace;
