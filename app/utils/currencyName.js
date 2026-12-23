import currencies from '../../assets/currencies.json';

/**
 * A currency's name in the app's language. The names live in the translation
 * files (`currency_USD`); the English one from currencies.json stands in where a
 * translation is missing.
 *
 * @param {Function} t the translator from LocalizationContext
 * @param {string} code ISO code
 * @returns {string|undefined} undefined for a code the app does not know
 */
export const getCurrencyName = (t, code) => {
  const fallback = currencies[code]?.name;
  if (!fallback) return undefined;
  const key = `currency_${code}`;
  const translated = t(key);
  // `t` answers a missing key with the key itself.
  return translated && translated !== key ? translated : fallback;
};
