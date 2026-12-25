import React from 'react';
import { AccessibilityInfo } from 'react-native';
import { act, cleanup, fireEvent, render, waitFor } from '@testing-library/react-native';
import YearStory, { CARD_DURATION_MS } from '../../../app/components/yearReview/YearStory';
import { shareViewAsImage } from '../../../app/services/shareImage';
import { CATEGORIES, reviewOf } from './fixtures';

const mockSettings = { hideBalances: false };
const mockCategories = CATEGORIES;
const mockT = (key) => key;
let mockReduceMotion = false;

jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: mockT, language: 'en' }),
}));
jest.mock('../../../app/contexts/CategoriesContext', () => ({
  useCategories: () => ({ categories: mockCategories }),
}));
jest.mock('../../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: () => mockSettings,
}));
jest.mock('../../../app/services/shareImage', () => ({ shareViewAsImage: jest.fn(async () => {}) }));
jest.mock('../../../app/utils/reducedMotion', () => ({
  isReduceMotionEnabled: () => mockReduceMotion,
  motionDuration: (duration) => duration,
}));
jest.mock('../../../app/components/BottomSheet', () => {
  const { View } = require('react-native');
  // eslint-disable-next-line react/prop-types
  const MockSheet = ({ visible, header, children }) => (visible ? <View>{header}{children}</View> : null);
  return MockSheet;
});

const STORY = ['cover', 'records', 'category', 'label', 'calendar', 'left', 'character', 'coin'];

const renderStory = async (props = {}) => {
  const handlers = { onClose: jest.fn(), onAlbum: jest.fn() };
  const view = await render(
    <YearStory review={reviewOf(2025)} currency="USD" {...handlers} {...props} />,
  );
  return { ...view, ...handlers };
};

const goTo = async (view, card) => {
  for (let step = 0; step < STORY.indexOf(card); step += 1) {
    await fireEvent.press(view.getByTestId('year-story-next'));
  }
  expect(view.getByTestId(`year-story-${card}`)).toBeTruthy();
};

describe('YearStory', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    mockSettings.hideBalances = false;
    mockReduceMotion = false;
    AccessibilityInfo.isScreenReaderEnabled = jest.fn(async () => false);
  });
  // Closed while the timers are still fake: React waits for work queued on them.
  afterEach(async () => {
    await cleanup();
    jest.useRealTimers();
  });

  it('walks through every card and stays on the last one', async () => {
    const view = await renderStory();
    for (const card of STORY) {
      expect(view.getByTestId(`year-story-${card}`)).toBeTruthy();
      await fireEvent.press(view.getByTestId('year-story-next'));
    }
    expect(view.getByTestId('year-story-coin')).toBeTruthy();
    await fireEvent.press(view.getByTestId('year-story-previous'));
    expect(view.getByTestId('year-story-character')).toBeTruthy();
  });

  it('turns the card by itself, and not while it is held', async () => {
    const view = await renderStory();
    await fireEvent(view.getByTestId('year-story-next'), 'pressIn');
    await act(async () => { jest.advanceTimersByTime(CARD_DURATION_MS * 2); });
    expect(view.getByTestId('year-story-cover')).toBeTruthy();
    await fireEvent(view.getByTestId('year-story-next'), 'pressOut');
    await act(async () => { jest.advanceTimersByTime(CARD_DURATION_MS + 50); });
    expect(view.getByTestId('year-story-records')).toBeTruthy();
  });

  it.each([
    ['animations are off', () => { mockReduceMotion = true; }],
    ['a screen reader is on', () => { AccessibilityInfo.isScreenReaderEnabled = jest.fn(async () => true); }],
  ])('never turns the card by itself when %s', async (_name, arrange) => {
    arrange();
    const view = await renderStory();
    await act(async () => {});
    await act(async () => { jest.advanceTimersByTime(CARD_DURATION_MS * 3); });
    expect(view.getByTestId('year-story-cover')).toBeTruthy();
  });

  it('says what the year left, and hides the sums with the balances', async () => {
    const view = await renderStory();
    await goTo(view, 'left');
    expect(view.getByText('30%')).toBeTruthy();
    expect(view.getByText('$300.00')).toBeTruthy();

    mockSettings.hideBalances = true;
    const hidden = await renderStory();
    for (const card of STORY) {
      expect(hidden.queryAllByText(/\$/)).toHaveLength(0);
      if (card !== 'coin') await fireEvent.press(hidden.getByTestId('year-story-next'));
    }
  });

  it('words an overspent year without a minus', async () => {
    const view = await renderStory({ review: reviewOf(2025, { spent: '1100' }) });
    await goTo(view, 'left');
    expect(view.getByText('year_review_over_title')).toBeTruthy();
    expect(view.getByText('20%')).toBeTruthy();
    expect(view.getByText('$200.00')).toBeTruthy();
  });

  it.each([
    ['600', '600', true],
    ['1100', '1200', true],
    ['1100', '600', false],
    ['600', '1200', false],
  ])('compares spending %s with %s a year before: %s', async (spent, previousSpent, isCompared) => {
    const view = await renderStory({ review: reviewOf(2025, { spent, previousSpent }) });
    await goTo(view, 'left');
    expect(view.queryAllByText('year_review_left_before')).toHaveLength(isCompared ? 1 : 0);
  });

  it('names the currencies missing from the totals on the cover', async () => {
    const view = await renderStory({ review: reviewOf(2025, { unconverted: ['AMD'] }) });
    expect(view.getByText('graphs_currencies_not_converted: AMD')).toBeTruthy();
  });

  it('flips the coin and leads to the album from the last card', async () => {
    const view = await renderStory();
    await goTo(view, 'coin');
    expect(view.getByTestId('year-coin-copper', { includeHiddenElements: true })).toBeTruthy();
    await fireEvent.press(view.getByTestId('year-coin-flip'));
    expect(view.queryByTestId('year-coin-copper', { includeHiddenElements: true })).toBeNull();
    await fireEvent.press(view.getByTestId('year-review-all-years'));
    expect(view.onAlbum).toHaveBeenCalledTimes(1);
  });

  it('closes', async () => {
    const view = await renderStory();
    await fireEvent.press(view.getByTestId('year-story-close'));
    expect(view.onClose).toHaveBeenCalledTimes(1);
  });

  describe('sharing', () => {
    it('keeps the sums out of the picture until asked', async () => {
      const view = await renderStory();
      await fireEvent.press(view.getByTestId('year-story-share'));
      expect(view.queryByText('$700.00')).toBeNull();
      await fireEvent(view.getByTestId('year-share-sums'), 'valueChange', true);
      expect(view.getByText('$700.00')).toBeTruthy();
      await fireEvent.press(view.getByTestId('year-share-send'));
      await waitFor(() => expect(shareViewAsImage).toHaveBeenCalledWith(expect.anything(), 'penny-2025'));
    });

    it('does not offer the sums while balances are hidden', async () => {
      mockSettings.hideBalances = true;
      const view = await renderStory();
      await fireEvent.press(view.getByTestId('year-story-share'));
      expect(view.queryByTestId('year-share-sums')).toBeNull();
    });

    it('says so when the picture could not be made', async () => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      shareViewAsImage.mockRejectedValueOnce(new Error('no surface'));
      const view = await renderStory();
      await fireEvent.press(view.getByTestId('year-story-share'));
      await fireEvent.press(view.getByTestId('year-share-send'));
      expect(await view.findByText('year_review_share_failed')).toBeTruthy();
      console.error.mockRestore();
    });

    it('stops the cards while the sheet is up', async () => {
      const view = await renderStory();
      await fireEvent.press(view.getByTestId('year-story-share'));
      await act(async () => { jest.advanceTimersByTime(CARD_DURATION_MS * 2); });
      expect(view.getByTestId('year-story-cover')).toBeTruthy();
    });
  });
});
