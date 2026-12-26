import React from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Svg, { Circle } from 'react-native-svg';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { COIN_METALS } from '../yearReview/palette';

const { rim, face, ink } = COIN_METALS.gold;

/** A gold coin with a category's icon on it. Decoration: the words beside it name it. */
const CategoryCoin = ({ icon, size }) => (
  <View style={{ width: size, height: size }} pointerEvents="none" importantForAccessibility="no-hide-descendants">
    <Svg width={size} height={size} viewBox="0 0 100 100">
      <Circle cx="50" cy="50" r="48" fill={rim} stroke={ink} strokeWidth="3" />
      <Circle cx="50" cy="50" r="38" fill={face} stroke={ink} strokeWidth="1.5" />
    </Svg>
    <View style={styles.icon}>
      <Icon name={icon} size={Math.round(size * 0.44)} color={ink} allowFontScaling={false} />
    </View>
  </View>
);

CategoryCoin.propTypes = {
  icon: PropTypes.string.isRequired,
  size: PropTypes.number.isRequired,
};

const styles = StyleSheet.create({
  icon: {
    ...StyleSheet.absoluteFill,
    alignItems: 'center',
    justifyContent: 'center',
  },
});

export default CategoryCoin;
