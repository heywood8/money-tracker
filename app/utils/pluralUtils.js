/**
 * Which wording a count takes: "1 операция", "2 операции", "5 операций".
 *
 * Written out rather than asked of `Intl.PluralRules`, which Hermes does not
 * ship on Android. Only Russian among the app's languages has more than two
 * forms; the ones with a single form (Chinese, Japanese, Korean) simply repeat
 * it in their translation files. French and Portuguese count zero as singular.
 *
 * @param {string} language - App language code.
 * @param {number} count - A whole number, zero or more.
 * @returns {'one' | 'few' | 'many'}
 */
export const pluralForm = (language, count) => {
  if (language !== 'ru') {
    const isZeroSingular = language === 'fr' || language === 'pt';
    return count === 1 || (count === 0 && isZeroSingular) ? 'one' : 'many';
  }
  const tens = count % 100;
  const units = count % 10;
  if (tens >= 11 && tens <= 14) return 'many';
  if (units === 1) return 'one';
  return units >= 2 && units <= 4 ? 'few' : 'many';
};
