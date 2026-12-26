import React from 'react';
import { act, render } from '@testing-library/react-native';
import { useReducedMotion } from 'react-native-reanimated';
import BankStage from '../../../app/components/onboarding/BankStage';
import { TAXI } from '../../../app/components/onboarding/tourCategories';
import { bankLayout, tourLayout } from '../../../app/components/onboarding/tourLayout';
import en from '../../../assets/i18n/en.json';

jest.mock('../../../app/services/haptics', () => ({ selection: jest.fn() }));

const t = (key) => en[key] ?? key;
const layout = tourLayout({ width: 412, height: 915, top: 38, bottom: 24, fontScale: 1 });
const small = tourLayout({ width: 360, height: 640, top: 24, bottom: 48, fontScale: 1 });

describe('BankStage', () => {
  const onLand = jest.fn();
  const stage = (props) => (
    <BankStage layout={layout} currency="USD" language="en" t={t} isCurrent purchase={null} onLand={onLand} {...props} />
  );
  /** Lets the scene play on: every step waits for the one before it. */
  const play = async (...waits) => {
    for (const ms of waits) await act(async () => { jest.advanceTimersByTime(ms); });
  };
  const amounts = (screen) => screen.getAllByText(/^\$[\d,.]+$/).map(({ props }) => props.children);

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    useReducedMotion.mockReturnValue(false);
  });
  afterEach(() => jest.useRealTimers());

  it('starts with the day as the user left it: nothing of the bank in it', async () => {
    const screen = await render(stage());

    screen.getByText(en.today);
    screen.getByText(en.coffee_cafe);
    screen.getByText(en.restaurants);
    expect(screen.queryByText('GREEN MARKET')).toBeNull();
    // The day's sum over the two records.
    expect(amounts(screen)).toEqual(['$36.90', '$4.50', '$32.40']);
  });

  it('turns one notification into a record and then the next, and counts them', async () => {
    const screen = await render(stage());

    await play(500, 800);
    expect(onLand).not.toHaveBeenCalled();
    await play(850);
    expect(onLand).toHaveBeenCalledTimes(1);
    screen.getByText(en.groceries);
    expect(screen.queryByText(en.taxi)).toBeNull();

    await play(1150, 750);
    expect(onLand).toHaveBeenCalledTimes(2);
    screen.getByText(en.taxi);
    // The last notification over the sum of the day and its four records, the newest first.
    expect(amounts(screen)).toEqual(['$10.80', '$71.10', '$10.80', '$23.40', '$4.50', '$32.40']);
  });

  it('waits to be on the screen', async () => {
    const screen = await render(stage({ isCurrent: false }));
    await play(20000, 20000, 20000);

    expect(onLand).not.toHaveBeenCalled();
    expect(screen.queryByText('GREEN MARKET')).toBeNull();
  });

  it('has the purchase the user has just made in the day', async () => {
    const screen = await render(stage({ purchase: { amount: '100', category: TAXI } }));

    expect(amounts(screen)).toEqual(['$132.40', '$100.00', '$32.40']);
    screen.getByText(en.taxi);
  });

  it('is at its end at once with reduced motion, and quiet about it', async () => {
    useReducedMotion.mockReturnValue(true);
    const screen = await render(stage());

    screen.getByText(en.groceries);
    expect(screen.getAllByText('CITY TAXI')).toHaveLength(2);
    expect(onLand).not.toHaveBeenCalled();
  });

  it('has a bolt after the name of what came from the bank, as the lists of the app do', async () => {
    useReducedMotion.mockReturnValue(true);
    const screen = await render(stage());

    const bolts = screen.getAllByTestId('op-from-notification');
    expect(bolts.map(({ props }) => props.name)).toEqual(['lightning-bolt', 'lightning-bolt']);
    expect(bolts.map((bolt) => bolt.parent.children[0].props.children)).toEqual([en.taxi, en.groceries]);
  });

  it('drops the oldest records where there is no room for them', async () => {
    useReducedMotion.mockReturnValue(true);
    const { rowCount } = bankLayout(small);
    const screen = await render(stage({ layout: small }));

    expect(rowCount).toBe(2);
    screen.getByText(en.taxi);
    screen.getByText(en.groceries);
    expect(screen.queryByText(en.restaurants)).toBeNull();
    // What is not there is not in the sum either.
    expect(amounts(screen)).toEqual(['$10.80', '$34.20', '$10.80', '$23.40']);
  });

  it('plays once', async () => {
    await render(stage());
    await play(500, 800, 850, 1150, 750);
    onLand.mockClear();
    await play(20000, 20000);

    expect(onLand).not.toHaveBeenCalled();
  });
});
