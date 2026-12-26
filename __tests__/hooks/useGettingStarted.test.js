import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState } from 'react-native';
import useGettingStarted from '../../app/hooks/useGettingStarted';
import { useDisplaySettings } from '../../app/contexts/DisplaySettingsContext';
import { useTabFocused } from '../../app/contexts/TabFocusContext';
import { queryFirst } from '../../app/services/db';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';
import { isNotificationAccessEnabled } from '../../app/services/NotificationAccess';
import { isBankNotificationsEnabled } from '../../app/services/notifications/processBankNotifications';
import { PREF_KEYS, getJsonPreference, setJsonPreference } from '../../app/services/PreferencesDB';
import { TOUR_STATE, isTourNews, rememberTour } from '../../app/services/tourState';

jest.mock('../../app/contexts/DisplaySettingsContext', () => ({ useDisplaySettings: jest.fn() }));
jest.mock('../../app/contexts/TabFocusContext', () => ({ useTabFocused: jest.fn() }));
jest.mock('../../app/services/db', () => ({ queryFirst: jest.fn() }));
jest.mock('../../app/services/NotificationAccess', () => ({ isNotificationAccessEnabled: jest.fn() }));
jest.mock('../../app/services/notifications/processBankNotifications', () => ({ isBankNotificationsEnabled: jest.fn() }));
jest.mock('../../app/services/PreferencesDB', () => ({
  ...jest.requireActual('../../app/services/PreferencesDB'),
  getJsonPreference: jest.fn(),
  setJsonPreference: jest.fn(async () => {}),
}));
jest.mock('../../app/services/firstRun', () => ({ START_MODE: { own: 'own', sample: 'sample' } }));
jest.mock('../../app/services/tourState', () => ({
  ...jest.requireActual('../../app/services/tourState'),
  isTourNews: jest.fn(),
  rememberTour: jest.fn(async () => {}),
}));

describe('useGettingStarted', () => {
  // What there is: rows by table, and the two switches of the bank notifications.
  let rows;
  const settle = () => act(async () => {});
  const steps = (record, bank, plan) => [
    { id: 'record', isDone: record }, { id: 'bank', isDone: bank }, { id: 'plan', isDone: plan },
  ];

  beforeEach(() => {
    jest.clearAllMocks();
    rows = { operations: false, budget_plan_lines: false };
    queryFirst.mockImplementation(async (sql) => {
      const [, table] = /FROM (\w+)/.exec(sql);
      return rows[table] ? { present: 1 } : null;
    });
    useDisplaySettings.mockReturnValue({ showBudgetTab: true });
    useTabFocused.mockReturnValue(true);
    isBankNotificationsEnabled.mockResolvedValue(false);
    isNotificationAccessEnabled.mockResolvedValue(false);
    getJsonPreference.mockResolvedValue({ mode: 'own' });
    isTourNews.mockResolvedValue(false);
  });

  it.each([
    ['an older install that knows of the tour', null],
    ['a card that was put away', { mode: 'own', dismissed: true }],
    ['a mode a later version wrote', { mode: 'somehow' }],
  ])('has nothing for %s, and looks at nothing else', async (_name, preference) => {
    getJsonPreference.mockResolvedValue(preference);
    const { result } = await renderHook(() => useGettingStarted());
    await settle();

    expect(getJsonPreference).toHaveBeenCalledWith(PREF_KEYS.GETTING_STARTED, null);
    expect(result.current.card).toBeNull();
    expect(queryFirst).not.toHaveBeenCalled();
  });

  describe('the tour, for someone who had the app before it', () => {
    const show = async () => {
      getJsonPreference.mockResolvedValue(null);
      isTourNews.mockResolvedValue(true);
      const { result } = await renderHook(() => useGettingStarted());
      await waitFor(() => expect(result.current.card).toEqual({ mode: 'tour', steps: [] }));
      return result;
    };

    it('is offered, and stays on offer while records are written', async () => {
      const result = await show();
      rows.operations = true;
      await act(async () => appEvents.emit(EVENTS.OPERATION_CHANGED));

      expect(result.current.card).toEqual({ mode: 'tour', steps: [] });
      expect(rememberTour).not.toHaveBeenCalled();
      expect(setJsonPreference).not.toHaveBeenCalled();
    });

    it('is not offered again once it has been seen, wherever it was opened from', async () => {
      const result = await show();
      isTourNews.mockResolvedValue(false);
      await act(async () => appEvents.emit(EVENTS.TOUR_STATE_CHANGED));

      expect(result.current.card).toBeNull();
    });

    it('is not offered again once it has been put away', async () => {
      const result = await show();
      await act(async () => result.current.dismiss());

      expect(result.current.card).toBeNull();
      expect(rememberTour.mock.calls).toEqual([[TOUR_STATE.declined]]);
      // That would be a first launch that never was.
      expect(setJsonPreference).not.toHaveBeenCalled();
    });
  });

  it('has the steps, with the ones done in the tour ticked off', async () => {
    rows.operations = true;
    const { result } = await renderHook(() => useGettingStarted());

    await waitFor(() => expect(result.current.card).toEqual({ mode: 'own', steps: steps(true, false, false) }));
  });

  it('has no plan to make without the Budget tab', async () => {
    useDisplaySettings.mockReturnValue({ showBudgetTab: false });
    const { result } = await renderHook(() => useGettingStarted());

    await waitFor(() => expect(result.current.card?.steps.map(({ id }) => id)).toEqual(['record', 'bank']));
  });

  it('counts the bank step as done with both the switch and the phone\'s permission', async () => {
    isBankNotificationsEnabled.mockResolvedValue(true);
    const { result } = await renderHook(() => useGettingStarted());
    await waitFor(() => expect(result.current.card?.steps[1]).toEqual({ id: 'bank', isDone: false }));

    isNotificationAccessEnabled.mockResolvedValue(true);
    await act(async () => appEvents.emit(EVENTS.OPERATION_CHANGED));
    expect(result.current.card.steps[1]).toEqual({ id: 'bank', isDone: true });
  });

  it('offers the way to real books over the sample data, whatever is in it', async () => {
    getJsonPreference.mockResolvedValue({ mode: 'sample' });
    rows.operations = true;
    const { result } = await renderHook(() => useGettingStarted());

    await waitFor(() => expect(result.current.card).toEqual({ mode: 'sample', steps: [] }));
    expect(setJsonPreference).not.toHaveBeenCalled();
  });

  describe('when a step is taken', () => {
    it('sees it on a new record', async () => {
      const { result } = await renderHook(() => useGettingStarted());
      await waitFor(() => expect(result.current.card).toEqual({ mode: 'own', steps: steps(false, false, false) }));

      rows.operations = true;
      await act(async () => appEvents.emit(EVENTS.OPERATION_CHANGED));
      expect(result.current.card.steps).toEqual(steps(true, false, false));
    });

    it('sees it on coming back to the tab', async () => {
      const { result, rerender } = await renderHook(() => useGettingStarted());
      await waitFor(() => expect(result.current.card).not.toBeNull());
      useTabFocused.mockReturnValue(false);
      await rerender();

      rows.budget_plan_lines = true;
      useTabFocused.mockReturnValue(true);
      await rerender();
      await waitFor(() => expect(result.current.card.steps).toEqual(steps(false, false, true)));
    });

    it('sees it on coming back from the phone\'s settings', async () => {
      let onState;
      const listen = jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, callback) => {
        onState = callback;
        return { remove: jest.fn() };
      });
      const { result } = await renderHook(() => useGettingStarted());
      await waitFor(() => expect(result.current.card).not.toBeNull());

      isBankNotificationsEnabled.mockResolvedValue(true);
      isNotificationAccessEnabled.mockResolvedValue(true);
      await act(async () => { onState('background'); onState('active'); });
      expect(result.current.card.steps).toEqual(steps(false, true, false));
      listen.mockRestore();
    });

    it('is there for one more look after the last one, and never again', async () => {
      rows = { operations: true, budget_plan_lines: true };
      isBankNotificationsEnabled.mockResolvedValue(true);
      const { result } = await renderHook(() => useGettingStarted());
      await waitFor(() => expect(result.current.card).not.toBeNull());

      isNotificationAccessEnabled.mockResolvedValue(true);
      await act(async () => appEvents.emit(EVENTS.OPERATION_CHANGED));
      expect(result.current.card).toEqual({ mode: 'own', steps: steps(true, true, true) });
      expect(setJsonPreference).toHaveBeenCalledWith(PREF_KEYS.GETTING_STARTED, { mode: 'own', dismissed: true });

      getJsonPreference.mockResolvedValue({ mode: 'own', dismissed: true });
      await act(async () => appEvents.emit(EVENTS.OPERATION_CHANGED));
      expect(result.current.card).toBeNull();
    });

    it('is not shown at all to someone who had taken them all before', async () => {
      rows = { operations: true, budget_plan_lines: true };
      isBankNotificationsEnabled.mockResolvedValue(true);
      isNotificationAccessEnabled.mockResolvedValue(true);
      const { result } = await renderHook(() => useGettingStarted());
      await settle();

      expect(result.current.card).toBeNull();
      expect(setJsonPreference).toHaveBeenCalledWith(PREF_KEYS.GETTING_STARTED, { mode: 'own', dismissed: true });
    });
  });

  it('costs an older install nothing while records are written', async () => {
    getJsonPreference.mockResolvedValue(null);
    await renderHook(() => useGettingStarted());
    await settle();
    getJsonPreference.mockClear();

    await act(async () => appEvents.emit(EVENTS.OPERATION_CHANGED));
    expect(getJsonPreference).not.toHaveBeenCalled();
  });

  it('looks again when all the data has been changed under it', async () => {
    getJsonPreference.mockResolvedValue(null);
    const { result } = await renderHook(() => useGettingStarted());
    await settle();

    getJsonPreference.mockResolvedValue({ mode: 'own' });
    await act(async () => appEvents.emit(EVENTS.RELOAD_ALL));
    expect(result.current.card).toEqual({ mode: 'own', steps: steps(false, false, false) });
  });

  describe('dismiss', () => {
    it('puts the card away for good', async () => {
      getJsonPreference.mockResolvedValue({ mode: 'sample' });
      const { result } = await renderHook(() => useGettingStarted());
      await waitFor(() => expect(result.current.card).not.toBeNull());

      await act(async () => result.current.dismiss());
      expect(result.current.card).toBeNull();
      expect(setJsonPreference).toHaveBeenCalledWith(PREF_KEYS.GETTING_STARTED, { mode: 'sample', dismissed: true });
    });

    it('is not undone by a look that was under way', async () => {
      const { result } = await renderHook(() => useGettingStarted());
      await waitFor(() => expect(result.current.card).not.toBeNull());

      let answer;
      queryFirst.mockImplementation(() => new Promise((resolve) => { answer = resolve; }));
      await act(async () => appEvents.emit(EVENTS.OPERATION_CHANGED));
      await act(async () => result.current.dismiss());
      await act(async () => answer({ present: 1 }));

      expect(result.current.card).toBeNull();
    });
  });

  it('shows nothing when the database cannot be read', async () => {
    const report = jest.spyOn(console, 'error').mockImplementation(() => {});
    getJsonPreference.mockRejectedValue(new Error('no such table'));
    const { result } = await renderHook(() => useGettingStarted());
    await settle();

    expect(result.current.card).toBeNull();
    expect(report).toHaveBeenCalled();
    report.mockRestore();
  });
});
