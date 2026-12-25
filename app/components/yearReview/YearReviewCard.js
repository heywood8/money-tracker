import React, { useCallback } from 'react';
import { StyleSheet, Text, View } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Tappable from '../Tappable';
import { useTabFocusedEvent } from '../../contexts/TabFocusContext';
import { useYearReviewActions } from '../../contexts/YearReviewContext';
import useReviewText from '../../hooks/useReviewText';
import useYearReviews from '../../hooks/useYearReviews';
import { EVENTS } from '../../services/eventEmitter';
import { isReviewOpen, REVIEW_OPENS_DAY } from '../../utils/yearReview';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, SPACING } from '../../styles/designTokens';
import { GOLD, GOLD_INK, NAVY, NAVY_LINE, NAVY_MUTED, WHITE } from './palette';
import YearCoin from './YearCoin';

const COIN_SIZE = 92;
const REFRESH_EVENTS = [EVENTS.OPERATION_CHANGED, EVENTS.RELOAD_ALL];

/**
 * Where the Year in Review lives all year round: the top of the Graphs tab, when
 * its period is a whole year. Opens that year's story and the album of all years.
 * The running year shows a coin still being minted until its last days. A year
 * without records has no card.
 */
const YearReviewCard = ({ year, currency }) => {
  const text = useReviewText(currency);
  const { openStory, openAlbum } = useYearReviewActions();
  const { reviews, reload } = useYearReviews({ year, currency });
  useTabFocusedEvent('Graphs', REFRESH_EVENTS, reload);

  const play = useCallback(() => openStory({ year, currency }), [openStory, year, currency]);
  const showAll = useCallback(() => openAlbum({ currency }), [openAlbum, currency]);

  const review = reviews.get(year);
  if (!review) return null;

  const isOpen = isReviewOpen(year);
  const title = text.fill(isOpen ? 'year_review_title' : 'year_review_pending_title', { year });
  const subtitle = isOpen
    ? text.character(review)
    : text.fill('year_review_pending_date', { date: text.day(`${year}-12-${REVIEW_OPENS_DAY}`) });

  return (
    <View style={styles.card} testID="year-review-card">
      <Tappable
        onPress={play}
        disabled={!isOpen}
        style={styles.main}
        accessibilityRole="button"
        accessibilityState={{ disabled: !isOpen }}
        accessibilityLabel={`${title}. ${subtitle}`}
        testID="year-review-play"
      >
        <YearCoin
          year={year}
          activeMonths={review.activeMonths}
          metal={isOpen ? review.metal : 'blank'}
          icon={text.categoryIcon(review.topCategories[0]?.id)}
          size={COIN_SIZE}
        />
        <View style={styles.words}>
          <Text style={styles.title}>{title}</Text>
          <Text style={styles.subtitle}>{subtitle}</Text>
        </View>
        {isOpen ? (
          <View style={styles.playBadge}>
            <Icon name="play" size={24} color={GOLD_INK} />
          </View>
        ) : null}
      </Tappable>
      <Tappable
        onPress={showAll}
        style={styles.allYears}
        accessibilityRole="button"
        accessibilityLabel={text.t('year_review_all_years')}
        testID="year-review-open-album"
      >
        <Text style={styles.allYearsText}>{text.t('year_review_all_years')}</Text>
        <Icon name="chevron-right" size={20} color={WHITE} />
      </Tappable>
    </View>
  );
};

YearReviewCard.propTypes = {
  year: PropTypes.number.isRequired,
  currency: PropTypes.string.isRequired,
};

const styles = StyleSheet.create({
  allYears: {
    alignItems: 'center',
    borderTopColor: NAVY_LINE,
    borderTopWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    minHeight: HEIGHTS.input,
    paddingHorizontal: SPACING.lg,
  },
  allYearsText: {
    color: WHITE,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
  card: {
    backgroundColor: NAVY,
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.lg,
    overflow: 'hidden',
  },
  main: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.lg,
    padding: SPACING.lg,
  },
  playBadge: {
    alignItems: 'center',
    backgroundColor: GOLD,
    borderRadius: BORDER_RADIUS.pill,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  subtitle: {
    color: NAVY_MUTED,
    fontSize: FONT_SIZE.md,
    marginTop: SPACING.xs,
  },
  title: {
    color: GOLD,
    fontSize: FONT_SIZE.xl,
    fontWeight: '900',
  },
  words: {
    flex: 1,
  },
});

export default YearReviewCard;
