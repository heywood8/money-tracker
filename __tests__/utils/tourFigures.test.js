import currencies from '../../assets/currencies.json';
import { getDecimalPlaces } from '../../app/services/currency';
import { exampleAmount } from '../../app/utils/tourFigures';

describe('exampleAmount', () => {
  it.each([
    ['USD', 1, 2, '4.50'],
    ['USD', 8.3, 3, '37.40'],
    ['USD', 90, 2, '410.00'],
    ['RUB', 8.3, 3, '2080'],
    ['AMD', 600, 2, '900000'],
    ['JPY', 1, 2, '480'],
  ])('%s, %d cups', (currency, cups, figures, amount) => {
    expect(exampleAmount(currency, cups, figures)).toBe(amount);
  });

  it('knows a price in every currency of the app, with the decimals it keeps', () => {
    Object.keys(currencies).forEach((currency) => {
      const amount = exampleAmount(currency, 1);
      const decimals = getDecimalPlaces(currency);
      expect(amount).toMatch(decimals === 0 ? /^[1-9]\d*$/ : new RegExp(`^\\d+\\.\\d{${decimals}}$`));
      // The fallback is the price in dollars, which no other currency shares.
      if (currency !== 'USD') expect(amount).not.toBe('4.50');
    });
  });
});
