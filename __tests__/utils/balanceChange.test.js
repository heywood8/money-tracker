import { balanceChange } from '../../app/utils/balanceChange';

const record = (day, actual, forecast = null) => ({ day, actual, forecast });

describe('balanceChange', () => {
  const month = [record(1, 1000), record(2, 972.1), record(3, 972.1), record(4, 1894.4)];

  it('compares a day with the one before it and with the first', () => {
    expect(balanceChange(month, 4)).toEqual({ sinceDay: 1, sinceStart: '894.40', inDay: '922.30' });
    expect(balanceChange(month, 2)).toEqual({ sinceDay: 1, sinceStart: '-27.90', inDay: '-27.90' });
  });

  it('subtracts as money, not as floats', () => {
    expect(balanceChange([record(1, 0.1), record(2, 0.3)], 2).inDay).toBe('0.20');
  });

  it('says a day that changed nothing changed nothing', () => {
    expect(balanceChange(month, 3).inDay).toBe('0.00');
  });

  it('has nothing to say on the first day or off the chart', () => {
    expect(balanceChange(month, 1)).toBeNull();
    expect(balanceChange(month, 9)).toBeNull();
    expect(balanceChange([], 1)).toBeNull();
  });

  it('leaves the peak at x = 0 out of it', () => {
    const withPeak = [record(0, 1500), ...month];
    expect(balanceChange(withPeak, 0)).toBeNull();
    expect(balanceChange(withPeak, 1)).toBeNull();
    expect(balanceChange(withPeak, 2).sinceStart).toBe('-27.90');
  });

  it('counts from the first day with a balance', () => {
    const young = [record(1, null), record(2, null), record(3, 500), record(4, 450)];
    expect(balanceChange(young, 3)).toBeNull();
    expect(balanceChange(young, 4)).toEqual({ sinceDay: 3, sinceStart: '-50.00', inDay: '-50.00' });
  });

  it('goes on into the forecast', () => {
    const ahead = [record(1, 1000), record(2, 900, 900), record(3, null, 860)];
    expect(balanceChange(ahead, 3)).toEqual({ sinceDay: 1, sinceStart: '-140.00', inDay: '-40.00' });
  });

  it('names no single day between weekly samples', () => {
    expect(balanceChange([record(1, 100), record(8, 150)], 8, { daily: false }))
      .toEqual({ sinceDay: 1, sinceStart: '50.00', inDay: null });
  });
});
