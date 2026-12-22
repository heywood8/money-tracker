import React, { memo, useContext, useLayoutEffect } from 'react';
import PropTypes from 'prop-types';
import { StyleSheet, View } from 'react-native';
import { Svg, Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { TabBarControlContext, TabBarStateContext, TabSlotContext } from '../contexts/TabBarContext';
import { useThemeColors } from '../contexts/ThemeColorsContext';

// Fade geometry. The fade tints toward the theme background (not black), so
// it dissolves the scrolling content into the surface behind the floating bar
// the same way in both themes — a black fade looked like a dark smudge on the
// light theme.
//
// The fade is anchored to the bar's top edge, not to the bottom of the screen:
// it ramps over FADE_ABOVE_BAR dp ending at the bar's top, then closes to fully
// opaque FADE_SOLID_BELOW_BAR_TOP dp lower and stays so down to the screen's
// edge, so nothing reads through beside or below the pill.
//
// The ramp is ONE SVG linear gradient. It used to be a stack of solid Views,
// one per step; Android lays each out on whole pixels, so at some densities two
// steps left a one-pixel row between them uncovered and the content showed
// through it at full brightness: a thin light line across the list just above
// the bar. The steps were also visible as stripes on bright text.
//
// Below the ramp, the opaque part is a plain View pinned to the overlay's
// bottom, not more SVG. react-native-svg on Android caches each shape's path
// and recomputes it only when the shape's own props change, not when the Svg
// view is resized. A gradient sized from the bar height therefore kept the
// size of its first frame, drawn with the fallback bar height before the
// bar reports its real one: it stopped a gesture-inset short of the screen's
// edge and the list showed through below the bar. A numeric height that
// changed with the bar cleared that cache, but its float height in pixels
// still came out a pixel or two short of the overlay's pixel-snapped bottom.
// So the SVG here never changes size with the bar (constant height, a viewBox
// stretched to the width), and the View, which Android lays out to the
// overlay's own edges, carries the fade to the bottom pixel.
const FADE_ABOVE_BAR = 64;
const FADE_SOLID_BELOW_BAR_TOP = 24;
const FADE_BAR_TOP_OPACITY = 0.92;
// Stops sampled along the smoothstep ramp; SVG interpolates linearly between
// them, which is smooth enough at this size.
const FADE_RAMP_STOPS = 8;
// Where the fade is fully opaque, from its top, and where the solid View
// starts. The SVG runs FADE_OVERLAP dp past it, opaque, so the two overlap
// and no pixel row between them can be left uncovered by rounding.
const FADE_SOLID_FROM = FADE_ABOVE_BAR + FADE_SOLID_BELOW_BAR_TOP;
const FADE_OVERLAP = 8;
const FADE_SVG_HEIGHT = FADE_SOLID_FROM + FADE_OVERLAP;
// Used for the first frame, before the bar wrapper reports its height: the bar
// (~62 dp) plus its 12 dp margin, without a gesture inset.
const FALLBACK_BAR_HEIGHT = 74;

const smoothstep = (t) => t * t * (3 - 2 * t);

// Gradient stops of the SVG part (offset 0..1 down its fixed height, opacity of
// the theme background): the smoothstep ramp to the bar's top, then up to fully
// opaque at FADE_SOLID_FROM, and opaque to the end of the overlap.
const FADE_STOPS = [
  ...Array.from({ length: FADE_RAMP_STOPS + 1 }, (_, i) => {
    const t = i / FADE_RAMP_STOPS;
    return { offset: (t * FADE_ABOVE_BAR) / FADE_SVG_HEIGHT, opacity: smoothstep(t) * FADE_BAR_TOP_OPACITY };
  }),
  { offset: FADE_SOLID_FROM / FADE_SVG_HEIGHT, opacity: 1 },
  { offset: 1, opacity: 1 },
];

// The fade's total height for the measured height of the bar wrapper
// (bar + margin + safe-area inset): the ramp above the bar plus the bar itself.
const buildFadeHeight = (barHeight) => (
  FADE_ABOVE_BAR + (barHeight > 0 ? barHeight : FALLBACK_BAR_HEIGHT)
);

const FADE_GRADIENT_ID = 'tabBarFade';

// Purely visual: it must not swallow touches, because it extends well above the
// bar and would make elements anchored just above the bar (undo bar, FABs)
// untappable. Touch blocking around the pill lives on the navigator's bar
// wrapper instead. Nothing at all while a full-screen form on this tab has the
// bar hidden: the form's footer sits where the bar was, and the fade would dim it.
const Fade = memo(({ elevated = false }) => {
  const { colors } = useThemeColors();
  const tabKey = useContext(TabSlotContext);
  const { barHeight, hideRequests } = useContext(TabBarStateContext);
  if (!tabKey || hideRequests[tabKey]) return null;

  return (
    <View
      style={[styles.overlay, elevated && styles.elevated, { height: buildFadeHeight(barHeight) }]}
      pointerEvents="none"
      testID={`tab-gradient-${tabKey}`}
    >
      <View style={[styles.solid, { backgroundColor: colors.background }]} testID="tab-gradient-solid" />
      {/* viewBox in fixed units, stretched to the view: the shape's cached path
          never depends on the view's size, so a width change redraws it right. */}
      <Svg
        width="100%"
        height={FADE_SVG_HEIGHT}
        viewBox={`0 0 1 ${FADE_SVG_HEIGHT}`}
        preserveAspectRatio="none"
      >
        <Defs>
          <LinearGradient id={FADE_GRADIENT_ID} x1="0" y1="0" x2="0" y2="1">
            {FADE_STOPS.map((stop, i) => (
              <Stop key={i} offset={stop.offset} stopColor={colors.background} stopOpacity={stop.opacity} />
            ))}
          </LinearGradient>
        </Defs>
        <Rect x="0" y="0" width="1" height={FADE_SVG_HEIGHT} fill={`url(#${FADE_GRADIENT_ID})`} />
      </Svg>
    </View>
  );
});

Fade.displayName = 'TabBarFade.Fade';
Fade.propTypes = { elevated: PropTypes.bool };

/**
 * The fade of a tab page whose screen does not place its own: the navigator
 * renders it over the whole page. It steps aside while a <TabBarFade /> is
 * mounted anywhere in that page.
 */
export const TabPageFade = memo(() => {
  const tabKey = useContext(TabSlotContext);
  const { fadeClaims } = useContext(TabBarStateContext);
  return fadeClaims[tabKey] ? null : <Fade elevated />;
});

TabPageFade.displayName = 'TabPageFade';

/**
 * The fade placed by a screen itself, for a screen that floats something above
 * the bar (an add button, the undo bar). Drawn over the page as a whole it
 * would dim those too, and nothing inside a page can be raised above it. Render
 * it right after the scrolling content and before what floats: draw order is
 * document order, so it takes no elevation. Its parent must reach the bottom
 * edge of the screen. Outside the navigator it renders nothing.
 */
export default function TabBarFade() {
  const control = useContext(TabBarControlContext);
  const tabKey = useContext(TabSlotContext);
  // Layout effect: the page's own fade goes in the same frame this one appears.
  useLayoutEffect(() => {
    if (!control || !tabKey) return undefined;
    return control.claimFade(tabKey);
  }, [control, tabKey]);
  return <Fade />;
}

const styles = StyleSheet.create({
  // Matches the elevation of the floating bar and of the Settings sub-panel
  // overlay, so the fade renders above an elevated sub-panel. No backgroundColor,
  // so it casts no shadow on Android; it only affects z-ordering.
  elevated: {
    elevation: 8,
  },
  overlay: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  // The opaque part of the fade, from where the SVG ramp is already opaque
  // down to the overlay's (and the screen's) bottom edge. See FADE_SOLID_FROM.
  solid: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: FADE_SOLID_FROM,
  },
});
