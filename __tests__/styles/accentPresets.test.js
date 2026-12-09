/**
 * The accent preset table (app/styles/accentPresets.js). Contrast floors for
 * every preset live in contrast.test.js; this file pins the table's shape, the
 * default's values and the fallback for an id nobody has heard of.
 */

import {
  ACCENT_IDS,
  ACCENT_PRESETS,
  DEFAULT_ACCENT_ID,
  accentColors,
  accentPaperColors,
  resolveAccentId,
} from '../../app/styles/accentPresets';
import enJson from '../../assets/i18n/en.json';

const HEX = /^#[0-9a-f]{6}$/i;
const PALETTE_KEYS = ['primary', 'primaryFill', 'onPrimaryFill', 'primaryStrong', 'selected'];
const PAPER_KEYS = ['primaryContainer', 'onPrimaryContainer', 'onPrimary'];

describe('accentPresets', () => {
  it('offers the five presets, the default first', () => {
    expect(ACCENT_IDS).toEqual(['blue', 'emerald', 'violet', 'graphite', 'amber']);
    expect(DEFAULT_ACCENT_ID).toBe('blue');
    expect(ACCENT_IDS[0]).toBe(DEFAULT_ACCENT_ID);
  });

  describe.each(ACCENT_IDS)('%s', (id) => {
    it.each(['light', 'dark'])('carries the five palette keys and the Paper roles in the %s scheme', (scheme) => {
      const set = ACCENT_PRESETS[id][scheme];
      PALETTE_KEYS.forEach((key) => expect(set[key]).toMatch(HEX));
      PAPER_KEYS.forEach((key) => expect(set.paper[key]).toMatch(HEX));
    });

    it('has a name in English that the picker can look up', () => {
      expect(typeof enJson[ACCENT_PRESETS[id].labelKey]).toBe('string');
      expect(enJson[ACCENT_PRESETS[id].labelKey]).not.toBe('');
    });
  });

  it('keeps the default blue byte-identical to the colours that were hardcoded before', () => {
    expect(accentColors('blue', 'light')).toEqual({
      primary: '#007AFF',
      primaryFill: '#0062CC',
      onPrimaryFill: '#ffffff',
      primaryStrong: '#0057B8',
      selected: '#a8d0f5',
    });
    expect(accentColors('blue', 'dark')).toEqual({
      primary: '#4da3ff',
      primaryFill: '#4da3ff',
      onPrimaryFill: '#062038',
      primaryStrong: '#8fc4ff',
      selected: '#003a7a',
    });
    expect(accentPaperColors('blue', 'light')).toEqual({
      primaryContainer: '#c0e0ff', onPrimaryContainer: '#001d35', onPrimary: '#ffffff',
    });
    expect(accentPaperColors('blue', 'dark')).toEqual({
      primaryContainer: '#004a77', onPrimaryContainer: '#c0e0ff', onPrimary: '#ffffff',
    });
  });

  it('gives every preset a primary of its own in each scheme', () => {
    ['light', 'dark'].forEach((scheme) => {
      const primaries = ACCENT_IDS.map((id) => accentColors(id, scheme).primary.toLowerCase());
      expect(new Set(primaries).size).toBe(ACCENT_IDS.length);
    });
  });

  describe('resolveAccentId', () => {
    it.each(ACCENT_IDS)('keeps %s', (id) => {
      expect(resolveAccentId(id)).toBe(id);
    });

    it.each([
      ['an id from a build that has not shipped yet', 'chartreuse'],
      ['the other preference that shares the table (a theme name)', 'dark'],
      ['an empty string', ''],
      ['null', null],
      ['undefined', undefined],
      ['a number', 3],
      ['an inherited object key', 'toString'],
      ['an inherited object key', '__proto__'],
    ])('falls back to the default for %s', (_label, stored) => {
      expect(resolveAccentId(stored)).toBe(DEFAULT_ACCENT_ID);
    });
  });

  it('hands an unknown id the default colours rather than nothing', () => {
    expect(accentColors('chartreuse', 'light')).toEqual(accentColors(DEFAULT_ACCENT_ID, 'light'));
    expect(accentPaperColors(undefined, 'dark')).toEqual(accentPaperColors(DEFAULT_ACCENT_ID, 'dark'));
  });

  it('treats any scheme other than dark as light', () => {
    expect(accentColors('amber', 'system')).toEqual(accentColors('amber', 'light'));
  });

  it('returns copies, so a caller cannot edit the table', () => {
    accentColors('blue', 'light').primary = '#000000';
    accentPaperColors('blue', 'light').primaryContainer = '#000000';
    expect(ACCENT_PRESETS.blue.light.primary).toBe('#007AFF');
    expect(ACCENT_PRESETS.blue.light.paper.primaryContainer).toBe('#c0e0ff');
  });
});
