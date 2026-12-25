import PennySystemColors from '../../modules/penny-system-colors';

/**
 * The phone's palette ("Material You", made from the wallpaper) now, or null when
 * there is none: Android 11 and older, an OTA bundle on a build without the
 * module, a read that failed. Never throws: the home-screen widgets read it in a
 * headless task, and the theme while the app starts.
 *
 * @returns {Object|null} { accent1, accent2, accent3, neutral1, neutral2 }, each
 *   shade ('0' … '1000') to '#rrggbb'
 */
export const readSystemPalette = () => {
  if (!PennySystemColors?.getPalette) return null;
  try {
    const palette = PennySystemColors.getPalette();
    return palette && typeof palette === 'object' ? palette : null;
  } catch (error) {
    console.warn('[systemPalette] Could not read the system palette:', error?.message);
    return null;
  }
};
