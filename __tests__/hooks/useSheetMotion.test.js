import { act, renderHook } from '@testing-library/react-native';
import { Dimensions, Keyboard } from 'react-native';
import { Gesture } from 'react-native-gesture-handler';
import { useAnimatedReaction, useAnimatedStyle, withSpring } from 'react-native-reanimated';
import PennyKeyboard from '../../modules/penny-keyboard';
import useSheetMotion, { isDismissingRelease, sheetMaxHeight } from '../../app/hooks/useSheetMotion';

jest.mock('../../modules/penny-keyboard', () => ({
  __esModule: true,
  default: { addListener: jest.fn() },
}));

const SCREEN_HEIGHT = Dimensions.get('window').height;
const CARD_HEIGHT = 400;

// The drag handlers of the last gesture built, the springs started, and the
// keyboard listeners in force.
let pan;
let springs;
let listeners;

const chain = () => {
  const handlers = {};
  const gesture = new Proxy(handlers, {
    get: (_target, name) => (argument) => {
      if (typeof argument === 'function') handlers[name] = argument;
      return gesture;
    },
  });
  pan = handlers;
  return gesture;
};

const lastSpring = () => springs[springs.length - 1];
/** The sheet arrives where the last spring was taking it. */
const settle = () => act(async () => { lastSpring().onEnd?.(true); });

const setup = async (props = {}) => {
  const onDismiss = jest.fn();
  const initialProps = { visible: true, onDismiss, heightShare: 0.7, ...props };
  const view = await renderHook((current) => useSheetMotion(current), { initialProps });
  await act(async () => {
    view.result.current.handleCardLayout({ nativeEvent: { layout: { height: CARD_HEIGHT } } });
  });
  return {
    ...view,
    onDismiss: initialProps.onDismiss,
    update: (next) => view.rerender({ ...initialProps, ...next }),
  };
};

const offset = (result) => result.current.sheetStyle.transform[0].translateY;

const drag = async ({ to, velocity = 0, success = true }) => {
  await act(async () => {
    pan.onStart({ translationY: 0 });
    pan.onUpdate({ translationY: to });
    pan.onEnd({ translationY: to, velocityY: velocity }, success);
  });
};

describe('useSheetMotion', () => {
  beforeEach(() => {
    springs = [];
    listeners = new Map();
    Gesture.Pan.mockImplementation(chain);
    withSpring.mockImplementation((value, config, onEnd) => {
      springs.push({ value, config, onEnd });
      return value;
    });
    useAnimatedStyle.mockImplementation((style) => style());
    const addListener = (event, handler) => {
      listeners.set(event, handler);
      return { remove: () => listeners.delete(event) };
    };
    jest.spyOn(Keyboard, 'addListener').mockImplementation(addListener);
    PennyKeyboard.addListener.mockImplementation(addListener);
    jest.spyOn(Keyboard, 'metrics').mockReturnValue(undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  describe('Height', () => {
    const measure = (overrides) => sheetMaxHeight({
      screenHeight: 800, topInset: 40, keyboardHeight: 0, share: 0.7, ...overrides,
    });

    it('takes its share of the screen', () => {
      expect(measure()).toBe(560);
    });

    it('stays under the status bar however large the share', () => {
      expect(measure({ share: 1 })).toBe(760);
    });

    // A tall sheet lifted by the keyboard used to run off the top of the screen,
    // with its title and first field, and leave its buttons behind the keyboard.
    it('fits between the status bar and the keyboard', () => {
      expect(measure({ keyboardHeight: 300 })).toBe(460);
    });

    it('is not cut down by a keyboard it already clears', () => {
      expect(measure({ keyboardHeight: 100 })).toBe(560);
    });

    it('never goes below zero', () => {
      expect(measure({ keyboardHeight: 900 })).toBe(0);
    });
  });

  describe('Release', () => {
    it.each([
      ['a short, slow drag', 40, 0, false],
      ['a drag past the threshold', 81, 0, true],
      ['a short flick', 20, 301, true],
      ['a long drag flicked back up', 300, -301, false],
      ['an upward flick', -10, -900, false],
    ])('%s', (_name, distance, velocity, leaves) => {
      expect(isDismissingRelease(distance, velocity)).toBe(leaves);
    });
  });

  describe('Opening', () => {
    it('comes up from below the screen', async () => {
      await setup();
      expect(springs).toHaveLength(1);
      expect(lastSpring().value).toBe(0);
    });

    it('leaves reduced motion to the system setting', async () => {
      await setup();
      expect(lastSpring().config.reduceMotion).toBe('system');
    });

    it('is not mounted while closed', async () => {
      const { result } = await setup({ visible: false });
      expect(result.current.isMounted).toBe(false);
      expect(springs).toHaveLength(0);
    });
  });

  describe('Dragging', () => {
    it('follows the finger down', async () => {
      const { result, update } = await setup();
      await act(async () => {
        pan.onStart({ translationY: 0 });
        pan.onUpdate({ translationY: 150 });
      });
      await update({});
      expect(offset(result)).toBe(150);
    });

    it('gives a little upwards, and less the further it is pulled', async () => {
      const { result, update } = await setup();
      await act(async () => {
        pan.onStart({ translationY: 0 });
        pan.onUpdate({ translationY: -400 });
      });
      await update({});
      expect(offset(result)).toBeLessThan(0);
      expect(offset(result)).toBeGreaterThan(-32);
    });

    it('goes back when released too early', async () => {
      const { onDismiss } = await setup();
      await drag({ to: 40, velocity: 100 });
      expect(lastSpring().value).toBe(0);
      expect(lastSpring().config.velocity).toBe(100);
      expect(onDismiss).not.toHaveBeenCalled();
    });

    it('goes back when the system takes the touch away', async () => {
      const { onDismiss } = await setup();
      await drag({ to: 300, velocity: 900, success: false });
      expect(lastSpring().value).toBe(0);
      expect(onDismiss).not.toHaveBeenCalled();
    });

    it('leaves at the speed it was thrown, and tells the host once it has left', async () => {
      const { onDismiss } = await setup();
      await drag({ to: 120, velocity: 900 });
      expect(lastSpring().value).toBe(SCREEN_HEIGHT);
      expect(lastSpring().config.velocity).toBe(900);
      expect(onDismiss).not.toHaveBeenCalled();

      await settle();
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('can be caught on the way out', async () => {
      const { onDismiss } = await setup();
      await drag({ to: 120, velocity: 900 });
      const exit = lastSpring();
      await act(async () => {
        pan.onStart({ translationY: 0 });
        pan.onUpdate({ translationY: -SCREEN_HEIGHT });
      });
      // What the library reports for a spring the finger has cut short.
      await act(async () => { exit.onEnd(false); });
      await act(async () => {
        pan.onEnd({ translationY: -SCREEN_HEIGHT, velocityY: 0 }, true);
      });
      expect(lastSpring().value).toBe(0);
      expect(onDismiss).not.toHaveBeenCalled();
    });

    it('goes on from where it was caught, without a jump', async () => {
      const { result, update } = await setup();
      await drag({ to: 120, velocity: 900 });
      await act(async () => {
        pan.onStart({ translationY: 10 });
        pan.onUpdate({ translationY: 10 });
      });
      await update({});
      expect(offset(result)).toBe(SCREEN_HEIGHT);
    });
  });

  describe('Leaving', () => {
    // Waiting for the spring to come to rest left the user looking at a blurred,
    // empty screen for a quarter of a second after the card was out of sight.
    it('is over once the card has cleared the bottom edge', async () => {
      const { result, onDismiss } = await setup();
      await act(async () => { result.current.dismiss(); });
      const calls = useAnimatedReaction.mock.calls;
      const [isGone, react] = calls[calls.length - 1];
      // The mocked spring is already at its target.
      expect(isGone()).toBe(true);

      await act(async () => { react(true, false); });
      expect(onDismiss).toHaveBeenCalledTimes(1);
      // The spring ends later and has nothing left to report.
      await settle();
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('is not over while the sheet is merely dragged low', async () => {
      await setup();
      await act(async () => {
        pan.onStart({ translationY: 0 });
        pan.onUpdate({ translationY: CARD_HEIGHT + 50 });
      });
      const calls = useAnimatedReaction.mock.calls;
      expect(calls[calls.length - 1][0]()).toBe(false);
    });

    it('calls what the host asked for instead of onDismiss', async () => {
      const { result, onDismiss } = await setup();
      const onCancel = jest.fn();
      await act(async () => { result.current.dismiss(onCancel); });
      await settle();
      expect(onCancel).toHaveBeenCalledTimes(1);
      expect(onDismiss).not.toHaveBeenCalled();
    });

    it('slides away when the host closes it, and unmounts after that', async () => {
      const { result, update, onDismiss } = await setup();
      await update({ visible: false });
      expect(lastSpring().value).toBe(SCREEN_HEIGHT);
      expect(result.current.isMounted).toBe(true);

      await settle();
      expect(result.current.isMounted).toBe(false);
      expect(onDismiss).not.toHaveBeenCalled();
    });

    it('does not slide a second time when the host closes it after a drag', async () => {
      const { result, update } = await setup();
      await drag({ to: 120, velocity: 900 });
      await settle();
      const count = springs.length;
      await update({ visible: false });
      expect(springs).toHaveLength(count);
      expect(result.current.isMounted).toBe(false);
    });

    it('cannot be caught once the host has closed it', async () => {
      const { result, update } = await setup();
      await update({ visible: false });
      await drag({ to: -200 });
      expect(lastSpring().value).toBe(SCREEN_HEIGHT);
      await settle();
      expect(result.current.isMounted).toBe(false);
    });

    it('turns back when opened again on the way out', async () => {
      const { result, update } = await setup();
      await update({ visible: false });
      const exit = lastSpring();
      await update({ visible: true });
      expect(lastSpring().value).toBe(0);
      await act(async () => { exit.onEnd(false); });
      expect(result.current.isMounted).toBe(true);
    });
  });

  describe('Asking first', () => {
    it('goes back under the question, and leaves on the answer', async () => {
      const confirmDismiss = jest.fn(() => true);
      const { onDismiss } = await setup({ confirmDismiss });
      await drag({ to: 120, velocity: 900 });
      expect(confirmDismiss).toHaveBeenCalledTimes(1);
      expect(lastSpring().value).toBe(0);

      await act(async () => { confirmDismiss.mock.calls[0][0](); });
      expect(lastSpring().value).toBe(SCREEN_HEIGHT);
      // The throw is long over by the time the question is answered.
      expect(lastSpring().config.velocity).toBe(0);
      await settle();
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('leaves at once, still at the speed of the throw, when there is nothing to ask', async () => {
      const { onDismiss } = await setup({ confirmDismiss: () => false });
      await drag({ to: 120, velocity: 900 });
      expect(lastSpring().value).toBe(SCREEN_HEIGHT);
      expect(lastSpring().config.velocity).toBe(900);
      await settle();
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('does not ask when the host closes the sheet', async () => {
      const confirmDismiss = jest.fn(() => true);
      const { update } = await setup({ confirmDismiss });
      await update({ visible: false, confirmDismiss });
      expect(confirmDismiss).not.toHaveBeenCalled();
      expect(lastSpring().value).toBe(SCREEN_HEIGHT);
    });
  });

  describe('System back', () => {
    it('closes the sheet', async () => {
      const { result, onDismiss } = await setup();
      await act(async () => { result.current.handleBack(); });
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('is offered to the host first', async () => {
      const { result, onDismiss } = await setup({ onBackIntercept: () => true });
      await act(async () => { result.current.handleBack(); });
      expect(onDismiss).not.toHaveBeenCalled();
    });

    it('asks about unsaved input', async () => {
      const { result, onDismiss } = await setup({ confirmDismiss: () => true });
      await act(async () => { result.current.handleBack(); });
      expect(onDismiss).not.toHaveBeenCalled();
    });

    it('does not tell the host twice when pressed during the exit', async () => {
      const { result, onDismiss } = await setup();
      await act(async () => { result.current.dismiss(); });
      await act(async () => { result.current.handleBack(); });
      await settle();
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('still works on a sheet caught on its way out', async () => {
      const { result, onDismiss } = await setup();
      await act(async () => { result.current.dismiss(); });
      await act(async () => {
        pan.onStart({ translationY: 0 });
        pan.onEnd({ translationY: -SCREEN_HEIGHT, velocityY: 0 }, true);
      });
      await act(async () => { result.current.handleBack(); });
      expect(onDismiss).toHaveBeenCalledTimes(1);
    });

    it('does nothing to a sheet the host has already closed', async () => {
      const { result, update, onDismiss } = await setup();
      await update({ visible: false });
      await act(async () => { result.current.handleBack(); });
      expect(onDismiss).not.toHaveBeenCalled();
    });
  });

  // With edge-to-edge the Modal's window does not resize for the keyboard, so the
  // sheet is lifted by hand, and the lift must always come back to zero.
  describe('Keyboard', () => {
    const lift = (result) => result.current.overlayStyle.paddingBottom;
    const emit = (event, payload) => act(async () => { listeners.get(event)(payload); });

    it('is listened to only until the sheet is out of sight', async () => {
      const { update } = await setup({ visible: false });
      expect(listeners.size).toBe(0);
      await update({ visible: true });
      expect([...listeners.keys()].sort())
        .toEqual(['keyboardDidHide', 'keyboardDidShow', 'onHeightChange']);
      await update({ visible: false });
      await settle();
      expect(listeners.size).toBe(0);
    });

    it('lets the sheet down when a save puts it away', async () => {
      const { result, update } = await setup();
      await emit('keyboardDidShow', { endCoordinates: { height: 280 } });
      await update({ visible: false });
      await emit('keyboardDidHide', {});
      await update({ visible: false });
      expect(lift(result)).toBe(0);
    });

    it('lifts the sheet and lets it down again', async () => {
      const { result, update } = await setup();
      await emit('keyboardDidShow', { endCoordinates: { height: 280 } });
      await update({});
      expect(lift(result)).toBe(280);

      await emit('keyboardDidHide', {});
      await update({});
      expect(lift(result)).toBe(0);
    });

    // Digits give way to letters without the keyboard going away in between.
    it('follows a keyboard that changes its height while it is up', async () => {
      const { result, update } = await setup();
      await emit('keyboardDidShow', { endCoordinates: { height: 240 } });
      await emit('onHeightChange', { height: 300 });
      await update({});
      expect(lift(result)).toBe(300);
      expect(result.current.cardStyle.maxHeight).toBe(sheetMaxHeight({
        screenHeight: SCREEN_HEIGHT, topInset: 0, keyboardHeight: 300, share: 0.7,
      }));

      await emit('onHeightChange', { height: 240 });
      await update({});
      expect(lift(result)).toBe(240);
    });

    it('lifts a sheet that opens with the keyboard already up', async () => {
      Keyboard.metrics.mockReturnValue({ height: 312 });
      const { result, update } = await setup();
      await update({});
      expect(lift(result)).toBe(312);
    });

    it('does not keep the lift of the previous opening', async () => {
      const { result, update } = await setup();
      await emit('keyboardDidShow', { endCoordinates: { height: 280 } });
      await update({ visible: false });
      await settle();
      await update({ visible: true });
      await update({ visible: true });
      expect(lift(result)).toBe(0);
    });

    it('is part of the way the card has to go before it is out of sight', async () => {
      const { result } = await setup();
      await emit('keyboardDidShow', { endCoordinates: { height: SCREEN_HEIGHT } });
      await act(async () => { result.current.dismiss(); });
      const calls = useAnimatedReaction.mock.calls;
      expect(calls[calls.length - 1][0]()).toBe(false);
    });
  });
});
