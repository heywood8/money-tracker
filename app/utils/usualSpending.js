/**
 * What is usually spent on a budget's target, and how an amount compares with it:
 * the figures behind the scale under the amount of a budget line.
 */
import * as Currency from '../services/currency';
import { MIN_MONTHS_OFF, OFF_BY, median } from './budgetSuggestions';

// Fewer months than a budget suggestion needs say nothing about what is usual.
const MIN_MONTHS = MIN_MONTHS_OFF;
// From this many on, the cheapest and the dearest month are left out of the range:
// one trip would otherwise make anything look usual.
const MONTHS_TO_TRIM = 5;

// Where the scale ends, in usual months: room for an amount well above the usual one,
// and no further for a single month that cost ten times as much.
const SCALE_ROOM = 1.65;
const SCALE_LIMIT = 3;

const COMPACT_FROM = 1000;
const WHOLE_FROM = 100;
const MAX_PERCENT = 999;

/**
 * @param {Array<{amount: number}>} months - See monthlySpending
 * @returns {?{usual: number, low: number, high: number, scaleMax: number, amounts: number[]}}
 *   Null when there is too little history, or most months cost nothing.
 */
export const usualSpending = (months) => {
  if (months.length < MIN_MONTHS) return null;
  const amounts = months.map(month => month.amount);
  const usual = median(amounts);
  if (!(usual > 0)) return null;
  const sorted = [...amounts].sort((a, b) => a - b);
  const typical = sorted.length >= MONTHS_TO_TRIM ? sorted.slice(1, -1) : sorted;
  const high = typical[typical.length - 1];
  const scaleMax = Math.min(Math.max(sorted[sorted.length - 1], usual * SCALE_ROOM), usual * SCALE_LIMIT);
  return { usual, low: typical[0], high, scaleMax, amounts };
};

/** Where an amount stands on the scale, 0..1. What does not fit stays at its end. */
export const scalePosition = (amount, scaleMax) => Math.min(Math.max(amount / scaleMax, 0), 1);

/**
 * How an amount compares with the usual one. Within OFF_BY it is the usual one, the
 * same width a budget suggestion calls a budget that still fits.
 *
 * @param {string} amount - As typed
 * @param {number} usual
 * @returns {?{direction: 'usual'|'more'|'less', percent: string}} Null for no amount
 */
export const compareWithUsual = (amount, usual) => {
  // "250." is an amount on its way to "250.5".
  const typed = amount.replace(/\.$/, '');
  const value = Currency.isValid(typed) ? parseFloat(typed) : 0;
  if (!(value > 0)) return null;
  const off = (value - usual) / usual;
  if (Math.abs(off) <= OFF_BY) return { direction: 'usual', percent: '0' };
  const percent = Math.round(Math.abs(off) * 100);
  return {
    direction: off > 0 ? 'more' : 'less',
    percent: percent > MAX_PERCENT ? `>${MAX_PERCENT}` : String(percent),
  };
};

/** The range in words: `$210–262`, `$1.2K–1.31K`, one figure when both ends read alike. */
export const formatUsualRange = ({ low, high }, currency, language) => {
  const options = { language, compact: high >= COMPACT_FROM, whole: high >= WHOLE_FROM };
  const from = Currency.formatMoney(low, currency, options);
  const to = Currency.formatMoney(high, currency, options);
  if (from === to) return to;
  return `${from}–${Currency.formatMoney(high, currency, { ...options, symbol: false })}`;
};
