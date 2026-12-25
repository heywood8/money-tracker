import React from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import CoinFlip from '../../../app/components/yearReview/CoinFlip';

let mockReduceMotion = false;
jest.mock('../../../app/utils/reducedMotion', () => ({ isReduceMotionEnabled: () => mockReduceMotion }));

const opacityOf = (view, side) => (
  StyleSheet.flatten(view.getByTestId(`coin-${side}`, { includeHiddenElements: true }).props.style).opacity
);
const sides = (view) => ({ heads: opacityOf(view, 'heads'), tails: opacityOf(view, 'tails') });
const HEADS = { heads: 1, tails: 0 };
const TAILS = { heads: 0, tails: 1 };

const renderCoin = () => render(
  <CoinFlip size={100} heads={<Text>2025</Text>} tails={<Text>Penny</Text>} accessibilityLabel="Turn" testID="coin" />,
);

describe('CoinFlip', () => {
  let spring;
  let turns;

  beforeEach(() => {
    mockReduceMotion = false;
    // Held where the test puts it, so that the turn can be looked at midway.
    spring = jest.spyOn(Animated, 'spring').mockImplementation((value) => {
      turns = value;
      return { start: jest.fn(), stop: jest.fn() };
    });
  });
  afterEach(() => spring.mockRestore());

  it('swaps the sides when the coin is edge-on', async () => {
    const view = await renderCoin();
    expect(sides(view)).toEqual(HEADS);
    await fireEvent.press(view.getByTestId('coin'));
    await act(async () => turns.setValue(0.49));
    expect(sides(view)).toEqual(HEADS);
    await act(async () => turns.setValue(0.51));
    expect(sides(view)).toEqual(TAILS);
    // Rocking past the end as it lands does not show the other side.
    await act(async () => turns.setValue(1.2));
    expect(sides(view)).toEqual(TAILS);
  });

  it('keeps turning the same way, one half turn per tap', async () => {
    const view = await renderCoin();
    for (const toValue of [1, 2, 3]) {
      await fireEvent.press(view.getByTestId('coin'));
      expect(spring).toHaveBeenLastCalledWith(expect.anything(), expect.objectContaining({ toValue }));
      await act(async () => turns.setValue(toValue));
      expect(sides(view)).toEqual(toValue % 2 ? TAILS : HEADS);
    }
  });

  it('just shows the other side when animations are off', async () => {
    mockReduceMotion = true;
    const view = await renderCoin();
    await fireEvent.press(view.getByTestId('coin'));
    expect(spring).not.toHaveBeenCalled();
    expect(sides(view)).toEqual(TAILS);
    await fireEvent.press(view.getByTestId('coin'));
    expect(sides(view)).toEqual(HEADS);
  });
});
