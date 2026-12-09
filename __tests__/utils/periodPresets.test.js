import { resolvePeriodPreset, matchPeriodPreset, matchPeriodPresets } from '../../app/utils/periodPresets';

// Local-time constructor: months are 0-based.
const day = (y, m, d) => new Date(y, m - 1, d, 15, 30);

describe('resolvePeriodPreset', () => {
  describe('this_month', () => {
    it('spans the first to the last day of the current month', () => {
      expect(resolvePeriodPreset('this_month', day(2026, 12, 9)))
        .toEqual({ startDate: '2026-12-01', endDate: '2026-12-31' });
    });

    it('ends on the 30th in a 30-day month', () => {
      expect(resolvePeriodPreset('this_month', day(2026, 11, 20)))
        .toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' });
    });

    it('ends on the 29th of a leap February', () => {
      expect(resolvePeriodPreset('this_month', day(2028, 2, 10)))
        .toEqual({ startDate: '2028-02-01', endDate: '2028-02-29' });
    });

    it('ends on the 28th of a common February', () => {
      expect(resolvePeriodPreset('this_month', day(2026, 2, 10)))
        .toEqual({ startDate: '2026-02-01', endDate: '2026-02-28' });
    });

    it('is the same on the first and the last day of the month', () => {
      expect(resolvePeriodPreset('this_month', day(2026, 3, 1)))
        .toEqual(resolvePeriodPreset('this_month', day(2026, 3, 31)));
    });
  });

  describe('last_month', () => {
    it('spans the previous calendar month', () => {
      expect(resolvePeriodPreset('last_month', day(2026, 12, 9)))
        .toEqual({ startDate: '2026-11-01', endDate: '2026-11-30' });
    });

    it('rolls January back into December of the previous year', () => {
      expect(resolvePeriodPreset('last_month', day(2026, 1, 15)))
        .toEqual({ startDate: '2025-12-01', endDate: '2025-12-31' });
    });

    it('ends on the 29th when the previous month is a leap February', () => {
      expect(resolvePeriodPreset('last_month', day(2028, 3, 31)))
        .toEqual({ startDate: '2028-02-01', endDate: '2028-02-29' });
    });

    it('does not skip a short month when today is the 31st', () => {
      // 31 May minus one month must be April (30 days), not "31 April" -> 1 May.
      expect(resolvePeriodPreset('last_month', day(2026, 5, 31)))
        .toEqual({ startDate: '2026-04-01', endDate: '2026-04-30' });
    });
  });

  describe('last_30_days', () => {
    it('is thirty calendar days with today included', () => {
      expect(resolvePeriodPreset('last_30_days', day(2026, 12, 9)))
        .toEqual({ startDate: '2026-11-10', endDate: '2026-12-09' });
    });

    it('crosses a year boundary', () => {
      expect(resolvePeriodPreset('last_30_days', day(2026, 1, 10)))
        .toEqual({ startDate: '2025-12-12', endDate: '2026-01-10' });
    });

    it('counts a leap day', () => {
      expect(resolvePeriodPreset('last_30_days', day(2028, 3, 10)))
        .toEqual({ startDate: '2028-02-10', endDate: '2028-03-10' });
    });
  });

  describe('this_year', () => {
    it('spans January 1 to December 31', () => {
      expect(resolvePeriodPreset('this_year', day(2026, 12, 9)))
        .toEqual({ startDate: '2026-01-01', endDate: '2026-12-31' });
    });
  });

  it('returns null for an unknown preset', () => {
    expect(resolvePeriodPreset('last_decade', day(2026, 12, 9))).toBeNull();
  });
});

describe('matchPeriodPreset', () => {
  const today = day(2026, 12, 9);

  it.each(['this_month', 'last_month', 'last_30_days', 'this_year'])(
    'recognises the %s range it resolved',
    (preset) => {
      expect(matchPeriodPreset(resolvePeriodPreset(preset, today), today)).toBe(preset);
    },
  );

  it('returns null for a custom range', () => {
    expect(matchPeriodPreset({ startDate: '2026-10-05', endDate: '2026-10-20' }, today)).toBeNull();
  });

  it('returns null for an empty or half-open range', () => {
    expect(matchPeriodPreset({ startDate: null, endDate: null }, today)).toBeNull();
    expect(matchPeriodPreset({ startDate: '2026-12-01', endDate: null }, today)).toBeNull();
    expect(matchPeriodPreset(null, today)).toBeNull();
  });

  // Spec "Preset range on a later day"
  it('returns null for a preset range that went stale', () => {
    const november = resolvePeriodPreset('this_month', day(2026, 11, 20));
    expect(matchPeriodPreset(november, today)).toBe('last_month');
    expect(matchPeriodPreset(november, day(2027, 1, 5))).toBeNull();
  });

  // On the 30th of a 30-day month "Last 30 days" is the whole calendar month too.
  it('names the calendar preset when "Last 30 days" gives the same range', () => {
    const lastDayOfNovember = day(2026, 11, 30);
    const thirtyDays = resolvePeriodPreset('last_30_days', lastDayOfNovember);
    expect(thirtyDays).toEqual(resolvePeriodPreset('this_month', lastDayOfNovember));
    expect(matchPeriodPreset(thirtyDays, lastDayOfNovember)).toBe('this_month');
  });

  it('lists every preset that gives the range, for the sheet to mark', () => {
    const lastDayOfNovember = day(2026, 11, 30);
    const range = resolvePeriodPreset('last_30_days', lastDayOfNovember);
    expect(matchPeriodPresets(range, lastDayOfNovember)).toEqual(['this_month', 'last_30_days']);
    expect(matchPeriodPresets(resolvePeriodPreset('last_month', today), today)).toEqual(['last_month']);
    expect(matchPeriodPresets({ startDate: '2026-10-05', endDate: '2026-10-20' }, today)).toEqual([]);
    expect(matchPeriodPresets(null, today)).toEqual([]);
  });

  it('keeps "Last 30 days" for the days its range is not a calendar month', () => {
    const range = resolvePeriodPreset('last_30_days', day(2026, 11, 29));
    expect(matchPeriodPreset(range, day(2026, 11, 29))).toBe('last_30_days');
  });

  it('answers for the day it is asked on', () => {
    const range = resolvePeriodPreset('last_30_days', day(2026, 12, 9));
    expect(matchPeriodPreset(range, day(2026, 12, 9))).toBe('last_30_days');
    expect(matchPeriodPreset(range, day(2026, 12, 10))).toBeNull();
  });
});
