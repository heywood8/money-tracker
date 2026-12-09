/**
 * Tests for ColdStartScreen — the screen shown while the first database reads
 * of a launch are in flight.
 *
 * The sequence is handed to the UI thread as one set of delayed animations, so
 * there is no JS-side clock to advance and the globally mocked Reanimated
 * (jest.setup.js) collapses every animation to its target value. These tests
 * therefore check what the component *schedules* (the delays and durations that
 * make up the timeline) and how it hands back to the app — the pure geometry is
 * in pennyPose.test.js.
 */

import React from 'react';
import fs from 'fs';
import path from 'path';
import { render, act } from '@testing-library/react-native';
import {
  useReducedMotion,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import ColdStartScreen, {
  LANDS_AT,
  LEAVES_GROUND_AT,
  MARK_SIZE,
  SETTLED_AT,
  hasColdStartPlayed,
} from '../../app/components/startup/ColdStartScreen';
import { HOP_LIFT, IDLE_BOB, TAIL_DRAG, TAIL_SPRING, TAIL_SWAY } from '../../app/components/startup/pennyPose';
import { useLocalization } from '../../app/contexts/LocalizationContext';
import { useAccountsData } from '../../app/contexts/AccountsDataContext';
import { useCategories } from '../../app/contexts/CategoriesContext';
import { useOperationsData } from '../../app/contexts/OperationsDataContext';
import { useThemeConfig } from '../../app/contexts/ThemeConfigContext';
import { COLD_START } from '../../app/styles/designTokens';

jest.mock('../../app/contexts/LocalizationContext', () => ({ useLocalization: jest.fn() }));
jest.mock('../../app/contexts/AccountsDataContext', () => ({ useAccountsData: jest.fn() }));
jest.mock('../../app/contexts/CategoriesContext', () => ({ useCategories: jest.fn() }));
jest.mock('../../app/contexts/OperationsDataContext', () => ({ useOperationsData: jest.fn() }));
jest.mock('../../app/contexts/ThemeConfigContext', () => ({ useThemeConfig: jest.fn() }));

const T = COLD_START;

const setLoading = (loading) => {
  useLocalization.mockReturnValue({ t: (key) => key, isLoading: loading });
  useAccountsData.mockReturnValue({ loading });
  useCategories.mockReturnValue({ loading });
  useOperationsData.mockReturnValue({ loading });
};

const advance = async (ms) => { await act(async () => { jest.advanceTimersByTime(ms); }); };

const delaysUsed = () => withDelay.mock.calls.map(([delay]) => delay);

describe('ColdStartScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    useThemeConfig.mockReturnValue({ colorScheme: 'dark', isThemeLoaded: true });
    setLoading(true);
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  describe('Rendering', () => {
    it('shows the brand surface while the first reads are pending', async () => {
      const onFinish = jest.fn();
      const { getByTestId } = await render(<ColdStartScreen onFinish={onFinish} />);

      expect(getByTestId('cold-start-screen')).toBeTruthy();
      await advance(T.captionThreshold);
      expect(onFinish).not.toHaveBeenCalled();
    });

    // Module state on purpose — the flag belongs to the launch, so it stays set
    // for every later mount in this file once the first test has rendered.
    it('marks the sequence as played for the rest of the launch', async () => {
      await render(<ColdStartScreen onFinish={jest.fn()} />);
      expect(hasColdStartPlayed()).toBe(true);
    });

    it('draws the mark at the size the native splash image is shown at', async () => {
      // MARK_SIZE is app.config.js's `imageWidth` for expo-splash-screen; the
      // two being equal is what keeps the hand-off from jumping.
      const config = fs.readFileSync(path.join(__dirname, '../../app.config.js'), 'utf8');

      expect(config).toMatch(new RegExp(`imageWidth: ${MARK_SIZE},`));
    });
  });

  describe('The timeline', () => {
    it('adds up from the token group', () => {
      expect(LEAVES_GROUND_AT).toBe(T.hold + T.crouch);
      expect(LANDS_AT).toBe(T.hold + T.crouch + T.rise + T.fall);
      expect(SETTLED_AT).toBe(LANDS_AT + T.tailSettle);
      expect(T.hold).toBeLessThan(LEAVES_GROUND_AT);
      expect(LEAVES_GROUND_AT).toBeLessThan(LANDS_AT);
      expect(LANDS_AT).toBeLessThan(SETTLED_AT);
    });

    it('starts the idle only once she has stood up again', () => {
      expect(T.tailSettle).toBeGreaterThanOrEqual(T.landSquash + T.landRecover);
    });
  });

  describe('The sequence is handed to the UI thread', () => {
    it('crouches after the hold, then hops', async () => {
      await render(<ColdStartScreen onFinish={jest.fn()} />);

      // The hold: nothing moves until then, so a read that lands inside it
      // shows no animation at all.
      expect(delaysUsed()).toContain(T.hold);
      expect(delaysUsed()).toContain(LEAVES_GROUND_AT);
      expect(withTiming).toHaveBeenCalledWith(
        HOP_LIFT,
        expect.objectContaining({ duration: T.rise }),
      );
      expect(withTiming).toHaveBeenCalledWith(
        0,
        expect.objectContaining({ duration: T.fall }),
      );
    });

    it('leaves the ponytail behind on the way up and springs it back on landing', async () => {
      await render(<ColdStartScreen onFinish={jest.fn()} />);

      expect(withTiming).toHaveBeenCalledWith(
        TAIL_DRAG,
        expect.objectContaining({ duration: T.rise + T.fall }),
      );
      expect(withSpring).toHaveBeenCalledWith(0, TAIL_SPRING);
    });

    it('squashes on landing and recovers', async () => {
      await render(<ColdStartScreen onFinish={jest.fn()} />);

      expect(withTiming).toHaveBeenCalledWith(
        expect.any(Number),
        expect.objectContaining({ duration: T.landSquash }),
      );
      expect(withTiming).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ duration: T.landRecover }),
      );
    });

    it('idles once she has landed, and keeps idling for as long as the reads take', async () => {
      await render(<ColdStartScreen onFinish={jest.fn()} />);

      expect(delaysUsed().filter((delay) => delay === SETTLED_AT)).toHaveLength(2);
      expect(withTiming).toHaveBeenCalledWith(IDLE_BOB, expect.objectContaining({ duration: T.bobHalf }));
      [TAIL_SWAY, -TAIL_SWAY].forEach((angle) => {
        expect(withTiming).toHaveBeenCalledWith(angle, expect.objectContaining({ duration: T.swayHalf }));
      });
      // -1 (forever), twice: the screen has no idea how long the reads will
      // take, and an idle that ran out would leave her still in front of a
      // working screen.
      expect(withRepeat.mock.calls.map(([, reps]) => reps)).toEqual([-1, -1]);
    });

    it('schedules the slow-path caption rather than showing it straight away', async () => {
      await render(<ColdStartScreen onFinish={jest.fn()} />);

      expect(delaysUsed()).toContain(T.captionThreshold);
      expect(withTiming).toHaveBeenCalledWith(
        1,
        expect.objectContaining({ duration: T.captionFade }),
      );
    });

    it('needs no JS clock to run the sequence', async () => {
      await render(<ColdStartScreen onFinish={jest.fn()} />);
      const scheduledAtMount = withTiming.mock.calls.length;

      await advance(T.captionThreshold * 2);

      // Nothing new was asked for as JS time passed: the whole timeline was
      // handed over at mount, so a blocked JS thread — which is exactly what
      // this screen covers for — cannot stall it.
      expect(withTiming.mock.calls.length).toBe(scheduledAtMount);
    });
  });

  describe('Handing back to the app', () => {
    it('cross-fades and calls back once the reads land', async () => {
      const onFinish = jest.fn();
      const { rerender } = await render(<ColdStartScreen onFinish={onFinish} />);

      setLoading(false);
      await act(async () => { await rerender(<ColdStartScreen onFinish={onFinish} />); });

      expect(withTiming).toHaveBeenCalledWith(0, expect.objectContaining({ duration: T.dissolve }));
      expect(onFinish).not.toHaveBeenCalled();
      await advance(T.dissolve);
      expect(onFinish).toHaveBeenCalledTimes(1);
    });

    it('does not wait for the hop to finish', async () => {
      const onFinish = jest.fn();
      const { rerender } = await render(<ColdStartScreen onFinish={onFinish} />);

      // The reads land with Penny still in the air.
      await advance(LEAVES_GROUND_AT + 10);
      setLoading(false);
      await act(async () => { await rerender(<ColdStartScreen onFinish={onFinish} />); });
      await advance(T.dissolve);

      expect(onFinish).toHaveBeenCalledTimes(1);
    });

    it('eases her back to rest underneath the cross-fade, from wherever she had got to', async () => {
      const { rerender } = await render(<ColdStartScreen onFinish={jest.fn()} />);
      withTiming.mockClear();

      setLoading(false);
      await act(async () => { await rerender(<ColdStartScreen onFinish={jest.fn()} />); });

      // Rest is lift 0, bob 0, squash 1, tail 0, sway 0 — each sent there over
      // the length of the fade, replacing whatever it was running.
      const toRest = withTiming.mock.calls.filter(([, config]) => config.duration === T.dissolve);
      const targets = toRest.map(([value]) => value).sort();

      // Five pose values and the surface's own fade to nothing.
      expect(targets).toEqual([0, 0, 0, 0, 0, 1].sort());
    });

    it('hands back straight away when the reads were already done', async () => {
      setLoading(false);
      const onFinish = jest.fn();
      await render(<ColdStartScreen onFinish={onFinish} />);

      await advance(T.dissolve);
      expect(onFinish).toHaveBeenCalledTimes(1);
    });

    it('calls back only once, however the reads settle', async () => {
      const onFinish = jest.fn();
      const { rerender } = await render(<ColdStartScreen onFinish={onFinish} />);

      setLoading(false);
      await act(async () => { await rerender(<ColdStartScreen onFinish={onFinish} />); });
      setLoading(true);
      await act(async () => { await rerender(<ColdStartScreen onFinish={onFinish} />); });
      setLoading(false);
      await act(async () => { await rerender(<ColdStartScreen onFinish={onFinish} />); });
      await advance(T.dissolveToLight * 2);

      expect(onFinish).toHaveBeenCalledTimes(1);
    });

    it('gives the cross-fade longer when the app is in the light theme', async () => {
      useThemeConfig.mockReturnValue({ colorScheme: 'light', isThemeLoaded: true });
      setLoading(false);
      const onFinish = jest.fn();
      await render(<ColdStartScreen onFinish={onFinish} />);

      await advance(T.dissolve);
      expect(onFinish).not.toHaveBeenCalled();
      await advance(T.dissolveToLight - T.dissolve);
      expect(onFinish).toHaveBeenCalledTimes(1);
    });

    it('takes the longer cross-fade while the stored theme is still unknown', async () => {
      // `colorScheme` is only the OS scheme until the preference is read, so a
      // dark-looking device is not yet proof of a dark app.
      useThemeConfig.mockReturnValue({ colorScheme: 'dark', isThemeLoaded: false });
      setLoading(false);
      const onFinish = jest.fn();
      await render(<ColdStartScreen onFinish={onFinish} />);

      await advance(T.dissolve);
      expect(onFinish).not.toHaveBeenCalled();
      await advance(T.dissolveToLight - T.dissolve);
      expect(onFinish).toHaveBeenCalledTimes(1);
    });

    it('stops swallowing taps once the surface starts fading', async () => {
      setLoading(false);
      const { getByTestId } = await render(<ColdStartScreen onFinish={jest.fn()} />);

      expect(getByTestId('cold-start-screen').props.pointerEvents).toBe('none');
    });

    it('drops its pending timer when unmounted mid-sequence', async () => {
      const onFinish = jest.fn();
      const { unmount } = await render(<ColdStartScreen onFinish={onFinish} />);

      await act(async () => { await unmount(); });
      await advance(T.captionThreshold * 2);

      expect(onFinish).not.toHaveBeenCalled();
    });
  });
});

describe('ColdStartScreen with reduced motion', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.useFakeTimers();
    useReducedMotion.mockReturnValue(true);
    useThemeConfig.mockReturnValue({ colorScheme: 'dark', isThemeLoaded: true });
    setLoading(true);
  });

  afterEach(() => {
    useReducedMotion.mockReturnValue(false);
    jest.useRealTimers();
  });

  it('never schedules a hop, a spring or an idle loop', async () => {
    await render(<ColdStartScreen onFinish={jest.fn()} />);

    expect(withRepeat).not.toHaveBeenCalled();
    expect(withSpring).not.toHaveBeenCalled();
    expect(withTiming).not.toHaveBeenCalledWith(HOP_LIFT, expect.anything());
    expect(withTiming).not.toHaveBeenCalledWith(IDLE_BOB, expect.anything());
    expect(delaysUsed()).not.toContain(LEAVES_GROUND_AT);
    expect(delaysUsed()).not.toContain(SETTLED_AT);
  });

  it('still schedules the slow-path caption — the wait is no shorter', async () => {
    await render(<ColdStartScreen onFinish={jest.fn()} />);

    expect(delaysUsed()).toContain(T.captionThreshold);
  });

  it('cross-fades into the app once the reads land, with nothing to ease back', async () => {
    const onFinish = jest.fn();
    const { rerender } = await render(<ColdStartScreen onFinish={onFinish} />);
    withTiming.mockClear();

    setLoading(false);
    await act(async () => { await rerender(<ColdStartScreen onFinish={onFinish} />); });

    // Only the surface fades: she never moved, so there is no pose to unwind.
    expect(withTiming).toHaveBeenCalledTimes(1);
    expect(withTiming).toHaveBeenCalledWith(0, expect.objectContaining({ duration: T.dissolve }));
    expect(onFinish).not.toHaveBeenCalled();
    await advance(T.dissolve);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });
});

describe('the arm is gone', () => {
  const root = path.join(__dirname, '../..');
  const read = (file) => fs.readFileSync(path.join(root, file), 'utf8');

  it('leaves no arm geometry, image or token behind', () => {
    expect(fs.existsSync(path.join(root, 'app/components/startup/pennyArm.js'))).toBe(false);
    expect(fs.existsSync(path.join(root, 'assets/penny-body.png'))).toBe(false);
    expect(Object.keys(T).filter((key) => /^arm/.test(key))).toEqual([]);
  });

  it.each([
    'app/components/startup/ColdStartScreen.js',
    'app/components/startup/PennyMark.js',
    'app/components/startup/pennyPose.js',
    'app.config.js',
  ])('%s imports neither the arm module nor the body image', (file) => {
    // Imports only: a comment that mentions the old arm is history, not code.
    const loads = read(file).match(/(?:from|require\()\s*['"][^'"]+['"]/g) || [];

    expect(loads.filter((load) => /pennyArm|penny-body/.test(load))).toEqual([]);
  });
});
