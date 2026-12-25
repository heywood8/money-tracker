import { renderHook, act } from '@testing-library/react-native';
import useLateSpinner, { SPINNER_DELAY } from '../../app/hooks/useLateSpinner';

describe('useLateSpinner', () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  const show = (initialProps) => renderHook(
    ({ loading, shown, wanted }) => useLateSpinner(loading, shown, wanted),
    { initialProps },
  );
  const wait = (ms) => act(async () => { jest.advanceTimersByTime(ms); });

  it('shows at once while there is nothing on screen', async () => {
    const { result, rerender } = await show({ loading: true, shown: null, wanted: 'may' });
    expect(result.current).toBe(true);
    await rerender({ loading: false, shown: 'may', wanted: 'may' });
    expect(result.current).toBe(false);
  });

  it('never shows over a refresh of what is on screen', async () => {
    const { result } = await show({ loading: true, shown: 'may', wanted: 'may' });
    await wait(SPINNER_DELAY * 10);
    expect(result.current).toBe(false);
  });

  it('shows for another selection only once the wait is long', async () => {
    const { result, rerender } = await show({ loading: true, shown: 'may', wanted: 'june' });
    await wait(SPINNER_DELAY - 1);
    expect(result.current).toBe(false);
    await wait(1);
    expect(result.current).toBe(true);
    await rerender({ loading: false, shown: 'june', wanted: 'june' });
    expect(result.current).toBe(false);
  });

  it('gives each wait its own delay', async () => {
    const { result, rerender } = await show({ loading: true, shown: 'may', wanted: 'june' });
    await wait(SPINNER_DELAY);
    await rerender({ loading: false, shown: 'june', wanted: 'june' });
    await rerender({ loading: true, shown: 'june', wanted: 'july' });
    expect(result.current).toBe(false);
  });
});
