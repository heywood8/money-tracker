import { I18nManager } from 'react-native';
import currencies from '../../assets/currencies.json';
import { availableLanguages } from '../../app/contexts/LocalizationContext';
import { CURRENCY_ZONES, LANGUAGE_CURRENCY, REGION_CURRENCY } from '../../app/defaults/currencyByPlace';
import { detectLanguage, guessCurrency, parseLocaleTag } from '../../app/utils/deviceLocale';

const setDeviceLocale = (localeIdentifier) => {
  jest.spyOn(I18nManager, 'getConstants').mockReturnValue({ isRTL: false, localeIdentifier });
};

afterEach(() => jest.restoreAllMocks());

describe('parseLocaleTag', () => {
  it.each([
    ['en_US', 'en', 'US'],
    ['pt-BR', 'pt', 'BR'],
    ['zh_CN_#Hans', 'zh', 'CN'],
    ['zh-Hans-CN', 'zh', 'CN'],
    ['ru', 'ru', null],
    ['es_419', 'es', null],
    ['', '', null],
    [undefined, '', null],
  ])('%s', (tag, language, region) => {
    expect(parseLocaleTag(tag)).toEqual({ language, region });
  });
});

describe('detectLanguage', () => {
  it('speaks the language of the phone when the app knows it', () => {
    setDeviceLocale('hy_AM');
    expect(detectLanguage(['en', 'hy'])).toBe('hy');
  });

  it('falls back to English for a language it does not know', () => {
    setDeviceLocale('ka_GE');
    expect(detectLanguage(['en', 'hy'])).toBe('en');
  });

  it('asks Intl when React Native does not name the locale', () => {
    setDeviceLocale(undefined);
    jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => ({ resolvedOptions: () => ({ locale: 'fr-FR' }) }));
    expect(detectLanguage(['en', 'fr'])).toBe('fr');
  });

  it('survives a phone that says nothing at all', () => {
    jest.spyOn(I18nManager, 'getConstants').mockImplementation(() => { throw new Error('no native module'); });
    jest.spyOn(Intl, 'DateTimeFormat').mockImplementation(() => { throw new Error('no Intl'); });
    expect(detectLanguage(['en', 'fr'])).toBe('en');
    expect(guessCurrency()).toBe('USD');
  });
});

describe('guessCurrency', () => {
  it.each([
    // A phone in Yerevan set to American English still pays in drams.
    ['Asia/Yerevan', 'en_US', 'AMD'],
    ['Asia/Tomsk', 'ru_RU', 'RUB'],
    ['America/Toronto', 'fr_CA', 'CAD'],
    ['Europe/Zurich', 'de_CH', 'CHF'],
    // Not a currency the app has: the euro is the nearest.
    ['Europe/Warsaw', 'en_US', 'EUR'],
    // The zone says nothing the app can use, so the country does.
    ['Asia/Dubai', 'en_GB', 'GBP'],
    ['UTC', 'pt_BR', 'BRL'],
    // No country either: the language.
    ['', 'ja', 'JPY'],
    ['', 'ka_AZ', 'USD'],
    ['', '', 'USD'],
  ])('%s with %s is %s', (timeZone, localeTag, currency) => {
    expect(guessCurrency({ timeZone, localeTag })).toBe(currency);
  });
});

describe('currencyByPlace', () => {
  it('only names currencies the app has', () => {
    const named = [...Object.keys(CURRENCY_ZONES), ...Object.values(REGION_CURRENCY), ...Object.values(LANGUAGE_CURRENCY)];
    expect(named.filter((code) => !currencies[code])).toEqual([]);
  });

  it('puts every currency of the app somewhere, and every zone in one place', () => {
    expect(Object.keys(CURRENCY_ZONES).sort()).toEqual(Object.keys(currencies).sort());
    const zones = Object.values(CURRENCY_ZONES).flat();
    expect(new Set(zones).size).toBe(zones.length);
  });

  it('spells the zones the way the system does', () => {
    const unknown = Object.values(CURRENCY_ZONES).flat().filter((timeZone) => {
      try {
        return !new Intl.DateTimeFormat('en', { timeZone });
      } catch {
        return true;
      }
    });
    expect(unknown).toEqual([]);
  });

  it('has a currency for every language of the app', () => {
    expect(availableLanguages.filter((language) => !LANGUAGE_CURRENCY[language])).toEqual([]);
  });
});
