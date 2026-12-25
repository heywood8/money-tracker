import React, { memo, useMemo } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, { useAnimatedReaction, useAnimatedStyle, useSharedValue } from 'react-native-reanimated';
import Svg, { Circle, Defs, Line, LinearGradient, Path, Stop } from 'react-native-svg';
import * as Currency from '../../services/currency';
import { FONT_SIZE, FONT_WEIGHT } from '../../styles/designTokens';
import { exampleAmount } from '../../utils/tourFigures';
import { StoryText } from '../yearReview/StoryText';
import { GOLD, NAVY_FAINT, NAVY_LINE, NAVY_MUTED, NAVY_PANEL } from '../yearReview/palette';
import RollHeader from './RollHeader';
import RollPanel from './RollPanel';
import { DAYS, TODAY, balanceAt, curvePath } from './monthCurve';

const LINE = 4;
const FORECAST_DASH = '1 10';
// Days one swipe of a screen reader goes.
const STRIDE = 3;
const LABEL_WIDTH = 80;
const FIRST_DAY = '1';

/** What the example month has left on a day, as the app would print a forecast. */
export const aheadAmount = (day, currency, language) => Currency.formatMoney(
  exampleAmount(currency, balanceAt(day), 3), currency, { language, whole: true },
);

const FEBRUARY = 1;

const dayLabel = (day, t, language) => {
  if (day === TODAY) return t('today');
  const now = new Date();
  // This month, unless it is the one that is too short for the example.
  const month = now.getMonth() === FEBRUARY ? FEBRUARY + 1 : now.getMonth();
  return new Date(now.getFullYear(), month, day).toLocaleDateString(language, { month: 'short', day: 'numeric' });
};

/**
 * The balance of an example month, with Penny standing on today. The days behind her are
 * drawn; the ones ahead are only a trace until she is rolled over them, which draws the
 * forecast. The figure over the chart is the day under her.
 */
const AheadStage = ({ layout, ahead, roll, currency, language, t }) => {
  const { chart, axis, heights, todayX, dayWidth } = ahead;
  const { width, height } = chart;
  const [past, future, pastArea, futureArea] = useMemo(() => {
    const before = curvePath(heights, 0, todayX);
    const after = curvePath(heights, todayX, width);
    const close = (path, from, to) => `${path} L${Math.round(to)} ${height} L${Math.round(from)} ${height} Z`;
    return [before, after, close(before, 0, todayX), close(after, todayX, width)];
  }, [heights, todayX, width, height]);

  // The furthest she has been, in days, which is how much of the forecast has been drawn.
  const reach = useSharedValue(0);
  const { rolled } = roll;
  useAnimatedReaction(() => rolled.value, (now) => {
    if (now > reach.value) reach.value = now;
  });
  // The curtain leaves to the right and the trace on it stays where it is.
  const curtainStyle = useAnimatedStyle(() => ({ transform: [{ translateX: reach.value * dayWidth }] }));
  const traceStyle = useAnimatedStyle(() => ({ transform: [{ translateX: -reach.value * dayWidth }] }));

  // Room for the round ends of the line on every side of the drawing.
  const drawing = { left: chart.left - LINE, top: chart.top - LINE, width: width + 2 * LINE, height: height + LINE };
  const viewBox = `${-LINE} ${-LINE} ${drawing.width} ${drawing.height}`;
  // The steps of the way are counted from 0, the days of a month from 1.
  const amount = aheadAmount(roll.step + 1, currency, language);
  const day = dayLabel(roll.step + 1, t, language);
  const stage = layout.stage;

  return (
    <RollPanel
      box={stage}
      spot={ahead.spot}
      roll={roll}
      stride={STRIDE}
      label={t('balance')}
      value={`${day}, ${amount}`}
      testID="tour-ahead"
    >
      <RollHeader box={ahead.header} isCompact={layout.isCompact} title={day} amount={amount} t={t} testID="tour-ahead-amount" />
      <Svg style={[styles.drawing, drawing]} width={drawing.width} height={drawing.height} viewBox={viewBox}>
        <Defs>
          <LinearGradient id="tourArea" x1="0" y1="0" x2="0" y2={height} gradientUnits="userSpaceOnUse">
            <Stop offset="0" stopColor={GOLD} stopOpacity="0.34" />
            <Stop offset="1" stopColor={GOLD} stopOpacity="0.02" />
          </LinearGradient>
        </Defs>
        <Path d={pastArea} fill="url(#tourArea)" />
        <Path d={futureArea} fill="url(#tourArea)" opacity={0.45} />
        <Path d={future} stroke={GOLD} strokeWidth={LINE} strokeLinecap="round" strokeDasharray={FORECAST_DASH} fill="none" />
        <Path d={past} stroke={GOLD} strokeWidth={LINE} strokeLinecap="round" strokeLinejoin="round" fill="none" />
      </Svg>
      <Animated.View
        style={[
          styles.curtain,
          { left: chart.left + todayX, top: drawing.top, width: stage.width - chart.left - todayX, height: drawing.height },
          curtainStyle,
        ]}
      >
        <Animated.View style={[{ width: stage.width, height: drawing.height }, traceStyle]}>
          <Svg
            style={[styles.drawing, styles.trace, { left: -LINE - todayX }]}
            width={drawing.width}
            height={drawing.height}
            viewBox={viewBox}
          >
            <Path d={future} stroke={NAVY_LINE} strokeWidth={LINE} strokeLinecap="round" strokeDasharray={FORECAST_DASH} fill="none" />
          </Svg>
        </Animated.View>
      </Animated.View>
      <Svg style={[styles.drawing, drawing]} width={drawing.width} height={drawing.height} viewBox={viewBox}>
        <Line x1={0} y1={height} x2={width} y2={height} stroke={NAVY_LINE} strokeWidth={1.5} />
        <Line
          x1={todayX}
          y1={heights[Math.round(todayX)] + LINE + 4}
          x2={todayX}
          y2={height}
          stroke={NAVY_FAINT}
          strokeWidth={1.5}
          strokeDasharray="2 5"
          strokeLinecap="round"
        />
        <Circle cx={todayX} cy={heights[Math.round(todayX)]} r={LINE + 1.5} fill={NAVY_PANEL} stroke={GOLD} strokeWidth={2.5} />
      </Svg>
      <View style={[styles.axis, axis]}>
        <StoryText color={NAVY_MUTED} style={styles.axisText}>{FIRST_DAY}</StoryText>
        <StoryText
          color={NAVY_MUTED}
          style={[styles.axisText, styles.axisToday, { left: todayX - LABEL_WIDTH / 2 }]}
          numberOfLines={1}
        >
          {t('today')}
        </StoryText>
        <StoryText color={NAVY_MUTED} style={styles.axisText}>{DAYS}</StoryText>
      </View>
    </RollPanel>
  );
};

AheadStage.propTypes = {
  layout: PropTypes.object.isRequired,
  ahead: PropTypes.object.isRequired,
  roll: PropTypes.object.isRequired,
  currency: PropTypes.string.isRequired,
  language: PropTypes.string.isRequired,
  t: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  axis: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    position: 'absolute',
  },
  axisText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.medium,
  },
  axisToday: {
    position: 'absolute',
    textAlign: 'center',
    width: LABEL_WIDTH,
  },
  curtain: {
    backgroundColor: NAVY_PANEL,
    overflow: 'hidden',
    position: 'absolute',
  },
  drawing: {
    position: 'absolute',
  },
  trace: {
    top: 0,
  },
});

export default memo(AheadStage);
