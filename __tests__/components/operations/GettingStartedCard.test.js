import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import GettingStartedCard, { stepArc } from '../../../app/components/operations/GettingStartedCard';
import en from '../../../assets/i18n/en.json';

const t = (key) => en[key] ?? key;
const steps = (record, bank, plan) => [
  { id: 'record', isDone: record }, { id: 'bank', isDone: bank }, { id: 'plan', isDone: plan },
];

describe('GettingStartedCard', () => {
  const handlers = { onStep: jest.fn(), onOffer: jest.fn(), onDismiss: jest.fn() };
  const show = (list, mode = 'own') => render(<GettingStartedCard mode={mode} steps={list} t={t} {...handlers} />);
  beforeEach(() => jest.clearAllMocks());

  it('names the steps that are left, and opens each', async () => {
    const { getByTestId, getByText } = await show(steps(false, false, false));

    getByText('0 / 3');
    for (const id of ['record', 'bank', 'plan']) {
      const row = getByTestId(`getting-started-${id}`);
      expect(row.props.accessibilityRole).toBe('button');
      expect(row.props.accessibilityLabel).toBe(en[`getting_started_${id}`]);
      await fireEvent.press(row);
      expect(handlers.onStep).toHaveBeenLastCalledWith(id);
    }
  });

  it('drops a step that has been taken from the list and lights its arc', async () => {
    const { getByText, getByTestId, queryByTestId } = await show(steps(true, false, false));

    getByText('1 / 3');
    expect(queryByTestId('getting-started-record')).toBeNull();
    expect(getByTestId('getting-started-done-record', { includeHiddenElements: true })).toBeTruthy();
    expect(queryByTestId('getting-started-done-bank', { includeHiddenElements: true })).toBeNull();
  });

  it('says so when all of them are taken', async () => {
    const { getByText, queryByTestId } = await show(steps(true, true, true));

    getByText(en.done);
    ['record', 'bank', 'plan'].forEach((id) => expect(queryByTestId(`getting-started-${id}`)).toBeNull());
  });

  it.each([
    ['real books over the sample data', 'sample', 'getting-started-own', 'getting_started_sample_title', 'getting_started_own'],
    ['the tour to someone who had the app before it', 'tour', 'getting-started-tour', 'tour_offer_title', 'tour_offer_button'],
  ])('offers %s, and no steps', async (_name, mode, button, title, label) => {
    const { getByTestId, getByText, queryByText } = await show([], mode);

    getByText(en[title]);
    expect(queryByText(en.done)).toBeNull();
    expect(getByTestId(button).props.accessibilityLabel).toBe(en[label]);
    await fireEvent.press(getByTestId(button));
    expect(handlers.onOffer).toHaveBeenCalledTimes(1);
  });

  it('offers nothing beside the steps', async () => {
    const { queryByTestId } = await show(steps(false, false, false));

    ['getting-started-own', 'getting-started-tour'].forEach((id) => expect(queryByTestId(id)).toBeNull());
  });

  it('can be put away', async () => {
    const { getByTestId } = await show(steps(false, false, false));
    const close = getByTestId('getting-started-dismiss');

    expect(close.props.accessibilityLabel).toBe(en.close);
    await fireEvent.press(close);
    expect(handlers.onDismiss).toHaveBeenCalledTimes(1);
  });
});

describe('stepArc', () => {
  const pointsOf = (d) => {
    const [, x0, y0, isLarge, x1, y1] = /^M(\S+) (\S+)A\S+ \S+ 0 (\d) 1 (\S+) (\S+)$/.exec(d).map(Number);
    return { from: [x0, y0], to: [x1, y1], isLarge };
  };

  it('goes round clockwise from the top, with a gap between two arcs', () => {
    const [first, second, third] = [0, 1, 2].map((index) => pointsOf(stepArc(index, 3)));

    // The ring is 64 wide: right of the middle at the start, and back left of it at the end.
    expect(first.from[0]).toBeGreaterThan(32);
    expect(first.from[1]).toBeLessThan(32);
    expect(third.to[0]).toBeCloseTo(64 - first.from[0], 1);
    expect(third.to[1]).toBeCloseTo(first.from[1], 1);
    expect(Math.hypot(second.from[0] - first.to[0], second.from[1] - first.to[1])).toBeGreaterThan(5);
  });

  it('goes the long way round when there is only one', () => {
    expect(pointsOf(stepArc(0, 1)).isLarge).toBe(1);
    expect(pointsOf(stepArc(0, 2)).isLarge).toBe(0);
  });
});
