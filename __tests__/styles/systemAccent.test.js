/**
 * The accent made from the phone's palette. That it is readable is measured with
 * the presets, in contrast.test.js.
 */

import { ACCENT_PRESETS } from '../../app/styles/accentPresets';
import { systemAccentFrom } from '../../app/styles/systemAccent';

const SHADES = [0, 10, 50, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000];
const hexOf = (shade) => `#${shade.toString(16).padStart(6, '0')}`;
const palette = (overrides = {}) => ({
  accent1: { ...Object.fromEntries(SHADES.map((shade) => [String(shade), hexOf(shade)])), ...overrides },
});

describe('systemAccentFrom', () => {
  it('has the shape of a preset', () => {
    const accent = systemAccentFrom(palette());
    ['light', 'dark'].forEach((scheme) => {
      expect(Object.keys(accent[scheme]).sort()).toEqual(Object.keys(ACCENT_PRESETS.blue[scheme]).sort());
      expect(Object.keys(accent[scheme].paper).sort()).toEqual(Object.keys(ACCENT_PRESETS.blue[scheme].paper).sort());
    });
  });

  it('takes the primary from the shade Material gives it in each scheme', () => {
    const accent = systemAccentFrom(palette());
    expect(accent.light.primary).toBe(hexOf(600));
    expect(accent.dark.primary).toBe(hexOf(200));
    expect(accent.dark.paper.onPrimary).toBe(hexOf(800));
  });

  it.each([
    ['no palette', null],
    ['a palette without the primary one', { accent2: {} }],
    ['a missing shade', palette({ 900: undefined })],
    ['a shade that is not a colour', palette({ 600: 'rgba(0,0,0,1)' })],
  ])('is null for %s', (_label, value) => {
    expect(systemAccentFrom(value)).toBeNull();
  });
});
