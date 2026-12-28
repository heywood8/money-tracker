/**
 * The rows new to the operations list and the review card that folds into one: a row
 * keeps its content back for the card, so it must be let go whatever happens to the card.
 */
import { renderHook, act } from '@testing-library/react-native';
import useArrivals from '../../app/hooks/useArrivals';
import useArrivalClock, {
  createArrival, FOLD_DURATION, isArriving, moved, startArrival,
} from '../../app/hooks/useArrivalClock';
import { isReduceMotionEnabled } from '../../app/utils/reducedMotion';

jest.mock('../../app/utils/reducedMotion', () => ({ isReduceMotionEnabled: jest.fn(() => false) }));

const CARD = { item: { id: 'p1' }, choice: { accountId: 1 }, rowId: '_pending_notif_p1', formHeight: 0, gap: 400 };

describe('useArrivals', () => {
  beforeEach(() => isReduceMotionEnabled.mockReturnValue(false));

  const start = async () => {
    const { result } = await renderHook(() => useArrivals());
    return result;
  };

  it('sends a saved card into the row its operation has got', async () => {
    const result = await start();
    await act(async () => result.current.foldCard(CARD));

    const arrival = result.current.arrivals.get('_pending_notif_p1');
    expect(arrival.kind).toBe('fold');
    expect(result.current.folding).toEqual({ item: CARD.item, choice: CARD.choice, formHeight: 0, gap: 400, arrival });
    // The card starts it, once it knows where its row is.
    expect(arrival.startedAt).toBeNull();
  });

  it('keeps the arrival and the row itself when the operation gets its own id', async () => {
    const result = await start();
    await act(async () => result.current.foldCard(CARD));
    await act(async () => result.current.passArrival('_pending_notif_p1', '42'));

    const { arrivals } = result.current;
    expect(arrivals.get('42')).toBe(arrivals.get('_pending_notif_p1'));
    expect(arrivals.get('42').rowKey).toBe('_pending_notif_p1');
  });

  it('has nothing to pass on for a row that did not arrive', async () => {
    const result = await start();
    const before = result.current.arrivals;
    await act(async () => result.current.passArrival('_pending_notif_p1', '42'));
    expect(result.current.arrivals).toBe(before);
  });

  it('shows the row when its card could not get there', async () => {
    const result = await start();
    await act(async () => result.current.foldCard(CARD));
    await act(async () => result.current.finishFold());
    expect(result.current.folding).toBeNull();
    expect(result.current.arrivals.get('_pending_notif_p1').startedAt).not.toBeNull();
  });

  it('is called off only by the failure of its own save', async () => {
    const result = await start();
    await act(async () => result.current.foldCard(CARD));
    await act(async () => result.current.cancelFold('_pending_notif_other'));
    expect(result.current.folding).not.toBeNull();
    await act(async () => result.current.cancelFold('_pending_notif_p1'));
    expect(result.current.folding).toBeNull();
  });

  it('shows the first row when a second card is saved on its heels', async () => {
    const result = await start();
    await act(async () => result.current.foldCard(CARD));
    await act(async () => result.current.foldCard({ ...CARD, item: { id: 'p2' }, rowId: '_pending_notif_p2' }));
    expect(result.current.arrivals.get('_pending_notif_p1').startedAt).not.toBeNull();
    expect(result.current.folding.item.id).toBe('p2');
  });

  it('folds nothing with reduced motion', async () => {
    isReduceMotionEnabled.mockReturnValue(true);
    const result = await start();
    await act(async () => result.current.foldCard(CARD));
    expect(result.current.folding).toBeNull();
    expect(result.current.arrivals.size).toBe(0);
  });
});

describe('an arrival', () => {
  afterEach(() => jest.useRealTimers());

  it('is started by a row that slides in, and not by one waiting for its card', async () => {
    const slide = createArrival('slide');
    const fold = createArrival('fold');
    await renderHook(() => useArrivalClock(slide));
    await renderHook(() => useArrivalClock(fold));
    expect(slide.startedAt).not.toBeNull();
    expect(fold.startedAt).toBeNull();
  });

  it('starts once, however many times its row mounts', () => {
    jest.useFakeTimers();
    const arrival = createArrival('slide');
    startArrival(arrival);
    const { startedAt } = arrival;
    jest.advanceTimersByTime(100);
    startArrival(arrival);
    expect(arrival.startedAt).toBe(startedAt);
  });

  it('is on its way until the row is in place', () => {
    jest.useFakeTimers();
    const arrival = createArrival('fold');
    expect(isArriving(arrival)).toBe(true);
    startArrival(arrival);
    jest.advanceTimersByTime(FOLD_DURATION - 1);
    expect(isArriving(arrival)).toBe(true);
    jest.advanceTimersByTime(1);
    expect(isArriving(arrival)).toBe(false);
    expect(isArriving(undefined)).toBe(false);
  });

  it('starts from nothing', () => {
    // `interpolate` is mocked to its first output, so only the start can be asked for.
    expect(moved(0, FOLD_DURATION)).toBe(0);
  });
});
