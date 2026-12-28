import React from 'react';
import { Animated, StyleSheet, Text } from 'react-native';
import { act, render } from '@testing-library/react-native';
import DrillSlide from '../../../app/components/graphs/DrillSlide';
import { __setReduceMotionForTests } from '../../../app/utils/reducedMotion';

const hidden = { includeHiddenElements: true };

describe('DrillSlide', () => {
  let springs;
  const onSettled = jest.fn();
  const slide = (level, direction, text = level) => (
    <DrillSlide level={level} direction={direction} onSettled={onSettled} testID="level">
      <Text>{text}</Text>
    </DrillSlide>
  );
  const offset = (view) => StyleSheet.flatten(view.props.style)?.transform?.[0].translateX;
  const passFrames = () => act(async () => { jest.advanceTimersByTime(50); });

  beforeEach(() => {
    jest.useFakeTimers();
    onSettled.mockClear();
    __setReduceMotionForTests(false);
    springs = [];
    jest.spyOn(Animated, 'spring').mockImplementation((value, config) => {
      const spring = { value, config, stop: jest.fn(), start: jest.fn((onEnd) => { spring.end = onEnd; }) };
      springs.push(spring);
      return spring;
    });
  });

  afterEach(() => {
    jest.restoreAllMocks();
    jest.useRealTimers();
  });

  it('shows the first level at once', async () => {
    const screen = await render(slide('all', 'none'));
    await passFrames();

    expect(offset(screen.getByTestId('level'))).toBeUndefined();
    expect(springs).toEqual([]);
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it.each([['in', 1], ['back', -1]])('brings a level that goes %s from its own side', async (direction, side) => {
    const screen = await render(slide('all', 'none'));
    onSettled.mockClear();
    await screen.rerender(slide('food', direction));

    // Both are there before anything moves, the new one out of sight.
    expect(offset(screen.getByTestId('level')) * side).toBeGreaterThan(0);
    expect(offset(screen.getByTestId('level-leaving', hidden))).toBeCloseTo(0);
    expect(screen.queryByText('all')).toBeNull(); // out of a screen reader's way
    expect(springs).toEqual([]);

    await passFrames();
    expect(springs).toHaveLength(1);
    // A native `timing` moves 60 times a second whatever the screen does.
    expect(springs[0].config).toMatchObject({ toValue: 1, useNativeDriver: true });
    expect(onSettled).not.toHaveBeenCalled();

    await act(async () => { springs[0].end({ finished: true }); });
    expect(screen.queryByTestId('level-leaving', hidden)).toBeNull();
    expect(offset(screen.getByTestId('level'))).toBeUndefined();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('keeps the leaving level as it was drawn last', async () => {
    const screen = await render(slide('all', 'none', 'old'));
    await screen.rerender(slide('all', 'none', 'latest'));
    await screen.rerender(slide('food', 'in', 'new'));
    await screen.rerender(slide('food', 'in', 'newer'));

    expect(screen.getByText('latest', hidden)).toBeTruthy();
    expect(screen.getByText('newer')).toBeTruthy();
    expect(screen.queryByText('old', hidden)).toBeNull();
  });

  it('does not mount a level anew for its slide', async () => {
    const mounts = jest.fn();
    const Chart = ({ name }) => { // eslint-disable-line react/prop-types
      React.useEffect(() => { mounts(name); }, [name]);
      return <Text>{name}</Text>;
    };
    const chart = (level, direction) => (
      <DrillSlide level={level} direction={direction}><Chart name={level} /></DrillSlide>
    );
    const screen = await render(chart('all', 'none'));
    await screen.rerender(chart('food', 'in'));
    await passFrames();
    await act(async () => { springs[0].end({ finished: true }); });

    expect(mounts.mock.calls).toEqual([['all'], ['food']]);
  });

  it('turns round halfway when the reader steps back', async () => {
    const screen = await render(slide('all', 'none'));
    await screen.rerender(slide('food', 'in'));
    await passFrames();
    onSettled.mockClear();
    await act(async () => { springs[0].value.setValue(0.4); });
    const at = () => [screen.getByText('all', hidden), screen.getByText('food', hidden)]
      .map((text) => offset(text.parent));
    const halfway = at();
    await screen.rerender(slide('all', 'back'));
    expect(springs[0].stop).toHaveBeenCalled();
    await act(async () => { springs[0].end({ finished: false }); });
    expect(onSettled).not.toHaveBeenCalled();

    // The same two views turn round from where they are, at once.
    expect(at()).toEqual(halfway);
    expect(springs).toHaveLength(2);
    expect(springs[1].value).toBe(springs[0].value);
    expect(springs[1].config.toValue).toBe(0);
    await act(async () => { springs[1].end({ finished: true }); });
    expect(screen.getByText('all')).toBeTruthy();
    expect(screen.queryByText('food', hidden)).toBeNull();
    expect(onSettled).toHaveBeenCalledTimes(1);
  });

  it('swaps the levels with no motion when told to, or when the phone asks for less of it', async () => {
    const screen = await render(slide('all', 'none'));
    await screen.rerender(slide('food', 'none'));
    expect(screen.queryByTestId('level-leaving', hidden)).toBeNull();

    __setReduceMotionForTests(true);
    await screen.rerender(slide('fruit', 'in'));
    await passFrames();
    expect(screen.queryByTestId('level-leaving', hidden)).toBeNull();
    expect(springs).toEqual([]);
    expect(onSettled).toHaveBeenCalledTimes(3);
  });
});
