import React from 'react';
import { View } from 'react-native';
import PropTypes from 'prop-types';
import Svg, { G, Path } from 'react-native-svg';
import { PennyCoin, PennyPonytail } from '../PennyFace';
import { BRAND } from '../../styles/semanticColors';
import { CARD_COLORS, WHITE } from './palette';

// Penny's own 512 artboard (see PennyFace), cropped a little wider than her face
// to leave room for what she wears.
const VIEWBOX = '52 48 408 408';
const INK = CARD_COLORS.character.ink;

/** Cat ears, behind the coin. They take the ponytail's place: the two would overlap. */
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

/** Two leaves on a stem that grows from behind the coin. */
const Sprout = () => (
  <G stroke={BRAND.faceInk} strokeWidth={9} strokeLinecap="round" strokeLinejoin="round">
    <Path d="M250 124 C252 108 250 96 246 86" fill="none" strokeWidth={11} />
    <Path d="M247 90 C222 96 196 84 190 56 C220 50 244 62 247 90 Z" fill="#3fae7a" />
    <Path d="M247 90 C246 66 268 50 300 56 C298 82 274 96 247 90 Z" fill="#57c48f" />
  </G>
);

/** A bookkeeper: round spectacles over her own eyes, and a bow tie. */
const Bookkeeper = () => (
  <G stroke={BRAND.faceInk} strokeLinecap="round" strokeLinejoin="round">
    <G fill="none" strokeWidth={9}>
      <Path d="M174 246 a38 38 0 1 0 76 0 a38 38 0 1 0 -76 0 Z M262 246 a38 38 0 1 0 76 0 a38 38 0 1 0 -76 0 Z" />
      <Path d="M174 240 L118 229 M338 240 L394 229 M249 240 Q256 233 263 240" />
    </G>
    <Path
      d="M256 414 L206 388 C198 404 198 424 206 440 Z M256 414 L306 388 C314 404 314 424 306 440 Z"
      fill="#2f9e6e"
      strokeWidth={9}
    />
    <Path d="M244 402 H268 V426 H244 Z" fill="#2f9e6e" strokeWidth={9} />
  </G>
);

const WORN = { traveller: Sunglasses, taster: ChefHat, keeper: Bookkeeper };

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
        {character === 'saver' ? <Ears /> : <PennyPonytail />}
        {character === 'newcomer' ? <Sprout /> : null}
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
