import { BRAND } from '../../styles/semanticColors';

/**
 * The colours of the Year in Review, and of the first-launch tour, which is told the
 * same way. Like the mark itself they are brand colours, not theme ones: a story looks
 * the same in the light and the dark theme, and so does the picture shared out of it.
 */

export const NAVY = BRAND.surface;
export const GOLD = BRAND.faceCoinTop;
export const GOLD_INK = '#3d2611';
export const NAVY_MUTED = '#c6d2df';
export const NAVY_LINE = '#1d3550';
export const NAVY_PANEL = '#0a2340';
/** Something to press on a navy panel, and text there that is not an answer yet. */
export const NAVY_KEY = '#12304f';
export const NAVY_FAINT = '#6d86a0';
export const WHITE = '#ffffff';
// The "nothing spent" and "left over" amber, on the two light cards.
export const AMBER = '#ffb14f';

/** Rim, face, ink and an empty month's dot, by what the coin is made of. */
export const COIN_METALS = {
  gold: { rim: BRAND.faceCoinBottom, face: GOLD, ink: BRAND.faceInk, empty: '#d98238' },
  silver: { rim: '#aab4c0', face: '#dfe5ec', ink: '#333b46', empty: '#8d98a6' },
  copper: { rim: '#b56a43', face: '#dc9d77', ink: '#3f1d0c', empty: '#965130' },
  // A coin still being minted: an outline only.
  blank: { rim: NAVY, face: NAVY_PANEL, ink: '#9fb2c6', empty: '#2b4664' },
  // The same coin on the day it was begun, at the end of the first-launch tour.
  started: { rim: NAVY, face: NAVY_PANEL, ink: GOLD, empty: '#2b4664' },
};

/** Background, text and the unfilled part of the progress bar, card by card. */
export const CARD_COLORS = {
  cover: { background: NAVY, ink: WHITE, track: '#34485c', isDark: true },
  records: { background: GOLD, ink: GOLD_INK, track: '#d99d56', isDark: false },
  category: { background: '#0B5A40', ink: '#d9f3e7', track: '#3d7d67', isDark: true },
  label: { background: '#352770', ink: '#E3DCFF', track: '#62559a', isDark: true },
  calendar: { background: '#a8d0f5', ink: NAVY, track: '#7ea9d1', isDark: false },
  left: { background: '#BFE8D6', ink: '#002117', track: '#8dbca8', isDark: false },
  character: { background: '#DCD3FA', ink: '#1B0A57', track: '#afa2d8', isDark: false },
  coin: { background: NAVY, ink: WHITE, track: '#34485c', isDark: true },
};

export const CATEGORY_BAR = { track: '#0a4a35', top: '#157a58', rest: '#b85a12' };
export const RECORD_COIN = '#e07f35';
export const LABEL_DOT = '#6b3a0a';
/** Day dots by level; 0 is a day without spending, `max` the dearest one. */
export const DAY_COLORS = { 0: AMBER, 1: '#7fb2e2', 2: '#3f7fbd', 3: '#003a7a', max: '#c62828' };
export const SPENT_BLOCK = '#0a4a35';
