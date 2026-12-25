import React, { useState } from 'react';
import { StyleSheet, useWindowDimensions, View } from 'react-native';
import PropTypes from 'prop-types';
import Svg, { Path, Rect, Text as SvgText } from 'react-native-svg';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PennyFace from '../PennyFace';
import Tappable from '../Tappable';
import * as Currency from '../../services/currency';
import * as haptics from '../../services/haptics';
import { monthShortLabels } from '../../utils/monthUtils';
import { coinUnit } from '../../utils/yearReview';
import { AMOUNT_TEXT } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, SPACING } from '../../styles/designTokens';
import PennyCharacter from './PennyCharacter';
import YearCoin, { dotPath } from './YearCoin';
import { StoryHeadline, StoryText, STORY_TEXT } from './StoryText';
import {
  AMBER, CARD_COLORS, CATEGORY_BAR, DAY_COLORS, GOLD, GOLD_INK, LABEL_DOT, NAVY_LINE, NAVY_MUTED,
  NAVY_PANEL, RECORD_COIN, SPENT_BLOCK, WHITE,
} from './palette';

const reviewShape = PropTypes.object.isRequired;
const textShape = PropTypes.object.isRequired;

// ── 1. Cover ────────────────────────────────────────────────────────────────

const coverNote = (review, text) => {
  if (review.isRunning) {
    return text.fill('year_review_cover_running', { date: text.day(`${review.year}-12-31`) });
  }
  if (review.monthCount < 12) {
    return text.fill('year_review_cover_partial', { count: review.monthCount });
  }
  return text.t('year_review_cover_closed');
};

const CoverCard = ({ review, text }) => {
  const { unconverted } = review;
  const { width } = useWindowDimensions();
  const face = Math.round(width * 1.25);
  const missing = `${text.t('graphs_currencies_not_converted')}: ${unconverted.join(', ')}`;
  return (
    <View style={styles.fill}>
      <StoryHeadline size={96} color={GOLD} style={styles.coverYear}>{String(review.year)}</StoryHeadline>
      <StoryText color={WHITE} style={styles.coverHeadline}>{text.t('year_review_cover_headline')}</StoryText>
      <StoryText color={NAVY_MUTED} style={styles.note}>{coverNote(review, text)}</StoryText>
      {unconverted.length > 0 && (
        <StoryText color={NAVY_MUTED} style={styles.note}>{missing}</StoryText>
      )}
      <View style={[styles.coverFace, { bottom: -face * 0.42, left: (width - face) / 2 - SPACING.xxl }]}>
        <PennyFace size={face} />
      </View>
    </View>
  );
};

CoverCard.propTypes = { review: reviewShape, text: textShape };

// ── 2. Records ──────────────────────────────────────────────────────────────

const STACK_WIDTH = 342;
const STACK_HEIGHT = 300;
const STACK_MAX_COINS = 14;
const STACK_LABEL_SPACE = 24;
const COIN_HEIGHT = 17;
const COIN_STEP = 19;

/** The month's first letter, for a column or row too narrow for more. */
const monthInitials = (language) => monthShortLabels(language).map((label) => (
  // In Chinese, Japanese and Korean the month is its number.
  label.match(/^\d+/)?.[0] ?? label.charAt(0)
));

const CoinStacks = ({ recordsByMonth, unit, language }) => {
  const step = STACK_WIDTH / 12;
  const floor = STACK_HEIGHT - STACK_LABEL_SPACE;
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${STACK_WIDTH} ${STACK_HEIGHT}`} preserveAspectRatio="xMidYMax meet">
      {recordsByMonth.flatMap((count, month) => {
        // A month with even one record has a coin to show for it.
        const coins = count > 0 ? Math.max(1, Math.round(count / unit)) : 0;
        return Array.from({ length: coins }, (_, coin) => (
          <Rect
            key={`${month}-${coin}`}
            x={month * step + 3}
            y={floor - COIN_HEIGHT - coin * COIN_STEP}
            width={step - 6}
            height={COIN_HEIGHT}
            rx={7}
            fill={RECORD_COIN}
            stroke={GOLD_INK}
            strokeWidth={1.5}
          />
        ));
      })}
      {monthInitials(language).map((label, month) => (
        <SvgText
          key={month}
          x={(month + 0.5) * step}
          y={STACK_HEIGHT - 6}
          textAnchor="middle"
          fontSize={12}
          fontWeight="bold"
          fill={GOLD_INK}
        >
          {label}
        </SvgText>
      ))}
    </Svg>
  );
};

CoinStacks.propTypes = {
  recordsByMonth: PropTypes.arrayOf(PropTypes.number).isRequired,
  unit: PropTypes.number.isRequired,
  language: PropTypes.string,
};

const dayRange = ({ from, to }, text) => (
  from === to ? text.day(from) : `${text.day(from)} – ${text.day(to)}`
);

const RecordsCard = ({ review, text }) => {
  const { ink } = CARD_COLORS.records;
  const unit = coinUnit(review.recordsByMonth, STACK_MAX_COINS);
  const streak = `${text.number(review.streak.days)} ${text.counted('streak', review.streak.days)}`;
  return (
    <View style={styles.fill}>
      <StoryText color={ink} style={STORY_TEXT.eyebrow}>{text.t('year_review_records_title')}</StoryText>
      <StoryHeadline size={88} color={ink}>{text.number(review.records)}</StoryHeadline>
      <StoryText color={ink} style={STORY_TEXT.lead}>{text.counted('records', review.records)}</StoryText>
      <StoryText color={ink} style={styles.subLead}>
        {text.fill('year_review_per_day', {
          value: text.number(review.recordsPerDay, { maximumFractionDigits: 1 }),
        })}
      </StoryText>
      <View style={styles.chart} importantForAccessibility="no-hide-descendants">
        <CoinStacks recordsByMonth={review.recordsByMonth} unit={unit} language={text.language} />
      </View>
      <StoryText color={ink} style={styles.legendText}>
        {text.fill('year_review_coin_unit', { count: text.number(unit) })}
      </StoryText>
      <View style={[styles.footnote, { borderTopColor: ink }]}>
        <StoryText color={ink} style={[styles.footnoteText, STORY_TEXT.strong]}>{streak}</StoryText>
        <StoryText color={ink} style={styles.footnoteText}>{dayRange(review.streak, text)}</StoryText>
      </View>
    </View>
  );
};

RecordsCard.propTypes = { review: reviewShape, text: textShape };

// ── 3. Top category ─────────────────────────────────────────────────────────

const categoryNote = (review, text) => {
  const { previous, topCategories } = review;
  // Last year's folder may have been deleted since.
  const name = previous?.topCategoryId ? text.categoryName(previous.topCategoryId) : '';
  if (!name) return null;
  if (previous.topCategoryId === topCategories[0].id) {
    return text.fill('year_review_category_same', { year: previous.year });
  }
  return text.fill('year_review_category_before', { year: previous.year, name });
};

// The longest bar leaves room for its percentage outside the fill.
const LONGEST_BAR_PERCENT = 78;

const CategoryCard = ({ review, text }) => {
  const { ink } = CARD_COLORS.category;
  const [top] = review.topCategories;
  const note = categoryNote(review, text);
  return (
    <View style={styles.fill}>
      <StoryText color={ink} style={STORY_TEXT.eyebrow}>{text.t('year_review_category_title')}</StoryText>
      <StoryHeadline size={80} color={GOLD}>{text.categoryName(top.id)}</StoryHeadline>
      <StoryText color={ink} style={STORY_TEXT.lead}>
        {text.fill('year_review_category_share', { percent: text.percent(top.percent) })}
        {text.hideBalances ? '' : `, ${text.money(top.total)}`}
      </StoryText>
      {note ? <StoryText color={ink} style={styles.subLead}>{note}</StoryText> : null}
      <View style={styles.spacer} />
      <View style={styles.bars}>
        {review.topCategories.map((category, index) => (
          <View key={category.id} style={styles.bar}>
            <View
              style={[
                styles.barFill,
                index === 0 && styles.barFillTop,
                { width: `${(category.percent / Math.max(1, top.percent)) * LONGEST_BAR_PERCENT}%` },
              ]}
            />
            <Icon name={text.categoryIcon(category.id)} size={24} color={WHITE} />
            <StoryText color={WHITE} numberOfLines={1} style={[styles.barName, STORY_TEXT.strong]}>
              {text.categoryName(category.id)}
            </StoryText>
            <StoryText color={WHITE} style={[styles.barPercent, STORY_TEXT.strong]}>
              {text.percent(category.percent)}
            </StoryText>
          </View>
        ))}
      </View>
    </View>
  );
};

CategoryCard.propTypes = { review: reviewShape, text: textShape };

// ── 4. Label of the year ────────────────────────────────────────────────────

const DOTS_WIDTH = 342;
const DOTS_HEIGHT = 300;
const MIN_DOT_COLUMNS = 8;
// Past this the dots are a texture rather than something to count.
const MAX_DOTS = 1000;

/** Rows of dots, as many across as it takes for all of them to fit. */
const labelDots = (count) => {
  const shown = Math.min(count, MAX_DOTS);
  let columns = MIN_DOT_COLUMNS;
  while (Math.ceil(shown / columns) * (DOTS_WIDTH / columns) > DOTS_HEIGHT) columns += 1;
  const cell = DOTS_WIDTH / columns;
  const path = Array.from({ length: shown }, (_, index) => dotPath(
    (index % columns + 0.5) * cell,
    (Math.floor(index / columns) + 0.5) * cell,
    Number((cell * 0.34).toFixed(1)),
  )).join('');
  return { path, stroke: cell * 0.16, height: Math.ceil(shown / columns) * cell };
};

const LabelCard = ({ review, text }) => {
  const { ink } = CARD_COLORS.label;
  const { name, count, total, average } = review.label;
  const dots = labelDots(count);
  const uses = `${text.number(count)} ${text.counted('times', count)}`;
  return (
    <View style={styles.fill}>
      <StoryText color={ink} style={STORY_TEXT.eyebrow}>{text.t('year_review_label_title')}</StoryText>
      <StoryHeadline size={76} color={GOLD}>{name}</StoryHeadline>
      <StoryText color={ink} style={[styles.bigLead, STORY_TEXT.strong]}>{uses}</StoryText>
      <View style={[styles.chart, styles.centered]} importantForAccessibility="no-hide-descendants">
        <Svg width="100%" height="100%" viewBox={`0 0 ${DOTS_WIDTH} ${dots.height}`} preserveAspectRatio="xMidYMid meet">
          <Path d={dots.path} fill={LABEL_DOT} stroke={GOLD} strokeWidth={dots.stroke} />
        </Svg>
      </View>
      {text.hideBalances || !Currency.isPositive(total) ? null : (
        <StoryText color={ink} style={styles.footnoteText}>
          {text.fill('year_review_label_total', { total: text.money(total), average: text.money(average) })}
        </StoryText>
      )}
    </View>
  );
};

LabelCard.propTypes = { review: reviewShape, text: textShape };

// ── 5. Calendar ─────────────────────────────────────────────────────────────

const CALENDAR_WIDTH = 342;
const CALENDAR_ROW = 27;
const CALENDAR_HEIGHT = CALENDAR_ROW * 12;
const CALENDAR_LABELS = 24;
const DAY_STEP = (CALENDAR_WIDTH - CALENDAR_LABELS) / 31;
const DAY_RADIUS = { 0: 3.7, 1: 4.1, 2: 4.1, 3: 4.1, max: 6 };
const DAY_LEVELS = [1, 2, 3, 0, 'max'];

const daysPath = (months, level) => months.map((days, month) => days.map((value, index) => (
  value === level
    ? dotPath(CALENDAR_LABELS + (index + 0.5) * DAY_STEP, (month + 0.5) * CALENDAR_ROW, DAY_RADIUS[level])
    : ''
)).join('')).join('');

const SpendingCalendar = ({ months, language }) => {
  const { ink } = CARD_COLORS.calendar;
  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${CALENDAR_WIDTH} ${CALENDAR_HEIGHT}`} preserveAspectRatio="xMidYMid meet">
      {monthInitials(language).map((label, month) => (
        <SvgText key={month} x={0} y={(month + 0.5) * CALENDAR_ROW + 4} fontSize={12} fontWeight="bold" fill={ink}>
          {label}
        </SvgText>
      ))}
      {DAY_LEVELS.map((level) => (
        <Path
          key={level}
          d={daysPath(months, level)}
          fill={DAY_COLORS[level]}
          stroke={level === 0 ? ink : WHITE}
          strokeWidth={level === 0 || level === 'max' ? 1.4 : 0}
        />
      ))}
    </Svg>
  );
};

SpendingCalendar.propTypes = {
  months: PropTypes.arrayOf(PropTypes.array).isRequired,
  language: PropTypes.string,
};

const CalendarCard = ({ review, text }) => {
  const { ink } = CARD_COLORS.calendar;
  const { months, zeroDays, dearest } = review.calendar;
  return (
    <View style={styles.fill}>
      <StoryHeadline size={100} color={ink}>{text.number(zeroDays)}</StoryHeadline>
      <StoryText color={ink} style={[styles.bigLead, STORY_TEXT.strong]}>{text.counted('zeroDays', zeroDays)}</StoryText>
      <View style={styles.chart} importantForAccessibility="no-hide-descendants">
        <SpendingCalendar months={months} language={text.language} />
      </View>
      <View style={styles.legend} importantForAccessibility="no-hide-descendants">
        <View style={[styles.legendDot, styles.legendZero]} />
        <StoryText color={ink} style={styles.legendText}>{text.t('year_review_no_spending')}</StoryText>
        <View style={[styles.legendDot, styles.legendGroup, { backgroundColor: DAY_COLORS[1] }]} />
        <View style={[styles.legendDot, { backgroundColor: DAY_COLORS[2] }]} />
        <View style={[styles.legendDot, { backgroundColor: DAY_COLORS[3] }]} />
        <StoryText color={ink} style={styles.legendText}>{text.t('year_review_dearer_day')}</StoryText>
      </View>
      {dearest ? (
        <View style={[styles.footnote, { borderTopColor: ink }]}>
          <StoryText color={ink} style={[styles.footnoteText, STORY_TEXT.strong]}>
            {text.fill('year_review_dearest_day', { date: text.day(dearest.day) })}
          </StoryText>
          {text.hideBalances ? null : (
            <StoryText color={ink} style={styles.footnoteText}>{text.money(dearest.amount)}</StoryText>
          )}
        </View>
      ) : null}
    </View>
  );
};

CalendarCard.propTypes = { review: reviewShape, text: textShape };

// ── 6. What was left ────────────────────────────────────────────────────────

const BlockLine = ({ label, amount, color }) => (
  <View style={styles.blockLine}>
    <StoryText color={color} style={STORY_TEXT.strong} numberOfLines={2}>{label}</StoryText>
    <StoryText color={color} style={[STORY_TEXT.strong, AMOUNT_TEXT]}>{amount}</StoryText>
  </View>
);

BlockLine.propTypes = {
  label: PropTypes.string.isRequired,
  amount: PropTypes.string.isRequired,
  color: PropTypes.string.isRequired,
};

/**
 * The income as one block: the part that stayed over the part that was spent. An
 * overspent year is stated as plainly as any other: the same colours, no warning,
 * with the part that went past the income on top.
 */
const LeftCard = ({ review, text }) => {
  const { ink } = CARD_COLORS.left;
  const { left, spent, income, previous } = review;
  const isOver = Currency.isNegative(left.amount);
  // "It was 20%" only means something against a year that ended the same way.
  const isComparable = Boolean(previous?.left) && Currency.isNegative(previous.left.amount) === isOver;
  const overAmount = Currency.abs(left.amount);
  const topShare = isOver
    ? Number(overAmount) / Number(spent)
    : Number(left.amount) / Number(income);

  return (
    <View style={styles.fill}>
      <StoryText color={ink} style={STORY_TEXT.eyebrow}>
        {text.t(isOver ? 'year_review_over_title' : 'year_review_left_title')}
      </StoryText>
      <StoryHeadline size={108} color={ink}>{text.percent(Math.abs(left.percent))}</StoryHeadline>
      {isOver ? null : (
        <StoryText color={ink} style={STORY_TEXT.lead}>{text.t('year_review_left_share')}</StoryText>
      )}
      {isComparable ? (
        <StoryText color={ink} style={styles.subLead}>
          {text.fill('year_review_left_before', { year: previous.year, percent: text.percent(Math.abs(previous.left.percent)) })}
        </StoryText>
      ) : null}
      <View style={[styles.incomeBlock, { borderColor: ink }]}>
        <View style={[styles.incomeTop, { flexGrow: topShare }]}>
          <BlockLine
            label={text.t(isOver ? 'year_review_over_rest' : 'year_review_left')}
            amount={text.money(overAmount)}
            color={ink}
          />
        </View>
        <View style={[styles.incomeBottom, { flexGrow: 1 - topShare }]}>
          <BlockLine
            label={text.t(isOver ? 'year_review_all_income' : 'year_review_spent')}
            amount={text.money(isOver ? income : spent)}
            color={WHITE}
          />
        </View>
      </View>
      <View style={styles.incomeTotal}>
        <BlockLine
          label={text.t(isOver ? 'year_review_spent' : 'year_review_all_income')}
          amount={text.money(isOver ? spent : income)}
          color={ink}
        />
      </View>
    </View>
  );
};

LeftCard.propTypes = { review: reviewShape, text: textShape };

// ── 7. Character ────────────────────────────────────────────────────────────

const CharacterCard = ({ review, text }) => {
  const { ink } = CARD_COLORS.character;
  const { height } = useWindowDimensions();
  return (
    <View style={styles.fill}>
      <View style={styles.centered}>
        <PennyCharacter character={review.character.key} size={Math.round(Math.min(296, height * 0.32))} />
      </View>
      <StoryText color={ink} style={[STORY_TEXT.eyebrow, styles.characterEyebrow]}>
        {text.fill('year_review_character_title', { year: review.year })}
      </StoryText>
      <StoryHeadline size={38} lines={2} color={ink}>{text.character(review)}</StoryHeadline>
      <View style={styles.spacer} />
      <StoryText color={ink} style={[styles.legendText, STORY_TEXT.strong, styles.evidenceTitle]}>
        {text.t('year_review_why')}
      </StoryText>
      {text.evidence(review).map(({ kind, figure, text: words }) => (
        <View key={kind} style={[styles.evidence, { borderTopColor: ink }]} accessible>
          <StoryText color={ink} numberOfLines={1} adjustsFontSizeToFit style={styles.evidenceFigure}>{figure}</StoryText>
          <StoryText color={ink} style={styles.evidenceText}>{words}</StoryText>
        </View>
      ))}
    </View>
  );
};

CharacterCard.propTypes = { review: reviewShape, text: textShape };

// ── 8. Coin ─────────────────────────────────────────────────────────────────

const Fact = ({ label, value }) => (
  <View style={styles.fact} accessible>
    <StoryText color={NAVY_MUTED} style={styles.legendText}>{label}</StoryText>
    <StoryText color={WHITE} numberOfLines={2} style={[styles.factValue, STORY_TEXT.strong]}>{value}</StoryText>
  </View>
);

Fact.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.string.isRequired };

/**
 * The year boiled down to a few label and value pairs: the coin card and the
 * shared picture both list them. No sums among them.
 */
export const reviewFacts = (review, text) => {
  const [top] = review.topCategories;
  return [
    top && {
      key: 'category',
      label: text.t('year_review_main_category'),
      value: `${text.categoryName(top.id)}, ${text.percent(top.percent)}`,
    },
    review.calendar && {
      key: 'zeroDays',
      label: text.t('year_review_no_spending'),
      value: text.number(review.calendar.zeroDays),
    },
    review.left && {
      key: 'left',
      label: text.t('year_review_left'),
      value: text.percent(review.left.percent),
    },
  ].filter(Boolean);
};

const CoinCard = ({ review, text, onShare, onAlbum }) => {
  const { height } = useWindowDimensions();
  const [isHeads, setIsHeads] = useState(true);
  const size = Math.round(Math.min(270, height * 0.3));
  const facts = [
    { key: 'character', label: text.t('year_review_character'), value: text.character(review) },
    ...reviewFacts(review, text),
  ];
  const flip = () => {
    haptics.selection();
    setIsHeads((heads) => !heads);
  };

  return (
    <View style={[styles.fill, styles.coinCard]} pointerEvents="box-none">
      <Tappable
        onPress={flip}
        style={[styles.coinButton, { width: size, height: size }]}
        accessibilityRole="button"
        accessibilityLabel={text.t('year_review_flip')}
        testID="year-coin-flip"
      >
        {isHeads ? (
          <YearCoin
            year={review.year}
            activeMonths={review.activeMonths}
            metal={review.metal}
            icon={text.categoryIcon(review.topCategories[0]?.id)}
            size={size}
          />
        ) : <PennyFace size={size} testID="year-coin-tails" />}
      </Tappable>
      <StoryHeadline size={28} color={GOLD} style={styles.coinTitle}>
        {text.fill('year_review_coin_title', { year: review.year })}
      </StoryHeadline>
      <StoryText color={NAVY_MUTED} style={styles.coinNote}>{text.t('year_review_coin_note')}</StoryText>
      <View style={styles.spacer} pointerEvents="none" />
      <View style={styles.facts} pointerEvents="none">
        {facts.map((fact) => <Fact key={fact.key} label={fact.label} value={fact.value} />)}
      </View>
      <View style={styles.coinButtons}>
        <Tappable
          onPress={onShare}
          style={[styles.pillButton, styles.shareButton]}
          accessibilityRole="button"
          accessibilityLabel={text.t('year_review_share')}
          testID="year-review-share"
        >
          <Icon name="share-variant" size={20} color={GOLD_INK} />
          <StoryText color={GOLD_INK} numberOfLines={1} style={STORY_TEXT.strong}>{text.t('year_review_share')}</StoryText>
        </Tappable>
        <Tappable
          onPress={onAlbum}
          style={[styles.pillButton, styles.albumButton]}
          accessibilityRole="button"
          accessibilityLabel={text.t('year_review_all_years')}
          testID="year-review-all-years"
        >
          <StoryText color={WHITE} numberOfLines={1} style={STORY_TEXT.strong}>{text.t('year_review_all_years')}</StoryText>
        </Tappable>
      </View>
    </View>
  );
};

CoinCard.propTypes = {
  review: reviewShape,
  text: textShape,
  onShare: PropTypes.func.isRequired,
  onAlbum: PropTypes.func.isRequired,
};

/** The cards by the names `storyCards` gives them. */
export const STORY_CARDS = {
  cover: CoverCard,
  records: RecordsCard,
  category: CategoryCard,
  label: LabelCard,
  calendar: CalendarCard,
  left: LeftCard,
  character: CharacterCard,
  coin: CoinCard,
};

const styles = StyleSheet.create({
  albumButton: {
    borderColor: NAVY_MUTED,
    borderWidth: 1.5,
  },
  bar: {
    alignItems: 'center',
    backgroundColor: CATEGORY_BAR.track,
    borderRadius: BORDER_RADIUS.lg,
    flexDirection: 'row',
    flexShrink: 1,
    gap: SPACING.md,
    height: 58,
    overflow: 'hidden',
    paddingHorizontal: SPACING.lg,
  },
  barFill: {
    backgroundColor: CATEGORY_BAR.rest,
    bottom: 0,
    left: 0,
    position: 'absolute',
    top: 0,
  },
  barFillTop: {
    backgroundColor: CATEGORY_BAR.top,
  },
  barName: {
    flex: 1,
    fontSize: FONT_SIZE.base,
  },
  barPercent: {
    fontSize: FONT_SIZE.base,
  },
  bars: {
    flexShrink: 1,
    gap: SPACING.sm,
    marginTop: SPACING.lg,
  },
  bigLead: {
    fontSize: FONT_SIZE.xxl,
    lineHeight: 32,
  },
  blockLine: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
    justifyContent: 'space-between',
  },
  centered: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  characterEyebrow: {
    marginTop: SPACING.md,
  },
  chart: {
    flex: 1,
    marginVertical: SPACING.lg,
    minHeight: 0,
  },
  coinButton: {
    borderRadius: BORDER_RADIUS.pill,
  },
  coinButtons: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: SPACING.md,
    marginTop: SPACING.xl,
  },
  coinCard: {
    alignItems: 'center',
  },
  coinNote: {
    lineHeight: 22,
    marginTop: SPACING.xs,
    textAlign: 'center',
  },
  coinTitle: {
    marginTop: SPACING.lg,
    textAlign: 'center',
  },
  coverFace: {
    position: 'absolute',
  },
  coverHeadline: {
    fontSize: FONT_SIZE.xxl,
    fontWeight: FONT_WEIGHT.bold,
    lineHeight: 32,
    marginTop: SPACING.md,
  },
  coverYear: {
    letterSpacing: -3,
  },
  evidence: {
    alignItems: 'center',
    borderTopWidth: 1.5,
    flexDirection: 'row',
    gap: SPACING.lg,
    minHeight: 52,
    paddingVertical: SPACING.xs,
  },
  evidenceFigure: {
    fontSize: FONT_SIZE.xxl,
    fontWeight: '900',
    width: 92,
  },
  evidenceText: {
    flex: 1,
    lineHeight: 21,
  },
  evidenceTitle: {
    paddingBottom: SPACING.sm,
    paddingTop: SPACING.md,
  },
  fact: {
    backgroundColor: NAVY_PANEL,
    flexBasis: '45%',
    flexGrow: 1,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  factValue: {
    fontSize: FONT_SIZE.base,
    marginTop: 2,
  },
  facts: {
    alignSelf: 'stretch',
    backgroundColor: NAVY_LINE,
    borderRadius: BORDER_RADIUS.lg,
    flexDirection: 'row',
    flexWrap: 'wrap',
    // The line between the cells is the block's own background showing through.
    gap: 1,
    marginTop: SPACING.lg,
    overflow: 'hidden',
  },
  fill: {
    flex: 1,
  },
  footnote: {
    borderTopWidth: 2,
    marginTop: SPACING.lg,
    paddingTop: SPACING.md,
  },
  footnoteText: {
    lineHeight: 24,
  },
  incomeBlock: {
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 2,
    flex: 1,
    marginTop: SPACING.xxl,
    overflow: 'hidden',
  },
  incomeBottom: {
    backgroundColor: SPENT_BLOCK,
    flexBasis: 0,
    justifyContent: 'flex-end',
    minHeight: HEIGHTS.input,
    padding: SPACING.lg,
  },
  incomeTop: {
    backgroundColor: AMBER,
    flexBasis: 0,
    justifyContent: 'center',
    minHeight: HEIGHTS.input,
    paddingHorizontal: SPACING.lg,
  },
  incomeTotal: {
    marginTop: SPACING.md,
    paddingHorizontal: SPACING.xs,
  },
  legend: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  legendDot: {
    borderRadius: BORDER_RADIUS.pill,
    height: 10,
    width: 10,
  },
  legendGroup: {
    marginLeft: SPACING.sm,
  },
  legendText: {
    fontSize: FONT_SIZE.md,
  },
  legendZero: {
    backgroundColor: DAY_COLORS[0],
    borderColor: CARD_COLORS.calendar.ink,
    borderWidth: 1.4,
  },
  note: {
    lineHeight: 23,
    marginTop: SPACING.md,
  },
  pillButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.pill,
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'center',
    minHeight: 52,
    paddingHorizontal: SPACING.md,
  },
  shareButton: {
    backgroundColor: GOLD,
  },
  spacer: {
    flex: 1,
  },
  subLead: {
    lineHeight: 22,
    marginTop: SPACING.xs,
  },
});
