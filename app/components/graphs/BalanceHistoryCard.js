import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { View, Text, StyleSheet, ActivityIndicator, Dimensions } from 'react-native';
import PropTypes from 'prop-types';
import {
  CartesianChart,
  Line,
  Area,
  AreaRange,
  useChartPressState,
  useChartTransformState,
} from 'victory-native';
import {
  matchFont,
  DashPathEffect,
  LinearGradient,
  Circle,
  Group,
  Line as SkiaLine,
  rect,
  vec,
} from '@shopify/react-native-skia';
import { runOnJS, useAnimatedReaction, useDerivedValue } from 'react-native-reanimated';
import IconButton from '../IconButton';
import SimplePicker from '../SimplePicker';
import Tappable from '../Tappable';
import * as Currency from '../../services/currency';
import { useDisplaySettings } from '../../contexts/DisplaySettingsContext';
import { getJsonPreference, setJsonPreference, PREF_KEYS } from '../../services/PreferencesDB';
import { isNetWorthSelection } from '../../services/BalanceHistorySource';
import { balanceLineColors, primarySeriesColor } from '../../styles/chartPalette';
import { forecastMonthEndBalance, spendingAheadWithDaysLeft } from '../../utils/spendingPrediction';
import { balanceChange } from '../../utils/balanceChange';
import BalanceChangeLine from './BalanceChangeLine';
import BalanceHistoryCalendarView from './BalanceHistoryCalendarView';
import ForecastLabel from './ForecastLabel';
import {
  getMonthAbbreviations,
  measureWidestLabel,
  resolveLabelStride,
} from './monthLabels';
import { AMOUNT_TEXT, BUTTON_COMPACT, BUTTON_TEXT, CARD_SURFACE } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, SPACING } from '../../styles/designTokens';

// Size the axis labels are drawn at, and the size their widths are estimated
// against when the font cannot measure itself.
const AXIS_FONT_SIZE = 11;
// The account picker sits on the header's title line, so the chip itself is
// only as tall as a 12px label. The slop grows the target back to ~44px without
// the chip pushing the amount down — downward and to the right only, because
// the chip is pinned to the top-right corner of balanceHistoryTitleContainer
// and Android drops a touch that lands outside the parent's bounds. Downward it
// reaches over the amount, which is not itself tappable, so the whole title
// block selects the account.
const ACCOUNT_PICKER_HIT_SLOP = { bottom: 22, left: 8 };
// The header's square buttons. 48dp to the finger vertically; sideways each one
// takes half the gap to its neighbour, so no tap lands on the wrong button.
const HEADER_BUTTON = {
  size: 18,
  box: 32,
  hitSlop: { top: 8, bottom: 8, left: SPACING.sm / 2, right: SPACING.sm / 2 },
};

// What the y-axis labels and their gutter take out of the card before the plot
// itself starts. The month pitch is derived from what is left, so the year
// view's labels are thinned against the width they actually have.
const Y_AXIS_ALLOWANCE = 44;
// Keeps the axis labels and the line off the card's edges, which the plot runs to.
const CHART_SIDE_PADDING = { left: SPACING.sm, right: SPACING.sm };

// Compact, no symbol: these sit in a table whose column header already names
// the currency. The '-' for a missing figure is this card's own, formatMoney
// has no opinion on absent data.
const formatCompact = (value, currency, language) => (
  value === null || value === undefined
    ? '-'
    : Currency.formatMoney(value, currency, { language, compact: true, symbol: false })
);

// Step sizes the y-axis is allowed to use, as multiples of the order of
// magnitude. The half-steps matter: without them the ladder jumps straight from
// 1 to 2, which doubles the axis height for a peak barely over the round number
// and leaves the series drawn across the bottom half of the chart.
const NICE_STEPS = [1, 1.5, 2, 2.5, 3, 4, 5, 7.5, 10];

// Helper function to calculate nice Y-axis scale
// Returns max value and interval for 4 evenly spaced segments.
//
// The step is rounded **up**. Rounding to the nearest nice number instead used
// to hand back a max below the data it was scaling: a peak of 522.8K produced a
// 100K step and a 400K ceiling, so the top fifth of the balance line was drawn
// outside the [0, max] domain and clipped away entirely.
const calculateNiceScale = (maxValue) => {
  if (!Number.isFinite(maxValue) || maxValue <= 0) return { max: 0, interval: 0 };

  // Calculate rough interval for 4 segments
  const roughInterval = maxValue / 4;

  // Get the order of magnitude
  const magnitude = Math.pow(10, Math.floor(Math.log10(roughInterval)));

  // Normalize to range [1, 10)
  const normalized = roughInterval / magnitude;

  // Smallest allowed step that is still >= the rough interval, so 4 of them
  // always reach the data. The epsilon absorbs the division's rounding error,
  // which would otherwise push an exact 1 or 2 up a whole rung.
  const niceNormalized = NICE_STEPS.find(step => normalized <= step + 1e-9) ?? 10;

  const niceInterval = niceNormalized * magnitude;
  const niceMax = niceInterval * 4;

  return { max: niceMax, interval: niceInterval };
};

// Card header: symbol-prefixed and compact (e.g. ֏322.6K, $11.5M).
const formatBalanceCompact = (amount, currency, language) => (
  Currency.formatMoney(amount, currency, { language, compact: true })
);

// One decimal on an axis tick, kept only when it says something: a 1.5M step
// rounded to "2M" and printed the same label on two adjacent gridlines.
const tickUnit = (scaled, suffix) => `${Number(scaled.toFixed(1))}${suffix}`;

// Compact Y-axis tick formatter. Exported so it can be unit-tested directly
// (Victory Native XL consumes it via axisOptions.formatYLabel, whose output is
// rendered on the Skia canvas and therefore not inspectable from the test tree).
export const formatYAxisLabel = (value, hideBalances, language) => {
  if (hideBalances) return '';
  const numValue = parseFloat(value);
  if (!Number.isFinite(numValue) || numValue === 0) return '';
  const absValue = Math.abs(numValue);
  const isNegative = numValue < 0;

  let result;
  if (absValue >= 1000000) {
    result = tickUnit(absValue / 1000000, 'M');
  } else if (absValue >= 1000) {
    result = tickUnit(absValue / 1000, 'K');
  } else {
    result = tickUnit(absValue, '');
  }
  result = Currency.localizeDecimalPoint(result, language);
  return isNegative ? `-${result}` : result;
};

// X-axis tick formatter: only label the milestone days (1/5/10/15/20/25 + last).
const formatXAxisLabel = (value, lastDay) => {
  const day = parseInt(value, 10);
  if (day === 1 || day === 5 || day === 10 || day === 15 ||
    day === 20 || day === 25 || day === lastDay) {
    return String(day);
  }
  return '';
};

// First day-of-year of each month, i.e. where the year view's month ticks go.
// Exported for unit testing.
export const monthStartDaysOfYear = (year) => {
  const days = [];
  let day = 1;
  for (let month = 0; month < 12; month++) {
    days.push(day);
    day += new Date(year, month + 1, 0).getDate();
  }
  return days;
};

// Comparison line the user cycles through with the header toggle. 'none' drops
// the third line and its legend row entirely.
export const THIRD_LINE_MODES = ['prevMonth', 'yearAvg', 'none'];

// The year view compares against one thing only — the same year before it. The
// 12-month median *is* a year, so offering it here would plot a year against
// itself, and "prev month" has no meaning on a year-long axis.
export const YEAR_THIRD_LINE_MODES = ['prevYear', 'none'];

export const thirdLineModesFor = (granularity) =>
  (granularity === 'year' ? YEAR_THIRD_LINE_MODES : THIRD_LINE_MODES);

// The mode each view opens in when nothing has been remembered for it yet.
export const defaultThirdLineMode = (granularity) => thirdLineModesFor(granularity)[0];

// The two views remember their comparison lines separately: they do not offer
// the same modes, and the one mode they share ('none') would otherwise let a
// single tap in the year view permanently blank the month view's line.
export const THIRD_LINE_GRANULARITIES = ['month', 'year'];

// A stored mode is only honoured if the view it was stored for still offers it —
// a value left behind by an older release must not blank the comparison line.
export const parseStoredThirdLines = (stored) => {
  const parsed = {};
  if (!stored || typeof stored !== 'object') return parsed;
  THIRD_LINE_GRANULARITIES.forEach((granularity) => {
    const mode = stored[granularity];
    if (thirdLineModesFor(granularity).includes(mode)) parsed[granularity] = mode;
  });
  return parsed;
};

export const nextThirdLineMode = (mode, granularity = 'month') => {
  const modes = thirdLineModesFor(granularity);
  const index = modes.indexOf(mode);
  // An unknown mode (e.g. a monthly one left over from before a period switch)
  // steps to the first valid one rather than wrapping off the end of the list.
  if (index === -1) return modes[0];
  return modes[(index + 1) % modes.length];
};

// Line colours come from the chart palette, which steps them per mode: the old
// half-transparent hexes composited to near-identical greys against both
// surfaces (plain-avg vs the zero baseline measured ΔE 4 — indistinguishable).
// The default here is the light set, for the pure-builder unit tests.
const DEFAULT_LINE_COLORS = balanceLineColors({ surface: '#ffffff' });
// The zero rule is chrome, not a series: it takes the grid's colour so it never
// competes with a real line for the reader's attention.
const DEFAULT_BASELINE_COLOR = '#e6e6e6';

const THIRD_LINE_ICONS = {
  prevMonth: 'calendar-arrow-left',
  prevYear: 'calendar-arrow-left',
  yearAvg: 'chart-bell-curve',
  none: 'eye-off-outline',
};

// Pure builder for the balance-history chart. Returns the derived legend data
// (`computed`), the Victory Native XL record array (`data`, xKey = day, one
// numeric field per series) and the per-series descriptors (`series`). Kept as a
// standalone export so the date-sensitive actual/forecast split and series
// composition can be unit-tested without rendering the Skia canvas.
export const computeBalanceChart = ({
  balanceHistoryData,
  spendingPrediction,
  isCurrentMonth,
  selectedYear,
  selectedMonth,
  primaryColor,
  lineColors = DEFAULT_LINE_COLORS,
  baselineColor = DEFAULT_BASELINE_COLOR,
  thirdLine = 'prevMonth',
  showPlainAvg = true,
}) => {
  if (!balanceHistoryData.actual || balanceHistoryData.actual.length === 0) {
    return { computed: null, data: [], series: [] };
  }

  const currentDay = new Date().getDate();

  // Counted from today, not from the day the prediction was made on.
  const spendingAhead = spendingPrediction && isCurrentMonth
    ? spendingAheadWithDaysLeft(spendingPrediction.spendingAhead, spendingPrediction.daysInMonth - currentDay + 1)
    : [];

  const calculateForecastData = () => {
    if (!spendingPrediction || !isCurrentMonth) return [];
    const actualPoints = (balanceHistoryData.actual || []).filter(p => p.x <= currentDay);
    if (actualPoints.length === 0) return [];
    const lastActualPoint = actualPoints[actualPoints.length - 1];
    const predictions = [];
    // One day past the month's last: the 1st of next month, where the forecast
    // lands (forecastMonthEndBalance), so the line's end is the legend's End.
    predictions.push({ x: currentDay, y: lastActualPoint.y });
    spendingAhead.forEach((spent, i) => {
      predictions.push({ x: currentDay + i + 1, y: lastActualPoint.y - spent });
    });
    return predictions;
  };

  const forecastData = calculateForecastData();
  const hasForecast = forecastData.length > 0;

  const combinedActualForecast = balanceHistoryData.labels.map((day, index) => {
    if (!isCurrentMonth || day <= currentDay) {
      return balanceHistoryData.actualForChart[index];
    } else if (hasForecast) {
      const point = forecastData.find(p => p.x === day);
      return point ? point.y : undefined;
    }
    return undefined;
  });

  // Day-zero anchor: the highest balance held during day 1 (computed in the hook),
  // drawn as an extra point at x = 0. Snapshots are end-of-day figures, so without
  // it a month that opened on 100k and spent 20k on the 1st starts its line at 80k
  // and that first day's spending is nowhere on the chart. Added only when the peak
  // is strictly above the day-1 close — a day whose peak *is* its close has nothing
  // extra to show, and a flat 0→1 segment would only widen the axis for nothing.
  const dayOneClose = balanceHistoryData.actualForChart[0];
  const rawFirstDayPeak = balanceHistoryData.firstDayPeak;
  const dayZeroValue = (
    rawFirstDayPeak != null
    && Number.isFinite(rawFirstDayPeak)
    && dayOneClose !== undefined
    && rawFirstDayPeak > dayOneClose
  ) ? rawFirstDayPeak : null;

  const actualValues = [
    ...(dayZeroValue !== null ? [dayZeroValue] : []),
    ...balanceHistoryData.actualForChart.filter(v => v !== undefined),
  ];
  const maxBalance = actualValues.length > 0 ? Math.max(...actualValues) : 0;
  const daysInMonth = balanceHistoryData.labels[balanceHistoryData.labels.length - 1];

  // Burndown ("plain avg") line starts from the month's spendable ceiling
  // (day-1 balance + post-day-1 inflows − outgoing transfers), computed in the
  // hook. Fall back to the peak-actual max when it's unavailable so older data /
  // accounts younger than the month keep the previous behaviour.
  const rawPlainAvgMax = balanceHistoryData.plainAvgMax;
  const plainAvgMax = (rawPlainAvgMax != null && Number.isFinite(rawPlainAvgMax))
    ? rawPlainAvgMax
    : maxBalance;

  const plainAvgData = balanceHistoryData.labels.map(day =>
    plainAvgMax * (1 - (day - 1) / (daysInMonth - 1)),
  );

  // The forecast's own points as well: its last, the 1st of next month, is past
  // the labels, and a bill on the month's last day can put it far below the rest.
  const forecastValues = [
    ...combinedActualForecast.filter(v => v !== undefined),
    ...forecastData.map(p => p.y),
  ];
  // Only the comparison line actually on screen may stretch the y-axis — a
  // hidden series must not leave the chart zoomed out around it.
  const comparisonSource = thirdLine === 'yearAvg'
    ? balanceHistoryData.yearAvg
    : (thirdLine === 'prevMonth' ? balanceHistoryData.prevMonth : []);
  const comparisonValues = (comparisonSource || []).filter(v => v !== undefined && v !== null);
  // Same rule for the burndown norm: when it is switched off it must not keep the
  // y-axis stretched up to the month's spendable ceiling.
  const allValues = [
    ...actualValues,
    ...forecastValues,
    ...comparisonValues,
    ...(showPlainAvg ? plainAvgData : []),
  ];
  const maxValue = allValues.length > 0 ? Math.max(...allValues) : 0;
  const minValue = allValues.length > 0 ? Math.min(...allValues) : 0;
  const hasNegativeValues = minValue < 0;

  const { max: niceMax, interval: niceInterval } = calculateNiceScale(maxValue);
  const lastDay = balanceHistoryData.labels[balanceHistoryData.labels.length - 1];

  // Legend table values
  const now = new Date();
  const isCurrentMonthLocal = selectedYear === now.getFullYear() && selectedMonth === now.getMonth();
  const displayDay = isCurrentMonthLocal
    ? now.getDate()
    : (balanceHistoryData.labels && balanceHistoryData.labels.length > 0
      ? balanceHistoryData.labels[balanceHistoryData.labels.length - 1]
      : null);

  const findActualAtDay = (day) => {
    if (!day) return undefined;
    const point = (balanceHistoryData.actual || []).find(p => p.x === day);
    if (point) return point.y;
    const prior = (balanceHistoryData.actual || []).filter(p => p.x <= day);
    if (prior.length > 0) return prior[prior.length - 1].y;
    return undefined;
  };

  const actualCurrent = findActualAtDay(displayDay);
  const actualEnd = findActualAtDay(daysInMonth);

  let actualDailyAvg = null;
  if (spendingPrediction && isCurrentMonth) {
    // The trailing 30-day average. The forecast's days are not this flat (they
    // follow the past months', see utils/spendingPrediction), so End is not
    // this figure times the days left.
    actualDailyAvg = -spendingPrediction.dailyAverage;
  } else if (actualValues.length >= 1) {
    const actualDataPoints = balanceHistoryData.actual || [];
    if (actualDataPoints.length >= 2) {
      const firstPoint = actualDataPoints[0];
      const lastPoint = actualDataPoints[actualDataPoints.length - 1];
      const daySpan = lastPoint.x - firstPoint.x;
      actualDailyAvg = daySpan > 0 ? (lastPoint.y - firstPoint.y) / daySpan : 0;
    } else {
      actualDailyAvg = 0;
    }
  }

  const plainAvgDaily = daysInMonth > 1 ? -plainAvgMax / (daysInMonth - 1) : 0;
  const plainAvgCurrent = displayDay ? plainAvgMax * (1 - (displayDay - 1) / (daysInMonth - 1)) : null;

  let forecastEnd = null;
  let forecastDailyAvg = null;
  const hasForecastData = spendingPrediction && isCurrentMonth;
  if (hasForecastData && actualCurrent !== undefined) {
    // The same end point the home-screen forecast widget prints.
    forecastEnd = forecastMonthEndBalance({
      balance: actualCurrent, spendingAhead,
    });
    forecastDailyAvg = -spendingPrediction.dailyAverage;
  }

  const hasPrevMonthData = thirdLine === 'prevMonth'
    && !!balanceHistoryData.prevMonth
    && balanceHistoryData.prevMonth.some(v => v !== undefined);
  let prevMonthMax = null;
  let prevMonthCurrent = null;
  let prevMonthEnd = null;
  let prevMonthDailyAvg = null;
  if (hasPrevMonthData) {
    const prevMonthAllValues = balanceHistoryData.prevMonth || [];
    const prevMonthActualValues = prevMonthAllValues.filter(v => v !== undefined);
    prevMonthMax = prevMonthActualValues.length > 0 ? Math.max(...prevMonthActualValues) : null;

    const prevMonthAtDay = (day) => {
      if (!day) return null;
      const idx = Math.min(day - 1, prevMonthAllValues.length - 1);
      for (let i = idx; i >= 0; i--) {
        if (prevMonthAllValues[i] !== undefined) return prevMonthAllValues[i];
      }
      return null;
    };

    const prevMonthDaysCount = balanceHistoryData.prevMonthDaysCount || new Date(selectedYear, selectedMonth, 0).getDate();
    prevMonthCurrent = prevMonthAtDay(displayDay);
    prevMonthEnd = prevMonthAtDay(prevMonthDaysCount);

    const prevTotalExpenses = balanceHistoryData.prevMonthTotalExpenses;
    if (prevTotalExpenses != null && prevMonthDaysCount > 0) {
      prevMonthDailyAvg = -parseFloat(prevTotalExpenses) / prevMonthDaysCount;
    }
  }

  // Year-average row: the median-of-12-months line built in useBalanceHistory.
  // Values mirror the prev-month row so the legend columns stay comparable.
  const yearAvgSeries = balanceHistoryData.yearAvg || [];
  const hasYearAvgData = thirdLine === 'yearAvg'
    && yearAvgSeries.some(v => v !== undefined && v !== null);
  let yearAvgMax = null;
  let yearAvgCurrent = null;
  let yearAvgEnd = null;
  let yearAvgDailyAvg = null;
  if (hasYearAvgData) {
    const definedValues = yearAvgSeries.filter(v => v !== undefined && v !== null);
    yearAvgMax = definedValues.length > 0 ? Math.max(...definedValues) : null;

    const yearAvgAtDay = (day) => {
      if (!day) return null;
      const idx = Math.min(day - 1, yearAvgSeries.length - 1);
      for (let i = idx; i >= 0; i--) {
        const value = yearAvgSeries[i];
        if (value !== undefined && value !== null) return value;
      }
      return null;
    };

    yearAvgCurrent = yearAvgAtDay(displayDay);
    yearAvgEnd = yearAvgAtDay(daysInMonth);
    const rawYearDailyAvg = balanceHistoryData.yearAvgDailyAvg;
    yearAvgDailyAvg = (rawYearDailyAvg != null && Number.isFinite(rawYearDailyAvg))
      ? rawYearDailyAvg
      : null;
  }

  const computed = {
    thirdLine,
    showPlainAvg,
    hasYearAvgData,
    yearAvgMax,
    yearAvgCurrent,
    yearAvgEnd,
    yearAvgDailyAvg,
    currentDay,
    hasForecast,
    forecastData,
    combinedActualForecast,
    actualValues,
    maxBalance,
    dayZeroValue,
    plainAvgMax,
    daysInMonth,
    plainAvgData,
    hasNegativeValues,
    niceMax,
    niceInterval,
    lastDay,
    displayDay,
    actualCurrent,
    actualEnd,
    actualDailyAvg,
    plainAvgDaily,
    plainAvgCurrent,
    hasForecastData,
    forecastEnd,
    forecastDailyAvg,
    hasPrevMonthData,
    prevMonthMax,
    prevMonthCurrent,
    prevMonthEnd,
    prevMonthDailyAvg,
  };

  // Victory Native XL consumes an array of records (xKey = day + one numeric
  // field per series) instead of the legacy parallel { labels, datasets } shape.
  // The actual line is split into a solid "actual" series (up to today) and a
  // dashed "forecast" series (today onward), which makes the "today" boundary
  // self-evident — replacing the old hand-drawn vertical decorator line.
  const prevMonth = balanceHistoryData.prevMonth || [];
  const showForecast = isCurrentMonth && hasForecast;
  const data = balanceHistoryData.labels.map((day, i) => {
    const raw = combinedActualForecast[i];
    const value = raw === undefined ? null : raw;
    const isForecastDay = showForecast && day > currentDay;
    const isBoundaryDay = showForecast && day === currentDay;
    return {
      day,
      actual: isForecastDay ? null : value,
      // include the boundary day in the forecast series too so the segments touch
      forecast: (isForecastDay || isBoundaryDay) ? value : null,
      plainAvg: showPlainAvg ? (plainAvgData[i] ?? null) : null,
      prevMonth: prevMonth[i] ?? null,
      yearAvg: yearAvgSeries[i] ?? null,
      zero: 0,
    };
  });

  // The forecast's last point, the 1st of next month, sits one step past the
  // month's last label. It carries the forecast only.
  const nextMonthPoint = showForecast ? forecastData.find(p => p.x === daysInMonth + 1) : null;
  if (nextMonthPoint) {
    data.push({
      day: daysInMonth + 1,
      actual: null,
      forecast: nextMonthPoint.y,
      plainAvg: null,
      prevMonth: null,
      yearAvg: null,
      zero: 0,
    });
  }

  if (dayZeroValue !== null) {
    data.unshift({
      day: 0,
      actual: dayZeroValue,
      forecast: null,
      // The burndown ceiling is a day-1 quantity, so it is held flat back to x = 0
      // rather than extrapolated up past its own maximum.
      plainAvg: showPlainAvg ? plainAvgMax : null,
      // The comparison lines have no day-zero reading of their own; a leading gap
      // lets each start at day 1, where its data actually begins.
      prevMonth: null,
      yearAvg: null,
      zero: 0,
    });
  }

  const series = [
    { yKey: 'actual', color: primaryColor, strokeWidth: 3, curveType: 'monotoneX', dashed: false },
  ];
  if (showForecast) {
    series.push({ yKey: 'forecast', color: primaryColor, strokeWidth: 2, curveType: 'monotoneX', dashed: true });
  }
  if (showPlainAvg) {
    series.push({ yKey: 'plainAvg', color: lineColors.norm, strokeWidth: 2, curveType: 'linear', dashed: false });
  }
  if (hasPrevMonthData) {
    series.push({ yKey: 'prevMonth', color: lineColors.prevMonth, strokeWidth: 2, curveType: 'monotoneX', dashed: false });
  }
  if (hasYearAvgData) {
    series.push({ yKey: 'yearAvg', color: lineColors.yearAvg, strokeWidth: 2, curveType: 'monotoneX', dashed: false });
  }
  series.push({ yKey: 'zero', color: baselineColor, strokeWidth: 1, curveType: 'linear', dashed: false });

  return { computed, data, series };
};

/**
 * Pure builder for the whole-year variant of the chart. Same return shape as
 * computeBalanceChart, but a deliberately thinner chart:
 *
 * - **no burndown ("plain avg") line and no deviation band.** That line is the
 *   month's spendable ceiling drawn down to zero; stretched across a year it
 *   would claim you plan to end December at nothing, which nobody does.
 * - **no forecast.** The month's prediction has no year-scale counterpart.
 * - x is day-of-year, sampled weekly by the hook, so the axis stays linear in
 *   time and the month ticks land on the actual 1sts.
 *
 * Exported for unit testing.
 */
export const computeYearBalanceChart = ({
  balanceHistoryData,
  selectedYear,
  primaryColor,
  lineColors = DEFAULT_LINE_COLORS,
  baselineColor = DEFAULT_BASELINE_COLOR,
  thirdLine = 'prevYear',
}) => {
  if (!balanceHistoryData.actual || balanceHistoryData.actual.length === 0) {
    return { computed: null, data: [], series: [] };
  }

  const labels = balanceHistoryData.labels || [];
  const actualForChart = balanceHistoryData.actualForChart || [];
  const actualPoints = balanceHistoryData.actual || [];
  const prevYearSeries = balanceHistoryData.prevYear || [];

  const actualValues = actualForChart.filter(v => v !== undefined && v !== null);
  const maxBalance = actualValues.length > 0 ? Math.max(...actualValues) : 0;

  const hasPrevYearData = thirdLine === 'prevYear'
    && prevYearSeries.some(v => v !== undefined && v !== null);
  // Only the line actually on screen may stretch the y-axis.
  const comparisonValues = hasPrevYearData
    ? prevYearSeries.filter(v => v !== undefined && v !== null)
    : [];

  const allValues = [...actualValues, ...comparisonValues];
  const maxValue = allValues.length > 0 ? Math.max(...allValues) : 0;
  const minValue = allValues.length > 0 ? Math.min(...allValues) : 0;
  const hasNegativeValues = minValue < 0;
  const { max: niceMax, interval: niceInterval } = calculateNiceScale(maxValue);

  const lastDay = labels.length > 0 ? labels[labels.length - 1] : null;
  const firstPoint = actualPoints[0];
  const lastPoint = actualPoints[actualPoints.length - 1];
  // "Current" is the last sample that has data (today, in the running year);
  // "End" is the final sample of the year, which for the running year has not
  // happened yet and correctly reads as "—" rather than repeating Current.
  const displayDay = lastPoint ? lastPoint.x : null;
  const actualCurrent = lastPoint ? lastPoint.y : undefined;
  const lastIndex = labels.length - 1;
  const actualEnd = actualForChart[lastIndex] === undefined ? null : actualForChart[lastIndex];

  let actualDailyAvg = null;
  if (actualPoints.length >= 2) {
    const daySpan = lastPoint.x - firstPoint.x;
    actualDailyAvg = daySpan > 0 ? (lastPoint.y - firstPoint.y) / daySpan : 0;
  } else if (actualPoints.length === 1) {
    actualDailyAvg = 0;
  }

  let prevYearMax = null;
  let prevYearCurrent = null;
  let prevYearEnd = null;
  let prevYearDailyAvg = null;
  if (hasPrevYearData) {
    prevYearMax = Math.max(...comparisonValues);

    // Read the comparison at the same day-of-year the actual line stops at, so
    // the Current column compares like with like.
    const currentIndex = labels.indexOf(displayDay);
    for (let i = currentIndex >= 0 ? currentIndex : labels.length - 1; i >= 0; i--) {
      const value = prevYearSeries[i];
      if (value !== undefined && value !== null) { prevYearCurrent = value; break; }
    }
    for (let i = prevYearSeries.length - 1; i >= 0; i--) {
      const value = prevYearSeries[i];
      if (value !== undefined && value !== null) { prevYearEnd = value; break; }
    }

    // Mirrors the prev-month row: spending per day, not the balance delta, so the
    // comparison column answers "what did a day cost me last year".
    const prevTotalExpenses = balanceHistoryData.prevYearTotalExpenses;
    const prevDaysCount = balanceHistoryData.prevYearDaysCount;
    if (prevTotalExpenses != null && prevDaysCount > 0) {
      const parsed = parseFloat(prevTotalExpenses);
      if (Number.isFinite(parsed)) prevYearDailyAvg = -parsed / prevDaysCount;
    }
  }

  // Month ticks: 12 values, one per 1st of the month. Passed to the axis as
  // explicit tickValues so the labels sit on the real month boundaries instead of
  // on whatever evenly-spaced positions a tickCount would produce.
  const monthTicks = monthStartDaysOfYear(selectedYear);
  const monthByDay = {};
  monthTicks.forEach((day, month) => { monthByDay[day] = month; });

  const computed = {
    granularity: 'year',
    thirdLine,
    labels,
    maxBalance,
    actualCurrent,
    actualEnd,
    actualDailyAvg,
    displayDay,
    hasNegativeValues,
    niceMax,
    niceInterval,
    lastDay,
    hasPrevYearData,
    prevYearMax,
    prevYearCurrent,
    prevYearEnd,
    prevYearDailyAvg,
    monthTicks,
    monthByDay,
  };

  const data = labels.map((day, i) => ({
    day,
    actual: actualForChart[i] === undefined ? null : actualForChart[i],
    prevYear: prevYearSeries[i] === undefined ? null : prevYearSeries[i],
    zero: 0,
  }));

  const series = [
    { yKey: 'actual', color: primaryColor, strokeWidth: 3, curveType: 'monotoneX', dashed: false },
  ];
  if (hasPrevYearData) {
    // Same slot the prev-month line uses: it is the same idea (the period before
    // this one), and the two never appear together.
    series.push({ yKey: 'prevYear', color: lineColors.prevMonth, strokeWidth: 2, curveType: 'monotoneX', dashed: false });
  }
  series.push({ yKey: 'zero', color: baselineColor, strokeWidth: 1, curveType: 'linear', dashed: false });

  return { computed, data, series };
};

// Skia needs concrete colour strings for gradient stops, and theme colours may be
// hex or rgb(a). Normalising here keeps the gradient from throwing on an unexpected
// format. Exported for unit testing.
export const toRgba = (color, alpha) => {
  if (typeof color !== 'string') return `rgba(0, 0, 0, ${alpha})`;
  const value = color.trim();
  const hex = /^#([0-9a-f]{6})$/i.exec(value);
  if (hex) {
    const int = parseInt(hex[1], 16);
    return `rgba(${(int >> 16) & 255}, ${(int >> 8) & 255}, ${int & 255}, ${alpha})`;
  }
  const rgb = /^rgba?\(([^)]+)\)$/i.exec(value);
  if (rgb) {
    const [r, g, b] = rgb[1].split(',').map((part) => parseFloat(part));
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }
  return value;
};

const CHART_ANIMATION = { type: 'timing', duration: 300 };
// A plain drag scrubs values, so panning/zooming only starts after a long press —
// otherwise the chart would fight the vertical ScrollView it lives in.
const TRANSFORM_CONFIG = {
  pan: { dimensions: 'x', activateAfterLongPress: 200 },
  pinch: { dimensions: 'x' },
};

// Skia cursor drawn at the pressed x position: a dashed vertical rule plus a dot
// on the actual-balance line. Both take Reanimated shared values, so tracking the
// finger never crosses back into JS.
const ChartCursor = ({ x, y, color, top, bottom }) => {
  const start = useDerivedValue(() => vec(x.value, top), [x, top]);
  const end = useDerivedValue(() => vec(x.value, bottom), [x, bottom]);
  return (
    <>
      <SkiaLine p1={start} p2={end} color={color} strokeWidth={1} opacity={0.6}>
        <DashPathEffect intervals={[4, 4]} />
      </SkiaLine>
      <Circle cx={x} cy={y} r={5} color={color} />
    </>
  );
};

ChartCursor.propTypes = {
  bottom: PropTypes.number.isRequired,
  color: PropTypes.string.isRequired,
  top: PropTypes.number.isRequired,
  x: PropTypes.object.isRequired,
  y: PropTypes.object.isRequired,
};

// How much of the balance line is left past the finger.
const AHEAD_OPACITY = 0.22;
// Strokes reach a little past the plot; the clip must not trim them.
const CLIP_MARGIN = 24;

// Draws its children in full up to the finger and pale past it, so the line reads
// as "so far" while it is being scrubbed. Both halves are always mounted and take
// the finger from shared values: a half that came and went with a render would be
// missing for a frame when the finger lifts.
const ScrubSplit = ({ isActive, x, bounds, children }) => {
  const { left, right, top, bottom } = bounds;
  const start = left - CLIP_MARGIN;
  const end = right + CLIP_MARGIN;
  const clipTop = top - CLIP_MARGIN;
  const height = bottom - top + CLIP_MARGIN * 2;
  const behind = useDerivedValue(() => {
    const split = isActive.value ? x.value : end;
    return rect(start, clipTop, Math.max(split - start, 0), height);
  }, [isActive, x, start, end, clipTop, height]);
  const ahead = useDerivedValue(() => {
    const split = isActive.value ? x.value : end;
    return rect(split, clipTop, Math.max(end - split, 0), height);
  }, [isActive, x, end, clipTop, height]);
  return (
    <>
      <Group clip={ahead} opacity={AHEAD_OPACITY}>{children}</Group>
      <Group clip={behind}>{children}</Group>
    </>
  );
};

ScrubSplit.propTypes = {
  bounds: PropTypes.object.isRequired,
  children: PropTypes.node,
  isActive: PropTypes.object.isRequired,
  x: PropTypes.object.isRequired,
};

// Shaded band between the actual balance and the burndown norm: it reads as
// "how far ahead of / behind plan you are" without a second axis. Points are
// paired by index and gaps (forecast days) dropped so the band never collapses.
const DeviationBand = ({ actualPoints, normPoints, color }) => {
  const { upper, lower } = useMemo(() => {
    const up = [];
    const low = [];
    (actualPoints || []).forEach((point, index) => {
      const norm = normPoints?.[index];
      if (!point || !norm) return;
      if (point.yValue == null || norm.yValue == null) return;
      up.push(point);
      low.push(norm);
    });
    return { upper: up, lower: low };
  }, [actualPoints, normPoints]);

  if (upper.length < 2) return null;

  return (
    <AreaRange
      upperPoints={upper}
      lowerPoints={lower}
      color={color}
      opacity={0.1}
      animate={CHART_ANIMATION}
    />
  );
};

DeviationBand.propTypes = {
  actualPoints: PropTypes.array,
  color: PropTypes.string.isRequired,
  normPoints: PropTypes.array,
};

/**
 * The Skia canvas itself. Split out from the card so it can be remounted (via a
 * `key` on the series signature) whenever the set of yKeys changes — the press
 * state is allocated per series key and cannot change shape in place.
 */
const BalanceChart = ({
  language,
  forecastLabel,
  chartData,
  chartYKeys,
  chartSeries,
  yDomain,
  colors,
  axisFont,
  hideBalances,
  lastDay,
  onScrub,
  xTickValues,
  monthByDay,
  monthAbbreviations,
  chartWidth,
  showDeviationBand = true,
}) => {
  const pressInit = useRef({
    x: 0,
    y: Object.fromEntries(chartYKeys.map((key) => [key, 0])),
  }).current;
  const { state: pressState, isActive } = useChartPressState(pressInit);
  const { state: transformState } = useChartTransformState();
  // The balance line's own colour, not the accent: see primarySeriesColor.
  const seriesColor = primarySeriesColor(colors);

  // Read the press flag inside the reaction rather than the x value alone. The
  // press state starts at x = 0 and the reaction fires once on mount, so an
  // ungated reaction reported "day 0" before the chart had ever been touched —
  // and the reset below could not undo it, because that runOnJS lands after the
  // mount effect has already run. Gating on the shared `isActive` (not the
  // JS-thread mirror, which trails it by a frame) emits null until a finger is
  // actually down and null again the moment it lifts.
  useAnimatedReaction(
    () => (pressState.isActive.value ? Math.round(pressState.x.value.value) : null),
    (current, previous) => {
      if (current !== previous) runOnJS(onScrub)(current);
    },
    [onScrub],
  );

  useEffect(() => {
    if (!isActive) onScrub(null);
  }, [isActive, onScrub]);

  // Year view: explicit month ticks (the 1st of each month, in day-of-year
  // coordinates) labelled with the month, so 53 weekly samples produce 12 labels
  // instead of a smear of day numbers.
  const xAxis = useMemo(() => {
    const base = {
      font: axisFont,
      lineColor: colors.border,
      labelColor: colors.mutedText,
      enableRescaling: true,
    };
    if (xTickValues) {
      // A year's worth of months is a tighter fit than the trends card's, so the
      // labels are thinned to what the plot can hold while every month keeps its
      // tick — the gridlines stay on the real month boundaries either way.
      // Phased on the month, so January is always among the labelled ones.
      //
      // Measured from the resting layout: the chart's pinch zoom lives in a
      // shared value the axis never sees, so zooming in does not bring the
      // skipped labels back.
      const stride = resolveLabelStride(
        Math.max(chartWidth - Y_AXIS_ALLOWANCE - SPACING.sm * 2, 0) / xTickValues.length,
        measureWidestLabel(monthAbbreviations, axisFont, AXIS_FONT_SIZE),
        AXIS_FONT_SIZE,
      );
      return {
        ...base,
        tickValues: xTickValues,
        // Victory downsamples tickValues to its default tickCount of 5, which
        // put five ticks on the twelve months at uneven spacing. Asking for as
        // many ticks as there are months keeps all twelve.
        tickCount: xTickValues.length,
        formatXLabel: (value) => {
          const month = monthByDay?.[Math.round(value)];
          if (month == null || month % stride !== 0) return '';
          return monthAbbreviations[month] ?? '';
        },
      };
    }
    return { ...base, formatXLabel: (value) => formatXAxisLabel(value, lastDay) };
  }, [axisFont, colors.border, colors.mutedText, lastDay, xTickValues, monthByDay, monthAbbreviations, chartWidth]);

  const yAxis = useMemo(() => ([{
    font: axisFont,
    lineColor: colors.border,
    labelColor: colors.mutedText,
    formatYLabel: (value) => formatYAxisLabel(value, hideBalances, language),
    // Solid hairline grid: dashes read as a threshold line, and this is a grid.
    enableRescaling: true,
  }]), [axisFont, colors.border, colors.mutedText, hideBalances, language]);

  const renderLine = (s, points) => (
    <Line
      key={s.yKey}
      points={points[s.yKey]}
      color={s.color}
      strokeWidth={s.strokeWidth}
      curveType={s.curveType}
      animate={CHART_ANIMATION}
      connectMissingData
    >
      {/* DashPathEffect is a Skia paint child; guarded so the
          system stays robust if the effect is unavailable. */}
      {s.dashed && DashPathEffect ? (
        <DashPathEffect intervals={[6, 6]} />
      ) : null}
    </Line>
  );
  // The balance itself, known and forecast; the rest are there to compare it with.
  const isBalance = (s) => s.yKey === 'actual' || s.yKey === 'forecast';

  return (
    <CartesianChart
      data={chartData}
      xKey="day"
      yKeys={chartYKeys}
      domain={yDomain}
      padding={CHART_SIDE_PADDING}
      domainPadding={{ top: 16, bottom: 16 }}
      chartPressState={pressState}
      transformState={transformState}
      transformConfig={TRANSFORM_CONFIG}
      xAxis={xAxis}
      yAxis={yAxis}
      frame={{ lineWidth: 0 }}
    >
      {({ points, chartBounds }) => (
        <>
          {showDeviationBand && (
            <DeviationBand
              actualPoints={points.actual}
              normPoints={points.plainAvg}
              color={seriesColor}
            />
          )}
          <ScrubSplit isActive={pressState.isActive} x={pressState.x.position} bounds={chartBounds}>
            {/* Gradient fill under the actual balance, fading to transparent at the axis. */}
            <Area
              points={points.actual}
              y0={chartBounds.bottom}
              curveType="monotoneX"
              animate={CHART_ANIMATION}
              connectMissingData
            >
              <LinearGradient
                start={vec(0, chartBounds.top)}
                end={vec(0, chartBounds.bottom)}
                colors={[toRgba(seriesColor, 0.35), toRgba(seriesColor, 0)]}
              />
            </Area>
            {chartSeries.filter(isBalance).map((s) => renderLine(s, points))}
          </ScrubSplit>
          {chartSeries.filter((s) => !isBalance(s)).map((s) => renderLine(s, points))}
          {chartSeries.some((s) => s.yKey === 'forecast') && (
            <ForecastLabel
              text={forecastLabel}
              color={seriesColor}
              forecast={points.forecast}
              others={chartSeries
                .filter((s) => s.yKey !== 'forecast' && s.yKey !== 'zero')
                .map((s) => points[s.yKey])}
              bounds={chartBounds}
            />
          )}
          {isActive && (
            <ChartCursor
              x={pressState.x.position}
              y={pressState.y.actual.position}
              color={seriesColor}
              top={chartBounds.top}
              bottom={chartBounds.bottom}
            />
          )}
        </>
      )}
    </CartesianChart>
  );
};

BalanceChart.propTypes = {
  language: PropTypes.string,
  axisFont: PropTypes.object,
  chartData: PropTypes.array.isRequired,
  chartWidth: PropTypes.number,
  chartSeries: PropTypes.array.isRequired,
  chartYKeys: PropTypes.arrayOf(PropTypes.string).isRequired,
  colors: PropTypes.object.isRequired,
  forecastLabel: PropTypes.string.isRequired,
  hideBalances: PropTypes.bool,
  lastDay: PropTypes.number,
  monthAbbreviations: PropTypes.arrayOf(PropTypes.string).isRequired,
  monthByDay: PropTypes.object,
  onScrub: PropTypes.func.isRequired,
  showDeviationBand: PropTypes.bool,
  xTickValues: PropTypes.arrayOf(PropTypes.number),
  yDomain: PropTypes.object,
};

const BalanceHistoryCard = ({
  colors,
  t,
  language,
  selectedAccount,
  shownAccount = selectedAccount,
  trailing = false,
  onAccountChange,
  accountItems,
  loadingBalanceHistory,
  balanceHistoryData,
  selectedYear,
  selectedMonth,
  accounts,
  netWorthCurrency,
  spendingPrediction,
  isCurrentMonth,
  closeLabel,
  balanceHistoryTableData,
  editingBalanceValue,
  onEditingBalanceValueChange,
  onEditBalance,
  onCancelEdit,
  onSaveBalance,
  onDeleteBalance,
  onShowCalendar,
  onRetry,
}) => {
  const { hideBalances } = useDisplaySettings();
  const monthAbbreviations = useMemo(() => getMonthAbbreviations(t), [t]);
  // Measured rather than derived from the window: the card is inset, and its
  // chart bleeds back out past that inset. Seeded with the screen width so the
  // first frame is close, then corrected on layout.
  const [chartWidth, setChartWidth] = useState(Dimensions.get('window').width);
  // `showCalendar` is the user's intent; `calendarVisible` below is whether it
  // can be honoured — the year view has no calendar and hides the toggle, so a
  // calendar left open across a period switch would otherwise strand the user in
  // a month grid with no way back to the chart.
  const [showCalendar, setShowCalendar] = useState(false);
  // Which comparison line rides along with the actual balance, per view: the
  // month view offers last month / the 12-month median / nothing, the year view
  // last year / nothing. Kept apart and persisted separately, so a tap in one
  // view never rewrites the other's choice and both survive a restart.
  const [thirdLines, setThirdLines] = useState(() => ({
    month: defaultThirdLineMode('month'),
    year: defaultThirdLineMode('year'),
  }));
  // The burndown norm ("plain avg") is a second opinion on the same month, not a
  // reading of it — off by default so the chart opens with just the actual line,
  // and switched on from the header when the reader wants the comparison.
  const [showPlainAvg, setShowPlainAvg] = useState(false);
  const [contentHeight, setContentHeight] = useState(340);
  // Day currently under the finger while scrubbing the chart (null when idle).
  const [scrubDay, setScrubDay] = useState(null);
  // Views the reader has already picked a mode for by hand. A tap that beats the
  // stored-value read must win it for that view — restoring over it afterwards
  // would silently undo the choice they just made.
  const thirdLinePickedRef = useRef({});
  // Restore the remembered comparison modes. The card renders the defaults until
  // this resolves; the read is a single indexed row, so the swap lands well
  // before the balance history itself finishes loading.
  useEffect(() => {
    let cancelled = false;
    getJsonPreference(PREF_KEYS.BALANCE_CHART_COMPARISON, null)
      .then((stored) => {
        if (cancelled) return;
        const restored = parseStoredThirdLines(stored);
        setThirdLines((prev) => {
          const next = { ...prev };
          Object.entries(restored).forEach(([granularity, mode]) => {
            if (!thirdLinePickedRef.current[granularity]) next[granularity] = mode;
          });
          return next;
        });
      })
      .catch(() => {});
    return () => { cancelled = true; };
  }, []);

  const setThirdLineFor = useCallback((granularity, mode) => {
    thirdLinePickedRef.current[granularity] = true;
    // Both views are written every time, so the stored row always holds the pair
    // rather than only whichever one was last touched.
    const next = { ...thirdLines, [granularity]: mode };
    setThirdLines(next);
    // Fire-and-forget: a failed write costs the reader the next restart's
    // default, never the tap they just made.
    setJsonPreference(PREF_KEYS.BALANCE_CHART_COMPARISON, next).catch(() => {});
  }, [thirdLines]);

  // Comparison-line steps for the current mode — the legend dots below read from
  // the same object, so a swatch can never drift from the line it stands for.
  const chartLineColors = useMemo(() => balanceLineColors(colors), [colors]);
  // The actual-balance line and its legend dot. Fixed per mode rather than
  // `colors.primary`, so the line keeps the colour the comparison lines above
  // were validated against whichever accent the user has picked.
  const seriesColor = primarySeriesColor(colors);

  // No month selected = the whole-year view. Derived rather than passed so the
  // card cannot disagree with the data the hook loaded for the same period.
  const isYearView = selectedMonth === null;
  const granularity = isYearView ? 'year' : 'month';
  // The net-worth line is a sum across accounts, so there is no single snapshot
  // behind a given day to edit — the calendar (an editing grid) is not offered
  // for it, exactly as the year view doesn't offer it either.
  const isNetWorth = isNetWorthSelection(shownAccount);
  // The calendar prints every day's balance in full and pre-fills the edit field
  // with it, so it is not offered while "Hide balances" is on — the chart's axis
  // and legend are already blanked for the same reason.
  const calendarOffered = !isYearView && !isNetWorth && !hideBalances;
  const calendarVisible = showCalendar && calendarOffered;
  // Each period reads its own remembered mode; the fallback still guards a value
  // that period no longer offers, so a stale 'yearAvg' can never leave the year
  // view with nothing drawn.
  const thirdLineModes = thirdLineModesFor(granularity);
  const thirdLine = thirdLines[granularity];
  const effectiveThirdLine = thirdLineModes.includes(thirdLine) ? thirdLine : thirdLineModes[0];

  const selectedAccountData = accounts.find(acc => acc.id === shownAccount);
  // Net worth is expressed in the screen's display currency — the accounts it
  // sums are in several, and the hook has already converted them all into it.
  const currency = (isNetWorth ? netWorthCurrency : selectedAccountData?.currency) || 'USD';
  const currentBalance = balanceHistoryData.actual && balanceHistoryData.actual.length > 0
    ? balanceHistoryData.actual[balanceHistoryData.actual.length - 1].y
    : null;
  const headerDayNum = new Date().getDate();
  const headerDaysInMonth = selectedMonth !== null
    ? new Date(selectedYear, selectedMonth + 1, 0).getDate()
    : null;

  const { computed: chartComputed, data: chartData, series: chartSeries } = useMemo(
    () => (isYearView
      ? computeYearBalanceChart({
        balanceHistoryData,
        selectedYear,
        primaryColor: seriesColor,
        lineColors: chartLineColors,
        baselineColor: colors.border,
        thirdLine: effectiveThirdLine,
      })
      : computeBalanceChart({
        balanceHistoryData,
        spendingPrediction,
        isCurrentMonth,
        selectedYear,
        selectedMonth,
        primaryColor: seriesColor,
        lineColors: chartLineColors,
        baselineColor: colors.border,
        thirdLine: effectiveThirdLine,
        showPlainAvg,
      })),
    [isYearView, balanceHistoryData, spendingPrediction, isCurrentMonth, selectedYear, selectedMonth, seriesColor, colors.border, chartLineColors, effectiveThirdLine, showPlainAvg],
  );

  // yKeys drive Victory's shared y-domain (the always-present "zero" key keeps the
  // baseline in range). Only the keys with a rendered <Line> are listed.
  const chartYKeys = useMemo(() => chartSeries.map(s => s.yKey), [chartSeries]);

  // Fixed [0, niceMax] domain unless the data dips negative (then let Victory
  // auto-scale to include the negative portion), mirroring the old yDomain logic.
  const yDomain = useMemo(() => {
    if (!chartComputed) return undefined;
    if (chartComputed.hasNegativeValues || !chartComputed.niceMax) return undefined;
    return { y: [0, chartComputed.niceMax] };
  }, [chartComputed]);

  // System-font axis labels (the project ships no .ttf). Guarded because matchFont
  // returns a stub under Jest and a real SkFont on device.
  const axisFont = useMemo(() => {
    try {
      return matchFont({ fontFamily: 'sans-serif', fontSize: AXIS_FONT_SIZE }) || null;
    } catch (e) {
      return null;
    }
  }, []);

  const handleScrub = useCallback((day) => setScrubDay(day), []);

  // While scrubbing, the header reports the balance under the finger instead of
  // the latest one — the chart itself carries no numbers. The year view is
  // sampled weekly, so the scrubbed day rarely lands exactly on a record: take
  // the nearest sample rather than reporting nothing.
  const scrubbedPoint = useMemo(() => {
    if (scrubDay == null) return null;
    let point = chartData.find((d) => d.day === scrubDay);
    if (!point && isYearView && chartData.length > 0) {
      point = chartData.reduce((closest, candidate) =>
        (Math.abs(candidate.day - scrubDay) < Math.abs(closest.day - scrubDay) ? candidate : closest));
    }
    if (!point || (point.actual ?? point.forecast ?? null) === null) return null;
    return point;
  }, [scrubDay, chartData, isYearView]);

  const headerBalance = scrubbedPoint ? (scrubbedPoint.actual ?? scrubbedPoint.forecast) : currentBalance;
  // Goes with the balance above it: the day under the finger, or the last one known.
  const headerChange = useMemo(() => {
    const point = scrubbedPoint ?? chartData.findLast((d) => d.actual !== null);
    return point ? balanceChange(chartData, point.day, { daily: !isYearView }) : null;
  }, [scrubbedPoint, chartData, isYearView]);
  // The day-zero anchor sits at x = 0 (the start of the 1st, before any of that
  // day's operations), so a finger on it still belongs to day 1 as far as the
  // "day N of M" counter is concerned.
  // The forecast's last point (the 1st of next month) sits one past the month's
  // last day; the counter stops at that last day rather than reading 31/30.
  const headerDay = scrubDay != null
    ? Math.min(Math.max(scrubDay, 1), headerDaysInMonth ?? scrubDay)
    : headerDayNum;
  const showDayContext = !isYearView && (isCurrentMonth || scrubDay != null) && headerDaysInMonth !== null;
  // Year view: name the month under the finger instead of a day-of-month counter
  // that would be meaningless on a year-long axis.
  const scrubMonthLabel = useMemo(() => {
    if (!isYearView || scrubDay == null) return null;
    const monthStarts = monthStartDaysOfYear(selectedYear);
    let month = 0;
    monthStarts.forEach((start, index) => { if (scrubDay >= start) month = index; });
    return monthAbbreviations[month];
  }, [isYearView, scrubDay, selectedYear, monthAbbreviations]);

  // Series composition drives the press-state shape; remount the canvas when it changes.
  // So does another account or period: a chart zoomed into one month must not open
  // the next one cropped to the same days. A refresh of the same one keeps the zoom.
  const chartKey = [shownAccount, selectedYear, selectedMonth, ...chartYKeys].join('|');

  // The visible "BALANCE" eyebrow is gone — the picker holds that line now — so
  // the word only survives for a screen reader, which otherwise reads a bare
  // number under an account name.
  const balanceLabel = t('balance') || 'Balance';
  const balanceAccessibilityLabel = hideBalances || headerBalance === null
    ? balanceLabel
    : `${balanceLabel}: ${formatBalanceCompact(headerBalance, currency, language)}`;

  const thirdLineLabel = effectiveThirdLine === 'prevMonth'
    ? (t('prev_month') || 'Prev Month')
    : effectiveThirdLine === 'prevYear'
      ? (t('prev_year') || 'Prev Year')
      : effectiveThirdLine === 'yearAvg'
        ? (t('year_avg') || 'Year avg')
        : (t('comparison_none') || 'No comparison');

  return (
    <View style={[styles.balanceHistoryCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <View style={styles.balanceHistoryHeader}>
        <View style={styles.balanceHistoryTitleContainer}>
          {/* The account picker IS the card's title. The eyebrow slot used to
              hold the word "Balance", which never changed and never said which
              account the chart was drawing; the picker was crammed into the
              right end of the same row at a fixed 150px, leaving 82px for a
              name. Reading the two swaps that: the account gets the whole
              title line, the amount underneath is self-evidently the balance,
              and the header keeps its height. */}
          <SimplePicker
            value={selectedAccount}
            onValueChange={onAccountChange}
            items={accountItems}
            colors={colors}
            leftIcon={isNetWorthSelection(selectedAccount) ? 'earth' : 'bank'}
            iconSize={14}
            style={styles.accountPickerInner}
            textStyle={[styles.accountPickerText, { color: colors.mutedText }]}
            hitSlop={ACCOUNT_PICKER_HIT_SLOP}
            closeLabel={closeLabel}
          />
          {headerBalance !== null && (
            <View style={styles.balanceAmountRow}>
              <Text
                style={[styles.balanceAmount, { color: colors.text }]}
                numberOfLines={1}
                accessibilityLabel={balanceAccessibilityLabel}
              >
                {hideBalances ? '••••' : formatBalanceCompact(headerBalance, currency, language)}
              </Text>
              {showDayContext && (
                <Text style={[styles.balanceDayContext, { color: colors.mutedText }]}>
                  {`${t('day')} ${headerDay}/${headerDaysInMonth}`}
                </Text>
              )}
              {scrubMonthLabel !== null && (
                <Text style={[styles.balanceDayContext, { color: colors.mutedText }]}>
                  {`${scrubMonthLabel} ${selectedYear}`}
                </Text>
              )}
            </View>
          )}
        </View>
        {/* The header's controls. They paint on the *left* of the row (the
            header is row-reverse), so the icons hold a fixed position while the
            account name beside them changes width. They stay second in the tree
            so a screen reader still reads the account and its balance before the
            buttons that act on them. Grouped so the row's own gap spaces them,
            rather than a per-button margin. */}
        <View style={styles.headerActions}>
          {/* Burndown-norm toggle. Month view only — the year chart never draws
              that line (see computeYearBalanceChart). */}
          {!calendarVisible && !isYearView && balanceHistoryData.actual && balanceHistoryData.actual.length > 0 && (
            // One icon in both states, muted when off: the comparison toggle next
            // to it already uses eye-off for its own "none" step, and two
            // identical eye-off glyphs side by side say nothing about which line
            // each button owns.
            <IconButton
              {...HEADER_BUTTON}
              testID="plain-avg-toggle-btn"
              name="trending-down"
              label={t('plain_avg') || 'Plain avg'}
              color={showPlainAvg ? chartLineColors.norm : colors.mutedText}
              style={[styles.headerButton, { backgroundColor: colors.surface }]}
              onPress={() => setShowPlainAvg(prev => !prev)}
              accessibilityState={{ selected: showPlainAvg }}
            />
          )}
          {/* Comparison line toggle: month view steps prev month → year average →
              off, year view steps prev year → off. */}
          {!calendarVisible && balanceHistoryData.actual && balanceHistoryData.actual.length > 0 && (
            <IconButton
              {...HEADER_BUTTON}
              testID="third-line-toggle-btn"
              name={THIRD_LINE_ICONS[effectiveThirdLine]}
              label={thirdLineLabel}
              color={effectiveThirdLine === 'none' ? colors.mutedText : colors.primary}
              style={[styles.headerButton, { backgroundColor: colors.surface }]}
              onPress={() => setThirdLineFor(granularity, nextThirdLineMode(effectiveThirdLine, granularity))}
            />
          )}
          {/* Calendar / Chart toggle. The calendar is a month grid, so the year
              view has nothing to switch to. */}
          {calendarOffered && balanceHistoryData.actual && balanceHistoryData.actual.length > 0 && (
            <IconButton
              {...HEADER_BUTTON}
              testID="calendar-toggle-btn"
              name={showCalendar ? 'chart-line' : 'calendar-month'}
              label={t(showCalendar ? 'balance_show_chart' : 'balance_show_calendar')}
              color={colors.primary}
              style={[styles.headerButton, { backgroundColor: colors.surface }]}
              onPress={() => {
                const next = !showCalendar;
                setShowCalendar(next);
                if (next) onShowCalendar();
              }}
            />
          )}
        </View>
      </View>
      {/* Under the whole header and not inside the title block: beside the buttons
          it would not fit. Its place is kept on the first day too. */}
      {headerBalance !== null && !hideBalances && (
        <View style={styles.balanceChange}>
          <BalanceChangeLine
            change={headerChange}
            currency={currency}
            selectedYear={selectedYear}
            selectedMonth={selectedMonth}
            colors={colors}
            t={t}
            language={language}
          />
        </View>
      )}

      {/* The chart may trail the selection, the calendar may not: it is edited, and
          a save goes to the account that is picked. Leaving the tree also drops the
          day it had open, which belongs to the month before. */}
      {loadingBalanceHistory || (calendarVisible && trailing) ? (
        <View style={styles.balanceHistoryLoading}>
          <ActivityIndicator size="large" color={colors.primary} />
        </View>
      ) : balanceHistoryData.actual && balanceHistoryData.actual.length > 0 ? (
        <>
          {calendarVisible ? (
            <View style={[styles.calendarContainer, { minHeight: contentHeight }]}>
              <BalanceHistoryCalendarView
                colors={colors}
                t={t}
                language={language}
                selectedYear={selectedYear}
                selectedMonth={selectedMonth}
                balanceHistoryTableData={balanceHistoryTableData}
                editingBalanceValue={editingBalanceValue}
                onEditingBalanceValueChange={onEditingBalanceValueChange}
                onEditBalance={onEditBalance}
                onCancelEdit={onCancelEdit}
                onSaveBalance={onSaveBalance}
                onDeleteBalance={onDeleteBalance}
                currency={currency}
              />
            </View>
          ) : (
            <View onLayout={(e) => setContentHeight(e.nativeEvent.layout.height)}>
              <View style={styles.balanceHistoryChartContainer}>
                {chartComputed && (
                  <View
                    style={[styles.balanceHistoryChart, { backgroundColor: colors.altRow }]}
                    onLayout={(e) => setChartWidth(e.nativeEvent.layout.width)}
                    accessibilityRole="image"
                    accessibilityLabel={t('balance_history') || 'Balance history chart'}
                  >
                    <BalanceChart
                      key={chartKey}
                      chartData={chartData}
                      chartYKeys={chartYKeys}
                      chartSeries={chartSeries}
                      yDomain={yDomain}
                      colors={colors}
                      axisFont={axisFont}
                      hideBalances={hideBalances}
                      language={language}
                      forecastLabel={t('forecast')}
                      lastDay={chartComputed.lastDay}
                      onScrub={handleScrub}
                      xTickValues={isYearView ? chartComputed.monthTicks : undefined}
                      monthByDay={isYearView ? chartComputed.monthByDay : undefined}
                      monthAbbreviations={monthAbbreviations}
                      chartWidth={chartWidth}
                      showDeviationBand={!isYearView && showPlainAvg}
                    />
                  </View>
                )}
              </View>

              {/* Compact Table Legend */}
              {!hideBalances && chartComputed && (
                <View style={styles.legendTableContainer}>
                  {/* Header row */}
                  <View style={styles.legendTableRow}>
                    <View style={styles.legendTableLabelCell} />
                    <Text maxFontSizeMultiplier={1.25} style={[styles.legendTableHeader, { color: colors.mutedText }]}>{t('max') || 'Max'}</Text>
                    <Text maxFontSizeMultiplier={1.25} style={[styles.legendTableHeader, { color: colors.mutedText }]}>{t('current') || 'Current'}</Text>
                    <Text maxFontSizeMultiplier={1.25} style={[styles.legendTableHeader, { color: colors.mutedText }]}>{t('daily_avg') || 'Daily Avg'}</Text>
                    <Text maxFontSizeMultiplier={1.25} style={[styles.legendTableHeader, { color: colors.mutedText }]}>{t('end') || 'End'}</Text>
                  </View>

                  {/* Actual + Forecast row (combined line) */}
                  <View style={styles.legendTableRow}>
                    <View style={styles.legendTableLabelCell}>
                      <View style={[styles.legendDot, { backgroundColor: seriesColor }]} />
                      <Text style={[styles.legendTableLabel, { color: colors.text }]}>{t('actual') || 'Actual'}</Text>
                    </View>
                    <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.maxBalance, currency, language)}</Text>
                    <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.actualCurrent, currency, language)}</Text>
                    <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.actualDailyAvg, currency, language)}</Text>
                    <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.hasForecastData ? chartComputed.forecastEnd : chartComputed.actualEnd, currency, language)}</Text>
                  </View>

                  {/* Plain avg row — the burndown norm, month view only (see
                      computeYearBalanceChart for why a year has none) */}
                  {!isYearView && showPlainAvg && (
                    <View style={styles.legendTableRow} testID="legend-row-plain-avg">
                      <View style={styles.legendTableLabelCell}>
                        <View style={[styles.legendDot, { backgroundColor: chartLineColors.norm }]} />
                        <Text style={[styles.legendTableLabel, { color: colors.text }]}>{t('plain_avg') || 'Plain avg'}</Text>
                      </View>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.plainAvgMax, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.plainAvgCurrent, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.plainAvgDaily, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(0, currency, language)}</Text>
                    </View>
                  )}

                  {/* Prev year row (year view's only comparison) */}
                  {chartComputed.hasPrevYearData && (
                    <View style={styles.legendTableRow} testID="legend-row-prev-year">
                      <View style={styles.legendTableLabelCell}>
                        <View style={[styles.legendDot, { backgroundColor: chartLineColors.prevMonth }]} />
                        <Text style={[styles.legendTableLabel, { color: colors.text }]}>{t('prev_year') || 'Prev Year'}</Text>
                      </View>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.prevYearMax, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.prevYearCurrent, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.prevYearDailyAvg, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.prevYearEnd, currency, language)}</Text>
                    </View>
                  )}

                  {/* Prev month row */}
                  {chartComputed.hasPrevMonthData && (
                    <View style={styles.legendTableRow}>
                      <View style={styles.legendTableLabelCell}>
                        <View style={[styles.legendDot, { backgroundColor: chartLineColors.prevMonth }]} />
                        <Text style={[styles.legendTableLabel, { color: colors.text }]}>{t('prev_month') || 'Prev Month'}</Text>
                      </View>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.prevMonthMax, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.prevMonthCurrent, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.prevMonthDailyAvg, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.prevMonthEnd, currency, language)}</Text>
                    </View>
                  )}

                  {/* Year average row (median across the previous 12 months) */}
                  {chartComputed.hasYearAvgData && (
                    <View style={styles.legendTableRow}>
                      <View style={styles.legendTableLabelCell}>
                        <View style={[styles.legendDot, { backgroundColor: chartLineColors.yearAvg }]} />
                        <Text style={[styles.legendTableLabel, { color: colors.text }]}>{t('year_avg') || 'Year avg'}</Text>
                      </View>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.yearAvgMax, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.yearAvgCurrent, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.yearAvgDailyAvg, currency, language)}</Text>
                      <Text style={[styles.legendTableValue, { color: colors.text }]}>{formatCompact(chartComputed.yearAvgEnd, currency, language)}</Text>
                    </View>
                  )}
                </View>
              )}
            </View>
          )}
        </>
      ) : balanceHistoryData.failed ? (
        <View style={styles.balanceHistoryNoData}>
          <Text style={[styles.balanceHistoryNoDataText, { color: colors.mutedText }]}>
            {t('balance_history_load_failed')}
          </Text>
          <Tappable
            onPress={onRetry}
            style={[styles.retryButton, { borderColor: colors.border }]}
            accessibilityRole="button"
            accessibilityLabel={t('retry')}
            testID="balance-history-retry"
          >
            <Text style={[BUTTON_TEXT, { color: colors.primaryStrong }]}>{t('retry')}</Text>
          </Tappable>
        </View>
      ) : (
        <View style={styles.balanceHistoryNoData}>
          <Text style={[styles.balanceHistoryNoDataText, { color: colors.mutedText }]}>
            {isYearView
              ? (t('no_balance_history_year') || 'No balance history available for this year')
              : (t('no_balance_history') || 'No balance history available for this month')}
          </Text>
        </View>
      )}
    </View>
  );
};

BalanceHistoryCard.propTypes = {
  // The local date. The card reads the clock itself; this is what renders it anew when
  // the day changes, memoized as it is.
  today: PropTypes.string,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
  selectedAccount: PropTypes.string,
  // The account the data is for, while it trails the one picked.
  shownAccount: PropTypes.string,
  // The data is still for the account or period picked before.
  trailing: PropTypes.bool,
  onAccountChange: PropTypes.func.isRequired,
  accountItems: PropTypes.array.isRequired,
  loadingBalanceHistory: PropTypes.bool.isRequired,
  balanceHistoryData: PropTypes.shape({
    // The load did not go through, which is not the same as nothing to show.
    failed: PropTypes.bool,
    labels: PropTypes.array,
    actual: PropTypes.array,
    actualForChart: PropTypes.array,
    burndown: PropTypes.array,
    prevMonth: PropTypes.array,
    prevMonthTotalExpenses: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    prevMonthDaysCount: PropTypes.number,
    plainAvgMax: PropTypes.number,
    firstDayPeak: PropTypes.number,
    yearAvg: PropTypes.array,
    yearAvgDailyAvg: PropTypes.number,
    // Whole-year view (selectedMonth === null): weekly samples of this year and
    // the one before it, plus what the comparison row needs.
    granularity: PropTypes.oneOf(['month', 'year']),
    prevYear: PropTypes.array,
    prevYearTotalExpenses: PropTypes.oneOfType([PropTypes.number, PropTypes.string]),
    prevYearDaysCount: PropTypes.number,
  }).isRequired,
  selectedYear: PropTypes.number.isRequired,
  selectedMonth: PropTypes.number,
  accounts: PropTypes.array.isRequired,
  netWorthCurrency: PropTypes.string,
  spendingPrediction: PropTypes.shape({
    currentSpending: PropTypes.number,
    predictedTotal: PropTypes.number,
    predictedRemaining: PropTypes.number,
    dailyAverage: PropTypes.number,
    spendingAhead: PropTypes.arrayOf(PropTypes.number),
    daysElapsed: PropTypes.number,
    daysInMonth: PropTypes.number,
    percentElapsed: PropTypes.number,
  }),
  isCurrentMonth: PropTypes.bool,
  closeLabel: PropTypes.string,
  balanceHistoryTableData: PropTypes.arrayOf(
    PropTypes.shape({
      date: PropTypes.string.isRequired,
      balance: PropTypes.string,
    }),
  ).isRequired,
  editingBalanceValue: PropTypes.string.isRequired,
  onEditingBalanceValueChange: PropTypes.func.isRequired,
  onEditBalance: PropTypes.func.isRequired,
  onCancelEdit: PropTypes.func.isRequired,
  onSaveBalance: PropTypes.func.isRequired,
  onDeleteBalance: PropTypes.func.isRequired,
  onShowCalendar: PropTypes.func.isRequired,
  onRetry: PropTypes.func,
};

const styles = StyleSheet.create({
  accountPickerInner: {
    // Hugs its own label instead of filling the row: the chip is the card's
    // title now, and a title that stretched to the container would put its
    // chevron somewhere out past the end of the name.
    alignSelf: 'flex-end',
    height: 22,
    paddingHorizontal: 0,
    width: 'auto',
  },
  accountPickerText: {
    // Deliberately not SECTION_LABEL: this is the card's title, a name someone
    // typed, not the small label over a field.
    //
    // SimplePicker's chip label is flex: 1 so it fills a full-width chip. Here
    // the chip is content-sized, and a flex-basis of 0 would collapse it to
    // nothing; shrink keeps the ellipsis for a name that outgrows the header.
    flex: 0,
    flexShrink: 1,
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.semibold,
  },
  balanceAmount: {
    ...AMOUNT_TEXT,
    // The row is right-aligned, so an amount that outgrows the header would
    // spill past the container's *left* edge and get clipped there — leading
    // digits and the currency symbol first. Shrinking ellipsises the tail
    // instead, which is the half a reader can afford to lose.
    flexShrink: 1,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.4,
  },
  balanceAmountRow: {
    alignItems: 'baseline',
    // Full width of the title block rather than content-sized: that is what
    // gives the amount a bound to shrink against instead of overflowing.
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'flex-end',
    marginTop: 4,
  },
  balanceChange: {
    // Closer to the balance than to the chart: the header leaves a full gap
    // under itself.
    marginBottom: SPACING.md,
    marginTop: -SPACING.md,
  },
  balanceDayContext: {
    fontSize: 13,
    fontWeight: '500',
  },
  balanceHistoryCard: {
    ...CARD_SURFACE,
    marginBottom: SPACING.lg,
    overflow: 'hidden',
    padding: 16,
  },
  balanceHistoryChart: {
    height: 220,
  },
  balanceHistoryChartContainer: {
    marginHorizontal: -16,
  },
  balanceHistoryHeader: {
    alignItems: 'center',
    // Reversed rather than reordered: the controls belong on the left of the
    // card, but the account and its balance are what a screen reader should
    // reach first, so the visual swap happens in layout and not in the tree.
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  balanceHistoryLoading: {
    alignItems: 'center',
    height: 220,
    justifyContent: 'center',
  },
  balanceHistoryNoData: {
    alignItems: 'center',
    gap: SPACING.md,
    height: 220,
    justifyContent: 'center',
    paddingHorizontal: 32,
  },
  balanceHistoryNoDataText: {
    fontSize: FONT_SIZE.md,
    textAlign: 'center',
  },
  balanceHistoryTitleContainer: {
    // Right-aligned: the controls hold the left edge, so the title block grows
    // leftwards from the card's right edge.
    alignItems: 'flex-end',
    flex: 1,
    marginLeft: 8,
    overflow: 'hidden',
  },
  calendarContainer: {
    minHeight: 340,
  },
  headerActions: {
    alignItems: 'center',
    flexDirection: 'row',
    flexShrink: 0,
    gap: SPACING.sm,
  },
  headerButton: {
    borderRadius: BORDER_RADIUS.md,
  },
  legendDot: {
    borderRadius: BORDER_RADIUS.pill,
    height: 12,
    marginRight: 6,
    width: 12,
  },
  legendTableContainer: {
    marginTop: 16,
  },
  legendTableHeader: {
    flex: 1,
    fontSize: FONT_SIZE.sm,
    fontWeight: '600',
    textAlign: 'right',
  },
  legendTableLabel: {
    fontSize: FONT_SIZE.sm,
  },
  legendTableLabelCell: {
    alignItems: 'center',
    flexDirection: 'row',
    width: 80,
  },
  legendTableRow: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingVertical: 4,
  },
  legendTableValue: {
    ...AMOUNT_TEXT,
    flex: 1,
    fontSize: FONT_SIZE.sm,
    textAlign: 'right',
  },
  retryButton: {
    ...BUTTON_COMPACT,
    borderWidth: 1,
  },
});

// Memoized: the Graphs screen renders on every step of a drill-down, which is none of
// this card's business, and each render of a card redraws its canvas.
export default React.memo(BalanceHistoryCard);
