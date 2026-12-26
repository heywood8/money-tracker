import { fitAmount, isZeroAmount, typeAmountKey, typedAmountValue } from '../../app/utils/keypadAmount';

const type = (keys, decimals = 2) => keys.reduce((amount, key) => typeAmountKey(amount, key, decimals), '');

describe('typeAmountKey', () => {
  it.each([
    [['4', '.', '5', '0'], '4.50'],
    [['0', '5'], '5'],
    [['0', '0'], '0'],
    [['.', '5'], '0.5'],
    [['4', '.', '.', '5'], '4.5'],
    [['4', '.', '5', '0', '9'], '4.50'],
    [['4', '.', '5', 'back', 'back'], '4'],
    [['back'], ''],
  ])('%j', (keys, amount) => {
    expect(type(keys)).toBe(amount);
  });

  it('takes no decimals in a whole-unit currency, and types zeros by the pair', () => {
    expect(type(['1', '5', '00', '.'], 0)).toBe('1500');
    expect(type(['00', '7'], 0)).toBe('7');
  });

  it('stops at a length that still fits', () => {
    expect(type([...'1234567890'])).toBe('123456789');
    expect(type([...'12345678', '00'], 0)).toBe('12345678');
  });
});

describe('typedAmountValue', () => {
  it.each([['', '0'], ['4', '4'], ['4.', '4'], ['0.', '0'], ['4.5', '4.5']])('%j is %s', (typed, value) => {
    expect(typedAmountValue(typed)).toBe(value);
  });
});

describe('fitAmount', () => {
  it.each([
    ['4.50', 0, '4'],
    ['4.50', 2, '4.50'],
    ['4.', 0, '4'],
    ['4.', 2, '4.'],
    ['1500', 2, '1500'],
    ['', 0, ''],
  ])('%j with %i decimals is %j', (amount, decimals, fitted) => {
    expect(fitAmount(amount, decimals)).toBe(fitted);
  });
});

describe('isZeroAmount', () => {
  it('is about the value, not the text', () => {
    expect(['', '0', '0.', '0.00'].every(isZeroAmount)).toBe(true);
    expect(['1', '0.05'].some(isZeroAmount)).toBe(false);
  });
});
