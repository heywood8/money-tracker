import React from 'react';
import { BackHandler, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import YearReviewCard from '../../../app/components/yearReview/YearReviewCard';
import YearReviewHost from '../../../app/components/yearReview/YearReviewHost';
import { YearReviewProvider, useYearReviewActions } from '../../../app/contexts/YearReviewContext';
import { getRecordedYears, loadYearReviews } from '../../../app/services/YearReviewDB';
import { CATEGORIES, reviewOf } from './fixtures';

const mockCategories = CATEGORIES;
const mockT = (key) => key;
const mockColors = new Proxy({}, { get: () => '#123456' });

jest.mock('../../../app/services/YearReviewDB', () => ({
  getRecordedYears: jest.fn(),
  loadYearReviews: jest.fn(),
}));
jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: mockT, language: 'en' }),
}));
jest.mock('../../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: mockColors }),
}));
jest.mock('../../../app/contexts/CategoriesContext', () => ({
  useCategories: () => ({ categories: mockCategories }),
}));
jest.mock('../../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: () => ({ hideBalances: false }),
}));

// eslint-disable-next-line react/prop-types
const Opener = ({ onReady }) => {
  onReady(useYearReviewActions());
  return <Text>under</Text>;
};

const renderHost = async (children = null) => {
  let actions;
  const view = await render(
    <YearReviewProvider>
      <Opener onReady={(value) => { actions = value; }} />
      {children}
      <YearReviewHost />
    </YearReviewProvider>,
  );
  return { ...view, actions };
};

describe('YearReviewHost', () => {
  let pressBack;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers({ now: new Date(2026, 11, 20), doNotFake: ['setTimeout', 'setImmediate', 'setInterval', 'queueMicrotask', 'nextTick'] });
    const handlers = [];
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      handlers.push(handler);
      return { remove: () => handlers.splice(handlers.indexOf(handler), 1) };
    });
    pressBack = () => handlers.at(-1)?.();
    getRecordedYears.mockResolvedValue([{ year: 2026, records: 9 }, { year: 2025, records: 4 }, { year: 2024, records: 4 }]);
    loadYearReviews.mockImplementation(async (years) => new Map(years.map((year) => [year, reviewOf(year)])));
  });
  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  it('draws nothing and reads nothing until something is opened', async () => {
    const view = await renderHost();
    expect(view.queryByTestId('year-review')).toBeNull();
    expect(loadYearReviews).not.toHaveBeenCalled();
  });

  it('opens a story and closes it with the back button', async () => {
    const view = await renderHost();
    await act(async () => view.actions.openStory({ year: 2025, currency: 'USD' }));
    expect(await view.findByTestId('year-story-cover')).toBeTruthy();
    expect(loadYearReviews).toHaveBeenCalledWith([2025], 'USD', CATEGORIES);
    await act(async () => { expect(pressBack()).toBe(true); });
    expect(view.queryByTestId('year-review')).toBeNull();
  });

  it('goes back to the album from a story opened there', async () => {
    const view = await renderHost();
    await act(async () => view.actions.openAlbum({ currency: 'USD' }));
    await fireEvent.press(await view.findByTestId('year-album-2025'));
    expect(view.getByTestId('year-story-cover')).toBeTruthy();
    // The album had read every year already.
    expect(loadYearReviews).toHaveBeenCalledTimes(1);
    await act(async () => { pressBack(); });
    expect(view.getByTestId('year-album')).toBeTruthy();
    await fireEvent.press(view.getByTestId('year-album-back'));
    expect(view.queryByTestId('year-review')).toBeNull();
  });

  it('is gone from a story and its album at once when the user is sent to a tab', async () => {
    const view = await renderHost();
    await act(async () => view.actions.openAlbum({ currency: 'USD' }));
    await fireEvent.press(await view.findByTestId('year-album-2025'));
    await act(async () => view.actions.leave());
    expect(view.queryByTestId('year-review')).toBeNull();
  });

  it('shows the running year in the album as a coin still being minted', async () => {
    const view = await renderHost();
    await act(async () => view.actions.openAlbum({ currency: 'USD' }));
    await fireEvent.press(await view.findByTestId('year-album-2026'));
    expect(view.getByTestId('year-album')).toBeTruthy();
    expect(view.getByText('year_review_minting')).toBeTruthy();
    expect(view.getAllByTestId('year-coin-blank', { includeHiddenElements: true })).toHaveLength(1);
  });

  it('offers to try again when the year cannot be read', async () => {
    jest.spyOn(console, 'error').mockImplementation(() => {});
    loadYearReviews.mockRejectedValueOnce(new Error('locked'));
    const view = await renderHost();
    await act(async () => view.actions.openStory({ year: 2025, currency: 'USD' }));
    await fireEvent.press(await view.findByTestId('year-review-retry'));
    expect(await view.findByTestId('year-story-cover')).toBeTruthy();
  });

  describe('the card on the Graphs tab', () => {
    it('plays a finished year', async () => {
      const view = await renderHost(<YearReviewCard year={2025} currency="USD" />);
      await fireEvent.press(await view.findByTestId('year-review-play'));
      expect(await view.findByTestId('year-story-cover')).toBeTruthy();
    });

    it('does not play the running year yet, but opens the album', async () => {
      const view = await renderHost(<YearReviewCard year={2026} currency="USD" />);
      await fireEvent.press(await view.findByTestId('year-review-play'));
      expect(view.queryByTestId('year-review')).toBeNull();
      await fireEvent.press(view.getByTestId('year-review-open-album'));
      expect(await view.findByTestId('year-album')).toBeTruthy();
    });

    it('is not there for a year without records', async () => {
      loadYearReviews.mockResolvedValue(new Map());
      const view = await renderHost(<YearReviewCard year={2020} currency="USD" />);
      expect(view.queryByTestId('year-review-card')).toBeNull();
    });
  });
});
