import currencies from '../../assets/currencies.json';
import en from '../../assets/i18n/en.json';
import ru from '../../assets/i18n/ru.json';
import { getCurrencyName } from '../../app/utils/currencyName';

// The same lookup LocalizationContext does: a missing key comes back as itself.
const translator = (translations) => (key) => translations[key] || key;

describe('getCurrencyName', () => {
  it('names a currency in the app language', () => {
    expect(getCurrencyName(translator(ru), 'USD')).toBe('Доллар США');
    expect(getCurrencyName(translator(en), 'USD')).toBe('US Dollar');
  });

  it('falls back to the English name when there is no translation', () => {
    expect(getCurrencyName(translator({}), 'AMD')).toBe('Armenian Dram');
    expect(getCurrencyName(() => undefined, 'AMD')).toBe('Armenian Dram');
  });

  it('has no name for a code the app does not know', () => {
    expect(getCurrencyName(translator(en), 'XXX')).toBeUndefined();
    expect(getCurrencyName(translator(en), undefined)).toBeUndefined();
  });

  // The other languages are held to en.json's keys by translationKeyParity.
  it('has a translation key for every currency, with the same English name', () => {
    Object.entries(currencies).forEach(([code, { name }]) => {
      expect([code, en[`currency_${code}`]]).toEqual([code, name]);
    });
  });
});
