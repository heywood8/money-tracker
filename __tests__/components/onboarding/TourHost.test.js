import React from 'react';
import { BackHandler, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import TourHost from '../../../app/components/onboarding/TourHost';
import { COFFEE } from '../../../app/components/onboarding/tourCategories';
import { useAccountsData } from '../../../app/contexts/AccountsDataContext';
import { TourProvider, useTourActions, useTourState } from '../../../app/contexts/TourContext';
import Tappable from '../../../app/components/Tappable';
import { executeQuery, executeTransaction } from '../../../app/services/db';
import en from '../../../assets/i18n/en.json';

const mockT = (key) => en[key] ?? key;
jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: mockT, language: 'en' }),
}));
jest.mock('../../../app/utils/deviceLocale', () => ({ guessCurrency: () => 'USD' }));
jest.mock('../../../app/services/db', () => ({ executeQuery: jest.fn(), executeTransaction: jest.fn() }));
jest.mock('../../../app/services/haptics', () => ({
  tapLight: jest.fn(), selection: jest.fn(), success: jest.fn(), error: jest.fn(), keyPress: jest.fn(),
}));

let mockRowRenders = 0;
const SettingsRow = () => {
  const { openTour } = useTourActions();
  mockRowRenders += 1;
  return <Tappable onPress={openTour} testID="open"><Text>How Penny works</Text></Tappable>;
};

describe('TourHost', () => {
  let goBack;
  beforeEach(() => {
    jest.clearAllMocks();
    mockRowRenders = 0;
    jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_event, handler) => {
      goBack = handler;
      return { remove: jest.fn() };
    });
    useAccountsData.mockReturnValue({ visibleAccounts: [{ id: 1, currency: 'GBP' }, { id: 2, currency: 'USD' }] });
  });
  afterEach(() => BackHandler.addEventListener.mockRestore());

  const show = () => render(<TourProvider><SettingsRow /><TourHost /></TourProvider>);
  const open = async (screen) => {
    await fireEvent.press(screen.getByTestId('open'));
    await act(async () => {});
  };
  const settle = () => act(async () => { await new Promise((resolve) => { setTimeout(resolve, 400); }); });

  it('is nothing until it is asked for, and the row that asks does not render for it', async () => {
    const screen = await show();
    expect(screen.queryByTestId('tour-replay')).toBeNull();
    const renders = mockRowRenders;

    await open(screen);
    expect(screen.getByTestId('tour-replay')).toBeTruthy();
    expect(mockRowRenders).toBe(renders);
  });

  it('shows the app and asks for nothing: no way to skip to the balances', async () => {
    const screen = await show();
    await open(screen);

    screen.getByText(en.tour_hello_title);
    expect(screen.queryByTestId('tour-skip-all')).toBeNull();
    // The examples are in the currency the user has, not the phone's.
    expect(screen.getAllByText(/^£/, { includeHiddenElements: true }).length).toBeGreaterThan(0);
  });

  it.each([
    ['the cross', (screen) => fireEvent.press(screen.getByTestId('tour-close'))],
    ['the back button of the phone', () => act(async () => { expect(goBack()).toBe(true); })],
  ])('goes away with %s', async (_name, leave) => {
    const screen = await show();
    await open(screen);
    await leave(screen);
    await settle();

    expect(screen.queryByTestId('tour-replay')).toBeNull();
  });

  // The user has books, and whatever they do in here is an example.
  it('writes nothing but that it was seen, also when a purchase is typed in it', async () => {
    const screen = await show();
    await open(screen);
    const press = (id) => fireEvent.press(screen.getByTestId(id));
    await press('tour-next');
    await press('tour-key-7');
    await press(`tour-category-${COFFEE.id}`);
    await settle();
    expect(screen.getByTestId('tour-record-done')).toBeTruthy();
    // The bank, the month ahead, the plan, and out.
    for (let i = 0; i < 4; i += 1) await press('tour-next');
    await settle();

    expect(screen.queryByTestId('tour-replay')).toBeNull();
    expect(executeTransaction).not.toHaveBeenCalled();
    expect(executeQuery.mock.calls.map(([, params]) => params.slice(0, 2))).toEqual([['tour_state', 'seen']]);
  });

  it('counts as seen however soon it is closed', async () => {
    const screen = await show();
    await open(screen);
    expect(executeQuery).not.toHaveBeenCalled();
    await fireEvent.press(screen.getByTestId('tour-close'));
    await settle();

    expect(executeQuery.mock.calls.map(([, params]) => params.slice(0, 2))).toEqual([['tour_state', 'seen']]);
  });

  it('can be opened again', async () => {
    const screen = await show();
    await open(screen);
    await fireEvent.press(screen.getByTestId('tour-close'));
    await settle();
    await open(screen);

    expect(screen.getByTestId('tour-replay')).toBeTruthy();
  });

  it('has a currency even without an account', async () => {
    useAccountsData.mockReturnValue({ visibleAccounts: [] });
    const screen = await show();
    await open(screen);

    expect(screen.getAllByText(/^\$/, { includeHiddenElements: true }).length).toBeGreaterThan(0);
  });
});

describe('TourContext', () => {
  it('does nothing without its provider', async () => {
    const seen = {};
    const Probe = () => {
      seen.isOpen = useTourState();
      seen.actions = useTourActions();
      return null;
    };
    await render(<Probe />);
    seen.actions.openTour();
    seen.actions.closeTour();

    expect(seen.isOpen).toBe(false);
  });
});
