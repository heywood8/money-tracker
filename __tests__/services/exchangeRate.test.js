import {
  fetchLiveExchangeRate, fetchRateSource, clearExchangeRateCache, getExchangeRate,
} from '../../app/services/currency';
import { fetchMarketRate } from '../../app/services/marketRate';

// We need to mock the exchange-rates.json import used by getExchangeRate
jest.mock('../../assets/exchange-rates.json', () => ({
  lastUpdated: '2025-01-26',
  rates: {
    USD: { EUR: 0.92, GBP: 0.79 },
    EUR: { USD: 1.09 },
    RUB: { AMD: 4.35 },
  },
}));

jest.mock('../../assets/currencies.json', () => ({
  USD: { symbol: '$', decimal_digits: 2 },
  EUR: { symbol: '€', decimal_digits: 2 },
  GBP: { symbol: '£', decimal_digits: 2 },
}));

// The live table as Frankfurter v2 returns it: one row per quote, all off USD.
const usdTable = (quotes) => ({
  ok: true,
  status: 200,
  json: () => Promise.resolve(
    Object.entries(quotes).map(([quote, rate]) => ({ date: '2026-10-23', base: 'USD', quote, rate })),
  ),
});

describe('fetchLiveExchangeRate', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    clearExchangeRateCache();
    global.fetch = jest.fn();
  });

  afterEach(() => {
    jest.useRealTimers();
    delete global.fetch;
  });

  it('returns rate 1.0 for same currency', async () => {
    const result = await fetchLiveExchangeRate('USD', 'USD');
    expect(result).toEqual({ rate: '1.0', source: 'live' });
    expect(global.fetch).not.toHaveBeenCalled();
  });

  it('returns none for null inputs', async () => {
    expect(await fetchLiveExchangeRate(null, 'EUR')).toEqual({ rate: null, source: 'none' });
    expect(await fetchLiveExchangeRate('USD', null)).toEqual({ rate: null, source: 'none' });
    expect(await fetchLiveExchangeRate(null, null)).toEqual({ rate: null, source: 'none' });
  });

  // Regression: a RUB → AMD transfer sat on the add button's spinner for good.
  // The headers had come and the body never did, and every later lookup joined
  // the same dead request.
  it('answers offline when the body never comes, and asks anew next time', async () => {
    global.fetch.mockResolvedValueOnce({ ok: true, status: 200, json: () => new Promise(() => {}) });

    const lookup = fetchLiveExchangeRate('RUB', 'AMD');
    await jest.advanceTimersByTimeAsync(8000);
    await expect(lookup).resolves.toEqual({ rate: getExchangeRate('RUB', 'AMD'), source: 'offline' });

    global.fetch.mockResolvedValueOnce(usdTable({ RUB: 80, AMD: 360 }));
    await expect(fetchLiveExchangeRate('RUB', 'AMD')).resolves.toEqual({ rate: '4.5', source: 'live' });
  });

  it('fetches the USD-based live table from Frankfurter', async () => {
    global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93, GBP: 0.8 }));

    const result = await fetchLiveExchangeRate('USD', 'EUR');

    expect(result).toEqual({ rate: '0.93', source: 'live' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
    expect(global.fetch.mock.calls[0][0]).toBe('https://api.frankfurter.dev/v2/rates?base=USD');
  });

  it('reads a pair without USD as a cross rate off a USD table', async () => {
    global.fetch.mockResolvedValueOnce(usdTable({ GBP: 0.8, EUR: 0.93 }));

    const result = await fetchLiveExchangeRate('GBP', 'EUR');

    expect(result.source).toBe('live');
    expect(Number(result.rate)).toBeCloseTo(0.93 / 0.8, 8);
    // Still one request: the base of the conversion does not pick the URL.
    expect(global.fetch.mock.calls[0][0]).toContain('base=USD');
  });

  it('keeps the precision a weak-to-strong pair loses when asked directly', async () => {
    // Regression guard: Frankfurter rounds AMD → USD to 0.00277 when AMD is the
    // base. Read off the USD table it keeps the digits a large transfer needs.
    global.fetch.mockResolvedValueOnce(usdTable({ AMD: 361.0 }));

    const result = await fetchLiveExchangeRate('AMD', 'USD');

    expect(result).toEqual({ rate: '0.002770083102', source: 'live' });
  });

  describe('home central banks', () => {
    const urlOf = (call) => global.fetch.mock.calls[call][0];
    const BLEND_URL = 'https://api.frankfurter.dev/v2/rates?base=USD';

    it('reads a pair of two home-bank currencies off both banks', async () => {
      global.fetch.mockResolvedValueOnce(usdTable({ RUB: 80.81, AMD: 361.24 }));

      const result = await fetchLiveExchangeRate('RUB', 'AMD');

      expect(global.fetch).toHaveBeenCalledTimes(1);
      expect(urlOf(0)).toBe(`${BLEND_URL}&providers=CBA%2CCBR`);
      expect(result.source).toBe('live');
      expect(Number(result.rate)).toBeCloseTo(361.24 / 80.81, 8);
    });

    it('asks only the bank of the one side that has one', async () => {
      global.fetch.mockResolvedValueOnce(usdTable({ RUB: 81.13 }));

      expect(await fetchLiveExchangeRate('USD', 'RUB')).toEqual({ rate: '81.13', source: 'live' });
      expect(urlOf(0)).toBe(`${BLEND_URL}&providers=CBR`);
    });

    it('keeps one table per source and serves each from its own cache', async () => {
      global.fetch
        .mockResolvedValueOnce(usdTable({ RUB: 81.13, EUR: 0.9 }))
        .mockResolvedValueOnce(usdTable({ EUR: 0.93 }));

      expect((await fetchLiveExchangeRate('EUR', 'RUB')).source).toBe('live');
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.93', source: 'live' });
      expect((await fetchLiveExchangeRate('RUB', 'USD')).source).toBe('live');
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.93', source: 'live' });
      expect(global.fetch).toHaveBeenCalledTimes(2);
      expect(urlOf(1)).toBe(BLEND_URL);
    });

    it('reads the blend when the home banks do not quote the other side', async () => {
      global.fetch
        .mockResolvedValueOnce(usdTable({ AMD: 361.14 })) // CBA, no THB
        .mockResolvedValueOnce(usdTable({ AMD: 360.98, THB: 33.7 }));

      const result = await fetchLiveExchangeRate('AMD', 'THB');

      expect(Number(result.rate)).toBeCloseTo(33.7 / 360.98, 8);
      expect(urlOf(1)).toBe(BLEND_URL);
    });

    it('reads the blend, not the offline table, when the source stops carrying a bank', async () => {
      global.fetch
        .mockResolvedValueOnce(usdTable({})) // a filter naming no bank it has
        .mockResolvedValueOnce(usdTable({ RUB: 81.52 }));

      expect(await fetchLiveExchangeRate('USD', 'RUB')).toEqual({ rate: '81.52', source: 'live' });
      // The empty answer is kept like any other: no second request for it.
      expect((await fetchLiveExchangeRate('RUB', 'USD')).source).toBe('live');
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('reads the blend when the API refuses a bank outright', async () => {
      global.fetch
        .mockResolvedValueOnce({ ok: false, status: 400 })
        .mockResolvedValueOnce(usdTable({ RUB: 81.52 }));

      expect(await fetchLiveExchangeRate('USD', 'RUB')).toEqual({ rate: '81.52', source: 'live' });
    });

    it('reads the blend when a home bank publishes an absurd figure', async () => {
      // Regression guard: the Central Bank of Armenia once published its dollar
      // rate in the rouble's slot, which put RUB → AMD at ~367 for the day.
      global.fetch
        .mockResolvedValueOnce(usdTable({ RUB: 1.0, AMD: 367.74 }))
        .mockResolvedValueOnce(usdTable({ RUB: 81.52, AMD: 360.98 }));

      const result = await fetchLiveExchangeRate('RUB', 'AMD');

      expect(Number(result.rate)).toBeCloseTo(360.98 / 81.52, 8);
      expect(urlOf(1)).toBe(BLEND_URL);
    });

    it('goes offline, without a second request, when the home table cannot be fetched', async () => {
      global.fetch.mockRejectedValueOnce(new Error('Network error'));

      expect(await fetchLiveExchangeRate('RUB', 'AMD')).toEqual({ rate: '4.35', source: 'offline' });
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('still answers from a cached blend table when the home table cannot be fetched', async () => {
      global.fetch
        .mockResolvedValueOnce(usdTable({ EUR: 0.93, RUB: 81.52 }))
        .mockRejectedValueOnce(new Error('Network error'));
      await fetchLiveExchangeRate('USD', 'EUR'); // the blend, cached

      expect(await fetchLiveExchangeRate('USD', 'RUB')).toEqual({ rate: '81.52', source: 'live' });
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });
  });

  describe('market rate', () => {
    it('answers with the market rate, checked against the central banks', async () => {
      global.fetch.mockResolvedValueOnce(usdTable({ RUB: 80.81, AMD: 361.24 }));
      fetchMarketRate.mockResolvedValueOnce({ rate: 4.4682892989, at: 1 });

      expect(await fetchLiveExchangeRate('RUB', 'AMD')).toEqual({ rate: '4.468289299', source: 'live' });
      // Asked alongside the banks, not after them.
      expect(fetchMarketRate).toHaveBeenCalledWith('RUB', 'AMD');
    });

    it('drops a market quote more than 3% from the banks’ rate', async () => {
      // Regression guard: Google's weekend RUB → AMD read 4.04 against 4.35.
      global.fetch.mockResolvedValueOnce(usdTable({ RUB: 81.13, AMD: 352.9 }));
      fetchMarketRate.mockResolvedValueOnce({ rate: 4.0433, at: 1 });

      expect(Number((await fetchLiveExchangeRate('RUB', 'AMD')).rate)).toBeCloseTo(352.9 / 81.13, 8);
    });

    it('keeps the central banks’ rate when there is no usable market quote', async () => {
      global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93 }));
      fetchMarketRate.mockResolvedValueOnce(null);

      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.93', source: 'live' });
    });

    it('does not use a market quote it cannot check against the banks', async () => {
      // The offline table is too old to tell a weekend's bad quote from a real one.
      global.fetch.mockRejectedValue(new Error('Network error'));
      fetchMarketRate.mockResolvedValueOnce({ rate: 4.47, at: 1 });

      expect(await fetchLiveExchangeRate('RUB', 'AMD')).toEqual({ rate: '4.35', source: 'offline' });
    });
  });

  describe('fetchRateSource', () => {
    it('names the home banks when their table quotes both sides', async () => {
      global.fetch.mockResolvedValueOnce(usdTable({ RUB: 80.81, AMD: 361.24 }));

      await expect(fetchRateSource('RUB', 'AMD')).resolves.toBe('CBA,CBR');
    });

    it('answers the blend for a pair the home banks do not quote, or that has none', async () => {
      global.fetch.mockResolvedValueOnce(usdTable({ AMD: 361.14 }));

      await expect(fetchRateSource('AMD', 'THB')).resolves.toBe('');
      await expect(fetchRateSource('USD', 'EUR')).resolves.toBe('');
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });

    it('keeps the home banks on a day their figure is absurd', async () => {
      // A chart must not move to the blend for good over one bad day.
      global.fetch.mockResolvedValueOnce(usdTable({ RUB: 1.0, AMD: 367.74 }));

      await expect(fetchRateSource('RUB', 'AMD')).resolves.toBe('CBA,CBR');
    });

    it('does not know when no table can be had', async () => {
      global.fetch.mockRejectedValueOnce(new Error('Network error'));

      await expect(fetchRateSource('USD', 'RUB')).resolves.toBeNull();
    });

    it('shares the table the conversions read', async () => {
      global.fetch.mockResolvedValueOnce(usdTable({ RUB: 81.13 }));
      await fetchLiveExchangeRate('USD', 'RUB');

      await expect(fetchRateSource('RUB', 'USD')).resolves.toBe('CBR');
      expect(global.fetch).toHaveBeenCalledTimes(1);
    });
  });

  it('falls back to the offline rate when the API fails', async () => {
    global.fetch.mockRejectedValueOnce(new Error('Network error'));

    const result = await fetchLiveExchangeRate('USD', 'EUR');

    expect(result).toEqual({ rate: '0.92', source: 'offline' });
  });

  it('returns none when the API fails and no offline rate exists', async () => {
    global.fetch.mockRejectedValueOnce(new Error('Network error'));

    const result = await fetchLiveExchangeRate('USD', 'JPY');

    expect(result).toEqual({ rate: null, source: 'none' });
  });

  it('falls back to offline rates on a non-ok HTTP response', async () => {
    global.fetch.mockResolvedValueOnce({ ok: false, status: 503 });

    expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.92', source: 'offline' });
  });

  it('treats a response that is not a rate list as a failed lookup', async () => {
    global.fetch.mockResolvedValueOnce({ ok: true, status: 200, json: () => Promise.resolve({ usd: { eur: 0.93 } }) });

    expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.92', source: 'offline' });
  });

  it('uses cache on subsequent calls, whatever the pair', async () => {
    global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93, GBP: 0.8 }));

    expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.93', source: 'live' });
    expect(await fetchLiveExchangeRate('USD', 'GBP')).toEqual({ rate: '0.8', source: 'live' });
    expect((await fetchLiveExchangeRate('EUR', 'GBP')).source).toBe('live');
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('refetches once the cached table is an hour old', async () => {
    global.fetch
      .mockResolvedValueOnce(usdTable({ EUR: 0.93 }))
      .mockResolvedValueOnce(usdTable({ EUR: 0.95 }));

    await fetchLiveExchangeRate('USD', 'EUR');
    jest.advanceTimersByTime(60 * 60 * 1000 + 1);

    expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.95', source: 'live' });
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('shares one request between concurrent callers', async () => {
    global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93, GBP: 0.8 }));

    const [eur, gbp] = await Promise.all([
      fetchLiveExchangeRate('USD', 'EUR'),
      fetchLiveExchangeRate('USD', 'GBP'),
    ]);

    expect(eur).toEqual({ rate: '0.93', source: 'live' });
    expect(gbp).toEqual({ rate: '0.8', source: 'live' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  it('clears cache with clearExchangeRateCache', async () => {
    global.fetch.mockResolvedValue(usdTable({ EUR: 0.93 }));

    await fetchLiveExchangeRate('USD', 'EUR');
    expect(global.fetch).toHaveBeenCalledTimes(1);

    clearExchangeRateCache();

    await fetchLiveExchangeRate('USD', 'EUR');
    expect(global.fetch).toHaveBeenCalledTimes(2);
  });

  it('falls back to the offline rate when the table does not quote the pair', async () => {
    global.fetch.mockResolvedValueOnce(usdTable({ GBP: 0.8 })); // No EUR

    expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.92', source: 'offline' });
    // The table loaded, so the next pair it does quote is answered from cache.
    expect(await fetchLiveExchangeRate('USD', 'GBP')).toEqual({ rate: '0.8', source: 'live' });
    expect(global.fetch).toHaveBeenCalledTimes(1);
  });

  describe('failed-lookup backoff', () => {
    // Regression: only successes were remembered, so with no working connection
    // every call paid the full timeout. Bank-notification ingestion converts in
    // a loop, which turned an offline batch into minutes of waiting for an
    // answer the bundled offline table already had.
    const failOnce = () => {
      global.fetch.mockRejectedValueOnce(new Error('Network error'));
    };

    it('still retries the network after a single failure', async () => {
      // One flaky request must not switch a batch onto the bundled offline
      // snapshot: the converted amount is written into an operation for good.
      failOnce();
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.92', source: 'offline' });
      expect(global.fetch).toHaveBeenCalledTimes(1);

      global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93 }));
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.93', source: 'live' });
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('counts one failed request once, however many callers shared it', async () => {
      failOnce();
      await Promise.all([
        fetchLiveExchangeRate('USD', 'EUR'),
        fetchLiveExchangeRate('USD', 'GBP'),
        fetchLiveExchangeRate('EUR', 'USD'),
      ]);
      expect(global.fetch).toHaveBeenCalledTimes(1);

      // Three callers, one failure: the backoff is not armed yet.
      global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93 }));
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.93', source: 'live' });
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('skips the network once the lookups have failed twice in a row', async () => {
      failOnce();
      await fetchLiveExchangeRate('USD', 'EUR');
      failOnce();
      await fetchLiveExchangeRate('USD', 'EUR');
      expect(global.fetch).toHaveBeenCalledTimes(2);

      // Third call answers from the offline table without touching the network.
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.92', source: 'offline' });
      // …and so does any other pair, since one table serves them all.
      expect(await fetchLiveExchangeRate('USD', 'GBP')).toEqual({ rate: '0.79', source: 'offline' });
      expect(await fetchLiveExchangeRate('EUR', 'USD')).toEqual({ rate: '1.09', source: 'offline' });
      expect(global.fetch).toHaveBeenCalledTimes(2);
    });

    it('tries the network again once the backoff window has passed', async () => {
      failOnce();
      await fetchLiveExchangeRate('USD', 'EUR');
      failOnce();
      await fetchLiveExchangeRate('USD', 'EUR');
      expect(global.fetch).toHaveBeenCalledTimes(2);

      jest.advanceTimersByTime(60 * 1000 + 1);

      global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93 }));
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.93', source: 'live' });
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });

    it('does not back off when the table loaded but simply lacks the pair', async () => {
      // A table that answered is not a failed lookup — the missing pair is a
      // fact about the data, not the network.
      global.fetch.mockResolvedValueOnce(usdTable({ GBP: 0.8 }));
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.92', source: 'offline' });

      jest.advanceTimersByTime(60 * 60 * 1000 + 1);
      global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93 }));
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.93', source: 'live' });
    });

    it('is cleared by clearExchangeRateCache', async () => {
      failOnce();
      await fetchLiveExchangeRate('USD', 'EUR');
      failOnce();
      await fetchLiveExchangeRate('USD', 'EUR');
      expect(global.fetch).toHaveBeenCalledTimes(2);

      clearExchangeRateCache();

      global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93 }));
      expect(await fetchLiveExchangeRate('USD', 'EUR')).toEqual({ rate: '0.93', source: 'live' });
      expect(global.fetch).toHaveBeenCalledTimes(3);
    });
  });

  it('accepts lowercase currency codes', async () => {
    global.fetch.mockResolvedValueOnce(usdTable({ EUR: 0.93 }));

    expect(await fetchLiveExchangeRate('usd', 'eur')).toEqual({ rate: '0.93', source: 'live' });
  });
});
