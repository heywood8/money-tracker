import React from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Svg, { Circle, Path, Text as SvgText } from 'react-native-svg';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { COIN_METALS } from './palette';

// The coin is drawn on a 300 artboard, and every number below is in that space.
const ARTBOARD = 300;
const CENTER = ARTBOARD / 2;
const MONTH_RING = 125;
const MONTH_DOT = 5.5;
const ICON_SIZE = 96;
const ICON_TOP = 66;
const YEAR_BASELINE = 214;
const YEAR_SIZE = 50;

/** A circle as a path, so that a whole set of dots is one node. */
export const dotPath = (x, y, r) => (
  `M${(x - r).toFixed(1)} ${y.toFixed(1)}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`
);

// January sits just right of the top, where a clock has one.
const monthDots = (activeMonths, active) => activeMonths.map((isActive, month) => {
  if (Boolean(isActive) !== active) return '';
  const angle = ((month * 30 - 75) * Math.PI) / 180;
  return dotPath(CENTER + Math.cos(angle) * MONTH_RING, CENTER + Math.sin(angle) * MONTH_RING, MONTH_DOT);
}).join('');

/**
 * The coin a year is minted into: a dot on the rim for each month, filled when it
 * has records, and the icon of the year's top category over the year itself.
 *
 * Decorative: the words beside it say the same, so it is hidden from screen readers.
 */
const YearCoin = ({ year, activeMonths, metal, icon, size }) => {
  const colors = COIN_METALS[metal];
  const isBlank = metal === 'blank';
  // Neither of these two is minted yet: an outline to be filled.
  const isOutline = isBlank || metal === 'started';
  const scale = size / ARTBOARD;

  return (
    <View
      style={{ width: size, height: size }}
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      testID={`year-coin-${metal}`}
    >
      <Svg width={size} height={size} viewBox={`0 0 ${ARTBOARD} ${ARTBOARD}`}>
        <Circle
          cx={CENTER}
          cy={CENTER}
          r={144}
          fill={colors.rim}
          stroke={colors.ink}
          strokeWidth={isOutline ? 3 : 8}
          strokeDasharray={isOutline ? '10 9' : undefined}
        />
        <Circle cx={CENTER} cy={CENTER} r={108} fill={colors.face} stroke={colors.ink} strokeWidth={isOutline ? 2 : 4} />
        <Path d={monthDots(activeMonths, false)} fill={colors.empty} />
        <Path d={monthDots(activeMonths, true)} fill={colors.ink} />
        <SvgText
          x={CENTER}
          y={YEAR_BASELINE}
          textAnchor="middle"
          fontSize={YEAR_SIZE}
          fontWeight="bold"
          fill={colors.ink}
        >
          {String(year)}
        </SvgText>
      </Svg>
      <View style={[styles.icon, { top: ICON_TOP * scale }]}>
        <Icon name={isBlank ? 'lock-outline' : icon} size={ICON_SIZE * scale} color={colors.ink} allowFontScaling={false} />
      </View>
    </View>
  );
};

YearCoin.propTypes = {
  year: PropTypes.number.isRequired,
  activeMonths: PropTypes.arrayOf(PropTypes.bool).isRequired,
  metal: PropTypes.oneOf(Object.keys(COIN_METALS)).isRequired,
  icon: PropTypes.string,
  size: PropTypes.number.isRequired,
};

const styles = StyleSheet.create({
  icon: {
    alignItems: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
  },
});

export default YearCoin;
