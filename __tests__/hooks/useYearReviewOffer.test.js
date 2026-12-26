import { act, renderHook, waitFor } from '@testing-library/react-native';
import useYearReviewOffer from '../../app/hooks/useYearReviewOffer';
import { getNumberPreference, setPreference, PREF_KEYS } from '../../app/services/PreferencesDB';
import { getRecordedYears } from '../../app/services/YearReviewDB';
import { offeredYear } from '../../app/utils/yearReview';

jest.mock('../../app/services/PreferencesDB', () => ({
  ...jest.requireActual('../../app/services/PreferencesDB'),
  getNumberPreference: jest.fn(),
  setPreference: jest.fn(async () => {}),
}));
jest.mock('../../app/services/YearReviewDB', () => ({ getRecordedYears: jest.fn() }));
jest.mock('../../app/utils/yearReview', () => ({
  ...jest.requireActual('../../app/utils/yearReview'),
  offeredYear: jest.fn(),
}));

describe('useYearReviewOffer', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    offeredYear.mockReturnValue(2026);
    getNumberPreference.mockResolvedValue(null);
    getRecordedYears.mockResolvedValue([{ year: 2026, records: 10, firstDay: '2026-12-20' }]);
  });

  it('offers the year in season', async () => {
    const { result } = await renderHook(() => useYearReviewOffer());
    await waitFor(() => expect(result.current.year).toBe(2026));
  });

  it('reads nothing out of season', async () => {
    offeredYear.mockReturnValue(null);
    const { result } = await renderHook(() => useYearReviewOffer());
    await act(async () => {});
    expect(result.current.year).toBeNull();
    expect(getRecordedYears).not.toHaveBeenCalled();
  });

  it.each([
    ['has too few records', () => getRecordedYears.mockResolvedValue([{ year: 2026, records: 9, firstDay: '2026-01-05' }])],
    ['has none', () => getRecordedYears.mockResolvedValue([{ year: 2025, records: 90, firstDay: '2025-01-05' }])],
    ['the user joined in the last days of', () => (
      getRecordedYears.mockResolvedValue([{ year: 2026, records: 40, firstDay: '2026-12-21' }])
    )],
    ['was hidden', () => getNumberPreference.mockResolvedValue(2026)],
  ])('does not offer a year that %s', async (_name, arrange) => {
    arrange();
    const { result } = await renderHook(() => useYearReviewOffer());
    await act(async () => {});
    expect(result.current.year).toBeNull();
  });

  it('offers a year that itself began late to someone who joined before it', async () => {
    getRecordedYears.mockResolvedValue([
      { year: 2026, records: 10, firstDay: '2026-12-21' },
      { year: 2024, records: 3, firstDay: '2024-12-30' },
    ]);
    const { result } = await renderHook(() => useYearReviewOffer());
    await waitFor(() => expect(result.current.year).toBe(2026));
  });

  it('offers again the year after one was hidden', async () => {
    getNumberPreference.mockResolvedValue(2025);
    const { result } = await renderHook(() => useYearReviewOffer());
    await waitFor(() => expect(result.current.year).toBe(2026));
  });

  it('remembers which year was hidden', async () => {
    const { result } = await renderHook(() => useYearReviewOffer());
    await waitFor(() => expect(result.current.year).toBe(2026));
    await act(async () => result.current.dismiss());
    expect(result.current.year).toBeNull();
    expect(setPreference).toHaveBeenCalledWith(PREF_KEYS.YEAR_REVIEW_DISMISSED, '2026');
  });
});
