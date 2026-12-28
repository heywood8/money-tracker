import { loadBudgetSuggestions, loadUsualSpending, snoozeBudgetSuggestions } from '../../app/services/BudgetSuggestions';
import * as BudgetPlansDB from '../../app/services/BudgetPlansDB';
import { getDailySpendingForFilters } from '../../app/services/BudgetsDB';
import { queryFirst } from '../../app/services/db';
import { getJsonPreference, setJsonPreference } from '../../app/services/PreferencesDB';

jest.mock('../../app/services/db');
jest.mock('../../app/services/BudgetPlansDB', () => ({
  getLinesForMonth: jest.fn(),
  getLineGroups: jest.fn(),
  getPlanByMonth: jest.fn(),
  getPlanLines: jest.fn(),
  getMonthDateRange: jest.requireActual('../../app/services/BudgetPlansDB').getMonthDateRange,
}));
jest.mock('../../app/services/BudgetsDB', () => ({
  ...jest.requireActual('../../app/services/BudgetsDB'),
  getDailySpendingForFilters: jest.fn(),
}));
jest.mock('../../app/services/OperationsDB', () => ({
  fetchRatesToTarget: jest.fn(async () => new Map()),
  // EUR is worth 2 USD; nothing else has a rate.
  convertWithRateMap: jest.fn((amount, from, to) => {
    if (from === to) return amount;
    return from === 'EUR' && to === 'USD' ? String(parseFloat(amount) * 2) : null;
  }),
}));
jest.mock('../../app/services/PreferencesDB', () => ({
  PREF_KEYS: { BUDGET_SUGGESTION_SNOOZES: 'budget_suggestion_snoozes' },
  getJsonPreference: jest.fn(),
  setJsonPreference: jest.fn(),
}));

const line = (id, extra = {}) => ({
  id, kind: 'expense', amount: '100', currency: 'USD', categoryIds: [id], sourceAccountIds: [], effectiveFrom: null, isRecurring: true, ...extra,
});
const everyMonth = (total, currency = 'USD') => ['07', '08', '09', '10', '11', '12']
  .map(month => ({ date: `2026-${month}-05`, currency, total: String(total) }));

const load = (extra = {}) => loadBudgetSuggestions({
  targetMonth: '2027-01', currency: 'USD', convertAll: true, now: new Date('2027-01-02T12:00:00'), ...extra,
});
const setLines = (...lines) => BudgetPlansDB.getLinesForMonth.mockResolvedValue(lines);

beforeEach(() => {
  jest.clearAllMocks();
  setLines(line('food'));
  BudgetPlansDB.getLineGroups.mockResolvedValue([]);
  BudgetPlansDB.getPlanByMonth.mockResolvedValue(null);
  BudgetPlansDB.getPlanLines.mockResolvedValue([]);
  getDailySpendingForFilters.mockResolvedValue(everyMonth(200));
  queryFirst.mockResolvedValue({ date: '2020-01-01' });
  getJsonPreference.mockResolvedValue(null);
});

describe('loadBudgetSuggestions', () => {
  it('compares each budget with the six months before', async () => {
    const { suggestions } = await load();
    expect(getDailySpendingForFilters).toHaveBeenCalledWith({
      categoryIds: ['food'], accountIds: [], startDate: '2026-07-01', endDate: '2026-12-31',
    });
    expect(suggestions).toEqual([expect.objectContaining({
      direction: 'raise', amount: '200', currency: 'USD', line: expect.objectContaining({ id: 'food' }),
    })]);
  });

  it('looks only at expense budgets that track something', async () => {
    setLines(
      line('salary', { kind: 'income' }),
      line('savings', { kind: 'transfer', categoryIds: [] }),
      line('broken', { categoryIds: [] }),
    );
    expect((await load()).suggestions).toEqual([]);
    expect(getDailySpendingForFilters).not.toHaveBeenCalled();
  });

  it('leaves an amount set less than four months ago alone', async () => {
    setLines(line('food', { effectiveFrom: '2026-10' }));
    expect((await load()).suggestions).toEqual([]);
    setLines(line('food', { effectiveFrom: '2026-09' }));
    expect((await load()).suggestions).toHaveLength(1);
  });

  it('does not judge a one-time budget set for this very month', async () => {
    setLines(line('trip', { isRecurring: false }));
    expect((await load()).suggestions).toEqual([]);
  });

  it('leaves two budgets for the same spending alone', async () => {
    setLines(line('food'), line('top-up', { categoryIds: ['food'], isRecurring: false }), line('taxi'));
    expect((await load()).suggestions.map(s => s.line.id)).toEqual(['taxi']);
  });

  it("counts foreign spending in the budget's currency", async () => {
    getDailySpendingForFilters.mockResolvedValue(everyMonth(100, 'EUR'));
    expect((await load()).suggestions[0]).toMatchObject({ direction: 'raise', amount: '200' });
  });

  it('says nothing where a rate is missing, rather than calling the spending low', async () => {
    getDailySpendingForFilters.mockResolvedValue([...everyMonth(20), ...everyMonth(5000, 'XYZ')]);
    expect((await load()).suggestions).toEqual([]);
  });

  describe('with conversion off', () => {
    it('compares only budgets in the currency on screen', async () => {
      setLines(line('food', { currency: 'EUR' }));
      expect((await load({ convertAll: false })).suggestions).toEqual([]);
    });

    it('does not call a budget unused when it is spent from in another currency', async () => {
      getDailySpendingForFilters.mockResolvedValue(everyMonth(100, 'EUR'));
      expect((await load({ convertAll: false })).suggestions).toEqual([]);
    });
  });

  it('looks at the one-time budgets about to be copied too', async () => {
    setLines();
    BudgetPlansDB.getPlanByMonth.mockResolvedValue({ id: 'p1', currency: 'USD' });
    BudgetPlansDB.getPlanLines.mockResolvedValue([line('sport', { currency: null, isRecurring: false })]);
    getDailySpendingForFilters.mockResolvedValue([]);

    const data = await load({ copyFrom: '2026-12' });
    expect(BudgetPlansDB.getPlanByMonth).toHaveBeenCalledWith('2026-12');
    expect(data.lines.map(l => l.id)).toEqual(['sport']);
    expect(data.suggestions).toEqual([expect.objectContaining({ direction: 'remove', currency: 'USD' })]);
  });

  it('does not repeat what was turned down', async () => {
    const { suggestions } = await load();
    await snoozeBudgetSuggestions(suggestions, '2027-01');
    const [, stored] = setJsonPreference.mock.calls[0];
    getJsonPreference.mockResolvedValue(stored);
    expect((await load()).suggestions).toEqual([]);
  });
});

describe('loadUsualSpending', () => {
  const usual = (extra = {}) => loadUsualSpending({
    categoryIds: ['food'], sourceAccountIds: [3], currency: 'USD', month: '2027-01', convertAll: true, now: new Date('2027-01-02T12:00:00'), ...extra,
  });

  it('reads the six months before the budget, for its categories and accounts', async () => {
    expect(await usual()).toMatchObject({ usual: 200, low: 200, high: 200, amounts: [200, 200, 200, 200, 200, 200] });
    expect(getDailySpendingForFilters).toHaveBeenCalledWith({
      categoryIds: ['food'], accountIds: [3], startDate: '2026-07-01', endDate: '2026-12-31',
    });
  });

  it('is told in the currency of the budget', async () => {
    getDailySpendingForFilters.mockResolvedValue(everyMonth(100, 'EUR'));
    expect((await usual()).usual).toBe(200);
    expect(await usual({ convertAll: false })).toBeNull();
  });

  it('is not known without a rate, or with a short history', async () => {
    getDailySpendingForFilters.mockResolvedValue(everyMonth(100, 'XXX'));
    expect(await usual()).toBeNull();

    getDailySpendingForFilters.mockResolvedValue(everyMonth(200));
    queryFirst.mockResolvedValue({ date: '2026-10-15' });
    expect(await usual()).toBeNull();
  });
});

it('stores nothing when nothing was turned down', async () => {
  await snoozeBudgetSuggestions([], '2027-01');
  expect(setJsonPreference).not.toHaveBeenCalled();
});
