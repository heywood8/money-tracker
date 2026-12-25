import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import AheadStage, { aheadAmount } from '../../../app/components/onboarding/AheadStage';
import PlanStage, { planAmounts } from '../../../app/components/onboarding/PlanStage';
import { DAYS, TODAY } from '../../../app/components/onboarding/monthCurve';
import {
  PLAN_FIXED_STEPS, PLAN_LEAST, PLAN_MOST, PLAN_START, aheadLayout, planLayout, tourLayout,
} from '../../../app/components/onboarding/tourLayout';
import currencies from '../../../assets/currencies.json';
import en from '../../../assets/i18n/en.json';

const t = (key) => en[key] ?? key;
const layout = tourLayout({ width: 412, height: 915, top: 38, bottom: 24, fontScale: 1 });
const small = tourLayout({ width: 360, height: 640, top: 24, bottom: 48, fontScale: 1 });

/** What usePennyRoll gives a page. */
const rollAt = (step, startStep, isTouched = true) => ({
  step, startStep, isTouched, rolled: { value: 0 }, gesture: {}, moveTo: jest.fn(),
});
const numberIn = (money) => Number(money.replace(/[^\d.-]/g, ''));
const increment = { nativeEvent: { actionName: 'increment' } };
const decrement = { nativeEvent: { actionName: 'decrement' } };

describe('AheadStage', () => {
  // The way is counted from 0, the days from 1.
  const show = (day, { on = layout, isTouched, ...props } = {}) => {
    const roll = rollAt(day - 1, TODAY - 1, isTouched);
    return render(
      <AheadStage layout={on} ahead={aheadLayout(on)} roll={roll} currency="USD" language="en" t={t} {...props} />,
    ).then((screen) => ({ ...screen, roll }));
  };
  afterEach(() => jest.useRealTimers());

  it('starts on today and says what there is', async () => {
    const { getByTestId, getAllByText } = await show(TODAY);

    expect(getByTestId('tour-ahead-amount').props.children).toBe(aheadAmount(TODAY, 'USD', 'en'));
    // Over the figure and under the chart.
    expect(getAllByText(en.today)).toHaveLength(2);
  });

  it('names the day she has been rolled to, and what it will have left', async () => {
    jest.useFakeTimers({ now: new Date(2026, 8, 5, 12) });
    const { getByTestId, getByText } = await show(DAYS);

    getByText('Sep 30');
    const amount = getByTestId('tour-ahead-amount').props.children;
    expect(numberIn(amount)).toBeLessThan(numberIn(aheadAmount(TODAY, 'USD', 'en')));
    expect(numberIn(amount)).toBeGreaterThan(0);
  });

  it('takes March for the example in February, which has no 30th', async () => {
    jest.useFakeTimers({ now: new Date(2027, 1, 10, 12) });
    const { getByText } = await show(DAYS);

    getByText('Mar 30');
  });

  it('is one adjustable thing for a screen reader, a few days at a time', async () => {
    const { getByTestId, roll } = await show(TODAY);
    const panel = getByTestId('tour-ahead');

    expect(panel.props.accessibilityRole).toBe('adjustable');
    expect(panel.props.accessibilityLabel).toBe(en.balance);
    expect(panel.props.accessibilityValue).toEqual({ text: `${en.today}, ${aheadAmount(TODAY, 'USD', 'en')}` });
    await fireEvent(panel, 'accessibilityAction', increment);
    expect(roll.moveTo).toHaveBeenLastCalledWith(TODAY - 1 + 3);
    await fireEvent(panel, 'accessibilityAction', decrement);
    expect(roll.moveTo).toHaveBeenLastCalledWith(TODAY - 1 - 3);
  });

  it('points the way until she has been touched', async () => {
    const untouched = await show(TODAY, { isTouched: false });
    expect(untouched.getAllByTestId('icon-chevron-right').length).toBeGreaterThan(0);

    const touched = await show(TODAY);
    expect(touched.queryByTestId('icon-chevron-right')).toBeNull();
  });
});

describe('PlanStage', () => {
  const show = (limit, { on = layout } = {}) => {
    const roll = rollAt(PLAN_FIXED_STEPS + limit, PLAN_FIXED_STEPS + PLAN_START);
    return render(
      <PlanStage layout={on} plan={planLayout(on)} roll={roll} currency="USD" language="en" t={t} />,
    ).then((screen) => ({ ...screen, roll }));
  };

  it('gives the free money what the limit gives up', async () => {
    const least = await show(PLAN_LEAST);
    const most = await show(PLAN_MOST);
    const partsOf = ({ getAllByText }) => getAllByText(/^\$[\d,]+$/).map(({ props }) => numberIn(props.children));

    // The limit over the bar, then the four parts under it.
    const [limit, home, restaurants, groceries, free] = partsOf(least);
    const after = partsOf(most);
    expect(groceries).toBe(limit);
    expect(after.slice(1, 3)).toEqual([home, restaurants]);
    expect(after[3]).toBeGreaterThan(groceries);
    expect(after[3] + after[4]).toBe(groceries + free);
    expect(after[4]).toBeGreaterThan(0);
  });

  it('says what the limit makes a day, where there is room for it', async () => {
    const note = en.tour_plan_per_day.replace('{amount}', planAmounts(PLAN_START, 'USD', 'en').perDay);
    const roomy = await show(PLAN_START);
    roomy.getByText(note);

    const compact = await show(PLAN_START, { on: small });
    expect(compact.queryByText(note)).toBeNull();
  });

  it('is one adjustable thing for a screen reader', async () => {
    const { getByTestId, roll } = await show(PLAN_START);
    const panel = getByTestId('tour-plan');

    expect(panel.props.accessibilityLabel).toBe(en.groceries);
    expect(panel.props.accessibilityValue).toEqual({ text: planAmounts(PLAN_START, 'USD', 'en').limit });
    await fireEvent(panel, 'accessibilityAction', increment);
    expect(roll.moveTo).toHaveBeenLastCalledWith(PLAN_FIXED_STEPS + PLAN_START + 1);
  });

  it.each(Object.keys(currencies))('adds up in %s wherever the limit is', (currency) => {
    const totals = [PLAN_LEAST, PLAN_START, PLAN_MOST].map((limit) => {
      const { home, restaurants, limit: groceries, free } = planAmounts(limit, currency, 'en');
      // With the separators of thousands gone, what is left of an amount is its digits.
      return [home, restaurants, groceries, free].reduce((sum, money) => sum + Number(money.replace(/\D/g, '')), 0);
    });

    expect(new Set(totals).size).toBe(1);
  });
});
