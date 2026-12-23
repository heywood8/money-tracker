/* eslint-disable react/prop-types */
import React from 'react';
import { StyleSheet } from 'react-native';
import { act, fireEvent, render } from '@testing-library/react-native';
import AddFAB from '../../app/components/AddFAB';
import TabFabHost, { blendFab, fabOnJump, fabOnStrip } from '../../app/components/TabFabHost';
import { TabSlotProvider } from '../../app/contexts/TabBarContext';
import { TabFabProvider } from '../../app/contexts/TabFabContext';

jest.mock('../../app/services/haptics', () => ({ tapLight: jest.fn() }));

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: {} }),
}));

// Reanimated without a UI thread: a derived value is computed whenever it is
// read, and a reaction runs after every render.
jest.mock('react-native-reanimated', () => {
  const React = require('react');
  const { View } = require('react-native');
  return {
    __esModule: true,
    default: { View },
    Easing: { in: (e) => e, out: (e) => e, quad: 0, cubic: 0 },
    useSharedValue: (value) => React.useRef({ value }).current,
    useDerivedValue: (fn) => ({ get value() { return fn(); } }),
    useAnimatedStyle: (fn) => fn(),
    useAnimatedReaction: (prepare, react) => {
      const previous = React.useRef(null);
      React.useEffect(() => {
        const next = prepare();
        react(next, previous.current);
        previous.current = next;
      });
    },
    withTiming: (value) => value,
    runOnJS: (fn) => fn,
  };
});

describe('blendFab', () => {
  const page = (key, shown, lift = 0) => ({ key, shown, lift });

  it('stays fully visible between two pages with a button', () => {
    [0, 0.3, 0.5, 0.8, 1].forEach((progress) => {
      expect(blendFab(page('A', 1), page('B', 1), progress).opacity).toBe(1);
    });
    expect(blendFab(page('A', 1), page('B', 1), 0.4).owner).toBe('A');
    expect(blendFab(page('A', 1), page('B', 1), 0.6).owner).toBe('B');
  });

  it('fades towards a page without one, keeping its look and its place', () => {
    expect(blendFab(page('A', 1, -30), page('B', 0), 0.75))
      .toEqual({ opacity: 0.25, lift: -30, owner: 'A' });
  });

  it('fades in as the page it belongs to, from the start', () => {
    expect(blendFab(page('A', 0), page('B', 1, -30), 0.25))
      .toEqual({ opacity: 0.25, lift: -30, owner: 'B' });
  });

  it('settles a lifted button on the way to a page that does not lift it', () => {
    expect(blendFab(page('A', 1, -30), page('B', 1), 0.5).lift).toBe(-15);
  });

  it('belongs to nobody when there is nothing to see', () => {
    expect(blendFab(page('A', 0), page('B', 0), 0.5).owner).toBeNull();
    expect(blendFab(page('A', 0), page('B', 1), 0.001)).toEqual({ opacity: 0, lift: 0, owner: null });
  });
});

// Operations, Graphs, Budget, Accounts, Settings; the shared button on three.
const PAGES = [['O', 1], ['G', 0], ['B', 1], ['A', 1], ['S', 0]]
  .map(([key, shown]) => ({ key, shown, lift: 0 }));

describe('fabOnStrip', () => {
  it('follows the strip between two pages', () => {
    expect(fabOnStrip(PAGES, 0.25)).toMatchObject({ opacity: 0.75, owner: 'O' });
    expect(fabOnStrip(PAGES, 1.75)).toMatchObject({ opacity: 0.75, owner: 'B' });
    expect(fabOnStrip(PAGES, 2.5).opacity).toBe(1);
  });

  it('holds the end pages while the strip is pulled past them', () => {
    expect(fabOnStrip(PAGES, -0.2)).toMatchObject({ opacity: 1, owner: 'O' });
    expect(fabOnStrip(PAGES, 4.2).owner).toBeNull();
  });
});

describe('fabOnJump', () => {
  it('ignores the pages in between, either way', () => {
    [0, 0.25, 0.5, 1].forEach((position) => {
      expect(fabOnJump(PAGES, position, [{ start: 0, end: 1, to: 2 }]).opacity).toBe(1);
    });
    // Settings to Operations slides left from page 4 to page 3.
    expect(fabOnJump(PAGES, 3.25, [{ start: 4, end: 3, to: 0 }])).toMatchObject({ opacity: 0.75, owner: 'O' });
  });

  it('carries on from where it was when a tap sends the strip elsewhere', () => {
    // Operations to Settings, half faded when Accounts is tapped instead, and a
    // third of the way there Settings again.
    const first = { start: 0, end: 1, to: 4 };
    const second = { start: 0.5, end: 2, to: 3 };
    const third = { start: 1, end: 1, to: 4 };

    expect(fabOnJump(PAGES, 0.5, [first]).opacity).toBeCloseTo(0.5);
    expect(fabOnJump(PAGES, 0.5, [first, second]).opacity).toBeCloseTo(0.5);
    expect(fabOnJump(PAGES, 1.25, [first, second]).opacity).toBeCloseTo(0.75);
    expect(fabOnJump(PAGES, 2, [first, second])).toMatchObject({ opacity: 1, owner: 'A' });
    expect(fabOnJump(PAGES, 1, [first, second, third]).opacity).toBe(0);
  });

  it('does not run ahead while the strip is still turning back', () => {
    // Heading right at 0.5 when Operations is tapped again: the spring carries
    // on a little before it reverses.
    const legs = [{ start: 0, end: 1, to: 4 }, { start: 0.5, end: 0, to: 0 }];

    expect(fabOnJump(PAGES, 0.6, legs).opacity).toBeCloseTo(0.5);
    expect(fabOnJump(PAGES, 0.25, legs).opacity).toBeCloseTo(0.75);
  });

  it('carries on from a switch still sliding when it cuts in', () => {
    // Graphs tapped on Operations, then another tab with the strip at 0.1.
    const start = 0.1;
    const at = (position, to) => fabOnJump(PAGES, position, [{ start, end: 2, to }]).opacity;

    expect(at(start, 4)).toBeCloseTo(0.9);
    expect(at(1.05, 4)).toBeCloseTo(0.45);
    expect(at(2, 4)).toBe(0);

    expect(at(start, 3)).toBeCloseTo(0.9);
    expect(at(1.05, 3)).toBeCloseTo(0.95);
    expect(at(2, 3)).toBe(1);
  });

  it('is already there with no way left to go', () => {
    expect(fabOnJump(PAGES, 1, [{ start: 1, end: 1, to: 0 }])).toMatchObject({ opacity: 1, owner: 'O' });
  });

  it('survives a target that is no longer a tab', () => {
    expect(fabOnJump(PAGES.slice(0, 4), 1, [{ start: 0, end: 1, to: 4 }]).owner).toBe('A');
  });
});

describe('TabFabHost', () => {
  const TAB_KEYS = ['Operations', 'Graphs', 'Budget', 'Accounts', 'Settings'];
  const WIDTH = 400;
  const VISIBLE = { includeHiddenElements: false };
  const HIDDEN_TOO = { includeHiddenElements: true };

  // The strip at rest on `tab`, unless a test moves it.
  const stripAt = (tab, over = {}) => {
    const index = TAB_KEYS.indexOf(tab);
    return {
      translateX: { value: -index * WIDTH },
      pageWidth: { value: WIDTH },
      activeIndex: { value: index },
      jumpLegs: { value: [] },
      ...over,
    };
  };

  const App = ({ strip, buttons }) => (
    <TabFabProvider>
      {Object.entries(buttons).map(([tabKey, props]) => (
        <TabSlotProvider key={tabKey} value={tabKey}>
          {props && <AddFAB testID={`${tabKey}-fab`} onPress={() => {}} {...props} />}
        </TabSlotProvider>
      ))}
      <TabFabHost tabKeys={TAB_KEYS} {...strip} />
    </TabFabProvider>
  );

  const styleOf = (view) => StyleSheet.flatten(view.getByTestId('tab-fab-host').props.style);

  it('draws one button, the one of the tab on screen', async () => {
    const view = await render(<App strip={stripAt('Budget')} buttons={{ Operations: {}, Budget: {}, Accounts: {} }} />);

    expect(view.getByTestId('Budget-fab')).toBeTruthy();
    expect(view.queryByTestId('Operations-fab')).toBeNull();
    expect(view.queryByTestId('Accounts-fab')).toBeNull();
    expect(styleOf(view).opacity).toBe(1);
  });

  it('stays mounted but out of reach on a tab without a button', async () => {
    const buttons = { Operations: {}, Budget: {} };
    const view = await render(<App strip={stripAt('Operations')} buttons={buttons} />);
    await view.rerender(<App strip={stripAt('Graphs')} buttons={buttons} />);

    const host = view.getByTestId('tab-fab-host', HIDDEN_TOO);
    expect(StyleSheet.flatten(host.props.style).opacity).toBe(0);
    expect(host.props.pointerEvents).toBe('none');
    expect(view.getByTestId('Operations-fab', HIDDEN_TOO)).toBeTruthy();
    expect(view.queryByTestId('Operations-fab', VISIBLE)).toBeNull();
  });

  it('is not drawn before any tab has shown one', async () => {
    const view = await render(<App strip={stripAt('Graphs')} buttons={{ Operations: {}, Budget: {} }} />);

    expect(view.queryByTestId('tab-fab-host', HIDDEN_TOO)).toBeNull();
  });

  it('follows the finger towards a tab without a button', async () => {
    const strip = stripAt('Operations', { translateX: { value: -0.25 * WIDTH } });
    const view = await render(<App strip={strip} buttons={{ Operations: {} }} />);

    expect(styleOf(view).opacity).toBe(0.75);
  });

  it('stays fully visible on a jump over a tab without a button', async () => {
    const strip = stripAt('Budget', {
      translateX: { value: -0.75 * WIDTH }, jumpLegs: { value: [{ start: 0, end: 1, to: 2 }] },
    });
    const view = await render(<App strip={strip} buttons={{ Operations: {}, Budget: {} }} />);

    expect(styleOf(view).opacity).toBe(1);
    expect(view.getByTestId('Budget-fab')).toBeTruthy();
  });

  it('moves by the lift of the tab on screen', async () => {
    const buttons = { Operations: { lift: { value: -40 } }, Accounts: {} };
    const view = await render(<App strip={stripAt('Operations')} buttons={buttons} />);
    expect(styleOf(view).transform).toEqual([{ translateY: -40 }]);

    await view.rerender(<App strip={stripAt('Accounts')} buttons={buttons} />);
    expect(styleOf(view).transform).toEqual([{ translateY: 0 }]);
  });

  it('goes when its screen takes the button away, and comes back with it', async () => {
    const strip = stripAt('Accounts');
    const view = await render(<App strip={strip} buttons={{ Accounts: {} }} />);
    expect(view.getByTestId('Accounts-fab')).toBeTruthy();

    await view.rerender(<App strip={strip} buttons={{ Accounts: null }} />);
    // Without a UI thread the reaction only sees the finished fade on a render.
    await view.rerender(<App strip={strip} buttons={{ Accounts: null }} />);
    expect(view.queryByTestId('Accounts-fab', VISIBLE)).toBeNull();

    await view.rerender(<App strip={strip} buttons={{ Accounts: {} }} />);
    await view.rerender(<App strip={strip} buttons={{ Accounts: {} }} />);
    expect(view.getByTestId('Accounts-fab', VISIBLE)).toBeTruthy();
  });

  it('takes on a changed icon and label', async () => {
    const strip = stripAt('Operations');
    const view = await render(<App strip={strip} buttons={{ Operations: { accessibilityLabel: 'Add' } }} />);

    await view.rerender(<App strip={strip} buttons={{ Operations: { icon: 'close', accessibilityLabel: 'Close' } }} />);

    expect(view.getByTestId('Operations-fab').props.accessibilityLabel).toBe('Close');
  });

  it('calls the latest handler of the tab on screen', async () => {
    const strip = stripAt('Budget');
    const stale = jest.fn();
    const onPress = jest.fn();
    const other = jest.fn();
    const view = await render(<App strip={strip} buttons={{ Budget: { onPress: stale }, Accounts: { onPress: other } }} />);
    await view.rerender(<App strip={strip} buttons={{ Budget: { onPress }, Accounts: { onPress: other } }} />);

    await fireEvent.press(view.getByTestId('Budget-fab'));

    expect(onPress).toHaveBeenCalledTimes(1);
    expect(stale).not.toHaveBeenCalled();
    expect(other).not.toHaveBeenCalled();
  });

  it('acts for the tab the strip is heading to while it still looks like the last one', async () => {
    const budget = jest.fn();
    const accounts = jest.fn();
    const strip = stripAt('Accounts', { translateX: { value: -2.2 * WIDTH } });
    const view = await render(<App strip={strip} buttons={{ Budget: { onPress: budget }, Accounts: { onPress: accounts } }} />);

    await fireEvent.press(view.getByTestId('Budget-fab'));

    expect(accounts).toHaveBeenCalledTimes(1);
    expect(budget).not.toHaveBeenCalled();
  });

  it('drops a tap that lands while it fades away', async () => {
    const onPress = jest.fn();
    const strip = stripAt('Graphs', { translateX: { value: -0.5 * WIDTH } });
    const view = await render(<App strip={strip} buttons={{ Operations: { onPress } }} />);

    await act(async () => { fireEvent.press(view.getByTestId('Operations-fab')); });

    expect(onPress).not.toHaveBeenCalled();
  });

  it('leaves a button in a tab that does not share it to be drawn in place', async () => {
    const onPress = jest.fn();
    const view = await render(<App strip={stripAt('Settings')} buttons={{ Settings: { onPress } }} />);

    expect(view.queryByTestId('tab-fab-host')).toBeNull();
    await fireEvent.press(view.getByTestId('Settings-fab'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });
});
