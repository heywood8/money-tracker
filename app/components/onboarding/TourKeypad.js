import React, { memo } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import * as haptics from '../../services/haptics';
import { BORDER_RADIUS, FONT_WEIGHT, FONT_SIZE, ICON_SIZE } from '../../styles/designTokens';
import { KEY_BACK, KEY_POINT } from '../../utils/keypadAmount';
import Tappable from '../Tappable';
import { StoryText } from '../yearReview/StoryText';
import { GOLD, NAVY_KEY, WHITE } from '../yearReview/palette';

const RIPPLE = { color: `${GOLD}40` };

const Key = memo(function Key({ value, height, label, onKey }) {
  return (
    <Tappable
      onPress={() => {
        haptics.keyPress();
        onKey(value);
      }}
      android_ripple={RIPPLE}
      android_disableSound
      style={[styles.key, { height }]}
      accessibilityRole="button"
      accessibilityLabel={label ?? value}
      testID={`tour-key-${value}`}
    >
      {value === KEY_BACK
        ? <Icon name="backspace-outline" size={ICON_SIZE.md} color={WHITE} />
        : <StoryText color={WHITE} style={styles.digit}>{value}</StoryText>}
    </Tappable>
  );
});

Key.propTypes = {
  value: PropTypes.string.isRequired,
  height: PropTypes.number.isRequired,
  label: PropTypes.string,
  onKey: PropTypes.func.isRequired,
};

/**
 * The digits, laid out as on the quick-add form. A currency without small change has no
 * use for a decimal point and gets a pair of zeros in its place.
 */
const TourKeypad = ({ keyHeight, gap, decimals, onKey, t }) => {
  const rows = [
    ['1', '2', '3'],
    ['4', '5', '6'],
    ['7', '8', '9'],
    [decimals > 0 ? KEY_POINT : '00', '0', KEY_BACK],
  ];
  return (
    <View style={{ gap }} testID="tour-keypad">
      {rows.map((row) => (
        <View key={row[0]} style={[styles.row, { gap }]}>
          {row.map((value) => (
            <Key
              key={value}
              value={value}
              height={keyHeight}
              label={value === KEY_BACK ? t('delete') : undefined}
              onKey={onKey}
            />
          ))}
        </View>
      ))}
    </View>
  );
};

TourKeypad.propTypes = {
  keyHeight: PropTypes.number.isRequired,
  gap: PropTypes.number.isRequired,
  decimals: PropTypes.number.isRequired,
  onKey: PropTypes.func.isRequired,
  t: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  digit: {
    fontSize: FONT_SIZE.xxl,
    fontWeight: FONT_WEIGHT.medium,
  },
  key: {
    alignItems: 'center',
    backgroundColor: NAVY_KEY,
    borderRadius: BORDER_RADIUS.lg,
    flex: 1,
    justifyContent: 'center',
  },
  row: {
    flexDirection: 'row',
  },
});

export default memo(TourKeypad);
