// app/styles/semanticColors.js
/**
 * Scheme-keyed semantic colours, as plain values.
 *
 * This is a leaf module — it imports nothing. ThemeColorsContext builds its
 * palettes from it, and the few consumers that cannot read a React context
 * import it directly:
 *
 *  - ErrorBoundary renders *because* the tree below it threw, so it must not
 *    depend on a provider that lives in that tree.
 *  - StyleSheets built at module scope, which run before any provider mounts.
 *
 * Everything else reads `colors.destructive` from ThemeColorsContext.
 */

/**
 * The one red. Every "this went wrong" or "this destroys something" resolves
 * here: validation text, delete affordances, error banners, Paper's `error`
 * role. The dark value is lifted off the light one to hold contrast against a
 * near-black surface — which is exactly the distinction the call sites that
 * hardcoded `#ff6b6b` were losing, since they rendered the dark red on both
 * schemes.
 */
export const DESTRUCTIVE = {
  light: '#d9534f',
  dark: '#ff6b6b',
};

/**
 * Brand colours, as opposed to theme colours: they are the same in both
 * schemes because they belong to the mark rather than to the UI.
 *
 * `surface` is the navy of the disc in the app icon. The native splash and the
 * cold-start screen both paint it, which is what lets one hand over to the
 * other without a seam — see `app/components/startup/ColdStartScreen.js` and
 * the `expo-splash-screen` plugin config in `app.config.js`.
 */
export const BRAND = {
  surface: '#001329',
  coin: '#f7b06f',
  coinEdge: '#d98b3f',
  // Sampled from the artwork itself: `ink` is the outline brown every stroke
  // of the mark is drawn in, `limb` the lighter core inside an arm or a leg.
  // The cold-start screen redraws Penny's arm as an SVG stroke so she can
  // wave, and those two have to match the PNG she is drawn over exactly.
  ink: '#512e15',
  limb: '#f39746',
  // The face-only mark (PennyFace), drawn without the disc behind it: a vertical
  // coin gradient, the outline brown, and the one warm accent shared by the
  // ponytail, the inner ring and the blush.
  faceCoinTop: '#ffc47a',
  faceCoinBottom: '#f2994f',
  faceInk: '#5a3a1e',
  faceAccent: '#e8884a',
};
