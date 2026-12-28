import { fitChips } from '../../app/utils/fitChips';

describe('fitChips', () => {
  const chips = { widths: [60, 40, 40, 40, 40], moreWidth: 50, gap: 10 };

  it('shows every chip when they fit exactly, without room for "more"', () => {
    expect(fitChips({ ...chips, available: 260 })).toEqual([0, 1, 2, 3, 4]);
  });

  it('gives way to "more" as soon as one chip does not fit', () => {
    // 60 + 40 + 40 with gaps is 160, and "more" with its gap takes 60.
    expect(fitChips({ ...chips, available: 259, selectedIndex: 0 })).toEqual([0, 1, 2]);
    expect(fitChips({ ...chips, available: 220, selectedIndex: 0 })).toEqual([0, 1, 2]);
    expect(fitChips({ ...chips, available: 219, selectedIndex: 0 })).toEqual([0, 1]);
  });

  it('puts a selected chip from the tail in the last place', () => {
    expect(fitChips({ ...chips, available: 220, selectedIndex: 4 })).toEqual([0, 1, 4]);
  });

  it('works with nothing selected', () => {
    expect(fitChips({ ...chips, available: 220 })).toEqual([0, 1, 2]);
  });

  it('does not skip a wide chip to fit a narrower one after it', () => {
    expect(fitChips({ widths: [40, 200, 40], moreWidth: 50, gap: 10, available: 150 })).toEqual([0]);
  });

  it('leaves only "more" when the selected chip does not fit beside it', () => {
    expect(fitChips({ ...chips, available: 100, selectedIndex: 2 })).toEqual([2]);
    expect(fitChips({ ...chips, available: 99, selectedIndex: 2 })).toEqual([]);
  });
});
