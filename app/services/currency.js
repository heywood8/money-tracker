/**
 * Currency utility functions for precise decimal arithmetic
 *
 * Financial calculations require precision. This module uses decimal.js
 * for arbitrary-precision decimal arithmetic to avoid floating-point errors.
 *
 * All amounts are stored as strings in the database and handled as Decimal
 * objects during calculations.
 */

import Decimal from 'decimal.js';
import exchangeRatesData from '../../assets/exchange-rates.json';
import currenciesData from '../../assets/currencies.json';
import { SLOW_PHASE_MS } from './perfTrace';
import { fetchRates, pairProviders } from './frankfurter';
import { fetchMarketRate, isNearReference } from './marketRate';

// Configure Decimal.js for financial calculations
Decimal.set({
  precision: 20,           // High precision for financial calculations
  rounding: Decimal.ROUND_HALF_UP, // Banker's rounding
  toExpNeg: -9,           // Format numbers with more than 9 decimal places in exponential notation
  toExpPos: 9,
});

/**
 * Get decimal places for a currency
 *
 * Read from assets/currencies.json, whose values are a product decision rather
 * than ISO 4217: RUB, CNY, THB, TRY and AMD are deliberately whole units (0),
 * like JPY and KRW. See CLAUDE.md, "Assets Structure".
 *
 * @param {string} currencyCode - Currency code (e.g., 'USD', 'AMD')
 * @returns {number} Number of decimal places
 */
export const getDecimalPlaces = (currencyCode) => {
  if (!currencyCode || !currenciesData[currencyCode]) {
    return 2; // Default to 2 decimal places
  }
  return currenciesData[currencyCode].decimal_digits ?? 2;
};

/**
 * Normalize amount to Decimal object
 * @param {string|number|Decimal} amount - Amount as string, number, or Decimal
 * @returns {Decimal} Amount as Decimal object
 */
const toDecimal = (amount) => {
  if (amount instanceof Decimal) {
    return amount;
  }
  
  // Handle various invalid inputs
  if (amount === null || amount === undefined || amount === '') {
    return new Decimal(0);
  }
  
  if (typeof amount === 'string' || typeof amount === 'number') {
    try {
      const decimal = new Decimal(amount);
      // Check if the result is a valid finite number
      if (!decimal.isFinite()) {
        console.warn(`[currency] toDecimal: non-finite value "${amount}" coerced to 0 — possible DB corruption`);
        return new Decimal(0);
      }
      return decimal;
    } catch (error) {
      console.warn(`[currency] toDecimal: failed to parse "${amount}", coerced to 0 — possible DB corruption`);
      return new Decimal(0);
    }
  }
  
  return new Decimal(0);
};

/**
 * Format amount as string with specified decimal places
 * @param {Decimal|string|number} amount - Amount to format
 * @param {string|number} currencyOrDecimals - Currency code or number of decimal places
 * @returns {string} Formatted amount string
 */
export const formatAmount = (amount, currencyOrDecimals = 2) => {
  const decimal = toDecimal(amount);
  
  // Determine decimal places
  let decimals;
  if (typeof currencyOrDecimals === 'string') {
    decimals = getDecimalPlaces(currencyOrDecimals);
  } else {
    decimals = currencyOrDecimals;
  }
  
  const formatted = decimal.toFixed(decimals);
  
  // Strip unnecessary zeros and decimal point if decimals is 0
  if (decimals === 0) {
    return formatted.replace(/\.0+$/, '');
  }
  
  return formatted;
};

/**
 * Format an amount for a currency, then drop a decimal part that is all zeros:
 * 98645.00 → "98645", 98645.50 → "98645.50".
 *
 * For places that print a PAIR of exact figures in tight space — a plan row's
 * "98645 / 100000" — where ".00 / .00" is four characters of nothing, twice, and
 * the difference decides whether the pair fits beside the row's name. Nothing is
 * rounded away: a real fractional part is kept in full.
 *
 * @param {Decimal|string|number} amount
 * @param {string|number} [currencyOrDecimals]
 * @returns {string}
 */
export const formatAmountTrimmed = (amount, currencyOrDecimals = 2) => {
  const formatted = formatAmount(amount, currencyOrDecimals);
  return formatted.replace(/\.0+$/, '');
};

// Thresholds for formatCompact, largest first, so the loop below picks the first
// unit whose magnitude the amount reaches.
const COMPACT_UNITS = [
  { suffix: 'B', divisor: 1e9 },
  { suffix: 'M', divisor: 1e6 },
  { suffix: 'K', divisor: 1e3 },
];

// "1.24M" is "1,24M" in Russian, German and most of the app's languages. Cached:
// a budget screen formats dozens of these per render and Intl is slow on Hermes.
const decimalSeparators = {};
const decimalSeparator = (language) => {
  if (!language) return '.';
  if (!decimalSeparators[language]) {
    try {
      decimalSeparators[language] = (1.5).toLocaleString(language).replace(/\d/g, '') || '.';
    } catch {
      decimalSeparators[language] = '.';
    }
  }
  return decimalSeparators[language];
};

/**
 * Swap the dot in an already formatted short figure ("1.5M") for the language's
 * own decimal separator, so chart ticks agree with the totals beside them.
 *
 * @param {string} text
 * @param {string} [language] - App language code; omitted leaves the dot
 * @returns {string}
 */
export const localizeDecimalPoint = (text, language) => text.replace('.', decimalSeparator(language));

/**
 * A magnitude cut to its unit: 1575 → { text: '1.58', suffix: 'K' }. The text
 * keeps a dot whatever the language; null below the smallest unit.
 *
 * @param {Decimal} magnitude - Not negative
 * @returns {{ text: string, suffix: string }|null}
 */
const compactParts = (magnitude) => {
  const value = magnitude.toNumber();

  for (let i = 0; i < COMPACT_UNITS.length; i++) {
    let { suffix, divisor } = COMPACT_UNITS[i];
    if (value < divisor) continue;
    // The unit is chosen by the raw magnitude, but ROUNDING can push the result
    // into the next one: 999,950 is under a million, yet at this unit's
    // precision it prints "1000K" — wider than the "1.0M" it becomes a cent
    // later, and read as a thousand thousands. Step up when that happens.
    if (i > 0 && magnitude.div(divisor).toNumber() >= 999.5) {
      ({ suffix, divisor } = COMPACT_UNITS[i - 1]);
    }
    // Scaled with Decimal, not native division: 1575/1000 is a hair under 1.575
    // in binary, so Number#toFixed(2) rounds it DOWN to "1.57" while the
    // arbitrary-precision path gives the "1.58" a reader expects.
    const scaled = magnitude.div(divisor);
    const scaledValue = scaled.toNumber();
    // Keep roughly three significant digits: 1.24M, 12.4M, 124M.
    const decimals = scaledValue < 10 ? 2 : scaledValue < 100 ? 1 : 0;
    // Strip trailing zeros so 1.00M reads "1M" and 1.20M reads "1.2M". Anchored
    // on the decimal point: a bare integer (12000B, past the largest unit) must
    // keep its zeros.
    const text = scaled.toFixed(decimals).replace(/\.(\d*?)0+$/, (_, keep) => (keep ? `.${keep}` : ''));
    return { text, suffix };
  }

  return null;
};

/**
 * Format an amount as a short magnitude for AGGREGATE figures — summary strips,
 * headers, totals — where space is tight and the minor units carry no decision
 * value: 842 → "842", 1575 → "1.58K", 98645 → "98.6K", 1240000 → "1.24M".
 *
 * Deliberately NOT for per-line amounts: an envelope's "98 645 / 100 000" is a
 * number the user compares against their own spending, and "99K / 100K" throws
 * away exactly the digits that make the comparison possible.
 *
 * Precision follows the leading digit rather than a fixed decimal count, so
 * every output is 3-4 significant characters wide regardless of magnitude
 * (a fixed 1 decimal would render 1.6K next to 986.5K, which don't align).
 *
 * @param {Decimal|string|number} amount - Amount to format
 * @param {string} [language] - The app's language, for the decimal separator
 * @returns {string} Compact representation, with a leading '-' for negatives
 */
export const formatCompact = (amount, language) => {
  const decimal = toDecimal(amount);
  const sign = decimal.isNegative() ? '-' : '';
  const magnitude = decimal.abs();
  const parts = compactParts(magnitude);
  if (parts) return `${sign}${localizeDecimalPoint(parts.text, language)}${parts.suffix}`;

  return `${sign}${magnitude.toFixed(0)}`;
};

/**
 * The currency's display symbol, falling back to its code when it has none.
 *
 * @param {string} currencyCode
 * @returns {string}
 */
export const getCurrencySymbol = (currencyCode) => (
  currenciesData[currencyCode]?.symbol ?? currencyCode ?? ''
);

const groupingFormats = new Map();

/**
 * The number format for a language and a number of decimals, built once.
 * `toLocaleString` builds one per call, and a list formats dozens of amounts.
 * Throws when Intl is unavailable or the language tag is junk.
 */
const groupingFormat = (language, decimals) => {
  const key = `${language || ''}:${decimals}`;
  let format = groupingFormats.get(key);
  if (!format) {
    format = new Intl.NumberFormat(language || undefined, {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    groupingFormats.set(key, format);
  }
  return format;
};

/**
 * The app's ONE money formatter.
 *
 * Seven private versions of this used to live in the components that print
 * money, and they disagreed at the edges: some grouped thousands and some did
 * not, some compacted negatives and some printed them in full, one had no "B"
 * rung, one printed "123456.78 USD" with no symbol at all, and one could render
 * "$1000.0K". Every one of those is a figure the user compares against another
 * figure on the same screen.
 *
 * @param {Decimal|string|number} amount
 * @param {string} currencyCode - e.g. 'USD'. Decides both symbol and precision.
 * @param {Object} [options]
 * @param {string} [options.language] - The APP's language, not the device's, so
 *   grouping and decimal separators follow what the user chose in Settings.
 * @param {boolean} [options.compact] - Short magnitudes (`1.24M`) for aggregate
 *   figures in tight space. Never for a per-line amount: "99K / 100K" throws
 *   away the digits that make the comparison possible.
 * @param {boolean} [options.symbol] - Set false for a bare number.
 * @param {boolean} [options.whole] - Without the minor units, for a figure that
 *   is round by nature: an estimate, an example. Never for a recorded amount.
 * @returns {string} e.g. `$1,234.50`, `-֏322.6K`
 */
export const formatMoney = (amount, currencyCode = 'USD', options = {}) => {
  const { language, compact = false, symbol = true, whole = false } = options;
  const decimal = toDecimal(amount);
  const decimals = whole ? 0 : getDecimalPlaces(currencyCode);
  // The sign leads, before the symbol: `${symbol}${signed}` yields "$-12.34".
  // It is read off the amount as printed, so a sliver that rounds away (-0.3
  // in a whole-unit currency) prints "₽0", not "-₽0".
  const sign = decimal.isNegative() && !decimal.toDecimalPlaces(decimals).isZero() ? '-' : '';
  const prefix = symbol ? getCurrencySymbol(currencyCode) : '';
  const magnitude = decimal.abs();

  // Compact only where compacting says something. Below the smallest unit there
  // is no magnitude to shorten, and rounding "500.50" to "501" would drop the
  // minor units from a figure that still has room for them.
  if (compact && magnitude.gte(COMPACT_UNITS[COMPACT_UNITS.length - 1].divisor)) {
    return `${sign}${prefix}${formatCompact(magnitude, language)}`;
  }

  const fixed = magnitude.toFixed(decimals);
  let body = fixed;
  try {
    // Grouped through Intl so a Russian or French user gets their own
    // separators. Fed the already-rounded string so the grouping step cannot
    // reintroduce a floating-point artefact.
    body = groupingFormat(language, decimals).format(Number(fixed));
  } catch {
    // Intl unavailable or the language tag is junk: the fixed string is correct,
    // just ungrouped.
  }
  return `${sign}${prefix}${body}`;
};

/**
 * A compact `formatMoney` taken apart for a figure whose digits roll
 * (`NumberFlow`): the number, what stands around it and the format that prints
 * it. Put together it is the same text.
 *
 * @param {Decimal|string|number} amount
 * @param {string} currencyCode
 * @returns {{ value: number, prefix: string, suffix: string, format: Object }}
 */
export const compactMoneyParts = (amount, currencyCode = 'USD') => {
  const decimal = toDecimal(amount);
  const magnitude = decimal.abs();
  const parts = compactParts(magnitude);
  const decimals = getDecimalPlaces(currencyCode);
  const text = parts ? parts.text : magnitude.toFixed(decimals);
  const digits = parts ? (text.split('.')[1] ?? '').length : decimals;
  const sign = decimal.isNegative() && Number(text) !== 0 ? '-' : '';
  return {
    value: Number(text),
    prefix: `${sign}${getCurrencySymbol(currencyCode)}`,
    suffix: parts ? parts.suffix : '',
    format: { minimumFractionDigits: digits, maximumFractionDigits: digits, useGrouping: !parts },
  };
};

/**
 * How much of a target an actual figure covers, as a whole-number percentage:
 * 150 of 300 → "50%", 250 of 200 → "125%".
 *
 * For the headline figure of a budget row, which answers "how full is this
 * budget?" — so it is deliberately unbounded above: past the target it keeps
 * counting (348%) rather than saturating at 100%, because "over" and "three
 * times over" are not the same news.
 *
 * Whole percent, with one exception: a value that is near but not exactly at
 * the target never prints "100%". 99.6% would round up to a figure that says
 * the budget is exactly used, and 100.4% would round down to one that says it
 * is not over — and the row's colour, which switches at the target, would then
 * disagree with its own number. Those two land on 99% and 101% instead, so
 * "100%" means precisely at target and "over 100" means over.
 *
 * @param {Decimal|string|number} actual - What has been spent.
 * @param {Decimal|string|number} target - What was budgeted.
 * @returns {string|null} Percentage string, or null when the target is not a
 *   positive figure and there is therefore no fraction of it to state.
 */
export const formatFillPercent = (actual, target) => {
  const targetDecimal = toDecimal(target);
  if (!targetDecimal.isFinite() || targetDecimal.lessThanOrEqualTo(0)) {
    return null;
  }

  const exact = toDecimal(actual).dividedBy(targetDecimal).times(100);
  let rounded = exact.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (rounded.equals(100) && !exact.equals(100)) {
    rounded = new Decimal(exact.lessThan(100) ? 99 : 101);
  }
  return `${rounded.toFixed(0)}%`;
};

// Maps a rounding-mode name to the decimal.js rounding constant applied when
// dividing the amount by the step. Amounts are non-negative magnitudes here, so
// ROUND_UP/ROUND_DOWN (away from / toward zero) behave as ceil/floor.
const ROUNDING_MODE_MAP = {
  nearest: Decimal.ROUND_HALF_UP, // nearest multiple, ties up
  up: Decimal.ROUND_UP,           // always up to the next multiple
  down: Decimal.ROUND_DOWN,       // always down to the previous multiple
};

/**
 * Round an amount to a multiple of `step` (e.g. 10, 100, 1000) using the given
 * direction. Used to round the amount of operations created automatically from
 * bank notifications, per the account's rounding setting.
 *
 * With step 100:
 *   mode 'nearest' — 150 → 200, 1216 → 1200 (ties up)
 *   mode 'up'      — 1201 → 1300, 1200 → 1200
 *   mode 'down'    — 1299 → 1200, 1200 → 1200
 *
 * @param {string|number} amount - Amount to round
 * @param {number|string} step - Rounding step. A falsy, non-finite, or
 *   non-positive step returns the amount unchanged (just formatted).
 * @param {'nearest'|'up'|'down'} mode - Rounding direction. Anything unrecognized
 *   (including null/undefined) falls back to 'nearest'.
 * @param {string} currencyCode - Currency code for formatting the result (optional)
 * @returns {string} Rounded amount as string
 */
export const roundToStep = (amount, step, mode = 'nearest', currencyCode = null) => {
  const decimal = toDecimal(amount);
  const stepDecimal = toDecimal(step);

  if (!stepDecimal.isFinite() || stepDecimal.lessThanOrEqualTo(0)) {
    return currencyCode ? formatAmount(decimal, currencyCode) : decimal.toFixed(2);
  }

  const roundingMode = ROUNDING_MODE_MAP[mode] ?? Decimal.ROUND_HALF_UP;

  const rounded = decimal
    .dividedBy(stepDecimal)
    .toDecimalPlaces(0, roundingMode)
    .times(stepDecimal);

  if (currencyCode) {
    return formatAmount(rounded, currencyCode);
  }
  return rounded.toFixed(2);
};

/**
 * Round an amount to the nearest multiple of `step`, ties up. Thin wrapper over
 * {@link roundToStep} with mode 'nearest', kept for backward compatibility.
 *
 * @param {string|number} amount - Amount to round
 * @param {number|string} step - Rounding step
 * @param {string} currencyCode - Currency code for formatting the result (optional)
 * @returns {string} Rounded amount as string
 */
export const roundToNearest = (amount, step, currencyCode = null) =>
  roundToStep(amount, step, 'nearest', currencyCode);

/**
 * Legacy toCents function - kept for backward compatibility
 * Converts amount to smallest unit (cents) as integer
 * @param {string|number} amount - Amount as string or number
 * @param {string} currencyCode - Currency code (optional, defaults to 2 decimals)
 * @returns {number} Amount in smallest unit (integer)
 */
export const toCents = (amount, currencyCode = null) => {
  const decimals = currencyCode ? getDecimalPlaces(currencyCode) : 2;
  const decimal = toDecimal(amount);
  const multiplier = new Decimal(10).pow(decimals);
  return decimal.times(multiplier).round().toNumber();
};

/**
 * Legacy fromCents function - kept for backward compatibility
 * Convert smallest unit to currency string
 * @param {number} cents - Amount in smallest unit
 * @param {number|string} decimalsOrCurrency - Number of decimal places or currency code
 * @returns {string} Amount as string with decimals
 */
export const fromCents = (cents, decimalsOrCurrency = 2) => {
  // For backward compatibility: when a number is passed, always divide by 100 (default cents behavior)
  // and use the number only for formatting
  if (typeof decimalsOrCurrency === 'number') {
    const divisor = new Decimal(100);
    const amount = new Decimal(cents).dividedBy(divisor);
    return amount.toFixed(decimalsOrCurrency);
  }
  
  // When a currency code string is passed, use currency-specific decimal places
  if (typeof decimalsOrCurrency === 'string') {
    const decimals = getDecimalPlaces(decimalsOrCurrency);
    const divisor = new Decimal(10).pow(decimals);
    const amount = new Decimal(cents).dividedBy(divisor);
    return amount.toFixed(decimals);
  }
  
  // Default: divide by 100 and format with 2 decimals
  const divisor = new Decimal(100);
  const amount = new Decimal(cents).dividedBy(divisor);
  return amount.toFixed(2);
};

/**
 * Add two currency amounts
 * @param {string|number} a - First amount
 * @param {string|number} b - Second amount
 * @param {string} currencyCode - Currency code for formatting (optional)
 * @returns {string} Result as string
 */
export const add = (a, b, currencyCode = null) => {
  const decimalA = toDecimal(a);
  const decimalB = toDecimal(b);
  const result = decimalA.plus(decimalB);
  
  if (currencyCode) {
    return formatAmount(result, currencyCode);
  }
  return result.toFixed(2);
};

/**
 * Subtract two currency amounts
 * @param {string|number} a - First amount
 * @param {string|number} b - Second amount (subtracted from a)
 * @param {string} currencyCode - Currency code for formatting (optional)
 * @returns {string} Result as string
 */
export const subtract = (a, b, currencyCode = null) => {
  const decimalA = toDecimal(a);
  const decimalB = toDecimal(b);
  const result = decimalA.minus(decimalB);
  
  if (currencyCode) {
    return formatAmount(result, currencyCode);
  }
  return result.toFixed(2);
};

/**
 * Multiply a currency amount by a factor
 * @param {string|number} amount - Amount to multiply
 * @param {number} factor - Multiplication factor
 * @param {string} currencyCode - Currency code for formatting (optional)
 * @returns {string} Result as string
 */
export const multiply = (amount, factor, currencyCode = null) => {
  const decimal = toDecimal(amount);
  const result = decimal.times(factor);
  
  if (currencyCode) {
    return formatAmount(result, currencyCode);
  }
  return result.toFixed(2);
};

/**
 * Divide a currency amount by a divisor
 * @param {string|number} amount - Amount to divide
 * @param {number} divisor - Division divisor
 * @param {string} currencyCode - Currency code for formatting (optional)
 * @returns {string} Result as string
 */
export const divide = (amount, divisor, currencyCode = null) => {
  if (divisor === 0) {
    throw new Error('Division by zero');
  }
  const decimal = toDecimal(amount);
  const result = decimal.dividedBy(divisor);
  
  if (currencyCode) {
    return formatAmount(result, currencyCode);
  }
  return result.toFixed(2);
};

/**
 * Compare two currency amounts
 * @param {string|number} a - First amount
 * @param {string|number} b - Second amount
 * @returns {number} -1 if a < b, 0 if a === b, 1 if a > b
 */
export const compare = (a, b) => {
  const decimalA = toDecimal(a);
  const decimalB = toDecimal(b);
  return decimalA.comparedTo(decimalB);
};

/**
 * Check if amount is positive
 * @param {string|number} amount
 * @returns {boolean}
 */
export const isPositive = (amount) => {
  return toDecimal(amount).greaterThan(0);
};

/**
 * Whether a user-entered amount is a plain, positive number.
 *
 * Form validation used `parseFloat`, which reads the leading number of any
 * string: "100+" (a calculator entry with a trailing operator) passed as 100,
 * and the save path then formatted the unparseable string to "0.00" — an
 * edited 100 expense was saved as 0. This accepts only digits with at most one
 * decimal point ("100", "100.", ".5", "100.50"), so an unevaluated expression,
 * a sign, an exponent or a comma is never mistaken for an amount. Silent: it
 * is a validator, not a parser, so it does not log the "coerced to 0" warning.
 *
 * @param {string|number|null|undefined} amount
 * @returns {boolean}
 */
export const isPositiveAmount = (amount) => {
  if (amount === null || amount === undefined) return false;
  const s = String(amount).trim();
  if (!/^\d*\.?\d*$/.test(s) || !/\d/.test(s)) return false;
  return new Decimal(s).greaterThan(0);
};

/**
 * Check if amount is negative
 * @param {string|number} amount
 * @returns {boolean}
 */
export const isNegative = (amount) => {
  return toDecimal(amount).lessThan(0);
};

/**
 * Check if amount is zero
 * @param {string|number} amount
 * @returns {boolean}
 */
export const isZero = (amount) => {
  return toDecimal(amount).isZero();
};

/**
 * Get absolute value of amount
 * @param {string|number} amount
 * @param {string} currencyCode - Currency code for formatting (optional)
 * @returns {string}
 */
export const abs = (amount, currencyCode = null) => {
  const result = toDecimal(amount).abs();
  
  if (currencyCode) {
    return formatAmount(result, currencyCode);
  }
  return result.toFixed(2);
};

/**
 * Format amount for display with currency symbol
 * @param {string|number} amount
 * @param {string} currencyCode - Currency code (e.g., 'USD', 'EUR')
 * @param {string} locale - Locale for formatting (default: 'en-US')
 * @returns {string} Formatted string
 */
export const format = (amount, currencyCode = 'USD', locale = 'en-US') => {
  const decimal = toDecimal(amount);
  const num = decimal.toNumber();
  
  try {
    return new Intl.NumberFormat(locale, {
      style: 'currency',
      currency: currencyCode,
    }).format(num);
  } catch (error) {
    // Fallback if Intl is not available or currency code is invalid
    const decimals = getDecimalPlaces(currencyCode);
    return `${currencyCode} ${decimal.toFixed(decimals)}`;
  }
};

/**
 * Parse user input to currency string
 * Handles various input formats and returns normalized string
 * @param {string} input - User input
 * @param {string} currencyCode - Currency code for formatting (optional)
 * @returns {string|null} Normalized amount or null if invalid
 */
export const parseInput = (input, currencyCode = null) => {
  if (!input || typeof input !== 'string') {
    return null;
  }

  // Remove currency symbols, spaces, and other non-numeric characters except . and -
  const cleaned = input.replace(/[^0-9.-]/g, '');

  try {
    const decimal = new Decimal(cleaned);
    
    if (currencyCode) {
      return formatAmount(decimal, currencyCode);
    }
    return decimal.toFixed(2);
  } catch (error) {
    return null;
  }
};

/**
 * Validate currency amount string
 * @param {string|number} amount
 * @returns {boolean}
 */
export const isValid = (amount) => {
  // Reject null, undefined, empty string, and non-numeric strings
  if (amount === null || amount === undefined || amount === '') {
    return false;
  }
  
  // Handle special number cases
  if (typeof amount === 'number') {
    return !isNaN(amount) && isFinite(amount);
  }
  
  // For strings, try to parse and verify it's actually a number
  if (typeof amount === 'string') {
    // Check if string contains only valid number characters
    const cleaned = amount.trim();
    if (cleaned === '' || !/^-?\d*\.?\d+$/.test(cleaned)) {
      return false;
    }
    
    try {
      const decimal = new Decimal(cleaned);
      return decimal.isFinite();
    } catch (error) {
      return false;
    }
  }
  
  return false;
};

/**
 * Get exchange rate between two currencies from offline data
 * @param {string} fromCurrency - Source currency code
 * @param {string} toCurrency - Destination currency code
 * @returns {string|null} Exchange rate as string, or null if not found
 */
export const getExchangeRate = (fromCurrency, toCurrency) => {
  if (!fromCurrency || !toCurrency) {
    return null;
  }

  // Same currency = rate of 1
  if (fromCurrency === toCurrency) {
    return '1.0';
  }

  // Look up rate in offline data
  if (
    exchangeRatesData.rates[fromCurrency] &&
    exchangeRatesData.rates[fromCurrency][toCurrency]
  ) {
    return exchangeRatesData.rates[fromCurrency][toCurrency].toString();
  }

  return null;
};

/**
 * Convert amount from one currency to another
 * @param {string|number} amount - Amount to convert
 * @param {string} fromCurrency - Source currency code
 * @param {string} toCurrency - Destination currency code
 * @param {string|number} customRate - Optional custom exchange rate (if not provided, uses offline data)
 * @returns {string|null} Converted amount as string, or null if conversion failed
 */
export const convertAmount = (amount, fromCurrency, toCurrency, customRate = null) => {
  if (!amount || !fromCurrency || !toCurrency) {
    return null;
  }

  // Same currency = no conversion needed
  if (fromCurrency === toCurrency) {
    return formatAmount(amount, toCurrency);
  }

  // Get exchange rate
  const rate = customRate || getExchangeRate(fromCurrency, toCurrency);
  if (!rate) {
    return null;
  }

  try {
    const amountDecimal = toDecimal(amount);
    const rateDecimal = toDecimal(rate);
    
    if (rateDecimal.lessThanOrEqualTo(0)) {
      return null;
    }

    // Convert: amount * rate
    const result = amountDecimal.times(rateDecimal);
    
    // Format with destination currency's decimal places
    return formatAmount(result, toCurrency);
  } catch (error) {
    return null;
  }
};

/**
 * Calculate the source amount needed to get a specific destination amount
 * @param {string|number} destinationAmount - Desired amount in destination currency
 * @param {string} fromCurrency - Source currency code
 * @param {string} toCurrency - Destination currency code
 * @param {string|number} customRate - Optional custom exchange rate
 * @returns {string|null} Required source amount as string, or null if calculation failed
 */
export const reverseConvert = (destinationAmount, fromCurrency, toCurrency, customRate = null) => {
  if (!destinationAmount || !fromCurrency || !toCurrency) {
    return null;
  }

  // Same currency = no conversion needed
  if (fromCurrency === toCurrency) {
    return formatAmount(destinationAmount, fromCurrency);
  }

  // Get exchange rate
  const rate = customRate || getExchangeRate(fromCurrency, toCurrency);
  if (!rate) {
    return null;
  }

  try {
    const destDecimal = toDecimal(destinationAmount);
    const rateDecimal = toDecimal(rate);
    
    if (rateDecimal.lessThanOrEqualTo(0)) {
      return null;
    }

    // Calculate source amount: destinationAmount / rate
    const result = destDecimal.dividedBy(rateDecimal);
    
    // Format with source currency's decimal places
    return formatAmount(result, fromCurrency);
  } catch (error) {
    return null;
  }
};

/**
 * Invert an exchange rate with decimal precision.
 *
 * Computing `1 / rate` in JavaScript floats loses precision (and violates the
 * decimal.js arithmetic convention used everywhere else here). This does the
 * division with Decimal so a foreign→account rate can be stored as the inverse
 * account→foreign rate without float error.
 *
 * @param {string|number} rate - rate to invert
 * @param {number} [decimals] - exact decimal places to keep. When omitted, 6
 *   (matching the precision used elsewhere for stored exchange rates), widened
 *   to 8 significant digits for a result below 0.1: 1/25445 at a flat 6
 *   decimals is 0.000039, two digits, and an amount recomputed from that rate
 *   moves by about 0.8%.
 * @returns {string|null} the inverted rate as a string, or null when the input
 *   is not a positive, finite number
 */
export const invertRate = (rate, decimals) => {
  try {
    const rateDecimal = toDecimal(rate);
    if (!rateDecimal.isFinite() || rateDecimal.lessThanOrEqualTo(0)) {
      return null;
    }
    const inverse = new Decimal(1).dividedBy(rateDecimal);
    if (decimals !== undefined) return inverse.toFixed(decimals);
    // `e` is the base-10 exponent: -5 for 0.0000393. A result of 0.1 or more
    // already has 6 significant digits at 6 decimals, and keeps that format.
    return inverse.toFixed(inverse.e < -1 ? 8 - inverse.e - 1 : 6);
  } catch (error) {
    return null;
  }
};

/**
 * Validate that an exchange rate is reasonable
 * @param {string|number} rate - Exchange rate to validate
 * @param {string} fromCurrency - Source currency code
 * @param {string} toCurrency - Destination currency code
 * @returns {boolean} True if rate is reasonable
 */
export const isReasonableRate = (rate, fromCurrency, toCurrency) => {
  if (!rate || !fromCurrency || !toCurrency) {
    return false;
  }

  try {
    const rateDecimal = toDecimal(rate);

    // Rate must be positive and finite
    if (!rateDecimal.isFinite() || rateDecimal.lessThanOrEqualTo(0)) {
      return false;
    }

    // Get the expected rate from offline data
    const expectedRate = getExchangeRate(fromCurrency, toCurrency);
    if (!expectedRate) {
      // If we don't have expected rate, just check if it's within a very broad range
      // (between 0.0001 and 10000 to catch obvious errors)
      return rateDecimal.greaterThanOrEqualTo(0.0001) && rateDecimal.lessThanOrEqualTo(10000);
    }

    const expectedDecimal = toDecimal(expectedRate);

    // Allow up to 50% deviation from expected rate (to account for market fluctuations
    // or manual rate adjustments, while still catching obvious mistakes)
    const minAcceptable = expectedDecimal.times(0.5);
    const maxAcceptable = expectedDecimal.times(1.5);

    return rateDecimal.greaterThanOrEqualTo(minAcceptable) && 
           rateDecimal.lessThanOrEqualTo(maxAcceptable);
  } catch (error) {
    return false;
  }
};

/**
 * Get the last update date of exchange rates
 * @returns {string} ISO date string
 */
export const getExchangeRatesLastUpdated = () => {
  return exchangeRatesData.lastUpdated;
};

// In-memory cache of the live rate tables (1-hour TTL). A table is quoted
// against USD and a pair is read off it as a cross rate, so one table serves
// every pair drawn from the same source: the blend for most, a home central
// bank's own table for a pair with a currency in HOME_PROVIDERS (see
// frankfurter.js), so a transfer is converted at the figure its chart shows.
//
// It used to be one table per *source* currency, fetched from that currency's
// own endpoint. Frankfurter rounds each rate to about five significant digits
// in the direction asked for, so a weak base keeps far fewer: AMD → USD arrives
// as 0.00277. Every USD → X rate is at least ~0.3, so the USD table keeps four
// or more digits for every currency, and dividing two of them loses almost
// nothing. It also means a batch converting from five currencies makes one
// request instead of five.
const LIVE_TABLE_BASE = 'USD';
// providers filter ('' for the blend) -> { rates: { CODE: number }, timestamp }
const liveRateTables = new Map();
// providers filter -> in-flight fetch, shared by concurrent callers
const liveTableRequests = new Map();
const CACHE_TTL_MS = 60 * 60 * 1000; // 1 hour
// One URL now, so one timeout is the whole wait. Longer than the 5 s each of the
// two old mirrors got, shorter than the 10 s the pair could cost together.
const FETCH_TIMEOUT_MS = 8000;

// How long the live lookup goes straight to the offline rates once it keeps
// failing outright, instead of trying the network again.
//
// Only a *success* used to be remembered, so with no working connection every
// caller paid the full timeout and a caller that converts in a loop paid it once
// per item. Bank-notification ingestion is exactly that loop, which is how
// opening the notification feed could sit on its spinner for a minute over work
// that needs no network at all (the offline table answers the same question
// immediately). A minute is short enough that a connection coming back is
// picked up almost at once, and long enough that one offline batch pays the
// timeout a couple of times rather than once per item.
const FETCH_FAILURE_BACKOFF_MS = 60 * 1000;

// Consecutive outright failures before the backoff arms. The offline table is a
// bundled snapshot, and a converted amount is written into an operation for
// good — so a single flaky request must not be enough to silently switch a whole
// batch onto stale rates. Two says "the network is down", not "one request lost
// its connection"; a genuine outage still costs two timeouts for the batch
// instead of one per item.
const FETCH_FAILURES_BEFORE_BACKOFF = 2;

// { at, consecutive } for table fetches that got no usable answer, or null
let failedFetch = null;

/**
 * Clear the in-memory exchange rate cache (for testing)
 */
export const clearExchangeRateCache = () => {
  liveRateTables.clear();
  liveTableRequests.clear();
  failedFetch = null;
};

/**
 * Fetch a USD-based rate table, or null when no usable answer came back.
 *
 * Concurrent callers share one request, and the backoff counts the request
 * rather than its callers: a batch that converts five items at once on a single
 * failed fetch has seen one failure, not five, and must not arm the backoff.
 *
 * @param {string} providers - The providers filter, '' for the blend
 * @returns {Promise<Object<string, number>|null>}
 */
const loadLiveRateTable = (providers) => {
  const pending = liveTableRequests.get(providers);
  if (pending) return pending;
  const request = (async () => {
    let rates = null;
    try {
      const rows = await fetchRates(
        { base: LIVE_TABLE_BASE, providers },
        { timeoutMs: FETCH_TIMEOUT_MS },
      );
      const table = { [LIVE_TABLE_BASE]: 1 };
      for (const row of rows) {
        if (row.base === LIVE_TABLE_BASE) table[row.quote] = row.rate;
      }
      // The base alone is not a table: an empty answer is a failed lookup. Not
      // so for a home bank's table, which is empty when the source stops
      // carrying that bank. The answer came, so it is kept: it quotes no pair,
      // and the pair moves on to the blend instead of going offline.
      if (Object.keys(table).length > 1 || providers) rates = table;
    } catch (error) {
      // Likewise a filter the API refuses outright (4xx): the network works,
      // that bank is just not on offer.
      rates = providers && error?.code === 'unsupported' ? { [LIVE_TABLE_BASE]: 1 } : null;
    }
    if (rates) {
      liveRateTables.set(providers, { rates, timestamp: Date.now() });
      failedFetch = null;
    } else {
      failedFetch = {
        at: Date.now(),
        consecutive: (failedFetch ? failedFetch.consecutive : 0) + 1,
      };
    }
    liveTableRequests.delete(providers);
    return rates;
  })();
  liveTableRequests.set(providers, request);
  return request;
};

// Whether the live lookups keep failing outright, so the offline table should
// answer now instead of after another timeout.
const isBackingOff = () => failedFetch !== null
  && failedFetch.consecutive >= FETCH_FAILURES_BEFORE_BACKOFF
  && Date.now() - failedFetch.at < FETCH_FAILURE_BACKOFF_MS;

// A source's table while its cached copy is fresh, or null.
const cachedLiveTable = (providers) => {
  const cached = liveRateTables.get(providers);
  return cached && Date.now() - cached.timestamp < CACHE_TTL_MS ? cached.rates : null;
};

/**
 * The cross rate from → to off a USD-based table, or null when either side is
 * missing from it.
 *
 * @param {Object<string, number>} rates
 * @param {string} fromCurrency
 * @param {string} toCurrency
 * @returns {string|null}
 */
const crossRate = (rates, fromCurrency, toCurrency) => {
  const from = rates[fromCurrency];
  const to = rates[toCurrency];
  if (!(from > 0) || !(to > 0)) return null;
  // Ten significant digits is more than either input carries; it only stops the
  // division from printing a 20-digit tail into the operation's rate field.
  return new Decimal(to).div(from).toSignificantDigits(10).toFixed();
};

/**
 * The central banks' rate for a pair (see fetchLiveExchangeRate), or the
 * offline table's.
 *
 * A pair with a currency in HOME_PROVIDERS is read off its home banks' table,
 * and off the blend when that table does not quote one side of it, or quotes an
 * absurd figure. When the home table cannot be fetched, a blend table already
 * cached still answers, but none is fetched: the network is down for both, and
 * a second timeout would only delay the offline answer.
 */
const fetchCentralBankRate = async (fromCurrency, toCurrency) => {
  const fromCode = fromCurrency.toUpperCase();
  const toCode = toCurrency.toUpperCase();
  const homeProviders = pairProviders(fromCode, toCode);
  let networkDown = false;

  for (const providers of homeProviders ? [homeProviders, ''] : ['']) {
    // A pair the cached table does not quote is a fact about the data, not the
    // network, so it moves on without refetching.
    let rates = cachedLiveTable(providers);
    if (!rates) {
      if (networkDown || isBackingOff()) {
        networkDown = true;
        continue;
      }
      const fetchStartedAt = Date.now();
      rates = await loadLiveRateTable(providers);
      if (!rates) {
        // Say so in the log when the attempt was slow enough for a caller to
        // feel it — a conversion silently waiting on the network is not
        // something the screen that triggered it shows.
        const elapsed = Date.now() - fetchStartedAt;
        if (elapsed >= SLOW_PHASE_MS) {
          console.debug(
            `[perf] currency.rate ${fromCurrency}->${toCurrency} ${elapsed}ms (live lookup failed, using offline rates)`,
          );
        }
        networkDown = true;
        continue;
      }
    }
    const rate = crossRate(rates, fromCode, toCode);
    // A home bank's figure has no median of other banks to outvote a bad day,
    // and its feed has had them (a dollar rate published in the rouble's slot,
    // once in two years). One the offline table calls absurd reads the blend.
    if (rate && (providers === '' || isReasonableRate(rate, fromCode, toCode))) {
      return { rate, source: 'live' };
    }
  }

  // Fallback to offline rates
  const offlineRate = getExchangeRate(fromCurrency, toCurrency);
  if (offlineRate) {
    return { rate: offlineRate, source: 'offline' };
  }

  return { rate: null, source: 'none' };
};

/**
 * Fetch a live exchange rate between two currencies.
 *
 * The market rate as Google shows it (marketRate.js), which is what people
 * swapping currency between themselves agree on, checked against the central
 * banks' live rate (Frankfurter) and used only within a few percent of it.
 * Without a usable market quote, the central banks' rate, then the offline table.
 *
 * @param {string} fromCurrency - Source currency code (e.g., 'USD')
 * @param {string} toCurrency - Destination currency code (e.g., 'EUR')
 * @returns {Promise<{rate: string|null, source: 'live'|'offline'|'none'}>}
 */
export const fetchLiveExchangeRate = async (fromCurrency, toCurrency) => {
  if (!fromCurrency || !toCurrency) {
    return { rate: null, source: 'none' };
  }
  if (fromCurrency === toCurrency) {
    return { rate: '1.0', source: 'live' };
  }

  const fromCode = fromCurrency.toUpperCase();
  const toCode = toCurrency.toUpperCase();
  // Both at once: a slow network costs one wait, not two in a row.
  const [central, market] = await Promise.all([
    fetchCentralBankRate(fromCurrency, toCurrency),
    fetchMarketRate(fromCode, toCode).catch(() => null),
  ]);
  // Used only beside the banks' live figure: the offline table is too old to
  // tell a weekend's bad quote from a real one.
  if (market && central.source === 'live' && isNearReference(market.rate, Number(central.rate))) {
    // Ten significant digits, as crossRate gives: more than the quote carries.
    return { rate: new Decimal(market.rate).toSignificantDigits(10).toFixed(), source: 'live' };
  }
  return central;
};

/**
 * Which source a pair's rates come from on an ordinary day: its home banks'
 * filter when their table quotes both sides, '' (the blend) when it does not or
 * the pair has no home bank, null when that cannot be known now (no table
 * cached and none could be fetched).
 *
 * The rate charts keep a pair's history to this. Unlike fetchLiveExchangeRate
 * it asks only whether the banks quote the pair, not whether today's figure is
 * plausible: one bad day must not move a chart onto the blend for good.
 *
 * @param {string} fromCurrency
 * @param {string} toCurrency
 * @returns {Promise<string|null>}
 */
export const fetchRateSource = async (fromCurrency, toCurrency) => {
  const fromCode = String(fromCurrency).toUpperCase();
  const toCode = String(toCurrency).toUpperCase();
  const providers = pairProviders(fromCode, toCode);
  if (!providers) return '';
  const rates = cachedLiveTable(providers)
    || (isBackingOff() ? null : await loadLiveRateTable(providers));
  if (!rates) return null;
  return rates[fromCode] > 0 && rates[toCode] > 0 ? providers : '';
};
