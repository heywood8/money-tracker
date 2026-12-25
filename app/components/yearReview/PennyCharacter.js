import React from 'react';
import { View } from 'react-native';
import PropTypes from 'prop-types';
import Svg, { G, Path } from 'react-native-svg';
import { PennyCoin, PennyPonytail } from '../PennyFace';
import { BRAND } from '../../styles/semanticColors';
import { CARD_COLORS, WHITE } from './palette';

// Penny's own 512 artboard (see PennyFace), cropped a little wider than her face
// to leave room for what she wears.
const VIEWBOX = '62 62 392 392';
const INK = CARD_COLORS.character.ink;

/** Cat ears, behind the coin like the ponytail. */
const Ears = () => (
  <G fill={BRAND.faceAccent} stroke={BRAND.faceInk} strokeWidth={10} strokeLinejoin="round">
    <Path d="M136 182 C122 118 134 88 152 74 C182 92 206 116 214 142 Z" />
    <Path d="M298 142 C306 116 330 92 360 74 C378 88 390 118 376 182 Z" />
  </G>
);

const Sunglasses = () => (
  <G>
    <Path d="M112 226 L400 226" stroke={INK} strokeWidth={12} />
    <Path
      d="M166 224 h84 v22 a42 38 0 0 1 -84 0 Z M264 224 h84 v22 a42 38 0 0 1 -84 0 Z"
      fill={INK}
    />
    <Path
      d="M184 238 l18 0 M282 238 l18 0"
      stroke={CARD_COLORS.character.background}
      strokeWidth={8}
      strokeLinecap="round"
    />
  </G>
);

const ChefHat = () => (
  <Path
    d="M196 152 L190 112 C160 108 160 72 196 76 C206 62 238 60 256 74 C274 60 306 62 316 76 C352 72 352 108 322 112 L316 152 C280 140 232 140 196 152 Z"
    fill={WHITE}
    stroke={BRAND.faceInk}
    strokeWidth={9}
    strokeLinejoin="round"
  />
);

/** A pencil behind the ear. */
const Pencil = () => (
  <G transform="rotate(-24 150 176)" stroke={BRAND.faceInk} strokeWidth={8} strokeLinejoin="round">
    <Path d="M96 164 H206 V188 H96 Z" fill="#6A4DE0" />
    <Path d="M206 164 L234 176 L206 188 Z" fill="#ffe2b8" />
  </G>
);

/** A bookkeeper's eyeshade: a band round the head and a green peak. */
const Eyeshade = () => (
  <G stroke={BRAND.faceInk} strokeWidth={8} strokeLinejoin="round">
    <Path d="M128 196 C164 148 348 148 384 196 L378 216 C338 176 174 176 134 216 Z" fill={BRAND.faceInk} />
    <Path d="M146 206 C184 172 328 172 366 206 C344 230 168 230 146 206 Z" fill="#2f9e6e" />
  </G>
);

const WORN = { traveller: Sunglasses, taster: ChefHat, newcomer: Pencil, keeper: Eyeshade };

/** Penny dressed as the year's character. Decorative, like PennyFace. */
const PennyCharacter = ({ character, size }) => {
  const Accessory = WORN[character];
  return (
    <View
      style={{ width: size, height: size }}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      testID={`penny-${character}`}
    >
      <Svg width={size} height={size} viewBox={VIEWBOX}>
        {character === 'saver' ? <Ears /> : null}
        <PennyPonytail />
        <PennyCoin />
        {Accessory ? <Accessory /> : null}
      </Svg>
    </View>
  );
};

PennyCharacter.propTypes = {
  character: PropTypes.string.isRequired,
  size: PropTypes.number.isRequired,
};

export default PennyCharacter;
