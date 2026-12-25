import { ICON_SIZE, SPACING } from '../../styles/designTokens';
import { COIN_CENTER, COIN_REACH } from '../PennyFace';
import { MARK_SIZE } from '../startup/ColdStartScreen';
import { MARK_VIEWBOX, toMarkDp } from '../startup/pennyPose';
import { TODAY, coinTrack, curveHeights } from './monthCurve';

/**
 * Where everything in the tour is, in dp from the top left corner of the screen.
 *
 * The pages do not scroll and their words change under the user's hands, so nothing is
 * left to flow: every page has the same bar, text block, stage and footer, and a change
 * of text moves none of them. Penny rolls from page to page between fixed points, which
 * is the other reason they have to be known.
 */

// Below this much room between the system bars (a 360 × 640 phone) a page keeps its
// pieces and tightens them, and below the next one (the same phone with a button bar)
// once more.
const COMPACT_BELOW = 680;
const TIGHT_BELOW = 600;
const GUTTER = SPACING.xxl;
const MAX_CONTENT_WIDTH = 420;
const BAR_HEIGHT = 48;
const BUTTON_HEIGHT = 56;
const LINK_HEIGHT = 44;
const MIN_KEY_HEIGHT = 36;
const MAX_KEY_HEIGHT = 60;
const MAX_BOX = 124;
const TWO_CHIP_ROWS_ABOVE = 440;
const CHART_SHAPE = 0.8;
const MAX_LEGEND_ROW = 54;
// The two lines under the greeting.
const PROMISE_HEIGHT = 40;
const MAX_LEDGER_ROWS = 4;

/** The size of her mark while the user works beside her; `MARK_SIZE` is for when she has the screen. */
export const SMALL_MARK = 72;

/** How far the coin reaches from its middle, as a share of the mark it is drawn in. */
const COIN_SHARE = COIN_REACH / MARK_VIEWBOX.size;
export const coinRadius = (markSize) => markSize * COIN_SHARE;

/**
 * The example plan, in steps of the month's money: what is already spoken for, and the
 * limit she sets, from the least to the most she can be rolled to.
 */
export const PLAN_STEPS = 40;
export const PLAN_HOME = 14;
export const PLAN_RESTAURANTS = 5;
export const PLAN_FIXED_STEPS = PLAN_HOME + PLAN_RESTAURANTS;
export const PLAN_START = 8;
export const PLAN_LEAST = 2;
export const PLAN_MOST = 19;
const PLAN_PARTS = 4;

/** What she takes above a panel she sits on, with some air over her ponytail. */
const PERCH_HEIGHT = Math.round(2 * coinRadius(SMALL_MARK)) + SPACING.md;

/** Type and rhythm of a page, by how much room there is. */
const ROOMY = { title: 30, titleLine: 35, titleLines: 2, body: 16, bodyLine: 23, gap: SPACING.md };
const COMPACT = { title: 24, titleLine: 29, titleLines: 1, body: 15, bodyLine: 20, gap: SPACING.sm };
const TIGHT = { ...COMPACT, gap: 6 };
/** The most a page says under its title. In larger type it is shrunk to them. */
export const BODY_LINES = 3;

/**
 * @param {Object} screen
 * @param {number} screen.width
 * @param {number} screen.height The whole window, system bars included.
 * @param {number} screen.top Safe-area insets.
 * @param {number} screen.bottom
 * @param {number} screen.fontScale As far as the tour follows it (see StoryText).
 */
export const tourLayout = ({ width, height, top, bottom, fontScale }) => {
  const room = height - top - bottom;
  const isCompact = room < COMPACT_BELOW;
  const isTight = room < TIGHT_BELOW;
  const type = (isTight && TIGHT) || (isCompact && COMPACT) || ROOMY;
  const contentWidth = Math.min(width - 2 * GUTTER, MAX_CONTENT_WIDTH);
  const left = (width - contentWidth) / 2;

  const footer = { top: height - bottom - BUTTON_HEIGHT - LINK_HEIGHT - type.gap, height: BUTTON_HEIGHT + LINK_HEIGHT };
  const textTop = top + BAR_HEIGHT;
  const textHeight = Math.round(
    fontScale * (type.titleLines * type.titleLine + BODY_LINES * type.bodyLine),
  ) + SPACING.sm;
  const stageTop = textTop + textHeight + type.gap;

  return {
    width,
    height,
    screen: { width, height },
    isCompact,
    isTight,
    type,
    bar: { top, height: BAR_HEIGHT },
    text: { left, top: textTop, width: contentWidth, height: textHeight },
    // Nothing at all in half of a split screen, where the way on still works.
    stage: { left, top: stageTop, width: contentWidth, height: Math.max(0, footer.top - type.gap - stageTop) },
    footer: { left, width: contentWidth, ...footer },
  };
};

const ROOMY_KEYS = {
  padding: SPACING.lg, gap: SPACING.md, keyGap: SPACING.sm, chipHeight: 66, chipIcon: ICON_SIZE.md, amount: 44, amountHeight: 60,
};
const COMPACT_KEYS = {
  padding: 10, gap: SPACING.sm, keyGap: 6, chipHeight: 58, chipIcon: ICON_SIZE.md, amount: 32, amountHeight: 44,
};
const TIGHT_KEYS = {
  padding: SPACING.sm, gap: 6, keyGap: 5, chipHeight: 52, chipIcon: ICON_SIZE.sm, amount: 30, amountHeight: 40,
};

/** The rhythm inside a panel with the keypad in it. */
export const keypadPanel = ({ stage, isCompact, isTight }) => ({
  ...((isTight && TIGHT_KEYS) || (isCompact && COMPACT_KEYS) || ROOMY_KEYS),
  chipRows: stage.height < TWO_CHIP_ROWS_ABOVE ? 1 : 2,
});

/** What the user has, in two boxes over the keypad. */
export const setupPanel = (layout) => {
  const { padding, gap, keyGap } = keypadPanel(layout);
  const { stage, isCompact, isTight } = layout;
  const headerHeight = 40;
  const leastBox = (isTight && 56) || (isCompact && 62) || 88;
  const room = stage.height - 2 * padding - headerHeight - 2 * gap - 2;
  const keyHeight = keyHeightIn(room - leastBox, keyGap);
  // What the keys have no use for goes to the boxes.
  const boxHeight = Math.min(MAX_BOX, Math.max(leastBox, room - 4 * keyHeight - 3 * keyGap));
  return { padding, gap, keyGap, headerHeight, boxHeight, amount: isCompact ? 22 : 30, keyHeight };
};

/**
 * The bank page: a notification at the top and the day's records under it, with room for
 * Penny between the two. As many records as fit.
 */
export const bankLayout = ({ stage, isCompact }) => {
  const { left, top, width, height } = stage;
  const cardHeight = isCompact ? 72 : 84;
  const rowHeight = isCompact ? 50 : 62;
  const headerHeight = isCompact ? 38 : 52;
  const ledgerTop = top + cardHeight + PERCH_HEIGHT;
  const room = Math.max(0, top + height - ledgerTop);
  const rest = headerHeight + SPACING.sm;
  const rowCount = Math.max(0, Math.min(MAX_LEDGER_ROWS, Math.floor((room - rest) / rowHeight)));
  return {
    card: { left, top, width, height: cardHeight },
    ledger: { left, top: ledgerTop, width, height: Math.min(room, rest + rowCount * rowHeight) },
    headerHeight,
    rowHeight,
    rowCount,
  };
};

/** The figure over a page she is rolled on, by what the place she is at says. */
const rollHeader = (isCompact) => (isCompact ? { top: SPACING.md, height: 56 } : { top: SPACING.xl, height: 84 });

/**
 * The forecast page: a month of `days` as a line she rolls along. Everything in the panel
 * is counted from its corner, `spot` from the screen's.
 */
export const aheadLayout = ({ stage, isCompact }, days) => {
  const radius = coinRadius(SMALL_MARK);
  const header = rollHeader(isCompact);
  // At either end of the month she is still whole inside the panel.
  const inset = Math.ceil(radius) + SPACING.sm;
  const axisHeight = isCompact ? 28 : 38;
  const width = stage.width - 2 * inset;
  // Higher than that against its width, the month is a cliff and not a hill.
  const room = stage.height - header.top - header.height - PERCH_HEIGHT - axisHeight;
  const height = Math.max(0, Math.min(room, width * CHART_SHAPE));
  const top = stage.height - axisHeight - height;
  const heights = curveHeights(width, height);
  const track = coinTrack(heights, radius);
  const dayWidth = width / (days - 1);
  const todayX = (TODAY - 1) * dayWidth;
  return {
    header,
    chart: { left: inset, top, width, height },
    axis: { left: inset, top: top + height, width, height: axisHeight },
    heights,
    track,
    days,
    dayWidth,
    todayX,
    radius,
    spot: {
      x: stage.left + inset + todayX,
      y: stage.top + top + track[Math.round(todayX)],
      size: SMALL_MARK,
    },
  };
};

/** The plan page: the month's money as one bar, with her standing where it is divided. */
export const planLayout = ({ stage, isCompact }) => {
  const header = rollHeader(isCompact);
  const left = SPACING.xl;
  const width = stage.width - 2 * left;
  const barHeight = isCompact ? 24 : 34;
  const barTop = header.top + header.height + PERCH_HEIGHT;
  const legendTop = barTop + barHeight + (isCompact ? SPACING.sm : SPACING.xl);
  const rowHeight = Math.max(0, Math.min(MAX_LEGEND_ROW, Math.floor((stage.height - legendTop - SPACING.md) / PLAN_PARTS)));
  const stepWidth = width / PLAN_STEPS;
  const startX = (PLAN_FIXED_STEPS + PLAN_START) * stepWidth;
  return {
    header,
    bar: { left, top: barTop, width, height: barHeight },
    legend: { left, top: legendTop, width, rowHeight },
    stepWidth,
    radius: coinRadius(SMALL_MARK),
    spot: standingOn(stage.left + left + startX, stage.top + barTop),
  };
};

/** Keys as tall as what is left of a panel allows, and never taller than a finger needs. */
export const keyHeightIn = (room, keyGap) => (
  Math.min(MAX_KEY_HEIGHT, Math.max(MIN_KEY_HEIGHT, Math.floor((room - 3 * keyGap) / 4)))
);

/**
 * The first page is about her: she has all the room above the words, which stand on the
 * button instead of hanging from the bar.
 */
export const helloLayout = ({ width, bar, text, footer, type, isCompact }, fontScale) => {
  const words = {
    title: isCompact ? 32 : 40,
    body: isCompact ? 16 : 18,
    bodyLine: isCompact ? 22 : 26,
  };
  const height = Math.round(fontScale * (words.title * 1.2 + BODY_LINES * words.bodyLine + PROMISE_HEIGHT))
    + SPACING.sm + SPACING.lg;
  const wordsTop = footer.top - 2 * type.gap - height;
  const heroTop = bar.top + bar.height;
  const heroHeight = wordsTop - heroTop;
  return {
    ...words,
    words: { left: text.left, width: text.width, top: wordsTop, height },
    heroHeight,
    penny: {
      x: width / 2,
      y: heroTop + heroHeight / 2,
      size: Math.min(MARK_SIZE, Math.max(SMALL_MARK, Math.round(heroHeight * 0.68))),
    },
  };
};

/** A point for her to stand on, as the place of the coin's middle. */
export const standingOn = (x, y, size = SMALL_MARK) => ({ x, y: y - coinRadius(size), size });

/** Sitting on the top edge of a panel, at its right, looking over what the user does. */
export const perchedOn = ({ left, top, width }) => standingOn(left + width - SPACING.xl - coinRadius(SMALL_MARK), top);

/**
 * Where the native splash and the cold start draw her: the mark's middle is the screen's.
 * The tour starts from here and ends here, so neither hand-over can be seen.
 */
export const splashSpot = ({ width, height }) => {
  const [coinX, coinY] = toMarkDp(COIN_CENTER, MARK_SIZE);
  return {
    x: width / 2 + coinX - MARK_SIZE / 2,
    y: height / 2 + coinY - MARK_SIZE / 2,
    size: MARK_SIZE,
  };
};
