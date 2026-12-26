import { queryFirst } from './db';
import { appEvents, EVENTS } from './eventEmitter';
import { PREF_KEYS, setPreference } from './PreferencesDB';

/** What is remembered about the tour. Nothing is until one of these has happened. */
export const TOUR_STATE = {
  /** It has been on the screen, on the first launch or from the settings, to the end or not. */
  seen: 'seen',
  /** Someone who had the app before there was a tour was offered it, and put the offer away. */
  declined: 'declined',
};

/**
 * Whether the user has neither seen the tour nor said no to it: they had the app before it
 * was there. The first versions with a tour left only GETTING_STARTED behind, so either
 * row will do.
 *
 * @returns {Promise<boolean>} Rejects when the database cannot be read.
 */
export const isTourNews = async () => !await queryFirst(
  'SELECT 1 AS present FROM app_metadata WHERE key IN (?, ?) LIMIT 1',
  [PREF_KEYS.TOUR_STATE, PREF_KEYS.GETTING_STARTED],
);

/**
 * Best-effort: at worst the tour is offered once more.
 *
 * @param {string} state One of TOUR_STATE.
 */
export const rememberTour = async (state) => {
  try {
    await setPreference(PREF_KEYS.TOUR_STATE, state);
    appEvents.emit(EVENTS.TOUR_STATE_CHANGED);
  } catch (error) {
    console.error('[tourState] Failed to remember the tour:', error);
  }
};
