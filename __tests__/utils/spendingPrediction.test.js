import {
  SPENDING_WINDOW_DAYS,
  SHAPE_WEIGHT,
  spendingWindowStart,
  spendingWindowDays,
  forecastHistoryStart,
  forecastSpendingAhead,
  spendingAheadWithDaysLeft,
  computeSpendingPrediction,
  forecastMonthEndBalance,
  dailySpendingRate,
  accountRateRounding,
} from '../../app/utils/spendingPrediction';

describe('spendingPrediction', () => {
  describe('spendingWindowStart', () => {
    it('opens the window 29 days before today, so today makes it 30', () => {
      const start = spendingWindowStart(new Date(2026, 9, 22, 15, 30));
      expect(start).toEqual(new Date(2026, 8, 23));
    });

    it('reaches back across a year boundary', () => {
      expect(spendingWindowStart(new Date(2026, 0, 10))).toEqual(new Date(2025, 11, 12));
    });
  });

  describe('spendingWindowDays', () => {
    const now = new Date(2026, 9, 22, 15, 30);

    it('is the full window when the first operation is unknown', () => {
      expect(spendingWindowDays(now, null)).toBe(SPENDING_WINDOW_DAYS);
    });

    it('is the full window for an account older than the window', () => {
      expect(spendingWindowDays(now, '2024-03-01')).toBe(30);
      expect(spendingWindowDays(now, '2026-09-23')).toBe(30);
    });

    it('shortens to the days since the first operation for a younger account', () => {
      // Oct 13 … Oct 22, both included
      expect(spendingWindowDays(now, '2026-10-13')).toBe(10);
    });

    it('counts today alone when the first operation is today or later', () => {
      expect(spendingWindowDays(now, '2026-10-22')).toBe(1);
      expect(spendingWindowDays(now, '2026-11-05')).toBe(1);
    });

    it('reads the day off an imported timestamp (#773)', () => {
      expect(spendingWindowDays(now, '2026-10-13T10:00:00.000Z')).toBe(10);
    });

    it('ignores an unreadable date rather than dividing by it', () => {
      expect(spendingWindowDays(now, 'not a date')).toBe(30);
    });
  });

  describe('computeSpendingPrediction', () => {
    it('forecasts from the 30-day rate, not from the days elapsed', () => {
      // Rent (2500) landed on the 2nd. Averaged over three days it would forecast
      // 1000 a day for the rest of October; the last 30 days put it at 200.
      const prediction = computeSpendingPrediction({
        monthToDateExpenses: 3000,
        recentExpenses: 6000,
        recentDays: 30,
        selectedYear: 2026,
        selectedMonth: 9,
        now: new Date(2026, 9, 3, 12),
      });

      expect(prediction).toEqual({
        currentSpending: 3000,
        predictedTotal: 3000 + 200 * 28,
        predictedRemaining: 200 * 28,
        dailyAverage: 200,
        // No past months to follow: the rate, every day from today.
        spendingAhead: Array.from({ length: 29 }, (_, i) => 200 * (i + 1)),
        daysElapsed: 3,
        daysInMonth: 31,
        percentElapsed: (3 / 31) * 100,
      });
    });

    it('divides the window by its own length for a young account', () => {
      const prediction = computeSpendingPrediction({
        monthToDateExpenses: 700,
        recentExpenses: 700,
        recentDays: 7,
        selectedYear: 2026,
        selectedMonth: 9,
        now: new Date(2026, 9, 22),
      });

      expect(prediction.dailyAverage).toBe(100);
      expect(prediction.predictedRemaining).toBe(900);
    });

    it('forecasts on the 1st before anything was spent this month', () => {
      const prediction = computeSpendingPrediction({
        monthToDateExpenses: 0,
        recentExpenses: 3000,
        recentDays: 30,
        selectedYear: 2026,
        selectedMonth: 10,
        now: new Date(2026, 10, 1),
      });

      expect(prediction.currentSpending).toBe(0);
      expect(prediction.dailyAverage).toBe(100);
      expect(prediction.predictedTotal).toBe(2900);
    });

    it('has nothing to forecast when nothing was spent at all', () => {
      expect(computeSpendingPrediction({
        monthToDateExpenses: 0,
        recentExpenses: 0,
        recentDays: 30,
        selectedYear: 2026,
        selectedMonth: 9,
        now: new Date(2026, 9, 22),
      })).toBeNull();
    });

    it('leaves nothing remaining on the last day of the month', () => {
      const prediction = computeSpendingPrediction({
        monthToDateExpenses: 4000,
        recentExpenses: 3000,
        recentDays: 30,
        selectedYear: 2026,
        selectedMonth: 9,
        now: new Date(2026, 9, 31),
      });

      expect(prediction.predictedTotal).toBe(4000);
      expect(prediction.predictedRemaining).toBe(0);
    });

    it('waits for the window figures instead of forecasting from stale totals', () => {
      // Arriving from September, the totals on hand are still September's until
      // the running month's load lands.
      expect(computeSpendingPrediction({
        monthToDateExpenses: 45000,
        selectedYear: 2026,
        selectedMonth: 9,
        now: new Date(2026, 9, 3),
      })).toBeNull();
    });

    it.each([
      ['a past month', 2026, 8],
      ['a future month', 2026, 10],
      ['the same month a year back', 2025, 9],
      ['the whole-year view', 2026, null],
    ])('has no forecast for %s', (_label, selectedYear, selectedMonth) => {
      expect(computeSpendingPrediction({
        monthToDateExpenses: 1000,
        recentExpenses: 3000,
        recentDays: 30,
        selectedYear,
        selectedMonth,
        now: new Date(2026, 9, 22),
      })).toBeNull();
    });
  });

  describe('dailySpendingRate', () => {
    it('spreads the window’s spending over its days', () => {
      expect(dailySpendingRate(3000, 30)).toBe(100);
      // A week-old account: 700 over 7 days is 100 a day, not 700 / 30.
      expect(dailySpendingRate(700, 7)).toBe(100);
    });

    it.each([
      ['no window', 500, 0],
      ['an unknown window', 500, null],
      ['an unreadable total', NaN, 30],
    ])('is zero with %s', (_label, recentExpenses, recentDays) => {
      expect(dailySpendingRate(recentExpenses, recentDays)).toBe(0);
    });

    it.each([
      ['nearest', 100, 602200, 20100], // 20 073.33 → 20 100
      ['nearest', 10, 602200, 20070],
      ['up', 100, 602200, 20100],
      ['down', 100, 602200, 20000],
      ['up', 1000, 602200, 21000],
      ['down', 1000, 602200, 20000],
    ])('rounds to the account’s step: %s to %i', (mode, step, spent, expected) => {
      expect(dailySpendingRate(spent, 30, { step, mode })).toBe(expected);
    });

    it('keeps the exact rate with no rounding', () => {
      expect(dailySpendingRate(602200, 30, null)).toBeCloseTo(20073.333);
    });

    it('stays zero with no window, rounding or not', () => {
      expect(dailySpendingRate(500, 0, { step: 100, mode: 'up' })).toBe(0);
    });
  });

  describe('accountRateRounding', () => {
    it('reads the account’s step and direction', () => {
      expect(accountRateRounding({ autoTxnRounding: 100, autoTxnRoundingMode: 'down' }))
        .toEqual({ step: 100, mode: 'down' });
      expect(accountRateRounding({ auto_txn_rounding: 10, auto_txn_rounding_mode: 'up' }))
        .toEqual({ step: 10, mode: 'up' });
    });

    it('defaults the direction to nearest', () => {
      expect(accountRateRounding({ autoTxnRounding: 1000, autoTxnRoundingMode: null }))
        .toEqual({ step: 1000, mode: 'nearest' });
    });

    it.each([[null], [undefined], [{}], [{ autoTxnRounding: 0 }], [{ autoTxnRounding: null }]])(
      'is null for an account that rounds nothing: %p',
      (account) => {
        expect(accountRateRounding(account)).toBeNull();
      },
    );
  });

  describe('forecastHistoryStart', () => {
    it('opens on the 1st, three months back, across a year boundary too', () => {
      expect(forecastHistoryStart(new Date(2026, 11, 25, 15))).toEqual(new Date(2026, 8, 1));
      expect(forecastHistoryStart(new Date(2026, 1, 28))).toEqual(new Date(2025, 10, 1));
    });
  });

  describe('forecastSpendingAhead', () => {
    // 25 December 2026: seven days left, today included. September and November
    // have 30 days, October 31.
    const NOW = new Date(2026, 11, 25, 15);
    const pad = (n) => String(n).padStart(2, '0');
    // A month of 2026 (1-based) spending `daily` on days `from`…`to`, with `extra` on top by day.
    const month = (m, daily, { extra = {}, from = 1, to = new Date(2026, m, 0).getDate() } = {}) => {
      const days = {};
      for (let day = from; day <= to; day++) {
        days[`2026-${pad(m)}-${pad(day)}`] = String(daily + (extra[day] || 0));
      }
      return days;
    };
    const pastMonths = (daily, options) => ({
      ...month(9, daily, options), ...month(10, daily, options), ...month(11, daily, options),
    });
    const ahead = (params) => forecastSpendingAhead({
      dailyAverage: 100, firstActivityDate: '2025-01-01', now: NOW, ...params,
    });
    // What each day costs, off the running totals.
    const perDay = (totals) => totals.map((total, i) => total - (totals[i - 1] ?? 0));
    const blend = (shape, average = 100) => SHAPE_WEIGHT * shape + (1 - SHAPE_WEIGHT) * average;

    it('is the flat rate when every month spends the same every day', () => {
      const totals = ahead({ dailyExpenses: { ...pastMonths(100), ...month(12, 100, { to: 25 }) } });
      expect(totals).toHaveLength(7);
      totals.forEach((total, i) => expect(total).toBeCloseTo(100 * (i + 1)));
    });

    it('puts a bill on the day the past months paid it', () => {
      const dailyExpenses = { ...pastMonths(100, { extra: { 28: 3000 } }), ...month(12, 100, { to: 25 }) };
      const days = perDay(ahead({ dailyExpenses }));
      // 25, 26, 27, then the 28th with the bill.
      expect(days[0]).toBeCloseTo(100);
      expect(days[3]).toBeCloseTo(blend(3100));
      expect(days[4]).toBeCloseTo(100);
    });

    it('averages the past months rather than repeating the last one', () => {
      const dailyExpenses = {
        ...month(9, 100), ...month(10, 100), ...month(11, 100, { extra: { 28: 3000 } }), ...month(12, 100, { to: 25 }),
      };
      expect(perDay(ahead({ dailyExpenses }))[3]).toBeCloseTo(blend((100 + 100 + 3100) / 3));
    });

    it('scales everyday spending by this month’s pace, softened by two weeks of the past', () => {
      // 24 finished days at 150 against 100: (24 × 150 + 14 × 100) / (38 × 100).
      const dailyExpenses = { ...pastMonths(100), ...month(12, 150, { to: 24 }) };
      const pace = (24 * 150 + 14 * 100) / (38 * 100);
      expect(perDay(ahead({ dailyExpenses }))[0]).toBeCloseTo(blend(100 * pace));
    });

    it('does not read a half-spent today as a slow day', () => {
      const elapsed = { ...pastMonths(100), ...month(12, 100, { to: 24 }) };
      expect(ahead({ dailyExpenses: { ...elapsed, '2026-12-25': '1' } })).toEqual(ahead({ dailyExpenses: elapsed }));
    });

    it('keeps the pace, and so the forecast, when one big purchase lands this month', () => {
      const quiet = { ...pastMonths(100), ...month(12, 100, { to: 24 }) };
      const spree = { ...pastMonths(100), ...month(12, 100, { to: 24, extra: { 10: 50000 } }) };
      const [calm, big] = [quiet, spree].map((dailyExpenses) => ahead({ dailyExpenses }).pop());
      // On raw totals the ratio would be about 21; the day counts as two ordinary ones.
      expect(big / calm).toBeLessThan(1.03);
    });

    it('scales no bill by the pace', () => {
      const dailyExpenses = { ...pastMonths(100, { extra: { 28: 3000 } }), ...month(12, 200, { to: 24 }) };
      const [plain, bill] = [perDay(ahead({ dailyExpenses }))[2], perDay(ahead({ dailyExpenses }))[3]];
      // Everyday part of the 28th is capped at two average days (2 × 6000 / 30, or 6100 / 31).
      expect(bill - plain).toBeLessThan(blend(3000, 0) + 200);
    });

    it.each([
      ['a few days early', 22],
      ['today', 25],
    ])('does not forecast a bill already paid %s', (_label, paidOn) => {
      const past = pastMonths(100, { extra: { 28: 3000 } });
      const paid = ahead({ dailyExpenses: { ...past, ...month(12, 100, { to: 25, extra: { [paidOn]: 3000 } }) } });
      const unpaid = ahead({ dailyExpenses: { ...past, ...month(12, 100, { to: 25 }) } });
      // Its weighted share is gone; paying it early nudges the pace up a little.
      expect(unpaid.pop() - paid.pop()).toBeGreaterThan(1900);
      expect(perDay(paid)[3]).toBeLessThan(400);
    });

    it('still expects the bill after an unrelated big purchase', () => {
      const past = pastMonths(100, { extra: { 28: 3000 } });
      const dailyExpenses = { ...past, ...month(12, 100, { to: 25, extra: { 20: 9000 } }) };
      expect(perDay(ahead({ dailyExpenses }))[3]).toBeGreaterThan(2300);
    });

    it('does not take this month’s regular bill for an early one', () => {
      // The same amount on the 5th and the 28th: the one on the 5th settles the 5th.
      const extra = { 5: 3000, 28: 3000 };
      const dailyExpenses = { ...pastMonths(100, { extra }), ...month(12, 100, { to: 25, extra: { 5: 3000 } }) };
      expect(perDay(ahead({ dailyExpenses }))[3]).toBeGreaterThan(2300);
    });

    it('takes the 31st from the months that had one', () => {
      // Only October has a 31st, 150 of everyday spending; the others don't pull it down.
      const dailyExpenses = { ...pastMonths(100, { extra: { 31: 50 } }), ...month(12, 100, { to: 25 }) };
      expect(perDay(ahead({ dailyExpenses })).pop()).toBeCloseTo(blend(150));
    });

    it('moves an end-of-month bill to this month’s own last day', () => {
      // 20 February: the past bills fell on 30 November, 31 December and 31 January.
      const dailyExpenses = {};
      [[2025, 11, 30], [2025, 12, 31], [2026, 1, 31]].forEach(([year, m, length]) => {
        for (let day = 1; day <= length; day++) {
          dailyExpenses[`${year}-${pad(m)}-${pad(day)}`] = day === length ? '3100' : '100';
        }
      });
      for (let day = 1; day <= 20; day++) dailyExpenses[`2026-02-${pad(day)}`] = '100';

      const days = perDay(ahead({ dailyExpenses, now: new Date(2026, 1, 20) }));

      expect(days).toHaveLength(9);
      expect(days[7]).toBeCloseTo(100);
      // The bill once, less the everyday part of its own day.
      expect(days[8]).toBeGreaterThan(blend(2800));
      expect(days[8]).toBeLessThan(blend(3100));
    });

    it('counts a bill once when only some past months had its day', () => {
      // Last days of the month: 30 September, 31 October, 30 November.
      const dailyExpenses = {
        ...month(9, 100, { extra: { 30: 3000 } }),
        ...month(10, 100, { extra: { 31: 3000 } }),
        ...month(11, 100, { extra: { 30: 3000 } }),
        ...month(12, 100, { to: 25 }),
      };
      expect(ahead({ dailyExpenses }).pop()).toBeLessThan(700 + SHAPE_WEIGHT * 3200);
    });

    it('knows a bill paid along with other shopping that day', () => {
      const past = pastMonths(100, { extra: { 28: 3000 } });
      const dailyExpenses = { ...past, ...month(12, 100, { to: 25, extra: { 22: 4100 } }) };
      expect(perDay(ahead({ dailyExpenses }))[3]).toBeLessThan(400);
    });

    it('still tells the bill apart in months with a far bigger payment', () => {
      const past = pastMonths(100, { extra: { 10: 60000, 28: 3000 } });
      const paid = { ...past, ...month(12, 100, { to: 25, extra: { 22: 3000 } }) };
      const unpaid = { ...past, ...month(12, 100, { to: 25 }) };
      expect(ahead({ dailyExpenses: paid }).pop()).toBeLessThan(ahead({ dailyExpenses: unpaid }).pop() - 1500);
    });

    it.each([0.01, 400, 1000000])('knows no amounts of its own: the same habits × %d forecast the same × %d', (scale) => {
      // What counts as a large payment comes from the account's own days, so
      // neither the currency nor how much the user spends may matter.
      const habits = {
        ...pastMonths(100, { extra: { 5: 700, 28: 3000 } }), ...month(12, 130, { to: 25, extra: { 5: 650, 22: 900 } }),
      };
      const scaled = Object.fromEntries(Object.entries(habits).map(([day, spent]) => [day, String(spent * scale)]));
      const totals = ahead({ dailyExpenses: habits });
      ahead({ dailyExpenses: scaled, dailyAverage: 100 * scale })
        .forEach((total, i) => expect(total / scale).toBeCloseTo(totals[i], 6));
    });

    it('draws the large-payment line from each account’s own days', () => {
      // 1000 on the 28th: a bill for who spends 100 a day, an ordinary day at 900.
      // A month at double the usual pace scales the ordinary day, not the bill.
      const next = (daily) => perDay(ahead({
        dailyExpenses: {
          ...pastMonths(daily, { extra: { 28: 1000 - daily } }), ...month(12, daily * 2, { to: 24 }),
        },
        dailyAverage: daily,
      }))[3];
      expect(next(900)).toBeGreaterThan(blend(1500, 900));
      expect(next(100)).toBeLessThan(blend(1200));
    });

    it('counts a month with no spending as one: an account used now and then', () => {
      const dailyExpenses = { ...month(10, 100), ...month(12, 100, { to: 25 }) };
      // Only October spent anything, so the shape is a third of its days.
      expect(perDay(ahead({ dailyExpenses }))[0]).toBeCloseTo(blend(100 / 3));
    });

    it('spends a day no past month had at the plain rate', () => {
      // 30 March after a 28-day February, the only month on record.
      const february = Object.fromEntries(
        Array.from({ length: 28 }, (_, i) => [`2026-02-${pad(i + 1)}`, '40']),
      );
      const totals = ahead({ dailyExpenses: february, firstActivityDate: '2026-02-01', now: new Date(2026, 2, 30) });
      expect(totals).toEqual([100, 200]);
    });

    it('uses the months there are for an account younger than three', () => {
      // Tracked since 15 October: only November is whole.
      const dailyExpenses = {
        ...month(10, 900, { from: 15 }), ...month(11, 100), ...month(12, 100, { to: 25 }),
      };
      expect(ahead({ dailyExpenses, firstActivityDate: '2026-10-15' }).pop()).toBeCloseTo(700);
    });

    it.each([
      ['no daily figures', { dailyExpenses: null }],
      ['an unknown first operation', { firstActivityDate: null }],
      ['an unreadable first operation', { firstActivityDate: 'not a date' }],
      ['no whole month on record', { firstActivityDate: '2026-11-02' }],
      ['nothing spent in the past months', { dailyExpenses: { '2026-12-03': '500' } }],
    ])('runs at the plain rate with %s', (_label, params) => {
      const dailyExpenses = pastMonths(100, { extra: { 28: 3000 } });
      expect(ahead({ dailyExpenses, ...params })).toEqual([100, 200, 300, 400, 500, 600, 700]);
    });

    it('rounds the running totals to the account’s step, not every day', () => {
      const dailyExpenses = { ...pastMonths(130), ...month(12, 130, { to: 25 }) };
      const totals = ahead({ dailyExpenses, dailyAverage: 130, rounding: { step: 100, mode: 'up' } });
      expect(totals).toEqual([200, 300, 400, 600, 700, 800, 1000]);
    });

    it('gives the Graphs a forecast when only the rate rounds away, as the widget has', () => {
      // 1 December, nothing spent yet; 400 a day rounds to 0 at a step of 1000.
      const params = { dailyExpenses: pastMonths(400), firstActivityDate: '2025-01-01', now: new Date(2026, 11, 1, 9) };
      const rounding = { step: 1000, mode: 'nearest' };
      const prediction = computeSpendingPrediction({
        ...params, monthToDateExpenses: 0, recentExpenses: 12000, recentDays: 30, selectedYear: 2026, selectedMonth: 11, rounding,
      });
      expect(prediction.dailyAverage).toBe(0);
      expect(prediction.spendingAhead.pop()).toBe(9000);
    });

    it('is what the Graphs prediction carries', () => {
      const dailyExpenses = { ...pastMonths(100, { extra: { 28: 3000 } }), ...month(12, 100, { to: 25 }) };
      const prediction = computeSpendingPrediction({
        monthToDateExpenses: 2500,
        recentExpenses: 3000,
        recentDays: 30,
        dailyExpenses,
        firstActivityDate: '2025-01-01',
        selectedYear: 2026,
        selectedMonth: 11,
        now: NOW,
      });
      const totals = ahead({ dailyExpenses });
      expect(prediction.spendingAhead).toEqual(totals);
      expect(prediction.predictedTotal).toBeCloseTo(2500 + totals[6] - totals[0]);
    });
  });

  describe('spendingAheadWithDaysLeft', () => {
    it('keeps the totals on the day they were made', () => {
      expect(spendingAheadWithDaysLeft([10, 30, 60], 3)).toEqual([10, 30, 60]);
    });

    it('drops the days gone by since', () => {
      expect(spendingAheadWithDaysLeft([10, 30, 60], 2)).toEqual([20, 50]);
      expect(spendingAheadWithDaysLeft([10, 30, 60], 1)).toEqual([30]);
    });
  });

  describe('forecastMonthEndBalance', () => {
    // An account with no past months to follow, spending `dailyAverage` a day.
    const land = (balance, dailyAverage, now) =>
      forecastMonthEndBalance({ balance, spendingAhead: forecastSpendingAhead({ dailyAverage, now }) });

    it('spends every day from today through the month’s last: the balance on the 1st', () => {
      // 26 October: 6 days of spending (26th to 31st) before 1 November.
      expect(land(1000, 100, new Date(2026, 9, 26, 15))).toBe(400);
    });

    it('keeps a balance in whole hundreds whole when the rate is rounded too', () => {
      // The widget's case: 11 500 on 30 November, 602 200 spent over 30 days.
      const dailyAverage = dailySpendingRate(602200, 30, { step: 100, mode: 'nearest' });
      expect(land(11500, dailyAverage, new Date(2026, 10, 30, 8))).toBe(-8600);
    });

    it('rounds the Graphs prediction’s rate with the account’s rounding', () => {
      const prediction = computeSpendingPrediction({
        monthToDateExpenses: 400,
        recentExpenses: 1550,
        recentDays: 30,
        selectedYear: 2026,
        selectedMonth: 9,
        rounding: { step: 10, mode: 'up' },
        now: new Date(2026, 9, 10),
      });
      expect(prediction.dailyAverage).toBe(60);
      expect(prediction.predictedTotal).toBe(400 + 60 * 21);
    });

    it('still spends one day on the month’s last day', () => {
      expect(land(1234.5, 30, new Date(2026, 1, 28))).toBe(1204.5);
    });

    it('counts two days just after midnight on the 29th of a 30-day month', () => {
      // Regression: the widget showed "30 Nov" and spent one day.
      expect(land(25500, 19847, new Date(2026, 10, 29, 1, 5))).toBe(25500 - 19847 * 2);
    });

    it('goes below zero when the spending outruns the balance', () => {
      expect(land(100, 20, new Date(2026, 3, 20))).toBe(100 - 20 * 11);
    });

    it('stays at the balance with no spending', () => {
      expect(land(50, 0, new Date(2026, 9, 1))).toBe(50);
    });
  });
});
