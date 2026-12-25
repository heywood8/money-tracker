import React from 'react';
import { StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, ICON_SIZE, SPACING } from '../../styles/designTokens';
import { getCurrencyName } from '../../utils/currencyName';
import { NATIVE_LANGUAGE_NAMES } from '../../utils/languages';
import Tappable from '../Tappable';
import { StoryText } from '../yearReview/StoryText';
import { GOLD, NAVY_KEY, WHITE } from '../yearReview/palette';

const RIPPLE = { color: `${GOLD}40` };

/** Something the tour has guessed from the phone; a tap offers the others. */
const TourChip = ({ icon, text, label, onPress, testID }) => (
  <Tappable
    onPress={onPress}
    android_ripple={RIPPLE}
    style={styles.chip}
    hitSlop={SPACING.xs}
    accessibilityRole="button"
    accessibilityLabel={label}
    testID={testID}
  >
    {icon ? <Icon name={icon} size={ICON_SIZE.sm} color={GOLD} style={styles.icon} /> : null}
    <StoryText color={WHITE} style={styles.text} numberOfLines={1}>{text}</StoryText>
    <Icon name="chevron-down" size={ICON_SIZE.xs} color={GOLD} />
  </Tappable>
);

TourChip.propTypes = {
  icon: PropTypes.string,
  text: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  onPress: PropTypes.func.isRequired,
  testID: PropTypes.string.isRequired,
};

/** The currency everything is counted in. */
export const CurrencyChip = ({ currency, t, onPress }) => (
  <TourChip
    text={currency}
    label={`${t('currency')}: ${getCurrencyName(t, currency) || currency}`}
    onPress={onPress}
    testID="tour-currency"
  />
);

CurrencyChip.propTypes = {
  currency: PropTypes.string.isRequired,
  t: PropTypes.func.isRequired,
  onPress: PropTypes.func.isRequired,
};

/**
 * The language, named in itself and led by a globe: whoever needs it may not be able to
 * read the rest of the page.
 */
export const LanguageChip = ({ language, t, onPress }) => (
  <TourChip
    icon="web"
    text={NATIVE_LANGUAGE_NAMES[language] ?? language}
    label={`${t('language')}: ${NATIVE_LANGUAGE_NAMES[language] ?? language}`}
    onPress={onPress}
    testID="tour-language"
  />
);

LanguageChip.propTypes = {
  language: PropTypes.string.isRequired,
  t: PropTypes.func.isRequired,
  onPress: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  chip: {
    alignItems: 'center',
    backgroundColor: NAVY_KEY,
    borderRadius: BORDER_RADIUS.pill,
    flexDirection: 'row',
    gap: 2,
    height: 40,
    paddingLeft: SPACING.md,
    paddingRight: SPACING.sm,
  },
  icon: {
    marginRight: SPACING.xs,
  },
  text: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.bold,
  },
});
