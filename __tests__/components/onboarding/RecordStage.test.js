import React from 'react';
import { act, fireEvent, render } from '@testing-library/react-native';
import RecordStage from '../../../app/components/onboarding/RecordStage';
import { COFFEE, GROCERIES, TOUR_CATEGORIES } from '../../../app/components/onboarding/tourCategories';
import { tourLayout } from '../../../app/components/onboarding/tourLayout';
import * as haptics from '../../../app/services/haptics';
import { exampleAmount } from '../../../app/utils/tourFigures';
import en from '../../../assets/i18n/en.json';

jest.mock('../../../app/services/haptics', () => ({
  keyPress: jest.fn(), success: jest.fn(), error: jest.fn(), selection: jest.fn(),
}));

const t = (key) => en[key] ?? key;
const layout = tourLayout({ width: 412, height: 915, top: 38, bottom: 24, fontScale: 1 });
const small = tourLayout({ width: 360, height: 640, top: 24, bottom: 48, fontScale: 1 });

describe('RecordStage', () => {
  const onRecord = jest.fn();
  const onCurrencyPress = jest.fn();
  const stage = (props) => (
    <RecordStage
      layout={layout}
      currency="USD"
      language="en"
      t={t}
      purchase={null}
      isExample={false}
      isDemo={false}
      onRecord={onRecord}
      onCurrencyPress={onCurrencyPress}
      {...props}
    />
  );
  const pass = (ms) => act(async () => { jest.advanceTimersByTime(ms); });
  const type = async ({ getByTestId }, keys) => {
    for (const key of keys) await fireEvent.press(getByTestId(`tour-key-${key}`));
  };
  const amountOf = ({ getByTestId }) => getByTestId('tour-amount').props.children;

  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
  });
  afterEach(() => jest.useRealTimers());

  it('records in the order of the app: the amount, then what it was for', async () => {
    const screen = await render(stage());
    await type(screen, ['1', '2', '.', '5']);
    expect(amountOf(screen)).toBe('12.5');
    await pass(3200);

    await fireEvent.press(screen.getByTestId(`tour-category-${GROCERIES.id}`));
    expect(haptics.success).toHaveBeenCalledTimes(1);
    // The chip is seen lit first.
    expect(onRecord).not.toHaveBeenCalled();
    await pass(200);
    expect(onRecord).toHaveBeenCalledTimes(1);
    expect(onRecord).toHaveBeenCalledWith({ amount: '12.5', category: GROCERIES, seconds: 3, isExample: false });
  });

  it('never says it took no time at all', async () => {
    const screen = await render(stage());
    await type(screen, ['7']);
    await fireEvent.press(screen.getByTestId(`tour-category-${COFFEE.id}`));
    await pass(200);

    expect(onRecord.mock.calls[0][0].seconds).toBe(1);
  });

  it.each([[[]], [['0', '.', '0']]])('asks for an amount first (%j)', async (keys) => {
    const screen = await render(stage());
    await type(screen, keys);
    await fireEvent.press(screen.getByTestId(`tour-category-${COFFEE.id}`));
    await pass(1000);

    expect(haptics.error).toHaveBeenCalledTimes(1);
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('groups a long amount the way the language does', async () => {
    const screen = await render(stage({ language: 'de', currency: 'EUR' }));
    await type(screen, ['1', '2', '3', '4', '5']);

    expect(amountOf(screen)).toBe('12.345');
  });

  it('has no decimal point for a currency without small change', async () => {
    const screen = await render(stage({ currency: 'JPY' }));

    expect(screen.queryByTestId('tour-key-.')).toBeNull();
    await type(screen, ['4', '00']);
    expect(amountOf(screen)).toBe('400');
  });

  it('fits the typed amount to another currency', async () => {
    const screen = await render(stage());
    await type(screen, ['1', '2', '.', '5']);
    await screen.rerender(stage({ currency: 'JPY' }));

    expect(amountOf(screen)).toBe('12');
  });

  it('offers as many categories as there is room for, and the other currencies', async () => {
    const screen = await render(stage());
    TOUR_CATEGORIES.forEach(({ id, nameKey }) => {
      const chip = screen.getByTestId(`tour-category-${id}`);
      expect(chip.props.accessibilityLabel).toBe(en[nameKey]);
      expect(chip.props.accessibilityRole).toBe('button');
    });
    await fireEvent.press(screen.getByTestId('tour-currency'));
    expect(onCurrencyPress).toHaveBeenCalledTimes(1);

    await screen.rerender(stage({ layout: small }));
    expect(screen.getAllByTestId(/^tour-category-/)).toHaveLength(4);
  });

  it('names a category in one line, or in two where a line can be broken anywhere', async () => {
    const inEnglish = await render(stage());
    expect(inEnglish.getByText(en.groceries).props.numberOfLines).toBe(1);

    const inJapanese = await render(stage({ t: (key) => (key === 'groceries' ? '食料品' : t(key)) }));
    expect(inJapanese.getByText('食料品').props.numberOfLines).toBe(2);
  });

  describe('once it is recorded', () => {
    const purchase = { amount: '1234.5', category: COFFEE, seconds: 3, isExample: false };

    it('shows the purchase in place of the form', async () => {
      const screen = await render(stage({ purchase }));

      expect(screen.getByTestId('tour-record-amount').props.children).toBe('$1,234.50');
      screen.getByText(`${en.coffee_cafe} · ${en.today}`);
      expect(screen.queryByTestId('tour-keypad')).toBeNull();
      expect(screen.queryByText(en.tour_example)).toBeNull();
    });

    it('gives the amount back when it is undone, to be put right', async () => {
      const screen = await render(stage({ purchase }));
      await screen.rerender(stage());
      expect(amountOf(screen)).toBe('1,234.5');

      // Only the category was wrong: that is nothing to be timed.
      await fireEvent.press(screen.getByTestId(`tour-category-${GROCERIES.id}`));
      await pass(200);
      expect(onRecord).toHaveBeenCalledWith({ amount: '1234.5', category: GROCERIES, seconds: null, isExample: false });
    });

    it('starts over when what is undone was the example', async () => {
      const screen = await render(stage({ purchase: { ...purchase, isExample: true } }));
      screen.getByText(en.tour_example);
      await screen.rerender(stage());

      expect(amountOf(screen)).toBe('0');
    });
  });

  describe('the example', () => {
    const typed = exampleAmount('USD', 1);

    it('fills the form in by itself, and says it is one', async () => {
      const screen = await render(stage({ isDemo: true }));
      screen.getByText(en.tour_example);
      expect(amountOf(screen)).toBe('0');

      await pass(170 * typed.length);
      expect(amountOf(screen)).toBe(typed);
      expect(onRecord).not.toHaveBeenCalled();
      await pass(420);
      await pass(180);
      expect(onRecord).toHaveBeenCalledWith({ amount: typed, category: COFFEE, seconds: null, isExample: true });
    });

    it('puts what the user has begun to type aside', async () => {
      const screen = await render(stage());
      await type(screen, ['9', '9']);
      await screen.rerender(stage({ isDemo: true }));
      await pass(170);

      expect(amountOf(screen)).toBe(typed[0]);
    });

    it('leaves nothing typed when the page is turned in the middle of it', async () => {
      const screen = await render(stage({ isDemo: true }));
      await pass(170 * 2);
      await screen.rerender(stage({ isDemo: false }));
      expect(amountOf(screen)).toBe('0');
      await pass(5000);

      expect(amountOf(screen)).toBe('0');
      expect(onRecord).not.toHaveBeenCalled();
    });
  });

  it('marks everything as an example where nothing is kept', async () => {
    const screen = await render(stage({ isExample: true }));
    screen.getByText(en.tour_example);
    await type(screen, ['5']);
    await fireEvent.press(screen.getByTestId(`tour-category-${COFFEE.id}`));
    await pass(200);

    expect(onRecord.mock.calls[0][0]).toMatchObject({ amount: '5', isExample: true });
  });
});
