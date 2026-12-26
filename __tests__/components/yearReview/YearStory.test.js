import React from 'react';
import { AccessibilityInfo, NativeModules, StyleSheet } from 'react-native';
import { act, cleanup, fireEvent, render, waitFor, within } from '@testing-library/react-native';
import YearStory, { CARD_DURATION_MS } from '../../../app/components/yearReview/YearStory';
import { CARD_COLORS } from '../../../app/components/yearReview/palette';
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

/**
 * Checks the bars at the top with the card at `at` on screen: those before it full, its own
 * as given (how far it has run, or 'full'), those after it empty.
 *
 * A full bar is painted over and holds nothing: on Android a view that has been animated can
 * still be written to after its card is gone.
 */
const expectBars = (view, at, own) => {
  const hidden = { includeHiddenElements: true };
  const { ink, track } = CARD_COLORS[STORY[at]];
  const bars = STORY.map((card) => {
    const bar = view.getByTestId(`year-story-bar-${card}`, hidden);
    const running = within(bar).queryByTestId('year-story-running-bar', hidden);
    const { backgroundColor } = StyleSheet.flatten(bar.props.style);
    if (!running) return bar.children.length === 0 && { [ink]: 'full', [track]: 'empty' }[backgroundColor];
    const fill = StyleSheet.flatten(running.props.style);
    return backgroundColor === track && fill.backgroundColor === ink && fill.transform?.[0].scaleX;
  });
  expect(bars).toEqual([...Array(at).fill('full'), own, ...Array(STORY.length - at - 1).fill('empty')]);
};

/** The phone runs the animations, and says how far one got when it ends or is cut short. */
const reportProgress = (value) => act(async () => {
  NativeModules.NativeAnimatedModule.startAnimatingNode.mock.calls.splice(0)
    .forEach(([, , , onEnd]) => onEnd({ finished: value === 1, value, offset: 0 }));
});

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

  it('gives a card its full time, less what was spent before a pause', async () => {
    const view = await renderStory();
    await act(async () => { jest.advanceTimersByTime(CARD_DURATION_MS - 1000); });
    await fireEvent.press(view.getByTestId('year-story-next'));
    await act(async () => { jest.advanceTimersByTime(CARD_DURATION_MS - 1000); });
    expect(view.getByTestId('year-story-records')).toBeTruthy();

    await fireEvent(view.getByTestId('year-story-next'), 'pressIn');
    await act(async () => { jest.advanceTimersByTime(CARD_DURATION_MS); });
    await fireEvent(view.getByTestId('year-story-next'), 'pressOut');
    await act(async () => { jest.advanceTimersByTime(900); });
    expect(view.getByTestId('year-story-records')).toBeTruthy();
    await act(async () => { jest.advanceTimersByTime(200); });
    expect(view.getByTestId('year-story-category')).toBeTruthy();
  });

  describe('the bars at the top', () => {
    it('stand full on every card seen, and start empty on the next', async () => {
      const view = await renderStory();
      expectBars(view, 0, 0);

      await reportProgress(0.5);
      expectBars(view, 0, 0.5);
      await fireEvent.press(view.getByTestId('year-story-next'));
      expectBars(view, 1, 0);

      await reportProgress(1);
      await act(async () => { jest.advanceTimersByTime(CARD_DURATION_MS); });
      expectBars(view, 2, 0);

      for (let at = 3; at < STORY.length; at += 1) {
        await fireEvent.press(view.getByTestId('year-story-next'));
        expectBars(view, at, 0);
      }
    });

    it('are empty again on the way back', async () => {
      const view = await renderStory();
      await goTo(view, 'label');
      await fireEvent.press(view.getByTestId('year-story-previous'));
      expectBars(view, STORY.indexOf('category'), 0);
    });

    it('stand full with the card on screen when nothing moves by itself', async () => {
      mockReduceMotion = true;
      const view = await renderStory();
      expectBars(view, 0, 'full');
      await goTo(view, 'category');
      expectBars(view, STORY.indexOf('category'), 'full');
    });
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
