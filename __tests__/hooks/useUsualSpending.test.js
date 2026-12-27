import { act, renderHook, waitFor } from '@testing-library/react-native';
import useUsualSpending from '../../app/hooks/useUsualSpending';
import { loadUsualSpending } from '../../app/services/BudgetSuggestions';

jest.mock('../../app/services/BudgetSuggestions', () => ({ loadUsualSpending: jest.fn() }));

const FOOD = { usual: 200 };
const CARS = { usual: 90 };
const params = {
  enabled: true, categoryIds: ['food'], sourceAccountIds: [], currency: 'USD', month: '2026-12', convertAll: true,
};
const setup = (initialProps = params) => renderHook((props) => useUsualSpending(props), { initialProps });

beforeEach(() => {
  loadUsualSpending.mockReset();
  loadUsualSpending.mockResolvedValue(FOOD);
});

describe('useUsualSpending', () => {
  it('loads what the target usually costs, once for the same target', async () => {
    const { result, rerender } = await setup();
    await waitFor(() => expect(result.current).toEqual({ usual: FOOD, isLoading: false }));

    await rerender({ ...params, categoryIds: ['food'] });

    expect(loadUsualSpending).toHaveBeenCalledTimes(1);
    expect(loadUsualSpending).toHaveBeenCalledWith({
      categoryIds: ['food'], sourceAccountIds: [], currency: 'USD', month: '2026-12', convertAll: true,
    });
  });

  it('reads nothing without a target or for a line that tracks no spending', async () => {
    const { result, rerender } = await setup({ ...params, categoryIds: [] });
    await rerender({ ...params, enabled: false });

    expect(result.current).toEqual({ usual: null, isLoading: false });
    expect(loadUsualSpending).not.toHaveBeenCalled();
  });

  it('drops the figures at once when the target goes', async () => {
    const { result, rerender } = await setup();
    await waitFor(() => expect(result.current.usual).toBe(FOOD));

    await rerender({ ...params, categoryIds: [] });

    expect(result.current.usual).toBeNull();
  });

  it('marks the previous figures while the next ones load', async () => {
    const { result, rerender } = await setup();
    await waitFor(() => expect(result.current.usual).toBe(FOOD));
    let resolve;
    loadUsualSpending.mockReturnValue(new Promise((done) => { resolve = done; }));

    await rerender({ ...params, categoryIds: ['cars'] });
    expect(result.current).toEqual({ usual: FOOD, isLoading: true });

    await act(async () => { resolve(CARS); });
    expect(result.current).toEqual({ usual: CARS, isLoading: false });
  });

  it('ignores an answer that comes after another target was picked', async () => {
    let resolveFirst;
    loadUsualSpending.mockReturnValueOnce(new Promise((done) => { resolveFirst = done; }));
    const { result, rerender } = await setup();
    loadUsualSpending.mockResolvedValue(CARS);
    await rerender({ ...params, categoryIds: ['cars'] });
    await waitFor(() => expect(result.current.usual).toBe(CARS));

    await act(async () => { resolveFirst(FOOD); });

    expect(result.current.usual).toBe(CARS);
  });

  it('does without the figures when they cannot be read', async () => {
    const error = jest.spyOn(console, 'error').mockImplementation(() => {});
    loadUsualSpending.mockRejectedValue(new Error('no table'));
    const { result } = await setup();

    await waitFor(() => expect(result.current).toEqual({ usual: null, isLoading: false }));
    error.mockRestore();
  });
});
