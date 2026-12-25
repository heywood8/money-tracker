import React, { useMemo } from 'react';
import { ScrollView, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import PropTypes from 'prop-types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import IconButton from '../IconButton';
import Tappable from '../Tappable';
import { useThemeColors } from '../../contexts/ThemeColorsContext';
import useReviewText from '../../hooks/useReviewText';
import { isReviewOpen, REVIEW_OPENS_DAY } from '../../utils/yearReview';
import { AMOUNT_TEXT, CARD_SURFACE, MODAL_TITLE } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, SPACING } from '../../styles/designTokens';
import { NAVY, NAVY_MUTED, WHITE } from './palette';
import YearCoin from './YearCoin';

const MAX_COIN = 148;

const AlbumCoin = ({ review, text, size, onOpen }) => {
  const isOpen = isReviewOpen(review.year);
  const name = isOpen ? text.character(review) : text.t('year_review_minting');
  const note = isOpen
    ? `${text.number(review.monthCount)} ${text.counted('months', review.monthCount)}`
    : text.fill('year_review_pending_date', { date: text.day(`${review.year}-12-${REVIEW_OPENS_DAY}`) });

  return (
    <Tappable
      onPress={() => onOpen(review.year)}
      disabled={!isOpen}
      style={styles.coin}
      accessibilityRole="button"
      accessibilityState={{ disabled: !isOpen }}
      accessibilityLabel={`${text.fill('year_review_title', { year: review.year })}. ${name}. ${note}`}
      testID={`year-album-${review.year}`}
    >
      <YearCoin
        year={review.year}
        activeMonths={review.activeMonths}
        metal={isOpen ? review.metal : 'blank'}
        icon={text.categoryIcon(review.topCategories[0]?.id)}
        size={size}
      />
      <Text style={styles.coinName}>{name}</Text>
      <Text style={styles.coinNote}>{note}</Text>
    </Tappable>
  );
};

AlbumCoin.propTypes = {
  review: PropTypes.object.isRequired,
  text: PropTypes.object.isRequired,
  size: PropTypes.number.isRequired,
  onOpen: PropTypes.func.isRequired,
};

/** Every year with records, as a coin and as a line of a table, newest first. */
const YearAlbum = ({ reviews, currency, onOpen, onClose }) => {
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const text = useReviewText(currency);
  const years = useMemo(() => [...reviews.values()].sort((a, b) => b.year - a.year), [reviews]);
  // Two across, inside the page's margins and the case's own padding.
  const coinSize = Math.min(MAX_COIN, Math.floor((width - 2 * SPACING.lg - 3 * SPACING.md) / 2));

  return (
    <View style={[styles.page, { backgroundColor: colors.background, paddingTop: insets.top }]} testID="year-album">
      <View style={styles.header}>
        <IconButton name="chevron-left" size={26} color={colors.text} label={text.t('back')} onPress={onClose} testID="year-album-back" />
        <Text style={[MODAL_TITLE, { color: colors.text }]} accessibilityRole="header">{text.t('year_review_album')}</Text>
      </View>
      <ScrollView contentContainerStyle={{ paddingBottom: insets.bottom + SPACING.xxl }}>
        <View style={styles.coins}>
          {years.map((review) => (
            <AlbumCoin key={review.year} review={review} text={text} size={coinSize} onOpen={onOpen} />
          ))}
        </View>
        <Text style={[styles.hint, { color: colors.mutedText }]}>{text.t('year_review_album_hint')}</Text>
        <View style={[styles.table, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={styles.row}>
            <Text style={[styles.yearCell, styles.headCell, { color: colors.mutedText }]}>{text.t('year_review_year')}</Text>
            <Text style={[styles.spentCell, styles.headCell, { color: colors.mutedText }]}>{text.t('year_review_spent')}</Text>
            <Text style={[styles.leftCell, styles.headCell, { color: colors.mutedText }]}>{text.t('year_review_left')}</Text>
          </View>
          {years.map((review) => (
            <View key={review.year} style={[styles.row, styles.rowDivider, { borderTopColor: colors.border }]} accessible>
              <Text style={[styles.yearCell, styles.cell, styles.yearText, { color: colors.text }]}>{String(review.year)}</Text>
              <Text style={[styles.spentCell, styles.cell, { color: colors.text }]}>{text.money(review.spent)}</Text>
              <Text style={[styles.leftCell, styles.cell, { color: colors.text }]}>
                {review.left ? text.percent(review.left.percent) : '—'}
              </Text>
            </View>
          ))}
        </View>
      </ScrollView>
    </View>
  );
};

YearAlbum.propTypes = {
  reviews: PropTypes.instanceOf(Map).isRequired,
  currency: PropTypes.string.isRequired,
  onOpen: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  cell: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.md,
  },
  coin: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.lg,
    paddingVertical: SPACING.sm,
    width: '50%',
  },
  coinName: {
    color: WHITE,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.bold,
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.xs,
    textAlign: 'center',
  },
  coinNote: {
    color: NAVY_MUTED,
    fontSize: FONT_SIZE.sm,
    marginTop: 2,
    paddingHorizontal: SPACING.xs,
    textAlign: 'center',
  },
  coins: {
    backgroundColor: NAVY,
    borderRadius: BORDER_RADIUS.lg,
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.md,
    rowGap: SPACING.sm,
  },
  headCell: {
    fontSize: FONT_SIZE.caption,
    fontWeight: FONT_WEIGHT.semibold,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    height: HEIGHTS.input,
    paddingHorizontal: SPACING.sm,
  },
  hint: {
    fontSize: FONT_SIZE.sm,
    lineHeight: 17,
    marginHorizontal: SPACING.xl,
    marginTop: SPACING.md,
  },
  leftCell: {
    flex: 1,
    textAlign: 'right',
  },
  page: {
    flex: 1,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    minHeight: 34,
  },
  rowDivider: {
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  spentCell: {
    flex: 1.6,
    textAlign: 'right',
  },
  table: {
    ...CARD_SURFACE,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.lg,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
  },
  yearCell: {
    width: 56,
  },
  yearText: {
    fontWeight: FONT_WEIGHT.bold,
  },
});

export default YearAlbum;
