import { renderHook } from '@testing-library/react-native';
import useUpcomingPulse from '../../app/hooks/useUpcomingPulse';

const ops = (...ids) => ids.map(id => ({ id }));
const start = (operations, settled = true) => renderHook(
  (props) => useUpcomingPulse(props.operations, props.settled),
  { initialProps: { operations, settled } },
);

describe('useUpcomingPulse', () => {
  it('stays quiet about what was there when the list loaded', async () => {
    const { result, rerender } = await start([], false);
    await rerender({ operations: ops(1, 2), settled: false });
    await rerender({ operations: ops(1, 2), settled: true });

    expect(result.current).toBe(0);
  });

  it('pulses when an operation joins, the first one included', async () => {
    const { result, rerender } = await start([]);
    await rerender({ operations: ops(1), settled: true });
    expect(result.current).toBe(1);

    await rerender({ operations: ops(1, 2), settled: true });
    expect(result.current).toBe(2);
  });

  it('pulses once for an add, not for its placeholder row', async () => {
    const { result, rerender } = await start(ops(1));
    await rerender({ operations: ops('_temp_5', 1), settled: true });
    expect(result.current).toBe(0);

    await rerender({ operations: ops(2, 1), settled: true });
    expect(result.current).toBe(1);
  });

  it('stays quiet when one leaves or the same ones are loaded again', async () => {
    const { result, rerender } = await start(ops(1, 2));
    await rerender({ operations: ops(2), settled: true });
    await rerender({ operations: ops(2), settled: true });

    expect(result.current).toBe(0);
  });

  it('stays quiet when a search gives the list back', async () => {
    const { result, rerender } = await start(ops(1, 2));
    await rerender({ operations: [], settled: false });
    await rerender({ operations: ops(1, 2), settled: true });

    expect(result.current).toBe(0);
  });
});
