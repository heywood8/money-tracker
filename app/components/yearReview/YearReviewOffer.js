import React from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import IconButton from '../IconButton';
import PennyFace from '../PennyFace';
import Tappable from '../Tappable';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';
import { GOLD, NAVY, NAVY_MUTED, WHITE } from './palette';

const FACE_SIZE = 184;

/** The card that offers a year's story over the operations list, in season. */
const YearReviewOffer = ({ year, t, onOpen, onDismiss }) => {
  const title = t('year_review_offer_title').replace('{year}', String(year));
  return (
    <View style={styles.card} testID="year-review-offer">
      <Tappable
        onPress={onOpen}
        style={styles.main}
        accessibilityRole="button"
        accessibilityLabel={`${title}. ${t('year_review_offer_subtitle')}`}
        testID="year-review-offer-open"
      >
        <View style={styles.face}>
          <PennyFace size={FACE_SIZE} />
        </View>
        <View style={styles.words}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{t('year_review_offer_subtitle')}</Text>
          <View style={styles.watch}>
            <Icon name="play" size={18} color={WHITE} />
            <Text style={styles.watchText}>{t('year_review_watch')}</Text>
          </View>
        </View>
      </Tappable>
      <IconButton
        name="close"
        size={18}
        color={NAVY_MUTED}
        label={t('year_review_offer_dismiss')}
        onPress={onDismiss}
        style={styles.close}
        testID="year-review-offer-dismiss"
      />
    </View>
  );
};

YearReviewOffer.propTypes = {
  year: PropTypes.number.isRequired,
  t: PropTypes.func.isRequired,
  onOpen: PropTypes.func.isRequired,
  onDismiss: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  card: {
    backgroundColor: NAVY,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.sm,
    marginHorizontal: SPACING.sm,
    marginTop: SPACING.sm,
    overflow: 'hidden',
  },
  close: {
    position: 'absolute',
    right: 0,
    top: 0,
  },
  // Cropped by the card's corner: she looks in rather than stands there.
  face: {
    bottom: -52,
    position: 'absolute',
    right: -14,
  },
  main: {
    minHeight: 148,
    padding: SPACING.xl,
  },
  subtitle: {
    color: NAVY_MUTED,
    fontSize: FONT_SIZE.md,
    marginTop: SPACING.xs,
  },
  title: {
    color: GOLD,
    fontSize: FONT_SIZE.xxl,
    fontWeight: '900',
    lineHeight: 28,
  },
  watch: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    marginTop: SPACING.md,
  },
  watchText: {
    color: WHITE,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.bold,
  },
  // Clear of her face and the close button.
  words: {
    width: '56%',
  },
});

export default YearReviewOffer;
