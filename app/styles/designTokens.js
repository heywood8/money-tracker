/**
 * Penny Design System Tokens
 *
 * Central definition of all spacing, sizing, and layout values.
 * This file serves as the single source of truth for design consistency
 * across the application.
 *
 * Design principles:
 * - 4px grid system for all spacing
 * - Maximum 3 border radius values
 * - Semantic naming for clarity
 */

// ============ SPACING SCALE (4px grid system) ============
/**
 * All spacing values follow a 4px grid system for visual consistency
 * Use these tokens instead of hardcoded numbers in StyleSheet.create()
 */
export const SPACING = {
  xs: 4,    // Minimal spacing - icon gaps, tight layouts
  sm: 8,    // Small spacing - form element margins, button gaps
  md: 12,   // Medium spacing - section padding, card internal spacing
  lg: 16,   // Large spacing - screen horizontal padding, component separation
  xl: 20,   // Extra large - modal padding, section headers
  xxl: 24,  // Extra extra large - major section separation
};

// ============ BORDER RADIUS (3 values only) ============
/**
 * Standardized border radius values
 * Previously had 7 different values (4, 6, 8, 12, 16, 20, 24px)
 * Now consolidated to a short scale for consistency
 */
export const BORDER_RADIUS = {
  sm: 4,    // Inputs, small interactive elements, calculator buttons
  md: 8,    // Cards, buttons, most containers
  lg: 12,   // Modals, major containers
  // Material 3's `corner.extra-large`, the radius the platform gives to a
  // surface that floats free of everything behind it — a dialog, a bottom
  // sheet. It is a fourth value in a scale whose whole point was to stop at
  // three, and it earns the exception by being a spec number rather than
  // another judgement call: at `lg` a dialog reads as a 2019 AlertDialog no
  // matter what else is done to it.
  xl: 28,
  // Fully-rounded, for pill-shaped action buttons. Not a size — any value past
  // half the height gets clamped — so it does not compete with the scale above.
  pill: 999,
};

// ============ COMPONENT HEIGHTS ============
/**
 * Standardized heights for common components
 * Ensures consistent touch targets and visual rhythm
 */
export const HEIGHTS = {
  input: 48,           // All text inputs, pickers, buttons (min touch target)
  listItem: 48,        // ALL list item rows (accounts, operations, categories)
  calculator: 44,      // Calculator buttons (compact, intentional)
  // A button that sits inside a row of content rather than owning its own line
  // — a card's "Save", an inline "Apply". Below `input` on purpose: a 48px
  // button inside a 12px-padded card reads as the card's primary act rather
  // than as one control among several. Still at Android's touch floor.
  buttonCompact: 44,
  fab: 56,             // Floating action button
  tabBar: 80,          // Bottom tab bar (includes 24px bottom padding)
  // Count badge (filter count, unread count). Fully round via BORDER_RADIUS.pill
  // rather than a hand-computed half-height.
  badge: 18,
};

// ============ TYPOGRAPHY ============
/**
 * Font sizes following a modular scale
 * Prefer using React Native Paper's Text variants when possible
 */
export const FONT_SIZE = {
  xs: 10,      // Very small labels, metadata
  caption: 11, // Second line of a dense row, tab bar labels
  sm: 12,      // Small labels, secondary text
  md: 14,      // Body text, form labels
  row: 15,     // Title of a list row, text of a button
  base: 16,    // Default body text
  lg: 18,      // Section headers, prominent text
  xl: 20,      // Screen titles, large headers
  xxl: 24,     // Display text, major headers
  display: 32, // The one figure a screen or a form is about
};

/**
 * Font weights for hierarchy
 * Use numeric values for cross-platform consistency
 */
export const FONT_WEIGHT = {
  regular: '400',
  medium: '500',
  semibold: '600',
  bold: '700',
};

// ============ LAYOUT CONSTANTS (backward compatibility) ============
/**
 * Re-export commonly used layout values for backward compatibility
 * These were previously defined in layout.js
 */
export const HORIZONTAL_PADDING = SPACING.lg; // 16px - screen horizontal gutters
export const TOP_CONTENT_SPACING = SPACING.sm; // 12px - top margin for content

// ============ SCROLL BOTTOM CLEARANCE ============
/**
 * Clearance a scrolling screen leaves below its last item so that item can be
 * read and tapped instead of sitting under the floating tab bar, which overlays
 * the content rather than displacing it.
 *
 * Measured ABOVE the bottom safe-area inset, so a caller adds its own:
 *
 *   contentContainerStyle={{ paddingBottom: insets.bottom + TAB_BAR_CLEARANCE }}
 *
 * The bar itself is a 60px row with a 12px bottom margin, sitting inside a
 * bottom-edge SafeAreaView; the remaining 12px is breathing room, so the last
 * item ends clear of the pill rather than flush against it. The inset is not
 * folded in as a constant because it is 0 with the navigation bar hidden and
 * ~48px with Android's three-button navigation — a fixed guess is either dead
 * space on one and an overlap on the other.
 *
 * A screen that also renders <AddFAB /> pads with scrollClearanceWithFab()
 * below instead, so its last item can scroll clear of the button as well.
 */
export const TAB_BAR_CLEARANCE = 84;

/**
 * Extra lift for a row of buttons pinned to the bottom of a panel. Scrolling
 * content may pass through the fade above the tab bar, but a button resting in it
 * looks disabled, so it stops above the part that visibly dims.
 */
export const TAB_BAR_FADE_CLEARANCE = 40;

/**
 * Where <AddFAB /> is anchored: its `bottom` offset from the bottom of the
 * screen that hosts it, before the button's own SPACING.lg margin. Unlike the
 * tab bar it does not move with the bottom safe-area inset.
 */
export const FAB_ANCHOR_BOTTOM = 100;

/**
 * Clearance below the content of a scrolling screen that renders <AddFAB />,
 * measured from the screen's bottom edge (the inset is already accounted for,
 * so pass the whole value as paddingBottom). The end of the content can scroll
 * wholly above the button (anchor + margin + HEIGHTS.fab, with the same 12px of
 * breathing room the tab bar gets), or above the tab bar if a tall bottom inset
 * ever lifts the bar higher than the button. Padding only to the bar left the
 * last row, or Accounts' "Show archived accounts" button, stuck under the FAB.
 */
export const FAB_CLEARANCE = FAB_ANCHOR_BOTTOM + SPACING.lg + HEIGHTS.fab + SPACING.md;

export const scrollClearanceWithFab = (bottomInset = 0) =>
  Math.max(FAB_CLEARANCE, bottomInset + TAB_BAR_CLEARANCE);

// ============ ICON SIZES ============
/**
 * Standardized icon sizes
 * Use these for Material Community Icons
 */
export const ICON_SIZE = {
  xs: 16,    // Very small icons, chevrons
  sm: 18,    // Small icons, expand indicators
  md: 22,    // Medium icons, category icons
  base: 24,  // Default icon size, general use
  lg: 32,    // Large icons, important actions
  xl: 48,    // Extra large, icon containers with background
};

// ============ ELEVATION/SHADOWS ============
/**
 * Shadow presets for elevation
 * Based on Material Design elevation system
 */
export const ELEVATION = {
  none: {
    shadowColor: 'transparent',
    shadowOffset: { width: 0, height: 0 },
    shadowOpacity: 0,
    shadowRadius: 0,
    elevation: 0,
  },
  low: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  medium: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.15,
    shadowRadius: 3,
    elevation: 3,
  },
  high: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 6,
    elevation: 5,
  },
};

// ============ OPACITY LEVELS ============
/**
 * Standard opacity values for interactive states
 */
export const OPACITY = {
  disabled: 0.5,     // Disabled elements
  overlay: 0.3,      // Modal overlays, backgrounds
  subtle: 0.6,       // Subtle highlights, hints
  semiTransparent: 0.12,  // Ripple effects, subtle backgrounds
};

// ============ FLOATING SEARCH ============
/**
 * What the search pill and the facet chips under it are drawn with, so the two
 * read as one floating piece over the list: the surface and the border colour
 * are laid over their theme colours at these alphas.
 */
export const PILL_SURFACE_ALPHA = 0.87;
export const PILL_BORDER_ALPHA = 0.5;
// The resting pill and the open field share one height, the same as the quick-add
// type buttons under them.
export const SEARCH_PILL_HEIGHT = 38;
export const SEARCH_BAR_PADDING = SPACING.xs;
// The bar: the pill plus the padding above and below. The list starts under it.
export const SEARCH_BAR_HEIGHT = SEARCH_PILL_HEIGHT + 2 * SEARCH_BAR_PADDING;
// Vertical padding of the facet strip above and below its chips; the strip's
// measured height (and FacetStripReveal's fallback for it) includes it.
export const FACET_STRIP_PADDING = SPACING.sm;
// The strip's full height: a chip's touch box plus the padding above and below.
// The strip is given exactly this height rather than left to its content, because
// FacetStripReveal's tween squeezes a content-sized ScrollView, and the squeezed
// height was then measured as the strip's natural one.
export const FACET_STRIP_HEIGHT = HEIGHTS.buttonCompact + 2 * FACET_STRIP_PADDING;

// ============ ANIMATION DURATIONS ============
/**
 * Standard animation/transition durations in milliseconds
 * Based on Material Design motion guidelines
 */
export const DURATION = {
  fastest: 100,   // Instant feedback (ripple start)
  fast: 200,      // Quick transitions (modal open/close)
  normal: 300,    // Standard transitions
  slow: 500,      // Emphasized transitions
};

// ============ Z-INDEX LAYERS ============
/**
 * Z-index layering system
 * Ensures proper stacking of UI elements
 */
export const Z_INDEX = {
  base: 0,           // Default layer
  dropdown: 10,      // Dropdowns, pickers
  sticky: 20,        // Sticky headers
  overlay: 30,       // Overlays, backdrops
  modal: 40,         // Modals, dialogs
  popover: 50,       // Popovers, tooltips
  toast: 60,         // Toast notifications
};

// ============ COLD START SEQUENCE ============
/**
 * The cold-start loading sequence (app/components/startup/ColdStartScreen.js).
 *
 * Its own group rather than entries in `DURATION`, because these are one
 * timeline and only mean anything relative to each other — `DURATION` is a flat
 * scale of independent transition speeds.
 *
 *   0-60     hold — the frame still matches the native splash
 *   60-130   she crouches, pressing down about the coin's lowest point
 *   130-370  the hop: a 60 ms stretch off the ground as she leaves, 130 ms up
 *            and 110 ms down in all; her ponytail is left behind, hanging
 *   370-520  she lands — a 50 ms squash and a 100 ms recovery — and the
 *            ponytail springs back past rest, still ringing while she stands
 *            up again
 *   370-870  the ponytail's spring has no fixed length; by 500 ms after
 *            landing its swing is under half a degree, which is what
 *            `tailSettle` waits for
 *   870-     idle for as long as the reads take, which the screen has no idea
 *            of: a slow bob and a gentle ponytail sway, each a repeat with a
 *            half-period of its own so the two never lock step
 *   then     the pose eases back to rest while the surface cross-fades into
 *            the app
 *
 * The coin-stack that used to fall beside her is gone: she is a coin herself,
 * and a stack beside a coin read as clutter rather than as a story.
 */
export const COLD_START = {
  hold: 60,               // motionless; reads finishing inside it show no animation at all
  crouch: 70,             // she presses down before the hop
  stretch: 60,            // and stretches as she leaves the ground; part of the rise
  rise: 130,              // up to the top of the hop
  fall: 110,              // and back down; gravity is quicker than a jump
  landSquash: 50,         // the squash on landing
  landRecover: 100,       // and back to full height
  tailSettle: 500,        // after landing, until the tail's spring is at rest and the idle may begin
  bobHalf: 700,           // idle: half a bob, up or down; it repeats until the data lands
  swayHalf: 520,          // idle: one swing of the ponytail, out or back
  dissolve: 120,          // cross-fade into a dark-theme app
  dissolveToLight: 200,   // longer: the brand surface and a light app differ more
  captionThreshold: 1600, // after this the wait needs words
  captionFade: 200,
};
