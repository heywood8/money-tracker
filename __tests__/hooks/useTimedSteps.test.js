import { act, renderHook } from '@testing-library/react-native';
import useTimedSteps from '../../app/hooks/useTimedSteps';

const DELAYS = [100, 50, 200];

describe('useTimedSteps', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const pass = (ms) => act(async () => { jest.advanceTimersByTime(ms); });
  const play = (options) => renderHook((props) => useTimedSteps(DELAYS, props), { initialProps: options });

  it('takes one step after another, each after a wait of its own, and stops at the last', async () => {
    const { result } = await play({ isRunning: true });
    expect(result.current).toBe(0);

    await pass(99);
    expect(result.current).toBe(0);
    await pass(1);
    expect(result.current).toBe(1);
    await pass(50);
    expect(result.current).toBe(2);
    await pass(199);
    expect(result.current).toBe(2);
    await pass(1);
    expect(result.current).toBe(3);

    await pass(10000);
    expect(result.current).toBe(3);
  });

  it('stands still while it is not running, and goes on from where it was', async () => {
    const { result, rerender } = await play({ isRunning: true });
    await pass(100);
    await rerender({ isRunning: false });
    await pass(10000);
    expect(result.current).toBe(1);

    await rerender({ isRunning: true });
    await pass(50);
    expect(result.current).toBe(2);
  });

  it('is at the end from the start when nothing should move', async () => {
    const { result } = await play({ isRunning: false, isInstant: true });

    expect(result.current).toBe(DELAYS.length);
  });
});
