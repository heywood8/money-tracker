/**
 * Typing an amount on a keypad of digits, one key at a time. The amount is the text
 * typed so far ("", "4", "4.5"), and a key that cannot be typed leaves it as it was.
 */

// Enough for any balance in any currency the app has, and still one line on a phone.
const MAX_WHOLE_DIGITS = 9;

export const KEY_BACK = 'back';
export const KEY_POINT = '.';

/**
 * @param {string} amount
 * @param {string} key A digit, "00", `KEY_POINT` or `KEY_BACK`.
 * @param {number} decimals How many the currency keeps.
 * @returns {string}
 */
export const typeAmountKey = (amount, key, decimals) => {
  if (key === KEY_BACK) return amount.slice(0, -1);
  if (key === KEY_POINT) {
    if (decimals === 0 || amount.includes('.')) return amount;
    return `${amount || '0'}.`;
  }

  const [whole, fraction] = amount.split('.');
  if (fraction !== undefined) return `${whole}.${(fraction + key).slice(0, decimals)}`;
  // Leading zeros say nothing: "0" then "5" is "5".
  const next = (whole + key).replace(/^0+(?=\d)/, '');
  return next.length > MAX_WHOLE_DIGITS ? amount : next;
};

/** The typed text as an amount to store: "" is "0", "4." is "4". */
export const typedAmountValue = (amount) => (amount || '0').replace(/\.$/, '');

/** What is left of a typed amount in a currency that keeps `decimals`. */
export const fitAmount = (amount, decimals) => {
  const [whole, fraction] = amount.split('.');
  if (fraction === undefined) return amount;
  return decimals === 0 ? whole : `${whole}.${fraction.slice(0, decimals)}`;
};

export const isZeroAmount = (amount) => !/[1-9]/.test(amount);
