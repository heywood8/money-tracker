import { compare, formatMoney } from '../../services/currency';

/**
 * A movement of money with its sign spelled out both ways: `+$100.00`, `-$42.00`.
 * `options` are formatMoney's.
 */
export const signedMoney = (amount, currency, language, options = {}) => (
  `${compare(amount, '0') > 0 ? '+' : ''}${formatMoney(amount, currency, { ...options, language })}`
);
