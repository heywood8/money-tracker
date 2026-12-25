import { I18nManager } from 'react-native';
import { CURRENCY_ZONES, LANGUAGE_CURRENCY, REGION_CURRENCY } from '../defaults/currencyByPlace';

/**
 * What the phone says about its owner, read on the first launch only: afterwards the
 * app follows what the user chose. Every read can fail or say nothing, and then the
 * answer is English and US dollars.
 */

const FALLBACK_LANGUAGE = 'en';
const FALLBACK_CURRENCY = 'USD';

/**
 * React Native hands over Java's `Locale.toString()` of the phone's first language
 * ("en_US", "zh_CN_#Hans"). `localeIdentifier` is in its types but not in its docs, so
 * Intl, which knows the language of the process, stands behind it.
 */
const deviceLocaleTag = () => {
  try {
    const { localeIdentifier } = I18nManager.getConstants();
    if (localeIdentifier) return String(localeIdentifier);
  } catch {
    // Fall through to Intl.
  }
  try {
    return new Intl.DateTimeFormat().resolvedOptions().locale || '';
  } catch {
    return '';
  }
};

const deviceTimeZone = () => {
  try {
    return new Intl.DateTimeFormat().resolvedOptions().timeZone || '';
  } catch {
    return '';
  }
};

/**
 * @param {string} tag "pt_BR", "zh-Hans-CN", "zh_CN_#Hans", "ru"
 * @returns {{language: string, region: string|null}}
 */
export const parseLocaleTag = (tag) => {
  const [language, ...rest] = String(tag || '').split(/[_-]/);
  return {
    language: language.toLowerCase(),
    region: rest.find((part) => /^[A-Z]{2}$/.test(part)) || null,
  };
};

/**
 * The phone's language, when the app speaks it.
 *
 * @param {string[]} available Language codes the app is translated into.
 */
export const detectLanguage = (available) => {
  const { language } = parseLocaleTag(deviceLocaleTag());
  return available.includes(language) ? language : FALLBACK_LANGUAGE;
};

/**
 * The currency the user most likely pays in. Where the phone is outranks what it is
 * set to: a phone in Yerevan is often in English and says it is American.
 *
 * @param {Object} [device] What the phone says; read from it unless given.
 * @returns {string} ISO 4217 code of a currency the app has.
 */
export const guessCurrency = ({ timeZone = deviceTimeZone(), localeTag = deviceLocaleTag() } = {}) => {
  const byZone = Object.keys(CURRENCY_ZONES).find((code) => CURRENCY_ZONES[code].includes(timeZone));
  if (byZone) return byZone;
  // The rest of Europe has currencies the app lacks, and the euro is the nearest one.
  if (timeZone.startsWith('Europe/')) return 'EUR';
  const { language, region } = parseLocaleTag(localeTag);
  return REGION_CURRENCY[region] || LANGUAGE_CURRENCY[language] || FALLBACK_CURRENCY;
};
