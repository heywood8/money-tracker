import { act, renderHook, waitFor } from '@testing-library/react-native';
import usePeriodComparison from '../../app/hooks/usePeriodComparison';
import { getIncomeByCategoryAndCurrency, getSpendingByCategoryAndCurrency } from '../../app/services/OperationsDB';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';

jest.mock('../../app/services/OperationsDB', () => ({
  getSpendingByCategoryAndCurrency: jest.fn(),
  getIncomeByCategoryAndCurrency: jest.fn(),
}));

const mockToday = jest.fn(() => '2026-12-26');
jest.mock('../../app/utils/dateUtils', () => ({
  ...jest.requireActual('../../app/utils/dateUtils'),
  todayLocalDate: () => mockToday(),
}));

const categories = [{ id: 'food', parentId: null }, { id: 'cafe', parentId: 'food' }, { id: 'car', parentId: null }];
const options = {
  type: 'expense', year: 2026, month: 11, currency: 'USD', categoryId: 'all', categories,
  convertAll: true, enabled: true, language: 'en',
};

// Totals by the first day of the range asked for.
const answerWith = (byStart) => (_currency, start) => Promise.resolve(byStart[start] ?? []);

describe('usePeriodComparison', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    getSpendingByCategoryAndCurrency.mockImplementation(answerWith({
      '2026-12-01': [{ category_id: 'cafe', total: '60' }, { category_id: 'car', total: '28' }],
      '2026-11-01': [{ category_id: 'cafe', total: '40' }, { category_id: 'car', total: '60' }],
      '2026-10-01': [{ category_id: 'cafe', total: '50' }],
    }));
    jest.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => console.error.mockRestore());

  it('compares the running month with the same days of the one before', async () => {
    const { result } = await renderHook(() => usePeriodComparison(options));

    await waitFor(() => expect(result.current).toEqual({ change: '-12%', period: 'Nov 1–26' }));
    expect(getSpendingByCategoryAndCurrency).toHaveBeenCalledWith('USD', '2026-12-01', '2026-12-26', null, true);
    expect(getSpendingByCategoryAndCurrency).toHaveBeenCalledWith('USD', '2026-11-01', '2026-11-26', null, true);
  });

  it('follows a drill-down without reading again', async () => {
    const { result, rerender } = await renderHook((props) => usePeriodComparison(props), { initialProps: options });
    await waitFor(() => expect(result.current).not.toBeNull());

    await rerender({ ...options, categoryId: 'food' });

    expect(result.current.change).toBe('+50%');
    expect(getSpendingByCategoryAndCurrency).toHaveBeenCalledTimes(2);
  });

  it('says nothing for a new period until its own figures are in', async () => {
    const { result, rerender } = await renderHook((props) => usePeriodComparison(props), { initialProps: options });
    await waitFor(() => expect(result.current).not.toBeNull());
    let release;
    getSpendingByCategoryAndCurrency.mockImplementation(() => new Promise((resolve) => { release = resolve; }));

    await rerender({ ...options, month: 10 });

    expect(result.current).toBeNull();
    await act(async () => { release([]); });
  });

  it('reads the income for the income tab', async () => {
    getIncomeByCategoryAndCurrency.mockImplementation(answerWith({
      '2026-12-01': [{ category_id: 'car', total: '110' }],
      '2026-11-01': [{ category_id: 'car', total: '100' }],
    }));
    const { result } = await renderHook(() => usePeriodComparison({ ...options, type: 'income' }));

    await waitFor(() => expect(result.current?.change).toBe('+10%'));
    expect(getSpendingByCategoryAndCurrency).not.toHaveBeenCalled();
  });

  it('reads nothing while the donut is closed, or for a period to come', async () => {
    const { result, rerender } = await renderHook((props) => usePeriodComparison(props), {
      initialProps: { ...options, enabled: false },
    });
    await rerender({ ...options, year: 2027 });

    expect(result.current).toBeNull();
    expect(getSpendingByCategoryAndCurrency).not.toHaveBeenCalled();
  });

  it('refreshes after an operation is saved', async () => {
    const { result } = await renderHook(() => usePeriodComparison(options));
    await waitFor(() => expect(result.current?.change).toBe('-12%'));
    getSpendingByCategoryAndCurrency.mockImplementation(answerWith({
      '2026-12-01': [{ category_id: 'car', total: '200' }],
      '2026-11-01': [{ category_id: 'car', total: '100' }],
    }));

    await act(async () => { appEvents.emit(EVENTS.OPERATION_CHANGED); });

    await waitFor(() => expect(result.current?.change).toBe('+100%'));
  });

  it('is silent when the read fails', async () => {
    getSpendingByCategoryAndCurrency.mockRejectedValue(new Error('locked'));
    const { result } = await renderHook(() => usePeriodComparison(options));

    await waitFor(() => expect(console.error).toHaveBeenCalled());
    expect(result.current).toBeNull();
  });
});
