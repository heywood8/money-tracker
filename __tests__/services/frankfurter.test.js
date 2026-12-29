import {
  buildRatesUrl,
  fetchRates,
  HOME_PROVIDERS,
  pairProviders,
  parseRateRows,
  RateSourceError,
} from '../../app/services/frankfurter';

describe('frankfurter', () => {
  beforeEach(() => {
    global.fetch = jest.fn();
  });

  afterEach(() => {
    delete global.fetch;
  });

  it('buildRatesUrl leaves empty parameters out', () => {
    expect(buildRatesUrl({ base: 'USD', quotes: 'RUB', from: '2026-10-01', group: null }))
      .toBe('https://api.frankfurter.dev/v2/rates?base=USD&quotes=RUB&from=2026-10-01');
    expect(buildRatesUrl()).toBe('https://api.frankfurter.dev/v2/rates');
  });

  it('buildRatesUrl sends a providers filter, and leaves an empty one out', () => {
    expect(buildRatesUrl({ base: 'USD', providers: 'CBA,CBR' }))
      .toBe('https://api.frankfurter.dev/v2/rates?base=USD&providers=CBA%2CCBR');
    expect(buildRatesUrl({ base: 'USD', providers: '' })).toBe('https://api.frankfurter.dev/v2/rates?base=USD');
  });

  describe('pairProviders', () => {
    it('names both home banks of a pair in one order, whichever way it is read', () => {
      expect(pairProviders('RUB', 'AMD')).toBe('CBA,CBR');
      expect(pairProviders('AMD', 'RUB')).toBe('CBA,CBR');
    });

    it('names the one home bank a pair has', () => {
      expect(pairProviders('USD', 'RUB')).toBe('CBR');
      expect(pairProviders('AMD', 'EUR')).toBe('CBA');
    });

    it('leaves the blend to a pair with none', () => {
      expect(pairProviders('USD', 'EUR')).toBe('');
      expect(pairProviders('CNY', 'JPY')).toBe('');
    });

    it('covers the rouble and the dram, the two the blend measurably trails', () => {
      expect(HOME_PROVIDERS).toEqual({ AMD: 'CBA', RUB: 'CBR' });
    });
  });

  it('parseRateRows keeps only usable rates', () => {
    expect(parseRateRows({ rates: {} })).toEqual([]);
    expect(parseRateRows([
      { date: '2026-10-23', base: 'USD', quote: 'RUB', rate: 81.55 },
      { date: '2026-10-23', base: 'USD', quote: 'XXX', rate: 0 },
      { date: '2026-10-23', base: 'USD', quote: 'YYY', rate: '1' },
      null,
    ])).toEqual([{ date: '2026-10-23', base: 'USD', quote: 'RUB', rate: 81.55 }]);
  });

  it('fetchRates returns the parsed rows', async () => {
    global.fetch.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve([{ date: '2026-10-23', base: 'USD', quote: 'RUB', rate: 81.55 }]),
    });

    await expect(fetchRates({ base: 'USD' })).resolves.toHaveLength(1);
    expect(global.fetch.mock.calls[0][1].signal).toBeDefined();
  });

  it.each([
    ['a network failure', () => Promise.reject(new Error('offline')), 'network'],
    ['a server error', () => Promise.resolve({ ok: false, status: 503 }), 'network'],
    ['a refused currency', () => Promise.resolve({ ok: false, status: 422 }), 'unsupported'],
    ['malformed JSON', () => Promise.resolve({ ok: true, status: 200, json: () => Promise.reject(new SyntaxError('x')) }), 'invalid'],
    ['a non-list body', () => Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve({ status: 200 }) }), 'invalid'],
  ])('fetchRates reports %s as %s', async (_label, respond, code) => {
    global.fetch.mockImplementation(respond);

    const error = await fetchRates({ base: 'USD' }).catch((e) => e);
    expect(error).toBeInstanceOf(RateSourceError);
    expect(error.code).toBe(code);
  });

  describe('the deadline', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    const never = () => new Promise(() => {});

    it.each([
      ['no answer comes', never],
      // Regression: the timer used to be cleared as soon as the headers were in,
      // and a body that stalled after them kept the caller waiting for good.
      ['the body stalls after the headers', () => Promise.resolve({ ok: true, status: 200, json: never })],
    ])('gives up and aborts when %s', async (_label, respond) => {
      global.fetch.mockImplementation(respond);

      const failure = fetchRates({ base: 'USD' }, { timeoutMs: 8000 }).catch((e) => e);
      await jest.advanceTimersByTimeAsync(8000);

      const error = await failure;
      expect(error).toBeInstanceOf(RateSourceError);
      expect(error.code).toBe('network');
      expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(true);
    });

    it('leaves no timer behind an answer that came', async () => {
      global.fetch.mockResolvedValue({ ok: true, status: 200, json: () => Promise.resolve([]) });

      await fetchRates({ base: 'USD' });

      expect(jest.getTimerCount()).toBe(0);
      expect(global.fetch.mock.calls[0][1].signal.aborted).toBe(false);
    });
  });
});
