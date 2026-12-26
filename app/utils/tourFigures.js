import { getDecimalPlaces } from '../services/currency';

/**
 * The example figures of the first-launch tour. They are counted in cups of coffee, so
 * that the same story makes sense in dollars and in drams.
 */

/** Roughly what a cup costs where the currency is spent. */
const COFFEE_PRICE = {
  USD: 4.5, EUR: 3.2, GBP: 3.6, JPY: 480, CNY: 25, AUD: 5.5, CAD: 5.25, CHF: 5.5, INR: 180, KRW: 4500, MXN: 65,
  BRL: 12, ZAR: 38, SGD: 6.5, HKD: 38, SEK: 45, NOK: 49, NZD: 6, RUB: 250, AMD: 1500, THB: 80, TRY: 120, GEL: 9,
};

/**
 * @param {string} currency
 * @param {number} cups How many coffees the thing costs.
 * @param {number} [figures] Significant digits: three read as a receipt, two as a plan.
 * @returns {string} An amount with the currency's own decimals.
 */
export const exampleAmount = (currency, cups, figures = 2) => {
  const value = (COFFEE_PRICE[currency] ?? COFFEE_PRICE.USD) * cups;
  return Number(value.toPrecision(figures)).toFixed(getDecimalPlaces(currency));
};
