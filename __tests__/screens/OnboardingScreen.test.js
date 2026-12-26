import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import OnboardingScreen from '../../app/screens/OnboardingScreen';
import { useAccountsActions } from '../../app/contexts/AccountsActionsContext';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';
import { hasOwnBooks, startWithOwnMoney, startWithSampleData } from '../../app/services/firstRun';
import { TOUR_STATE, rememberTour } from '../../app/services/tourState';

// What the tour does with these is its own tests' business.
const mockTour = { current: null };
jest.mock('../../app/components/onboarding/Tour', () => {
  const { View } = require('react-native');
  return function MockTour(props) {
    mockTour.current = props;
    // eslint-disable-next-line react/prop-types
    return <View testID="tour">{props.corner}</View>;
  };
});

const mockPreviewLanguage = jest.fn();
const mockLocalization = { current: null };
jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => mockLocalization.current,
}));

jest.mock('../../app/services/firstRun', () => ({
  hasOwnBooks: jest.fn(),
  startWithOwnMoney: jest.fn(),
  startWithSampleData: jest.fn(),
}));
jest.mock('../../app/services/tourState', () => ({
  TOUR_STATE: jest.requireActual('../../app/services/tourState').TOUR_STATE,
  rememberTour: jest.fn(async () => {}),
}));

const books = { currency: 'EUR', accounts: [{ name: 'Card', balance: '10' }], purchase: null };

describe('OnboardingScreen', () => {
  const onDone = jest.fn();
  const reload = jest.fn();
  const whenResetIsOver = jest.fn();
  let unsubscribe;

  beforeEach(() => {
    jest.clearAllMocks();
    hasOwnBooks.mockResolvedValue(false);
    startWithOwnMoney.mockResolvedValue(undefined);
    startWithSampleData.mockResolvedValue(undefined);
    whenResetIsOver.mockResolvedValue(undefined);
    useAccountsActions.mockReturnValue({ whenResetIsOver });
    mockLocalization.current = {
      t: (key) => key,
      language: 'de',
      availableLanguages: ['en', 'ru', 'de'],
      previewLanguage: mockPreviewLanguage,
    };
    unsubscribe = appEvents.on(EVENTS.RELOAD_ALL, reload);
  });
  afterEach(() => unsubscribe());

  const show = async (props) => {
    const screen = await render(<OnboardingScreen isReturning={false} onDone={onDone} {...props} />);
    await act(async () => {});
    return screen;
  };
  const tour = () => mockTour.current;

  it('tells the whole story to someone new, in the language of the phone', async () => {
    await show();

    expect(tour()).toMatchObject({ language: 'de', hasSetup: true, opensOnSetup: false });
    expect(tour().isReplay).toBeFalsy();
  });

  it('opens the books in the language on the screen, and has the app read them', async () => {
    await show();
    await act(async () => tour().onStart(books));

    expect(startWithOwnMoney).toHaveBeenCalledWith({ language: 'de', ...books });
    expect(startWithOwnMoney.mock.invocationCallOrder[0]).toBeLessThan(reload.mock.invocationCallOrder[0]);
    expect(reload).toHaveBeenCalledTimes(1);
    // The finale comes first.
    expect(onDone).not.toHaveBeenCalled();
    expect(rememberTour).not.toHaveBeenCalled();
    tour().onDone();
    expect(onDone).toHaveBeenCalledWith({ panel: null });
    expect(rememberTour.mock.calls).toEqual([[TOUR_STATE.seen]]);
  });

  it('opens the sample data', async () => {
    await show();
    await act(async () => tour().onSample());
    tour().onDone();

    expect(startWithSampleData).toHaveBeenCalledWith({ language: 'de' });
    expect(startWithOwnMoney).not.toHaveBeenCalled();
    expect(reload).toHaveBeenCalledTimes(1);
    expect(onDone).toHaveBeenCalledWith({ panel: null });
  });

  it('opens empty books for a backup and goes on to where it is restored', async () => {
    await show();
    await act(async () => tour().onBackup(books));
    tour().onDone();

    expect(startWithOwnMoney).toHaveBeenCalledWith({ language: 'de', ...books });
    expect(onDone).toHaveBeenCalledWith({ panel: 'import' });
  });

  it.each([
    ['onStart', startWithOwnMoney], ['onSample', startWithSampleData], ['onBackup', startWithOwnMoney],
  ])('lets the tour know when %s fails, and reads nothing', async (handler, service) => {
    service.mockRejectedValue(new Error('disk full'));
    await show();
    let failure;
    await act(async () => { failure = await tour()[handler](books).catch((error) => error); });

    expect(failure.message).toBe('disk full');
    expect(reload).not.toHaveBeenCalled();
    // A backup that has not begun does not lead anywhere later.
    tour().onDone();
    expect(onDone).toHaveBeenCalledWith({ panel: null });
  });

  describe('records that are there already', () => {
    it('are not added to: the tour only shows the app', async () => {
      hasOwnBooks.mockResolvedValue(true);
      await show();

      expect(tour().hasSetup).toBe(false);
      // Nothing else tells that they have seen it: no books are opened.
      tour().onDone();
      expect(rememberTour.mock.calls).toEqual([[TOUR_STATE.seen]]);
    });

    it('are taken for missing when they cannot be looked for', async () => {
      const report = jest.spyOn(console, 'error').mockImplementation(() => {});
      hasOwnBooks.mockRejectedValue(new Error('no such table'));
      await show();

      // Whatever is there is safe: the books are not opened over it (see firstRun).
      expect(tour().hasSetup).toBe(true);
      expect(report).toHaveBeenCalled();
      report.mockRestore();
    });
  });

  describe('after a reset', () => {
    let finishReset;
    beforeEach(() => {
      const reset = new Promise((resolve) => { finishReset = () => act(async () => resolve()); });
      whenResetIsOver.mockReturnValue(reset);
    });

    it('opens on the balances and does not look at tables that are being made', async () => {
      await show({ isReturning: true });
      expect(tour()).toMatchObject({ hasSetup: true, opensOnSetup: true });
      expect(hasOwnBooks).not.toHaveBeenCalled();

      await finishReset();
      expect(tour()).toMatchObject({ hasSetup: true, opensOnSetup: true });
      expect(onDone).not.toHaveBeenCalled();
    });

    it('waits for the tables before it writes to them', async () => {
      await show({ isReturning: true });
      let isDone = false;
      await act(async () => { tour().onStart(books).then(() => { isDone = true; }); });
      expect(startWithOwnMoney).not.toHaveBeenCalled();

      await finishReset();
      expect(startWithOwnMoney).toHaveBeenCalledTimes(1);
      expect(isDone).toBe(true);
    });

    it('does not take the books it has just opened for old ones', async () => {
      startWithOwnMoney.mockImplementation(async () => { hasOwnBooks.mockResolvedValue(true); });
      await show({ isReturning: true });
      await act(async () => { tour().onStart(books); });
      await finishReset();

      expect(startWithOwnMoney).toHaveBeenCalledTimes(1);
      // The finale is still to come.
      expect(onDone).not.toHaveBeenCalled();
    });

    it('goes back to the records when it has failed and they are still there', async () => {
      hasOwnBooks.mockResolvedValue(true);
      await show({ isReturning: true });
      expect(onDone).not.toHaveBeenCalled();
      await finishReset();

      // The app was emptied when the reset began, and has to read them again.
      expect(reload).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledTimes(1);
      expect(onDone).toHaveBeenCalledWith({ panel: null });
      expect(startWithOwnMoney).not.toHaveBeenCalled();
      expect(rememberTour).not.toHaveBeenCalled();
    });
  });

  describe('the language', () => {
    it('can be another one, picked from a list that begins with the phone\'s', async () => {
      const screen = await show();
      expect(screen.queryByTestId('tour-languages-ru')).toBeNull();
      await fireEvent.press(screen.getByTestId('tour-language'));

      expect(screen.getAllByTestId(/^tour-languages-/).map(({ props }) => props.testID)).toEqual([
        'tour-languages-de', 'tour-languages-en', 'tour-languages-ru',
      ]);
      expect(screen.getByTestId('tour-languages-de').props.accessibilityState).toEqual({ checked: true });
      // Named in itself, and in English for whoever cannot read that.
      expect(screen.getByTestId('tour-languages-ru').props.accessibilityLabel).toBe('Русский, Russian');
      expect(screen.getByTestId('tour-languages-en').props.accessibilityLabel).toBe('English');
      await fireEvent.press(screen.getByTestId('tour-languages-ru'));

      // Not stored: that would mark the first launch as done.
      expect(mockPreviewLanguage).toHaveBeenCalledWith('ru');
    });

    it('goes with the books that are opened after it was changed', async () => {
      const screen = await show();
      mockLocalization.current = { ...mockLocalization.current, language: 'ru' };
      await screen.rerender(<OnboardingScreen isReturning={false} onDone={onDone} />);
      await act(async () => tour().onStart(books));

      expect(startWithOwnMoney).toHaveBeenCalledWith({ language: 'ru', ...books });
    });
  });
});
