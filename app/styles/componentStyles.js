// app/styles/componentStyles.js
import { StyleSheet } from 'react-native';
import {
  BORDER_RADIUS,
  FONT_SIZE,
  FONT_WEIGHT,
  HEIGHTS,
  SPACING,
} from './designTokens';

/**
 * Shared *composite* styles — the recurring UI elements that were each being
 * re-specified per file.
 *
 * designTokens.js holds the scalars (a spacing step, a radius, a font size).
 * This file holds the handful of small elements that are assembled from those
 * scalars the same way everywhere: a card surface, an eyebrow label, a modal
 * title, a button, a count badge. Before this file each of those existed in
 * four or five slightly different versions — chips at five radii, cards at two
 * radii and two border widths, eyebrow labels at four weight/tracking pairs.
 *
 * Colors are not included: they depend on the active theme and are applied
 * inline by the host from ThemeColorsContext.
 */

/**
 * Card surface — the bordered container that holds a chunk of content: a graph
 * card, a plan section, a notification rule.
 *
 * Border is hairline rather than 1px. At 1px a card outline competes with the
 * content it is supposed to be grouping; the whole job here is separation, and
 * hairline is the least ink that still does it.
 */
export const CARD_SURFACE = {
  borderRadius: BORDER_RADIUS.lg,
  borderWidth: StyleSheet.hairlineWidth,
};

/**
 * Pill chip — filter chips, label chips, suggestion chips, the drill-down back
 * chip. Fully rounded via `pill` rather than a hand-computed half-height: every
 * one of these was already trying to be a pill (radius 12/14/16/20 against a
 * 26-30px height), each arriving at it by a different guess.
 */
export const CHIP = {
  alignItems: 'center',
  borderRadius: BORDER_RADIUS.pill,
  borderWidth: 1,
  flexDirection: 'row',
  gap: SPACING.xs,
  paddingHorizontal: SPACING.md,
  paddingVertical: SPACING.xs,
};

export const CHIP_TEXT = {
  fontSize: FONT_SIZE.sm,
  fontWeight: FONT_WEIGHT.medium,
};

/**
 * Money amount that sits in a list or column, or changes while it is on screen.
 * Tabular numerals give every digit the same advance width, so amounts line up
 * and a live figure does not jitter as its digits change. Spread it into the
 * amount's own style; it carries no size, weight or colour.
 */
export const AMOUNT_TEXT = {
  fontVariant: ['tabular-nums'],
};

/**
 * Eyebrow / overline label — the small text that names a field, a group of
 * fields or a section of a panel.
 *
 * Sentence case, and untracked because of it: capitals cost the reader the shape
 * of the word, and a long Russian or German label in them ran to a second line.
 * Do not put `.toUpperCase()` back at a call site.
 */
export const SECTION_LABEL = {
  fontSize: FONT_SIZE.xs,
  fontWeight: FONT_WEIGHT.semibold,
};

/**
 * Section heading — a real heading that titles a block of content, as opposed
 * to the eyebrow above. Bigger and bolder, in sentence case like it.
 */
export const SECTION_HEADING = {
  fontSize: FONT_SIZE.md,
  fontWeight: FONT_WEIGHT.bold,
};

/**
 * Modal / bottom-sheet title. Negative tracking because at this size and weight
 * the default spacing reads loose against the sheet's tight top padding.
 */
export const MODAL_TITLE = {
  fontSize: FONT_SIZE.lg,
  fontWeight: FONT_WEIGHT.bold,
  letterSpacing: -0.3,
};

/**
 * Button that owns its own line — a modal's Save, a dialog's confirm.
 */
export const BUTTON = {
  alignItems: 'center',
  borderRadius: BORDER_RADIUS.md,
  justifyContent: 'center',
  minHeight: HEIGHTS.input,
  paddingHorizontal: SPACING.lg,
};

/**
 * Button that sits inside a row of other content — a card's inline action.
 */
export const BUTTON_COMPACT = {
  alignItems: 'center',
  borderRadius: BORDER_RADIUS.md,
  justifyContent: 'center',
  minHeight: HEIGHTS.buttonCompact,
  paddingHorizontal: SPACING.md,
};

// A compact button with fully rounded ends: the M3 shape for in-row and
// in-card actions (Skip / Add, Re-add, Remove binding). Hosts add a fill or a
// border.
export const BUTTON_PILL = {
  ...BUTTON_COMPACT,
  borderRadius: BORDER_RADIUS.pill,
  flexDirection: 'row',
  gap: SPACING.xs,
  paddingHorizontal: SPACING.lg,
};

export const BUTTON_TEXT = {
  fontSize: FONT_SIZE.md,
  fontWeight: FONT_WEIGHT.semibold,
};

/**
 * Count badge — the small round counter on a filter chip or on the overflow of a card stack.
 */
export const BADGE = {
  alignItems: 'center',
  borderRadius: BORDER_RADIUS.pill,
  justifyContent: 'center',
  // Both minimums, not just minWidth: with only a width floor a single-digit
  // count collapses to the line height of its own text and the badge stops
  // being round. Equal floors give a circle at one digit and a pill past that.
  minHeight: HEIGHTS.badge,
  minWidth: HEIGHTS.badge,
  paddingHorizontal: SPACING.xs,
};

export const BADGE_TEXT = {
  fontSize: FONT_SIZE.xs,
  fontWeight: FONT_WEIGHT.bold,
};

/**
 * Grouped list — a run of related rows on one rounded surface, divided by
 * hairlines, the way Android's own settings and Material 3 lists group them.
 *
 * For a list whose rows are peers (a day's notifications, an account's cards,
 * a page of toggles): one surface reads as "these belong together", where a
 * separate bordered card per row made every row compete with its neighbours
 * and spent a border and a margin on each. No border of its own: the surface
 * colour against the page background is the separation. `overflow: hidden`
 * clips the rows' own backgrounds (a swipe action, a pressed state) to the
 * rounded corners.
 */
export const LIST_GROUP = {
  borderRadius: BORDER_RADIUS.lg,
  overflow: 'hidden',
};

/**
 * A row inside a LIST_GROUP: leading slot, text column, trailing slot. The
 * host draws the divider (`borderTopWidth: StyleSheet.hairlineWidth` on every
 * row after the first) since only it knows which row is first.
 */
export const LIST_ROW = {
  alignItems: 'center',
  flexDirection: 'row',
  gap: SPACING.md,
  minHeight: HEIGHTS.listItem,
  paddingHorizontal: SPACING.lg,
  paddingVertical: SPACING.md,
};

// M3's list-item headline (16sp, medium) over a denser supporting line than
// M3's 14sp: these rows carry a status or an app name there, not prose.
export const LIST_ROW_TITLE = {
  fontSize: FONT_SIZE.base,
  fontWeight: FONT_WEIGHT.medium,
};

export const LIST_ROW_SUBTITLE = {
  fontSize: FONT_SIZE.sm,
  marginTop: 2,
};
