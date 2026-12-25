import { compare, formatMoney } from '../../services/currency';

/** A movement of money with its sign spelled out both ways: `+$100.00`, `-$42.00`. */
export const signedMoney = (amount, currency, language) => (
  `${compare(amount, '0') > 0 ? '+' : ''}${formatMoney(amount, currency, { language })}`
);
