import { computeNetWorthShares } from '../../app/utils/netWorthShares';
import { otherSliceColor, seriesColorForSlot } from '../../app/styles/chartPalette';

const colors = { surface: '#ffffff' };
const rowsOf = (byAccount) => Object.keys(byAccount).map((id) => ({ id }));
const summary = (values) => Object.fromEntries(
  Object.entries(values).map(([id, value]) => [id, { value, movement: null }]),
);
const compute = (values, rows) => {
  const byAccount = summary(values);
  return computeNetWorthShares(byAccount, rows ?? rowsOf(byAccount), colors);
};
const percents = ({ shares }) => Object.fromEntries([...shares].map(([id, { percent }]) => [id, percent]));

describe('computeNetWorthShares', () => {
  it('splits the assets in the order of the rows, one palette slot after another', () => {
    const { segments, shares } = compute({ a: '250.00', b: '750.00' });
    expect(segments).toEqual([
      { key: 'a', color: seriesColorForSlot(0, colors), weight: 250 },
      { key: 'b', color: seriesColorForSlot(1, colors), weight: 750 },
    ]);
    expect(shares.get('a')).toEqual({ percent: '25%', color: seriesColorForSlot(0, colors) });
    expect(shares.get('b').percent).toBe('75%');
  });

  it('leaves debts, empty accounts and unpriceable ones out of the whole', () => {
    const result = compute({ a: '300.00', debt: '-1000.00', empty: '0', lost: null, b: '100.00' });
    expect(percents(result)).toEqual({ a: '75%', b: '25%' });
    expect(result.segments.map(({ key }) => key)).toEqual(['a', 'b']);
  });

  it('never rounds a share to nothing or to everything', () => {
    expect(percents(compute({ a: '10000.00', b: '1.00' }))).toEqual({ a: '99%', b: '<1%' });
  });

  it.each([
    ['one account with money', { a: '10.00', b: '0' }],
    ['no money at all', { a: '-10.00', b: '0' }],
  ])('says nothing about %s', (_label, values) => {
    const { segments, shares } = compute(values);
    expect(segments).toEqual([]);
    expect(shares.size).toBe(0);
  });

  it('has nothing before the summary has landed', () => {
    expect(computeNetWorthShares(null, [{ id: 'a' }], colors).segments).toEqual([]);
  });

  it('folds the smallest past eight into one neutral segment at the end', () => {
    const values = Object.fromEntries(Array.from({ length: 10 }, (_, i) => [`a${i}`, `${(i + 1) * 100}.00`]));
    const { segments, shares } = compute(values);
    expect(segments.map(({ key }) => key)).toEqual(['a2', 'a3', 'a4', 'a5', 'a6', 'a7', 'a8', 'a9', 'other']);
    expect(segments[8]).toEqual({ key: 'other', color: otherSliceColor(colors), weight: 300 });
    expect(shares.get('a0')).toEqual({ percent: '2%', color: otherSliceColor(colors) });
    expect(new Set(segments.map(({ color }) => color)).size).toBe(9);
  });

  it('counts an account without a row towards the whole, in the neutral segment', () => {
    const result = compute({ a: '50.00', b: '30.00', archived: '20.00' }, [{ id: 'a' }, { id: 'b' }]);
    expect(percents(result)).toEqual({ a: '50%', b: '30%' });
    expect(result.segments.map(({ key, weight }) => [key, weight])).toEqual([['a', 50], ['b', 30], ['other', 20]]);
  });

  it('matches numeric ids', () => {
    expect(compute({ 1: '50.00', 2: '50.00' }, [{ id: 1 }, { id: 2 }]).shares.get('1').percent).toBe('50%');
  });
});
