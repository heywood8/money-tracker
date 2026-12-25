import React from 'react';
import { BackHandler, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import { Gesture } from 'react-native-gesture-handler';
import { useReducedMotion } from 'react-native-reanimated';
import Tour from '../../../app/components/onboarding/Tour';
import { aheadAmount } from '../../../app/components/onboarding/AheadStage';
import { COFFEE, GROCERIES } from '../../../app/components/onboarding/tourCategories';
import * as haptics from '../../../app/services/haptics';
import { exampleAmount } from '../../../app/utils/tourFigures';
import en from '../../../assets/i18n/en.json';

jest.mock('../../../app/services/haptics', () => ({
  tapLight: jest.fn(), selection: jest.fn(), success: jest.fn(), error: jest.fn(), keyPress: jest.fn(),
}));
jest.mock('../../../app/utils/deviceLocale', () => ({ guessCurrency: jest.fn(() => 'USD') }));

const t = (key) => en[key] ?? key;
const NO_BALANCES = [{ name: en.tour_card, balance: '0' }, { name: en.tour_cash, balance: '0' }];

describe('Tour', () => {
  const handlers = { onStart: jest.fn(), onSample: jest.fn(), onBackup: jest.fn(), onDone: jest.fn() };
  let goBack;
  let pans;
  let buildPan;

  beforeEach(() => {
    jest.clearAllMocks();
    // React's `act` keeps the first setImmediate it sees: a faked one is gone with its test.
    jest.useFakeTimers({ doNotFake: ['setImmediate'] });
    useReducedMotion.mockReturnValue(false);
    Object.values(handlers).forEach((handler) => handler.mockReset().mockResolvedValue(undefined));
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      goBack = handler;
      return { remove: jest.fn() };
    });
    pans = [];
    buildPan = Gesture.Pan.getMockImplementation();
    Gesture.Pan.mockImplementation(() => {
      const pan = buildPan();
      pans.push(pan);
      return pan;
    });
  });
  afterEach(() => {
    Gesture.Pan.mockImplementation(buildPan);
    BackHandler.addEventListener.mockRestore();
    jest.useRealTimers();
  });

  const tour = (props) => <Tour language="en" t={t} hasSetup corner={<Text>corner</Text>} {...handlers} {...props} />;
  const pass = (ms) => act(async () => { await jest.advanceTimersByTimeAsync(ms); });
  const press = (screen, id) => fireEvent.press(screen.getByTestId(id));
  const next = async (screen, times = 1) => {
    for (let i = 0; i < times; i += 1) await press(screen, 'tour-next');
  };
  const type = async (screen, keys) => {
    for (const key of keys) await press(screen, `tour-key-${key}`);
  };
  const recordPurchase = async (screen, keys, category) => {
    await type(screen, keys);
    await press(screen, `tour-category-${category.id}`);
    await pass(200);
  };
  /** The example types itself, key by key: every one is drawn before the next. */
  const watchExample = async (screen) => {
    await press(screen, 'tour-example');
    for (let i = 0; i < 10; i += 1) await pass(170);
    expect(screen.getByTestId('tour-record-done')).toBeTruthy();
  };
  const buttonOf = (screen) => screen.getByTestId('tour-next').props.accessibilityLabel;
  /** The gesture that turns the pages, as it is now. */
  const pager = () => pans.filter(({ enabled }) => enabled.mock.calls.length).at(-1);
  const swipe = (translationX, velocityX = 0) => act(async () => {
    const [start, update, end] = ['onStart', 'onUpdate', 'onEnd'].map((name) => pager()[name].mock.calls[0][0]);
    start();
    update({ translationX });
    end({ translationX, velocityX });
  });

  describe('the story', () => {
    it('begins with her, the promise and two ways on', async () => {
      const screen = await render(tour());

      screen.getByText(en.tour_hello_title);
      screen.getByText(en.tour_hello_body);
      screen.getByText(en.tour_hello_promise);
      expect(buttonOf(screen)).toBe(en.tour_show_me);
      expect(screen.getByTestId('tour-skip-all')).toBeTruthy();
      screen.getByText('corner');
      // Nothing to go back to, and no steps to count yet.
      expect(screen.queryByTestId('tour-back')).toBeNull();
      expect(screen.queryByTestId('tour-dots')).toBeNull();
    });

    it('is one message a page, with a way on that never has to be earned', async () => {
      const screen = await render(tour());
      for (const title of ['tour_record_title', 'tour_bank_title', 'tour_ahead_title', 'tour_plan_title']) {
        await next(screen);
        screen.getByText(en[title]);
        expect(buttonOf(screen)).toBe(en.tour_next);
        expect(screen.getByTestId('tour-skip')).toBeTruthy();
        expect(screen.queryByText('corner')).toBeNull();
      }
      await next(screen);

      screen.getByText(en.tour_setup_title);
      expect(buttonOf(screen)).toBe(en.tour_start);
      expect(screen.queryByTestId('tour-skip')).toBeNull();
    });

    it('counts the steps for a screen reader', async () => {
      const screen = await render(tour());
      await next(screen, 3);

      expect(screen.getByTestId('tour-dots').props.accessibilityValue).toEqual({ min: 1, max: 5, now: 3 });
    });

    it('goes back by the arrow and by the button of the phone, and leaves the app from the first page', async () => {
      const screen = await render(tour());
      await next(screen, 2);
      await press(screen, 'tour-back');
      screen.getByText(en.tour_record_title);

      await act(async () => { expect(goBack()).toBe(true); });
      screen.getByText(en.tour_hello_title);
      expect(goBack()).toBe(false);
      expect(handlers.onDone).not.toHaveBeenCalled();
    });

    it('is turned by a swipe too, by one page and never past the balances', async () => {
      const screen = await render(tour());
      await swipe(-300);
      screen.getByText(en.tour_record_title);
      await swipe(-300);
      screen.getByText(en.tour_bank_title);
      await swipe(300);
      screen.getByText(en.tour_record_title);
      // Not far enough, and not fast enough.
      await swipe(-20);
      screen.getByText(en.tour_record_title);

      await next(screen, 4);
      await swipe(-400);
      screen.getByText(en.tour_setup_title);
    });

    it.each([['the first page', 0, 'tour-skip-all'], ['the middle of it', 3, 'tour-skip']])(
      'skips from %s to the only thing the app has to know', async (_name, pages, link) => {
        const screen = await render(tour());
        await next(screen, pages);
        await press(screen, link);

        screen.getByText(en.tour_setup_title);
      },
    );
  });

  describe('the first record', () => {
    it('says how quick it was, and can be undone', async () => {
      const screen = await render(tour());
      await next(screen);
      await type(screen, ['4', '.', '5']);
      await pass(6000);
      await press(screen, `tour-category-${GROCERIES.id}`);
      await pass(200);

      screen.getByText(en.tour_record_done_in.replace('{seconds}', '6'));
      screen.getByText(en.tour_record_done_in_body);
      await press(screen, 'tour-undo');
      screen.getByText(en.tour_record_title);
      expect(screen.getByTestId('tour-keypad')).toBeTruthy();
    });

    it('says nothing of the time when it took its time', async () => {
      const screen = await render(tour());
      await next(screen);
      await type(screen, ['4']);
      await pass(45000);
      await press(screen, `tour-category-${GROCERIES.id}`);
      await pass(200);

      screen.getByText(en.tour_record_done);
    });

    it('can be an example', async () => {
      const screen = await render(tour());
      await next(screen);
      await watchExample(screen);

      screen.getByText(en.tour_record_done);
      screen.getByText(`$${exampleAmount('USD', 1)}`);
    });

    it('is in the day the bank page shows', async () => {
      const screen = await render(tour());
      await next(screen);
      await recordPurchase(screen, ['7', '7'], GROCERIES);
      await next(screen);

      screen.getByText('$77.00');
    });
  });

  describe('what she is rolled over', () => {
    const swipeReader = (screen, id, times) => act(async () => {
      for (let i = 0; i < times; i += 1) {
        screen.getByTestId(id).props.onAccessibilityAction({ nativeEvent: { actionName: 'increment' } });
        await Promise.resolve();
      }
    });

    it.each([
      ['Dec 31', new Date(2026, 11, 25, 12), 5], ['Feb 28', new Date(2027, 1, 3, 12), 4],
    ])('tells the end of the month once she has been taken there: %s', async (label, now, swipes) => {
      jest.setSystemTime(now);
      const screen = await render(tour());
      await next(screen, 3);
      for (let i = 1; i < swipes; i += 1) await swipeReader(screen, 'tour-ahead', 1);
      screen.getByText(en.tour_ahead_body);
      await swipeReader(screen, 'tour-ahead', 1);

      screen.getByText(label);
      screen.getByText(en.tour_ahead_done.replace('{amount}', aheadAmount(1, 'USD', 'en')));
    });

    it('says what a limit does once one has been set', async () => {
      const screen = await render(tour());
      await next(screen, 4);
      screen.getByText(en.tour_plan_body);
      const before = screen.getByTestId('tour-plan-amount').props.children;
      await swipeReader(screen, 'tour-plan', 1);

      screen.getByText(en.tour_plan_done);
      expect(screen.getByTestId('tour-plan-amount').props.children).not.toBe(before);
    });
  });

  describe('the start', () => {
    const toFinale = async (screen) => {
      await press(screen, 'tour-next');
      await pass(1000);
    };

    it('opens the books with the balances and the purchase the user has made', async () => {
      const screen = await render(tour());
      await next(screen);
      await recordPurchase(screen, ['1', '2', '.', '5'], GROCERIES);
      await next(screen, 4);
      await type(screen, ['9', '0', '0']);
      await press(screen, 'tour-box-cash');
      await type(screen, ['4', '0', '.']);
      await toFinale(screen);

      expect(handlers.onStart).toHaveBeenCalledTimes(1);
      expect(handlers.onStart).toHaveBeenCalledWith({
        currency: 'USD',
        accounts: [{ name: en.tour_card, balance: '900' }, { name: en.tour_cash, balance: '40' }],
        purchase: { amount: '12.5', categoryId: GROCERIES.id },
      });
      expect(screen.getByTestId('tour-finale')).toBeTruthy();
      screen.getByText(en.tour_finale_record);
    });

    it('asks for nothing: the figures can come later', async () => {
      const screen = await render(tour());
      await press(screen, 'tour-skip-all');
      await toFinale(screen);

      expect(handlers.onStart).toHaveBeenCalledWith({ currency: 'USD', accounts: NO_BALANCES, purchase: null });
      screen.getByText(en.tour_finale_empty);
    });

    it('keeps the example out of the books', async () => {
      const screen = await render(tour());
      await next(screen);
      await watchExample(screen);
      await next(screen, 4);
      await toFinale(screen);

      expect(handlers.onStart.mock.calls[0][0].purchase).toBeNull();
      screen.getByText(en.tour_finale_empty);
    });

    it('goes home from the finale, and only then is done', async () => {
      const screen = await render(tour());
      await press(screen, 'tour-skip-all');
      await toFinale(screen);
      expect(handlers.onDone).not.toHaveBeenCalled();
      await press(screen, 'tour-done');

      expect(handlers.onDone).toHaveBeenCalledTimes(1);
    });

    it('takes the back button of the phone on the finale for the same', async () => {
      const screen = await render(tour());
      await press(screen, 'tour-skip-all');
      await toFinale(screen);
      await act(async () => { expect(goBack()).toBe(true); });

      expect(handlers.onDone).toHaveBeenCalledTimes(1);
    });

    it('waits for the books, and cannot be left meanwhile', async () => {
      let open;
      handlers.onStart.mockReturnValue(new Promise((resolve) => { open = resolve; }));
      const screen = await render(tour());
      await press(screen, 'tour-skip-all');
      await toFinale(screen);

      expect(screen.queryByTestId('tour-finale')).toBeNull();
      expect(goBack()).toBe(true);
      expect(handlers.onDone).not.toHaveBeenCalled();

      await act(async () => open());
      expect(screen.getByTestId('tour-finale')).toBeTruthy();
    });

    it('comes back to the balances when they could not be saved, with nothing lost', async () => {
      const report = jest.spyOn(console, 'error').mockImplementation(() => {});
      handlers.onStart.mockRejectedValueOnce(new Error('disk full'));
      const screen = await render(tour());
      await press(screen, 'tour-skip-all');
      await type(screen, ['5', '0']);
      await toFinale(screen);

      screen.getByText(en.tour_setup_error);
      expect(haptics.error).toHaveBeenCalled();
      expect(screen.getByTestId('tour-balance-card').props.children).toBe('50');
      expect(screen.queryByTestId('tour-finale')).toBeNull();

      await toFinale(screen);
      expect(handlers.onStart).toHaveBeenCalledTimes(2);
      expect(screen.getByTestId('tour-finale')).toBeTruthy();
      report.mockRestore();
    });
  });

  describe('the other ways in', () => {
    it('looks around with the sample data, with no ceremony', async () => {
      const screen = await render(tour());
      await press(screen, 'tour-skip-all');
      await press(screen, 'tour-sample');
      await pass(0);

      expect(handlers.onSample).toHaveBeenCalledTimes(1);
      expect(handlers.onStart).not.toHaveBeenCalled();
      expect(handlers.onDone).toHaveBeenCalledTimes(1);
    });

    it('opens empty books to restore a backup into, whatever has been typed', async () => {
      const screen = await render(tour());
      await press(screen, 'tour-skip-all');
      await type(screen, ['5']);
      await press(screen, 'tour-backup');
      await pass(0);

      expect(handlers.onBackup).toHaveBeenCalledWith({ currency: 'USD', accounts: NO_BALANCES, purchase: null });
      expect(handlers.onDone).toHaveBeenCalledTimes(1);
    });

    it.each([['tour-sample', 'onSample'], ['tour-backup', 'onBackup']])('stays when %s fails', async (link, handler) => {
      const report = jest.spyOn(console, 'error').mockImplementation(() => {});
      handlers[handler].mockRejectedValueOnce(new Error('disk full'));
      const screen = await render(tour());
      await press(screen, 'tour-skip-all');
      await press(screen, link);
      await pass(0);

      screen.getByText(en.tour_setup_error);
      expect(handlers.onDone).not.toHaveBeenCalled();
      report.mockRestore();
    });
  });

  describe('the currency', () => {
    it('is the one of the phone, until another is chosen for all of it', async () => {
      const screen = await render(tour());
      await next(screen);
      await recordPurchase(screen, ['1', '2', '.', '5'], COFFEE);
      await press(screen, 'tour-undo');
      await press(screen, 'tour-currency');
      await press(screen, 'tour-currencies-JPY');
      await recordPurchase(screen, [], COFFEE);
      // The yen has nothing smaller than one.
      screen.getByText('¥12');

      await press(screen, 'tour-skip');
      await press(screen, 'tour-next');
      await pass(1000);
      expect(handlers.onStart.mock.calls[0][0]).toMatchObject({
        currency: 'JPY', purchase: { amount: '12', categoryId: COFFEE.id },
      });
    });

    it('forgets a purchase too small for a currency of whole units', async () => {
      const screen = await render(tour());
      await next(screen);
      await recordPurchase(screen, ['0', '.', '5'], COFFEE);
      screen.getByText('$0.50');
      await press(screen, 'tour-skip');
      await press(screen, 'tour-currency');
      await press(screen, 'tour-currencies-JPY');
      await press(screen, 'tour-next');
      await pass(1000);

      expect(handlers.onStart).toHaveBeenCalledWith({ currency: 'JPY', accounts: NO_BALANCES, purchase: null });
      screen.getByText(en.tour_finale_empty);
    });

    it('counts the example in what is chosen, and takes the small change off the balances', async () => {
      const screen = await render(tour());
      await next(screen);
      await watchExample(screen);
      await press(screen, 'tour-skip');
      await type(screen, ['9', '.', '9', '9']);
      await press(screen, 'tour-currency');
      await press(screen, 'tour-currencies-AMD');

      expect(screen.getByTestId('tour-balance-card').props.children).toBe('9');
    });

    it('is the user\'s own where there is one', async () => {
      const screen = await render(tour({ ownCurrency: 'GEL' }));
      await next(screen);

      screen.getByText('GEL');
    });
  });

  describe('after a reset', () => {
    it('opens on the balances, with the story a step back', async () => {
      const screen = await render(tour({ opensOnSetup: true }));

      screen.getByText(en.tour_setup_title);
      screen.getByText('corner');
      // They would count steps the user has not taken.
      expect(screen.queryByTestId('tour-dots', { includeHiddenElements: true })).toBeNull();
      await press(screen, 'tour-back');
      screen.getByText(en.tour_plan_title);
    });
  });

  describe('shown again', () => {
    const replay = (props) => tour({ hasSetup: false, isReplay: true, ...props });

    it('ends with the story, and keeps nothing', async () => {
      const screen = await render(replay());
      await next(screen);
      screen.getByText(en.tour_example);
      await recordPurchase(screen, ['5'], COFFEE);
      await next(screen, 3);
      screen.getByText(en.tour_plan_title);
      expect(buttonOf(screen)).toBe(en.tour_got_it);
      await next(screen);

      expect(handlers.onDone).toHaveBeenCalledTimes(1);
      expect(handlers.onStart).not.toHaveBeenCalled();
    });

    it('is left from anywhere, and by the back button from the first page', async () => {
      const screen = await render(replay());
      expect(screen.queryByTestId('tour-skip-all')).toBeNull();
      expect(goBack()).toBe(true);
      expect(handlers.onDone).toHaveBeenCalledTimes(1);

      await next(screen, 2);
      await press(screen, 'tour-skip');
      expect(handlers.onDone).toHaveBeenCalledTimes(2);
    });
  });

  it('shows the app to someone whose books are there already, and leaves it at that', async () => {
    const screen = await render(tour({ hasSetup: false }));
    await press(screen, 'tour-skip-all');

    expect(handlers.onDone).toHaveBeenCalledTimes(1);
    expect(handlers.onStart).not.toHaveBeenCalled();
  });

  it('has everything in place with reduced motion', async () => {
    useReducedMotion.mockReturnValue(true);
    const screen = await render(tour());
    await next(screen, 2);
    // The scene that plays itself is over.
    expect(screen.getAllByText('CITY TAXI')).toHaveLength(2);
    await press(screen, 'tour-skip');
    await press(screen, 'tour-next');
    await pass(0);
    await press(screen, 'tour-done');

    expect(handlers.onDone).toHaveBeenCalledTimes(1);
  });
});
