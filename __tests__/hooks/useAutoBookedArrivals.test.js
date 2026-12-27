/**
 * What Penny books on its own comes into the operations list before the user's eyes:
 * once, one by one, and only when there is somebody to see it.
 */
import { AppState } from 'react-native';
import { renderHook, act } from '@testing-library/react-native';
import useAutoBookedArrivals, {
  FIRST_ROW_DELAY, MAX_ONE_BY_ONE, NEXT_ROW_DELAY,
} from '../../app/hooks/useAutoBookedArrivals';
import { getPreference, setPreference, PREF_KEYS } from '../../app/services/PreferencesDB';
import { isColdStartShowing } from '../../app/components/startup/ColdStartScreen';
import { isReduceMotionEnabled } from '../../app/utils/reducedMotion';

jest.mock('../../app/services/PreferencesDB', () => ({
  PREF_KEYS: { LAST_SHOWN_AUTO_BOOKING: 'last_shown_auto_booking' },
  getPreference: jest.fn(),
  setPreference: jest.fn(() => Promise.resolve()),
}));
jest.mock('../../app/components/startup/ColdStartScreen', () => ({ isColdStartShowing: jest.fn(() => false) }));
jest.mock('../../app/utils/reducedMotion', () => ({ isReduceMotionEnabled: jest.fn(() => false) }));

const at = (second) => `2026-12-27T10:00:${String(second).padStart(2, '0')}.000Z`;
const SHOWN = at(0);
const old = { id: 1, fromNotification: 'automatic', createdAt: at(0) };
const booked = (id, second = id) => ({ id, fromNotification: 'automatic', createdAt: at(second) });

const OPTIONS = { holds: true, canPlay: true, searching: false };

const start = async (operations, options = {}) => {
  const onArrive = jest.fn();
  const utils = await renderHook(
    ({ rows, ...rest }) => useAutoBookedArrivals(rows, { ...OPTIONS, onArrive, ...rest }),
    { initialProps: { rows: operations, ...options } },
  );
  await act(async () => {});
  return { ...utils, onArrive, ids: () => utils.result.current.map(({ id }) => id) };
};
const pass = (ms) => act(async () => { jest.advanceTimersByTime(ms); });
const arrivedIds = (onArrive) => onArrive.mock.calls.map(([entries]) => entries.map(([id]) => id));

describe('useAutoBookedArrivals', () => {
  beforeEach(() => {
    jest.useFakeTimers();
    jest.clearAllMocks();
    getPreference.mockResolvedValue(SHOWN);
    isColdStartShowing.mockReturnValue(false);
    isReduceMotionEnabled.mockReturnValue(false);
    AppState.currentState = 'active';
  });
  afterEach(() => jest.useRealTimers());

  it('gives the new rows one by one, the oldest first', async () => {
    const { ids, onArrive } = await start([booked(4), booked(3), booked(2), old]);
    expect(ids()).toEqual([1]);

    await pass(FIRST_ROW_DELAY);
    expect(ids()).toEqual([2, 1]);
    await pass(NEXT_ROW_DELAY);
    expect(ids()).toEqual([3, 2, 1]);
    await pass(NEXT_ROW_DELAY);
    expect(ids()).toEqual([4, 3, 2, 1]);

    expect(arrivedIds(onArrive)).toEqual([['2'], ['3'], ['4']]);
    expect(onArrive.mock.calls[0][0][0][1].kind).toBe('slide');
  });

  it('remembers the newest one, once all of them are in the list', async () => {
    await start([booked(3), booked(2), old]);
    await pass(FIRST_ROW_DELAY);
    expect(setPreference).not.toHaveBeenCalled();

    await pass(NEXT_ROW_DELAY);
    expect(setPreference).toHaveBeenCalledTimes(1);
    expect(setPreference).toHaveBeenCalledWith(PREF_KEYS.LAST_SHOWN_AUTO_BOOKING, at(3));
  });

  it('brings many of them together', async () => {
    const rows = Array.from({ length: MAX_ONE_BY_ONE + 1 }, (_, i) => booked(i + 2)).reverse();
    const { ids, onArrive } = await start([...rows, old]);
    await pass(FIRST_ROW_DELAY);
    expect(ids()).toEqual([5, 4, 3, 2, 1]);
    expect(arrivedIds(onArrive)).toEqual([['2', '3', '4', '5']]);
  });

  it('leaves alone what the user recorded or confirmed', async () => {
    const { ids, onArrive } = await start([
      { id: 3, fromNotification: 'confirmed', createdAt: at(3) },
      { id: 2, createdAt: at(2) },
      { id: '_pending_notif_x', fromNotification: 'automatic' },
      old,
    ]);
    expect(ids()).toEqual([3, 2, '_pending_notif_x', 1]);
    await pass(FIRST_ROW_DELAY);
    expect(onArrive).not.toHaveBeenCalled();
  });

  it('takes everything for shown on the first launch', async () => {
    getPreference.mockResolvedValue(null);
    const { ids, onArrive } = await start([booked(2), old]);
    expect(ids()).toEqual([2, 1]);
    expect(setPreference).toHaveBeenCalledTimes(1);
    await pass(FIRST_ROW_DELAY);
    expect(onArrive).not.toHaveBeenCalled();
  });

  it('brings in what is booked while the list is open', async () => {
    const { ids, rerender } = await start([old]);
    await rerender({ rows: [booked(2), old] });
    expect(ids()).toEqual([1]);
    await pass(FIRST_ROW_DELAY);
    expect(ids()).toEqual([2, 1]);
  });

  it.each([
    ['the list is scrolled away or covered', () => {}, { holds: false }],
    ['motion is reduced', () => isReduceMotionEnabled.mockReturnValue(true), {}],
  ])('just shows them when %s', async (_, arrange, options) => {
    arrange();
    const { ids, onArrive } = await start([booked(2), old], options);
    expect(ids()).toEqual([2, 1]);
    expect(setPreference).toHaveBeenCalledWith(PREF_KEYS.LAST_SHOWN_AUTO_BOOKING, at(2));
    await pass(FIRST_ROW_DELAY);
    expect(onArrive).not.toHaveBeenCalled();
  });

  it('never leaves the list empty', async () => {
    const { ids } = await start([booked(3), booked(2)]);
    expect(ids()).toEqual([3, 2]);
  });

  it('shows everything in a search and brings them in after it', async () => {
    const { ids, rerender } = await start([booked(2), old], { searching: true });
    expect(ids()).toEqual([2, 1]);
    await pass(FIRST_ROW_DELAY);
    expect(setPreference).not.toHaveBeenCalled();

    await rerender({ rows: [booked(2), old], searching: false });
    expect(ids()).toEqual([1]);
    await pass(FIRST_ROW_DELAY);
    expect(ids()).toEqual([2, 1]);
  });

  it('waits for the user to come to the list', async () => {
    const { ids, rerender } = await start([booked(2), old], { canPlay: false });
    await pass(FIRST_ROW_DELAY * 5);
    expect(ids()).toEqual([1]);

    await rerender({ rows: [booked(2), old], canPlay: true });
    await pass(FIRST_ROW_DELAY);
    expect(ids()).toEqual([2, 1]);
  });

  it.each([
    ['the launch screen', () => isColdStartShowing.mockReturnValue(true), () => isColdStartShowing.mockReturnValue(false)],
    ['the app in the background', () => { AppState.currentState = 'background'; }, () => { AppState.currentState = 'active'; }],
  ])('waits out %s', async (_, hide, show) => {
    hide();
    const { ids } = await start([booked(2), old]);
    await pass(FIRST_ROW_DELAY * 3);
    expect(ids()).toEqual([1]);

    show();
    await pass(FIRST_ROW_DELAY);
    expect(ids()).toEqual([2, 1]);
  });
});
