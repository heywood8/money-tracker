/**
 * Tests for the operations list's category-hint state: loading, re-reading when
 * hints change, answering a hint (move or keep), and answering the
 * default-category offer a move can lead to.
 */

import { renderHook, waitFor, act } from '@testing-library/react-native';
import useCategoryHints from '../../app/hooks/useCategoryHints';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';
import {
  clearCategoryHint, loadCategoryHints, settleMovedHint,
} from '../../app/services/notifications/categoryHints';
import {
  acceptDefaultOffer, declineDefaultOffer, loadDefaultOffers,
} from '../../app/services/notifications/defaultCategoryOffers';
import { dismissAddedOperationsAlertFor } from '../../app/services/notifications/localNotifications';

jest.mock('../../app/services/notifications/categoryHints', () => ({
  loadCategoryHints: jest.fn(),
  clearCategoryHint: jest.fn(),
  settleMovedHint: jest.fn(),
}));
jest.mock('../../app/services/notifications/defaultCategoryOffers', () => ({
  loadDefaultOffers: jest.fn(),
  acceptDefaultOffer: jest.fn(),
  declineDefaultOffer: jest.fn(),
}));
jest.mock('../../app/services/notifications/localNotifications', () => ({
  dismissAddedOperationsAlertFor: jest.fn(async () => {}),
}));

const HINTS = {
  41: { categoryId: 'groceries', alternatives: ['restaurants', 'fast-food'], at: 1 },
};
const OFFERS = {
  52: { fromCategoryId: 'groceries', toCategoryId: 'restaurants', at: 1 },
};

describe('useCategoryHints', () => {
  let updateOperation;

  beforeEach(() => {
    jest.clearAllMocks();
    loadCategoryHints.mockResolvedValue(HINTS);
    clearCategoryHint.mockResolvedValue(true);
    settleMovedHint.mockResolvedValue(false);
    loadDefaultOffers.mockResolvedValue({});
    acceptDefaultOffer.mockResolvedValue(true);
    declineDefaultOffer.mockResolvedValue(true);
    updateOperation = jest.fn(async () => {});
  });

  it('loads the stored hints on mount', async () => {
    const { result } = await renderHook(() => useCategoryHints({ updateOperation }));

    await waitFor(() => expect(result.current.categoryHints).toEqual(HINTS));
  });

  it('re-reads when a hint is recorded or answered elsewhere', async () => {
    loadCategoryHints.mockResolvedValueOnce({});
    const { result } = await renderHook(() => useCategoryHints({ updateOperation }));
    await waitFor(() => expect(loadCategoryHints).toHaveBeenCalledTimes(1));
    expect(result.current.categoryHints).toEqual({});

    await act(async () => { appEvents.emit(EVENTS.CATEGORY_HINTS_CHANGED); });

    await waitFor(() => expect(result.current.categoryHints).toEqual(HINTS));
  });

  it('moves the operation through the operations context, then answers the hint', async () => {
    const { result } = await renderHook(() => useCategoryHints({ updateOperation }));
    await waitFor(() => expect(result.current.categoryHints).toEqual(HINTS));

    await act(async () => { await result.current.applyHint('41', 'restaurants'); });

    expect(updateOperation).toHaveBeenCalledWith('41', { categoryId: 'restaurants' });
    // Settling forgets the hint and may offer to make the category the default.
    expect(settleMovedHint).toHaveBeenCalledWith('41', 'restaurants');
    expect(clearCategoryHint).not.toHaveBeenCalled();
    // The receipt asked the question just answered here.
    expect(dismissAddedOperationsAlertFor).toHaveBeenCalledWith('41');
    expect(result.current.categoryHints).toEqual({});
  });

  describe('default-category offers', () => {
    beforeEach(() => {
      loadDefaultOffers.mockResolvedValue(OFFERS);
    });

    it('loads the stored offers with the hints', async () => {
      const { result } = await renderHook(() => useCategoryHints({ updateOperation }));

      await waitFor(() => expect(result.current.defaultOffers).toEqual(OFFERS));
      expect(result.current.categoryHints).toEqual(HINTS);
    });

    it('makes the category the default and takes the strip down', async () => {
      const { result } = await renderHook(() => useCategoryHints({ updateOperation }));
      await waitFor(() => expect(result.current.defaultOffers).toEqual(OFFERS));
      const reads = loadDefaultOffers.mock.calls.length;

      await act(async () => { await result.current.acceptDefaultOffer('52'); });

      expect(acceptDefaultOffer).toHaveBeenCalledWith('52');
      expect(result.current.defaultOffers).toEqual({});
      // Nothing to correct: no extra read.
      expect(loadDefaultOffers).toHaveBeenCalledTimes(reads);
    });

    it('re-reads when the rule could not be rebound', async () => {
      acceptDefaultOffer.mockResolvedValue(false);
      const { result } = await renderHook(() => useCategoryHints({ updateOperation }));
      await waitFor(() => expect(result.current.defaultOffers).toEqual(OFFERS));

      await act(async () => { await result.current.acceptDefaultOffer('52'); });

      // A failed write kept the offer, so the re-read shows it again.
      await waitFor(() => expect(result.current.defaultOffers).toEqual(OFFERS));
    });

    it('keeps the default on decline', async () => {
      const { result } = await renderHook(() => useCategoryHints({ updateOperation }));
      await waitFor(() => expect(result.current.defaultOffers).toEqual(OFFERS));

      await act(async () => { await result.current.declineDefaultOffer('52'); });

      expect(declineDefaultOffer).toHaveBeenCalledWith('52');
      expect(acceptDefaultOffer).not.toHaveBeenCalled();
      expect(result.current.defaultOffers).toEqual({});
    });

    it('shows the offer again when the decline could not be saved', async () => {
      declineDefaultOffer.mockResolvedValue(false);
      const { result } = await renderHook(() => useCategoryHints({ updateOperation }));
      await waitFor(() => expect(result.current.defaultOffers).toEqual(OFFERS));

      await act(async () => { await result.current.declineDefaultOffer('52'); });

      await waitFor(() => expect(result.current.defaultOffers).toEqual(OFFERS));
    });
  });

  it('does not let a read started before an answer bring the hint back', async () => {
    const { result } = await renderHook(() => useCategoryHints({ updateOperation }));
    await waitFor(() => expect(result.current.categoryHints).toEqual(HINTS));
    let finishRead;
    loadCategoryHints.mockImplementationOnce(() => new Promise((resolve) => { finishRead = resolve; }));

    // A foreground return (or any event) starts a read...
    await act(async () => { appEvents.emit(EVENTS.CATEGORY_HINTS_CHANGED); });
    // ...the user answers before it lands...
    await act(async () => { await result.current.dismissHint('41'); });
    // ...and the read comes back with the hint still stored.
    await act(async () => { finishRead(HINTS); });

    expect(result.current.categoryHints).toEqual({});
  });

  it('offers the hint again when the move fails', async () => {
    updateOperation.mockRejectedValue(new Error('db down'));
    const { result } = await renderHook(() => useCategoryHints({ updateOperation }));
    await waitFor(() => expect(result.current.categoryHints).toEqual(HINTS));

    await act(async () => { await result.current.applyHint('41', 'restaurants'); });

    expect(clearCategoryHint).not.toHaveBeenCalled();
    await waitFor(() => expect(result.current.categoryHints).toEqual(HINTS));
  });

  it('keeps the category on dismiss', async () => {
    const { result } = await renderHook(() => useCategoryHints({ updateOperation }));
    await waitFor(() => expect(result.current.categoryHints).toEqual(HINTS));

    await act(async () => { await result.current.dismissHint('41'); });

    expect(updateOperation).not.toHaveBeenCalled();
    expect(clearCategoryHint).toHaveBeenCalledWith('41');
    expect(dismissAddedOperationsAlertFor).toHaveBeenCalledWith('41');
    expect(result.current.categoryHints).toEqual({});
  });

  it('stops listening once unmounted', async () => {
    const { unmount } = await renderHook(() => useCategoryHints({ updateOperation }));
    await waitFor(() => expect(loadCategoryHints).toHaveBeenCalledTimes(1));
    await unmount();

    appEvents.emit(EVENTS.CATEGORY_HINTS_CHANGED);

    expect(loadCategoryHints).toHaveBeenCalledTimes(1);
  });
});
