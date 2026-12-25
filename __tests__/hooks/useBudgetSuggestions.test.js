import { renderHook, waitFor, act } from '@testing-library/react-native';
import useBudgetSuggestions from '../../app/hooks/useBudgetSuggestions';
import { loadBudgetSuggestions } from '../../app/services/BudgetSuggestions';

jest.mock('../../app/services/BudgetSuggestions', () => ({ loadBudgetSuggestions: jest.fn() }));

const answer = (targetMonth, suggestions = [{}]) => ({ targetMonth, suggestions });
const options = { currency: 'USD', convertAll: true, refreshKey: 1 };
const flush = () => act(async () => {});

beforeEach(() => jest.clearAllMocks());

it('loads the suggestions of the month asked for', async () => {
  loadBudgetSuggestions.mockResolvedValue(answer('2027-01'));
  const { result } = await renderHook(() => useBudgetSuggestions('2027-01', options));
  await waitFor(() => expect(result.current).toEqual(answer('2027-01')));
  expect(loadBudgetSuggestions).toHaveBeenCalledWith({ targetMonth: '2027-01', currency: 'USD', convertAll: true });
});

it('asks for nothing without a month', async () => {
  const { result } = await renderHook(() => useBudgetSuggestions(null, options));
  await flush();
  expect(result.current).toBeNull();
  expect(loadBudgetSuggestions).not.toHaveBeenCalled();
});

it('is null when there is nothing to adjust', async () => {
  loadBudgetSuggestions.mockResolvedValue(answer('2027-01', []));
  const { result } = await renderHook(() => useBudgetSuggestions('2027-01', options));
  await flush();
  expect(result.current).toBeNull();
});

it('is null when loading fails', async () => {
  jest.spyOn(console, 'warn').mockImplementation(() => {});
  loadBudgetSuggestions.mockRejectedValue(new Error('disk'));
  const { result } = await renderHook(() => useBudgetSuggestions('2027-01', options));
  await flush();
  expect(result.current).toBeNull();
});
