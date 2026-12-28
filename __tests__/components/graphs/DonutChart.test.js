import React from 'react';
import { fireEvent, render } from '@testing-library/react-native';
import DonutChart, {
  INTRO_DURATION,
  INTRO_ROTATION_FROM,
  INTRO_SCALE_FROM,
} from '../../../app/components/graphs/DonutChart';
import { inkOn } from '../../../app/styles/chartPalette';
import { useDisplaySettings } from '../../../app/contexts/DisplaySettingsContext';
import { CENTER, ICON_RADIUS } from '../../../app/utils/donutRing';

jest.mock('../../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: jest.fn(() => ({ hideBalances: false })),
}));

jest.mock('../../../app/services/haptics', () => ({ selection: jest.fn() }));

const mockData = [
  { name: 'Food', categoryId: 'food', order: 0, amount: 560, color: '#7c83fd', icon: 'food' }, // 60.9%
  { name: 'Car', categoryId: 'car', order: 1, amount: 280, color: '#fd7c7c', icon: 'car' }, // 30.4%
  { name: 'Health', categoryId: 'health', order: 2, amount: 80, color: '#7ce8fd', icon: 'heart' }, // 8.7%
];

const tapAt = (donut, x, y) => fireEvent.press(donut, { nativeEvent: { locationX: x, locationY: y } });
// The first slice covers the lower half of the ring and more.
const onFood = [CENTER, CENTER + ICON_RADIUS];
const onHole = [CENTER, CENTER];
const outside = [1, 1];

beforeEach(() => {
  useDisplaySettings.mockReturnValue({ hideBalances: false });
});

describe('DonutChart', () => {
  it('is one labelled stop for a screen reader: the title and the total', async () => {
    const { getByTestId } = await render(<DonutChart data={mockData} title="Expenses" currency="USD" />);
    const { accessible, accessibilityLabel } = getByTestId('donut-chart').props;
    expect(accessible).toBe(true);
    expect(accessibilityLabel).toMatch(/^Expenses: .*920/);
  });

  it('reads the comparison out after the total', async () => {
    const { getByTestId } = await render(
      <DonutChart data={mockData} title="Expenses" currency="USD" comparison={{ change: '-12%', period: 'vs Oct' }} />,
    );
    expect(getByTestId('donut-chart').props.accessibilityLabel).toMatch(/920\.00, -12% vs Oct$/);
  });

  it('leaves the total out of the label while balances are hidden', async () => {
    useDisplaySettings.mockReturnValue({ hideBalances: true });
    const { getByTestId } = await render(<DonutChart data={mockData} title="Expenses" currency="USD" />);
    expect(getByTestId('donut-chart').props.accessibilityLabel).toBe('Expenses');
  });

  it('mounts an icon for every slice, the narrow ones too', async () => {
    // Which of them are seen is iconPlace's (donutRing.test.js): a glyph has to be
    // there to fade as its slice narrows.
    const { queryAllByTestId } = await render(<DonutChart data={mockData} />);
    ['icon-food', 'icon-car', 'icon-heart'].forEach((testID) => {
      expect(queryAllByTestId(testID).length).toBeGreaterThan(0);
    });
  });

  it('renders without figures or icons', async () => {
    const { getByTestId, queryAllByTestId, rerender } = await render(<DonutChart data={[]} />);
    expect(getByTestId('donut-chart')).toBeTruthy();

    await rerender(<DonutChart data={[{ amount: 1000, color: '#f00', icon: null }]} insetColor="#ffffff" />);
    expect(getByTestId('donut-chart')).toBeTruthy();
    expect(queryAllByTestId(/^icon-/)).toHaveLength(0);
  });

  describe('picking a slice', () => {
    const pickable = { data: mockData, currency: 'USD', language: 'en' };

    it('names the tapped slice to the host', async () => {
      const onPick = jest.fn();
      const { getByTestId } = await render(<DonutChart {...pickable} onPick={onPick} />);

      await tapAt(getByTestId('donut-chart'), ...onFood);

      expect(onPick).toHaveBeenCalledWith('food');
    });

    it('lets it go on a second tap, or on one past the ring', async () => {
      const onPick = jest.fn();
      const { getByTestId } = await render(<DonutChart {...pickable} pickedKey="food" onPick={onPick} />);

      await tapAt(getByTestId('donut-chart'), ...onFood);
      await tapAt(getByTestId('donut-chart'), ...outside);

      expect(onPick.mock.calls).toEqual([[null], [null]]);
    });

    it('does nothing past the ring, or in the hole, while nothing is picked', async () => {
      const onPick = jest.fn();
      const onOpen = jest.fn();
      const { getByTestId } = await render(<DonutChart {...pickable} onPick={onPick} onOpen={onOpen} />);

      await tapAt(getByTestId('donut-chart'), ...outside);
      await tapAt(getByTestId('donut-chart'), ...onHole);

      expect(onPick).not.toHaveBeenCalled();
      expect(onOpen).not.toHaveBeenCalled();
    });

    it('says in the hole what is picked: name, amount, share', async () => {
      const { getByText, queryByText } = await render(
        <DonutChart {...pickable} pickedKey="car" onPick={jest.fn()} comparison={{ change: '-12%', period: 'vs Oct' }} />,
      );

      expect(getByText('Car')).toBeTruthy();
      expect(getByText('$280.00')).toBeTruthy();
      expect(getByText('30%')).toBeTruthy();
      expect(queryByText('-12%')).toBeNull();
    });

    it('hides the amount with the balances', async () => {
      useDisplaySettings.mockReturnValue({ hideBalances: true });
      const { getByText, queryByText } = await render(<DonutChart {...pickable} pickedKey="car" onPick={jest.fn()} />);

      expect(getByText('••••')).toBeTruthy();
      expect(queryByText('$280.00')).toBeNull();
    });

    it('opens the picked category from the hole', async () => {
      const onOpen = jest.fn();
      const onPick = jest.fn();
      const { getByTestId } = await render(
        <DonutChart {...pickable} pickedKey="car" onPick={onPick} onOpen={onOpen} />,
      );

      await tapAt(getByTestId('donut-chart'), ...onHole);

      expect(onOpen).toHaveBeenCalledWith('car');
      expect(onPick).not.toHaveBeenCalled();
    });

    it('has nothing to open behind a slice that is no category', async () => {
      const onOpen = jest.fn();
      const { getByTestId, getByText } = await render(
        <DonutChart
          {...pickable}
          data={[...mockData, { name: 'Other', order: 9, amount: 80, color: '#999999', icon: null }]}
          pickedKey="~Other"
          onPick={jest.fn()}
          onOpen={onOpen}
        />,
      );
      expect(getByText('Other')).toBeTruthy();

      await tapAt(getByTestId('donut-chart'), ...onHole);

      expect(onOpen).not.toHaveBeenCalled();
    });
  });

  describe('the hole at rest', () => {
    it('compares the period with the one before it', async () => {
      const { getByText } = await render(
        <DonutChart data={mockData} comparison={{ change: '-12%', period: 'vs Nov 1–26' }} />,
      );
      expect(getByText('-12%')).toBeTruthy();
      expect(getByText('vs Nov 1–26')).toBeTruthy();
    });

    it('is empty when there is nothing to compare', async () => {
      const { queryByTestId } = await render(<DonutChart data={mockData} />);
      expect(queryByTestId('donut-center')).toBeNull();
    });
  });

  describe('new figures', () => {
    const { withTiming } = require('react-native-reanimated');
    const progressMoves = () => withTiming.mock.calls.filter(([, config]) => [320, 220].includes(config?.duration));

    it('move the ring from the old ones; a pick moves it faster', async () => {
      const { rerender } = await render(<DonutChart data={mockData} />);
      withTiming.mockClear();

      const next = mockData.map((item) => ({ ...item, amount: item.amount + 10 }));
      await rerender(<DonutChart data={next} />);
      expect(progressMoves().map(([, { duration }]) => duration)).toEqual([320]);

      withTiming.mockClear();
      await rerender(<DonutChart data={next} pickedKey="food" />);
      expect(progressMoves().map(([, { duration }]) => duration)).toEqual([220]);
    });

    it('leave the ring alone when nothing changed', async () => {
      const { rerender } = await render(<DonutChart data={mockData} />);
      withTiming.mockClear();

      await rerender(<DonutChart data={mockData} language="ru" />);

      expect(progressMoves()).toEqual([]);
    });
  });

  describe('intro animation', () => {
    const { withDelay } = require('react-native-reanimated');
    // The spin is what is held back by the delay; the redraws beside it are not.
    const introCount = () => withDelay.mock.calls.length;

    // The charts are mounted for both tabs at all times, so the animation cannot
    // key off mounting — the screen bumps introKey when a tab actually opens.
    it('replays when introKey or the delay changes, and only then', async () => {
      withDelay.mockClear();
      const { rerender } = await render(<DonutChart data={mockData} introKey={1} />);
      // One that mounts on screen slides in with its level of the drill-down.
      expect(introCount()).toBe(0);

      await rerender(<DonutChart data={mockData} introKey={1} title="Expenses" />);
      expect(introCount()).toBe(0);

      await rerender(<DonutChart data={mockData} introKey={2} title="Expenses" />);
      expect(introCount()).toBe(1);

      // On a fade through the incoming donut has to sit still until the outgoing
      // chart is gone.
      await rerender(<DonutChart data={mockData} introKey={2} introDelay={120} title="Expenses" />);
      expect(introCount()).toBe(2);
      expect(withDelay).toHaveBeenLastCalledWith(120, 1);
    });

    // Every drawing swaps a buffer on the UI thread: the spin moves a finished ring, it
    // does not draw a new one for each of its frames.
    it('does not redraw the ring with the frames of the spin', async () => {
      const { useDerivedValue } = require('react-native-reanimated');
      useDerivedValue.mockClear();
      await render(<DonutChart data={mockData} introKey={1} />);
      const sources = useDerivedValue.mock.calls.map(([worklet]) => String(worklet));
      const picture = sources.find((source) => source.includes('createPicture'));
      expect(picture).toContain('beat.value');
      expect(picture).not.toContain('intro.value');
    });

    // A new canvas stays blank until it is drawn twice, animations or not.
    it('draws the ring a few times over with animations off, too', async () => {
      const { withTiming } = require('react-native-reanimated');
      withTiming.mockClear();
      const { rerender } = await render(<DonutChart data={mockData} introKey={1} />);
      await rerender(<DonutChart data={mockData} introKey={2} />);
      expect(withTiming.mock.calls.filter(([, config]) => config?.reduceMotion === 'never')).toHaveLength(2);
    });

    it('starts from a scaled-down, rotated state so the donut spins up into place', () => {
      expect(INTRO_SCALE_FROM).toBeGreaterThan(0);
      expect(INTRO_SCALE_FROM).toBeLessThan(1);
      expect(INTRO_ROTATION_FROM).not.toBe(0);
      expect(INTRO_DURATION).toBeGreaterThan(0);
    });
  });

  // The glyph used to be hardcoded white, which is unreadable on the lighter
  // slots (~1.4:1 on yellow).
  describe('icon ink', () => {
    it('inks the glyph dark on a light slice and white on a dark one', async () => {
      const { queryAllByTestId } = await render(
        <DonutChart
          data={[
            { amount: 50, color: '#eda100', icon: 'food' },
            { amount: 50, color: '#4a3aa7', icon: 'car' },
          ]}
        />,
      );

      // The wrapper View and the glyph inside it share the testID; the glyph is
      // the one carrying a colour.
      const inkOf = (testID) =>
        queryAllByTestId(testID).map((node) => node.props.color).find(Boolean);

      expect(inkOf('icon-food')).toBe(inkOn('#eda100'));
      expect(inkOf('icon-car')).toBe(inkOn('#4a3aa7'));
    });
  });
});
