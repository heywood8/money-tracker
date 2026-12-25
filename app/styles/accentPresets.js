// app/styles/accentPresets.js
/**
 * The accent colour the user picks in Settings > Appearance.
 *
 * A leaf module (it imports nothing), for the same reason as semanticColors.js:
 * ThemeColorsContext builds its palettes from it, and the consumers that cannot
 * read a React context (ErrorBoundary renders because the tree below it threw)
 * import it directly.
 *
 * Each preset holds one set per scheme, with the five keys every consumer of
 * the accent already reads off `colors`:
 *
 *   primary         the accent as a line, an icon, a link or a border
 *   primaryFill     the accent as a solid surface (badge, small button)
 *   onPrimaryFill   the text on that surface
 *   primaryStrong   the accent as TEXT on its own tint (a selected chip)
 *   selected        the flat tint behind a selected row
 *
 * plus `paper`, the three roles react-native-paper wants and cannot derive
 * (see useMaterialTheme): `primaryContainer`, `onPrimaryContainer` and
 * `onPrimary`.
 *
 * `blue` is the original hardcoded iOS blue and is the default, so nothing
 * changes for anyone who never opens the picker. Its values are byte-identical
 * to what ThemeColorsContext used to carry inline; the other four are new.
 *
 * Every set clears the floors in __tests__/styles/contrast.test.js, which is
 * parametrised over this table: edit a value here and that test says whether it
 * still holds.
 *
 * Beside the presets there is `system`, the phone's own palette. It has no entry
 * here because its colours are only known at runtime (systemAccent.js makes them,
 * ThemeConfigContext holds them): the functions below take them as `systemAccent`.
 *
 * Charts do NOT read this file. A data colour that follows the
 * accent would collide with the fixed series colours beside it (amber with the
 * yellow comparison line, emerald with the green one) — see
 * `primarySeriesColor` in chartPalette.js.
 */

export const DEFAULT_ACCENT_ID = 'blue';

/** The accent taken from the phone's palette, where it has one. */
export const SYSTEM_ACCENT_ID = 'system';

export const ACCENT_PRESETS = {
  blue: {
    labelKey: 'accent_blue',
    light: {
      primary: '#007AFF',
      primaryFill: '#0062CC',
      onPrimaryFill: '#ffffff',
      primaryStrong: '#0057B8',
      selected: '#a8d0f5',
      paper: { primaryContainer: '#c0e0ff', onPrimaryContainer: '#001d35', onPrimary: '#ffffff' },
    },
    dark: {
      primary: '#4da3ff',
      primaryFill: '#4da3ff',
      onPrimaryFill: '#062038',
      primaryStrong: '#8fc4ff',
      selected: '#003a7a',
      paper: { primaryContainer: '#004a77', onPrimaryContainer: '#c0e0ff', onPrimary: '#ffffff' },
    },
  },
  emerald: {
    labelKey: 'accent_emerald',
    light: {
      primary: '#0F8A5F',
      primaryFill: '#0B7350',
      onPrimaryFill: '#ffffff',
      primaryStrong: '#0A6646',
      selected: '#BFE8D6',
      paper: { primaryContainer: '#C2EBD9', onPrimaryContainer: '#002117', onPrimary: '#ffffff' },
    },
    dark: {
      primary: '#4FD1A1',
      primaryFill: '#4FD1A1',
      onPrimaryFill: '#04261A',
      primaryStrong: '#8BE3C2',
      selected: '#0E4A35',
      paper: { primaryContainer: '#0B5A40', onPrimaryContainer: '#C2EBD9', onPrimary: '#04261A' },
    },
  },
  violet: {
    labelKey: 'accent_violet',
    light: {
      primary: '#6A4DE0',
      primaryFill: '#5B3CCF',
      onPrimaryFill: '#ffffff',
      primaryStrong: '#4F33B8',
      selected: '#DCD3FA',
      paper: { primaryContainer: '#E3DCFF', onPrimaryContainer: '#1B0A57', onPrimary: '#ffffff' },
    },
    dark: {
      primary: '#A894FF',
      primaryFill: '#A894FF',
      onPrimaryFill: '#1D1047',
      primaryStrong: '#C9BDFF',
      selected: '#352770',
      paper: { primaryContainer: '#4B38A8', onPrimaryContainer: '#E3DCFF', onPrimary: '#1D1047' },
    },
  },
  graphite: {
    labelKey: 'accent_graphite',
    light: {
      primary: '#4A5563',
      primaryFill: '#3B4450',
      onPrimaryFill: '#ffffff',
      primaryStrong: '#333B46',
      selected: '#D9DDE3',
      paper: { primaryContainer: '#DCE1E8', onPrimaryContainer: '#151A20', onPrimary: '#ffffff' },
    },
    dark: {
      primary: '#B4BDC9',
      primaryFill: '#B4BDC9',
      onPrimaryFill: '#151A20',
      primaryStrong: '#D3D9E1',
      selected: '#394250',
      paper: { primaryContainer: '#3F4856', onPrimaryContainer: '#DCE1E8', onPrimary: '#151A20' },
    },
  },
  amber: {
    labelKey: 'accent_amber',
    light: {
      primary: '#C8641A',
      primaryFill: '#B85A12',
      onPrimaryFill: '#ffffff',
      primaryStrong: '#A04E0F',
      selected: '#F7DEC6',
      paper: { primaryContainer: '#FFDDBF', onPrimaryContainer: '#2E1500', onPrimary: '#ffffff' },
    },
    dark: {
      primary: '#FFB366',
      primaryFill: '#FFB366',
      onPrimaryFill: '#2A1604',
      primaryStrong: '#FFC98F',
      selected: '#4a2c10',
      paper: { primaryContainer: '#6B3A0A', onPrimaryContainer: '#FFDDBF', onPrimary: '#2A1604' },
    },
  },
};

export const ACCENT_IDS = Object.keys(ACCENT_PRESETS);

/**
 * A stored id that names a preset or the system's accent, else the default. Whatever is in the
 * preferences table (a value from an older or newer build, a backup from
 * somewhere else, nothing at all) resolves to something drawable.
 */
export const resolveAccentId = (id) => (
  id === SYSTEM_ACCENT_ID
  || (typeof id === 'string' && Object.prototype.hasOwnProperty.call(ACCENT_PRESETS, id))
    ? id
    : DEFAULT_ACCENT_ID
);

/**
 * The accent actually drawn for a chosen one: the system's needs the phone to have
 * a palette. The choice itself stays stored, so a backup restored on an older
 * phone draws blue there and finds the wallpaper again on the next one.
 */
export const drawnAccentId = (id, systemAccent) => {
  const resolved = resolveAccentId(id);
  return resolved === SYSTEM_ACCENT_ID && !systemAccent ? DEFAULT_ACCENT_ID : resolved;
};

const setFor = (id, scheme, systemAccent) => {
  const drawn = drawnAccentId(id, systemAccent);
  const accent = drawn === SYSTEM_ACCENT_ID ? systemAccent : ACCENT_PRESETS[drawn];
  return accent[scheme === 'dark' ? 'dark' : 'light'];
};

/**
 * The five palette keys of an accent for one scheme, ready to spread over a base
 * palette. Without the Paper roles, which are not palette keys.
 */
export const accentColors = (id, scheme, systemAccent = null) => {
  const { primary, primaryFill, onPrimaryFill, primaryStrong, selected } = setFor(id, scheme, systemAccent);
  return { primary, primaryFill, onPrimaryFill, primaryStrong, selected };
};

/** The react-native-paper roles of an accent for one scheme. */
export const accentPaperColors = (id, scheme, systemAccent = null) => (
  { ...setFor(id, scheme, systemAccent).paper }
);
