import React, { createContext, useContext, useMemo } from 'react';
import PropTypes from 'prop-types';
import { useThemeConfig } from './ThemeConfigContext';
import { DESTRUCTIVE } from '../styles/semanticColors';
import { DEFAULT_ACCENT_ID, accentColors, drawnAccentId } from '../styles/accentPresets';

const ThemeColorsContext = createContext();

// The five accent keys of the default preset. The palettes below are the base
// the chosen preset is merged over (see ThemeColorsProvider), and the base
// carries the default blue, so an unset preference changes nothing.
const BASE_ACCENT = {
  light: accentColors(DEFAULT_ACCENT_ID, 'light'),
  dark: accentColors(DEFAULT_ACCENT_ID, 'dark'),
};

export const lightTheme = {
  mode: 'light',
  colors: {
    background: '#f8f8f8',
    surface: '#ffffff',
    primary: BASE_ACCENT.light.primary,
    secondary: '#e0e0e0',
    text: '#111111',
    mutedText: '#666666',
    border: '#e6e6e6',
    // The line between rows inside a card that already stands apart from the
    // page by its fill (the Operations day cards). One step off `surface`
    // rather than `border`: it only has to part two rows, so it should read
    // after the text and amounts, not before them.
    divider: '#f0f0f0',
    card: '#fff',
    modalBackground: 'rgba(0,0,0,0.65)',
    // Material 3's dialog scrim. Lighter than `modalBackground` on purpose: a
    // dialog is already sitting on the root blur (App.js), so this only has to
    // supply the separation the blur does not — and 0.65 on top of a blurred
    // screen reads as a blackout rather than as a layer.
    scrim: 'rgba(0,0,0,0.32)',
    inputBackground: '#fff',
    inputBorder: '#cccccc',
    calcButtonBackground: '#ffffff',
    // The one red. Every "this went wrong" or "this destroys something" in the
    // app resolves here: validation text, delete affordances, error banners,
    // Paper's `error` role. It used to be nine different reds — `danger` was the
    // bare CSS keyword `red` (#f00, which no other colour in either palette came
    // near), and eight more were hardcoded at their call sites, four of them
    // hardcoding the *dark* red so it rendered unchanged on the light theme.
    destructive: DESTRUCTIVE.light,
    // Aliases kept because both names are load-bearing across the app and its
    // tests. They are the same colour now, which is the point: `danger` (a
    // negative signal) and `delete` (a destructive act) never wanted to differ.
    danger: DESTRUCTIVE.light,
    delete: DESTRUCTIVE.light,
    error: DESTRUCTIVE.light,
    // Budget-row signal colours. Separate from `destructive` on purpose: these
    // are a plan row's *status*, not an error, and a row tints its background
    // with them at a low alpha — which needs an appendable hex channel.
    // `overspend` means "past the target".
    warning: '#C77700',
    overspend: '#C62828',
    // Filled accent surfaces — a count badge, a small solid action button — and
    // the text that sits on them. Separate from `primary` because `primary` is
    // tuned to be READ as text on the page background, and white on it measures
    // ~4.0:1 (light) / ~2.6:1 (dark), under WCAG AA for the small text these
    // surfaces carry. The pair below clears AA in both schemes: a darkened blue
    // under white here, the same light blue under near-black in the dark theme.
    // Anything that only *tints* to show selection uses `selectionTint()`
    // instead — see app/styles/semanticColors.js.
    primaryFill: BASE_ACCENT.light.primaryFill,
    onPrimaryFill: BASE_ACCENT.light.onPrimaryFill,
    // The accent as TEXT on an accent tint (a selected chip) or on a plain
    // surface. `primary` itself only reaches ~3.4:1 there, so the tinted-chip
    // pattern the grids introduced was an improvement on white-on-solid without
    // actually clearing AA. Darkened here, lightened in the dark theme; the
    // border of such a chip stays `primary`, which only owes 3:1 as a
    // non-text UI component. Pinned by __tests__/styles/contrast.test.js.
    primaryStrong: BASE_ACCENT.light.primaryStrong,
    // Android touch feedback. A single rgba(0,0,0,.08) was invisible on the
    // dark theme, where the ripple has to be lighter than what it ripples over.
    ripple: 'rgba(0,0,0,0.08)',
    // "This completed" — an import that finished, a backup that landed. Not the
    // same as `income`, which is a money direction rather than an outcome.
    success: '#2E7D32',
    selected: BASE_ACCENT.light.selected,
    altRow: '#ffffff', // Added for alternating rows
    expense: '#5a3030',
    income: '#4a8a4a',
    transfer: '#5575aa',
    expenseBackground: '#f5f0f0',
    incomeBackground: '#e5ffe5',
    transferBackground: '#e5e5ff',
    // Frosted-glass surfaces for sheets and dialogs (no real backdrop blur on
    // Android). glassSurfaceStrong tints the inner section tiles.
    glassSurfaceStrong: 'rgba(120,120,120,0.08)',
    glassBorder: 'rgba(0,0,0,0.06)',
  },
};

export const darkTheme = {
  mode: 'dark',
  colors: {
    background: '#111111',
    surface: '#1a1a1a',
    primary: BASE_ACCENT.dark.primary,
    secondary: '#333333',
    text: '#ffffff',
    mutedText: '#aaaaaa',
    border: '#3a3a3a',
    // See lightTheme note. One step lighter than `surface` (#1a1a1a).
    divider: '#262626',
    card: '#222222',
    modalBackground: 'rgba(0,0,0,0.65)',
    // See lightTheme note. Same value in both themes — M3 states the scrim as
    // black at 32% regardless of scheme, and a dark-theme dialog needs the
    // separation more, not less, since card and background are closer together.
    scrim: 'rgba(0,0,0,0.32)',
    inputBackground: '#333333',
    inputBorder: '#555555',
    calcButtonBackground: '#1e1e1e',
    // See lightTheme note. Lifted off the light-theme red so it holds contrast
    // against a near-black surface.
    destructive: DESTRUCTIVE.dark,
    danger: DESTRUCTIVE.dark,
    delete: DESTRUCTIVE.dark,
    error: DESTRUCTIVE.dark,
    // See lightTheme note. Lifted for legibility as a tint on a near-black
    // surface.
    warning: '#F2A93B',
    overspend: '#FF6B6B',
    // See lightTheme note. The dark scheme keeps the light accent as the fill and
    // flips the text on it to near-black, which is how a filled accent surface
    // holds AA when the accent itself is light.
    primaryFill: BASE_ACCENT.dark.primaryFill,
    onPrimaryFill: BASE_ACCENT.dark.onPrimaryFill,
    // See lightTheme note. Lifted rather than darkened, and far enough to clear
    // AA over `inputBackground` (#333), which is the lightest thing a tinted
    // chip sits on in this theme.
    primaryStrong: BASE_ACCENT.dark.primaryStrong,
    // See lightTheme note. Light ripple over dark surfaces.
    ripple: 'rgba(255,255,255,0.12)',
    // See lightTheme note. Lifted so it reads against a near-black surface.
    success: '#66bb6a',
    selected: BASE_ACCENT.dark.selected,
    altRow: '#1a1a1a', // Added for alternating rows
    expense: '#e6cccc',
    income: '#66aa66',
    transfer: '#7799cc',
    expenseBackground: '#2a2020',
    incomeBackground: '#204a20',
    transferBackground: '#20204a',
    glassSurfaceStrong: 'rgba(120,120,120,0.12)',
    glassBorder: 'rgba(255,255,255,0.08)',
  },
};

/**
 * The palette for one scheme with the chosen accent merged over the base.
 * The default preset IS the base, so it returns the base object itself rather
 * than an equal copy: consumers memoised on `colors` keep their identity.
 */
export const paletteFor = (colorScheme, accent, systemAccent = null) => {
  const scheme = colorScheme === 'dark' ? 'dark' : 'light';
  const base = scheme === 'dark' ? darkTheme.colors : lightTheme.colors;
  if (drawnAccentId(accent, systemAccent) === DEFAULT_ACCENT_ID) return base;
  return { ...base, ...accentColors(accent, scheme, systemAccent) };
};

export const ThemeColorsProvider = ({ children }) => {
  const { colorScheme, accent, systemAccent } = useThemeConfig();

  const value = useMemo(() => ({
    colors: paletteFor(colorScheme, accent, systemAccent),
  }), [colorScheme, accent, systemAccent]);

  return (
    <ThemeColorsContext.Provider value={value}>
      {children}
    </ThemeColorsContext.Provider>
  );
};

ThemeColorsProvider.propTypes = {
  children: PropTypes.node,
};

export const useThemeColors = () => useContext(ThemeColorsContext);
