/**
 * The accent made from the phone's own palette, in the shape of a preset of
 * accentPresets.js.
 *
 * Each shade of a system palette is a fixed tone, whatever the wallpaper: 600 is
 * tone 40, 200 is tone 80. Contrast follows from the tone, not the hue, so one map
 * of shades clears the floors the presets are held to (see
 * __tests__/styles/contrast.test.js) for every phone. The shades are the ones
 * Material's own dynamic scheme gives these roles.
 */

const ROLES = {
  light: {
    primary: 600,
    primaryFill: 600,
    onPrimaryFill: 0,
    primaryStrong: 700,
    selected: 100,
    paper: { primaryContainer: 100, onPrimaryContainer: 900, onPrimary: 0 },
  },
  dark: {
    primary: 200,
    primaryFill: 200,
    onPrimaryFill: 800,
    primaryStrong: 100,
    selected: 700,
    paper: { primaryContainer: 700, onPrimaryContainer: 100, onPrimary: 800 },
  },
};

const HEX_COLOR = /^#[0-9a-f]{6}$/i;

const SHADES = [...new Set(Object.values(ROLES).flatMap(({ paper, ...roles }) => (
  [...Object.values(roles), ...Object.values(paper)]
)))];

/**
 * @param {Object|null} palette - readSystemPalette's
 * @returns {{ light: Object, dark: Object }|null} null without a palette, or with
 *   one that lacks a shade: an accent is never drawn half in the phone's colours.
 */
export const systemAccentFrom = (palette) => {
  const shades = palette?.accent1;
  if (!shades || !SHADES.every((shade) => HEX_COLOR.test(shades[shade] ?? ''))) return null;
  const colorsOf = (roles) => Object.fromEntries(
    Object.entries(roles).map(([role, shade]) => [role, shades[shade]]),
  );
  const schemeOf = ({ paper, ...roles }) => ({ ...colorsOf(roles), paper: colorsOf(paper) });
  return { light: schemeOf(ROLES.light), dark: schemeOf(ROLES.dark) };
};
