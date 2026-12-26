import { useCallback, useEffect, useRef, useState } from 'react';
import { useDisplaySettings } from '../contexts/DisplaySettingsContext';
import { useTabFocused } from '../contexts/TabFocusContext';
import { queryFirst } from '../services/db';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { START_MODE } from '../services/firstRun';
import { isNotificationAccessEnabled } from '../services/NotificationAccess';
import { isBankNotificationsEnabled } from '../services/notifications/processBankNotifications';
import { PREF_KEYS, getJsonPreference, setJsonPreference } from '../services/PreferencesDB';
import { TOUR_STATE, isTourNews, rememberTour } from '../services/tourState';
import useOnForeground from './useOnForeground';

/** The mode of the card that offers the tour. The others are START_MODE. */
export const TOUR_OFFER = 'tour';

const isAnyRow = async (table) => Boolean(await queryFirst(`SELECT 1 AS present FROM ${table} LIMIT 1`));

/** What makes the app worth keeping, in the order it pays off, and whether it is done. */
const STEPS = [
  { id: 'record', isDone: () => isAnyRow('operations') },
  // Both the switch in Penny and the phone's own permission.
  { id: 'bank', isDone: async () => await isBankNotificationsEnabled() && await isNotificationAccessEnabled() },
  { id: 'plan', isDone: () => isAnyRow('budget_plan_lines') },
];

const findCard = async (hasBudgetTab) => {
  const { mode, dismissed } = await getJsonPreference(PREF_KEYS.GETTING_STARTED, null) ?? {};
  if (!mode) return await isTourNews() ? { mode: TOUR_OFFER, steps: [] } : null;
  if (dismissed || !START_MODE[mode]) return null;
  if (mode === START_MODE.sample) return { mode, steps: [] };
  const offered = STEPS.filter(({ id }) => id !== 'plan' || hasBudgetTab);
  const steps = await Promise.all(offered.map(async ({ id, isDone }) => ({ id, isDone: await isDone() })));
  return { mode, steps };
};

const isFinished = (card) => card.mode === START_MODE.own && card.steps.every(({ isDone }) => isDone);

const hideForGood = (mode) => {
  setJsonPreference(PREF_KEYS.GETTING_STARTED, { mode, dismissed: true })
    .catch((error) => console.error('[useGettingStarted] Failed to put the first steps away:', error));
};

/**
 * What the Operations tab offers someone who has just been through the tour: the first
 * steps that are left, or, over the sample data, the way to real books. Someone who had
 * the app before the tour is offered that, once. Everyone who has finished or hidden
 * theirs gets nothing, for a read or two of a preference.
 *
 * The steps look after themselves: a step counts as done whichever way it was done, and
 * once the last one is, the card is there for one more look and then gone.
 *
 * @returns {{card: {mode: string, steps: {id: string, isDone: boolean}[]}|null, dismiss: function}}
 */
export default function useGettingStarted() {
  const { showBudgetTab } = useDisplaySettings();
  const [card, setCard] = useState(null);
  const cardRef = useRef(null);
  // The latest look at the data, or the dismissal after it: an earlier one that comes
  // back late has nothing to add.
  const lookRef = useRef(0);
  const show = useCallback((next) => {
    cardRef.current = next;
    setCard(next);
  }, []);

  const look = useCallback(async () => {
    lookRef.current += 1;
    const current = lookRef.current;
    try {
      const found = await findCard(showBudgetTab);
      if (current !== lookRef.current) return;
      const isOver = found !== null && isFinished(found);
      if (isOver) hideForGood(found.mode);
      show(isOver && !cardRef.current ? null : found);
    } catch (error) {
      console.error('[useGettingStarted] Failed to look at the first steps:', error);
    }
  }, [showBudgetTab, show]);
  useEffect(() => {
    look();
    return appEvents.on(EVENTS.RELOAD_ALL, look);
  }, [look]);

  // A step may have been done on this tab, on another one or in the phone's settings.
  const lookAgain = useCallback(() => { if (cardRef.current) look(); }, [look]);
  useEffect(() => {
    const unsubscribes = [EVENTS.OPERATION_CHANGED, EVENTS.TOUR_STATE_CHANGED]
      .map((event) => appEvents.on(event, lookAgain));
    return () => unsubscribes.forEach((unsubscribe) => unsubscribe());
  }, [lookAgain]);
  const isFocused = useTabFocused('Operations');
  useEffect(() => { if (isFocused) lookAgain(); }, [isFocused, lookAgain]);
  useOnForeground(lookAgain);

  const dismiss = useCallback(() => {
    lookRef.current += 1;
    const mode = cardRef.current?.mode;
    show(null);
    if (mode === TOUR_OFFER) rememberTour(TOUR_STATE.declined);
    else hideForGood(mode);
  }, [show]);

  return { card, dismiss };
}
