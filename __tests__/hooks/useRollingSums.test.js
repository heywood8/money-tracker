/**
 * A day's total counts up when an operation arrives before the user's eyes. Whatever is
 * on the way, it must end on the very sums it was given: they are money.
 */
import { renderHook, act } from '@testing-library/react-native';
import useRollingSums, { ROLL_DURATION } from '../../app/hooks/useRollingSums';
import { isReduceMotionEnabled } from '../../app/utils/reducedMotion';

jest.mock('../../app/utils/reducedMotion', () => ({ isReduceMotionEnabled: jest.fn(() => false) }));

const BEFORE = { USD: '10.10' };
const AFTER = { USD: '20.30', EUR: '5.05' };

const start = (rolls) => renderHook(({ sums, on }) => useRollingSums(sums, on), {
  initialProps: { sums: BEFORE, on: rolls },
});
const pass = (ms) => act(async () => { jest.advanceTimersByTime(ms); });

describe('useRollingSums', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    isReduceMotionEnabled.mockReturnValue(false);
  });
  afterEach(() => jest.useRealTimers());

  it('counts from the old sums to exactly the new ones', async () => {
    const { result, rerender } = await start(true);
    expect(result.current).toBe(BEFORE);

    await rerender({ sums: AFTER, on: true });
    expect(result.current).toBe(BEFORE);

    await pass(ROLL_DURATION / 2);
    const midway = parseFloat(result.current.USD);
    expect(midway).toBeGreaterThan(10.1);
    expect(midway).toBeLessThan(20.3);
    expect(parseFloat(result.current.EUR)).toBeLessThan(5.05);

    await pass(ROLL_DURATION);
    expect(result.current).toBe(AFTER);
  });

  it('goes on from where it is when the sums change again', async () => {
    const { result, rerender } = await start(true);
    await rerender({ sums: AFTER, on: true });
    await pass(ROLL_DURATION / 2);
    const midway = result.current;

    const last = { USD: '30.00', EUR: '5.05' };
    await rerender({ sums: last, on: true });
    expect(result.current).toBe(midway);
    await pass(ROLL_DURATION * 2);
    expect(result.current).toBe(last);
  });

  it('ends on the new sums even if the arrival is over before the count', async () => {
    const { result, rerender } = await start(true);
    await rerender({ sums: AFTER, on: true });
    await rerender({ sums: AFTER, on: false });
    await pass(ROLL_DURATION * 2);
    expect(result.current).toBe(AFTER);
  });

  it('just changes when nothing arrives, or motion is reduced', async () => {
    const still = await start(false);
    await still.rerender({ sums: AFTER, on: false });
    expect(still.result.current).toBe(AFTER);

    isReduceMotionEnabled.mockReturnValue(true);
    const reduced = await start(true);
    await reduced.rerender({ sums: AFTER, on: true });
    expect(reduced.result.current).toBe(AFTER);
  });
});
