/**
 * WCAG contrast floors for the palettes (issue #1710).
 *
 * The app used to paint white text on a solid `colors.primary` for every
 * selected chip and count badge. That measures ~4.0:1 on the light accent and
 * ~2.6:1 on the dark one — below WCAG AA (4.5:1) for the small text those
 * elements carry, and the dark figure is below even the 3:1 large-text floor.
 *
 * These tests pin the two replacements so a future palette edit cannot
 * reintroduce the problem silently:
 *  - a *tinted* chip (selectionTint under `colors.primary` text), and
 *  - a *filled* badge/button (`onPrimaryFill` on `primaryFill`).
 */

jest.unmock('../../app/contexts/ThemeColorsContext');

import { paletteFor } from '../../app/contexts/ThemeColorsContext';
import { ACCENT_IDS, SYSTEM_ACCENT_ID, accentPaperColors } from '../../app/styles/accentPresets';
import { systemAccentFrom } from '../../app/styles/systemAccent';
import { ENVELOPE_HUES, envelopeTint } from '../../app/styles/envelopePalette';
import { selectionTint } from '../../app/utils/colorUtils';

/** WCAG 2.1 minimum for normal-size text. */
const AA_NORMAL = 4.5;

const parseHex = (hex) => {
  const clean = hex.replace('#', '');
  const full = clean.length === 3 ? clean.split('').map(c => c + c).join('') : clean;
  return {
    r: parseInt(full.slice(0, 2), 16),
    g: parseInt(full.slice(2, 4), 16),
    b: parseInt(full.slice(4, 6), 16),
    a: full.length === 8 ? parseInt(full.slice(6, 8), 16) / 255 : 1,
  };
};

/** Composite a possibly-translucent colour over an opaque one. */
const over = (fg, bg) => {
  const f = parseHex(fg);
  const b = parseHex(bg);
  return {
    r: f.r * f.a + b.r * (1 - f.a),
    g: f.g * f.a + b.g * (1 - f.a),
    b: f.b * f.a + b.b * (1 - f.a),
    a: 1,
  };
};

/** WCAG relative luminance. */
const luminance = ({ r, g, b }) => {
  const channel = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
};

const contrast = (a, b) => {
  const la = luminance(typeof a === 'string' ? parseHex(a) : a);
  const lb = luminance(typeof b === 'string' ? parseHex(b) : b);
  const [hi, lo] = la > lb ? [la, lb] : [lb, la];
  return (hi + 0.05) / (lo + 0.05);
};

// Every background a selected chip is laid over: the filter and quick-add chips
// use `inputBackground`, the language cards `surface`.
const CHIP_BACKGROUNDS = (colors) => [colors.inputBackground, colors.surface];

// Every accent preset in both schemes. The floors below are not a property of
// the default blue: a user can pick any preset, so each must clear them.
//
// The phone's own accent as well. Its shades sit at fixed tones (50 is tone 95,
// 100 is 90, 200 is 80 … 900 is 10), and a tone fixes the luminance whatever the
// hue, so what holds on greys at those tones holds for every wallpaper.
const greyAtTone = (tone) => {
  const y = tone > 8 ? ((tone + 16) / 116) ** 3 : tone / 903.2963;
  const srgb = y <= 0.0031308 ? 12.92 * y : 1.055 * y ** (1 / 2.4) - 0.055;
  return `#${Math.round(srgb * 255).toString(16).padStart(2, '0').repeat(3)}`;
};
const SYSTEM_ACCENT = systemAccentFrom({
  accent1: Object.fromEntries(
    [0, 100, 200, 300, 400, 500, 600, 700, 800, 900, 1000].map((shade) => [shade, greyAtTone(100 - shade / 10)]),
  ),
});
const THEMES = [...ACCENT_IDS, SYSTEM_ACCENT_ID].flatMap((id) => (
  ['light', 'dark'].map((scheme) => [`${id} / ${scheme}`, id, scheme, paletteFor(scheme, id, SYSTEM_ACCENT)])
));

describe('palette contrast (#1710)', () => {
  // Sanity check on the maths itself: black on white is exactly 21:1.
  it('measures a known pair correctly', () => {
    expect(contrast('#000000', '#ffffff')).toBeCloseTo(21, 5);
  });

  it('covers every preset and the system accent in both schemes', () => {
    expect(ACCENT_IDS).toEqual(['blue', 'emerald', 'violet', 'graphite', 'amber']);
    expect(THEMES).toHaveLength((ACCENT_IDS.length + 1) * 2);
    expect(paletteFor('light', SYSTEM_ACCENT_ID, SYSTEM_ACCENT).primary).toBe(greyAtTone(40));
  });

  describe.each(THEMES)('%s', (label, id, name, colors) => {
    it('selected chip text clears AA against its tinted fill', () => {
      // `primaryStrong`, not `primary`: the accent itself only reaches ~3.4:1
      // on its own tint, so the tinted-chip pattern needed a text tone of its
      // own to actually clear AA. `selectionTint` returns an opaque blend over
      // the chip's own background, so there is nothing left to composite.
      for (const surface of CHIP_BACKGROUNDS(colors)) {
        const fill = selectionTint(colors.primary, surface);
        expect(contrast(colors.primaryStrong, fill)).toBeGreaterThanOrEqual(AA_NORMAL);
      }
    });

    it('the upcoming-operations strip clears AA: accent text on its tint of the page', () => {
      const fill = selectionTint(colors.primary, colors.background);
      expect(contrast(colors.primaryStrong, fill)).toBeGreaterThanOrEqual(AA_NORMAL);
    });

    // A selected chip must read as lit up, not dimmed: the tint composited over
    // `background` instead of the chip's own `inputBackground` came out darker
    // than its unselected neighbours in the dark theme.
    it('selected chip fill is lighter than the unselected one in the dark theme', () => {
      for (const surface of CHIP_BACKGROUNDS(colors)) {
        const fill = selectionTint(colors.primary, surface);
        if (name !== 'dark') continue;
        expect(luminance(parseHex(fill))).toBeGreaterThan(luminance(parseHex(surface)));
      }
    });

    it('budget figures clear AA on every envelope tint', () => {
      for (const hue of ENVELOPE_HUES) {
        const tint = over(envelopeTint(hue), colors.surface);
        for (const text of [colors.text, colors.mutedText, colors.overspend]) {
          expect(contrast(text, tint)).toBeGreaterThanOrEqual(AA_NORMAL);
        }
      }
    });

    it('filled-accent text clears AA against the fill', () => {
      expect(contrast(colors.onPrimaryFill, colors.primaryFill)).toBeGreaterThanOrEqual(AA_NORMAL);
    });

    it('body text clears AA against the surfaces it is drawn on', () => {
      for (const surface of [colors.surface, colors.background, colors.card]) {
        expect(contrast(colors.text, surface)).toBeGreaterThanOrEqual(AA_NORMAL);
      }
    });

    it('selected chip border clears the 3:1 floor for non-text UI', () => {
      for (const surface of CHIP_BACKGROUNDS(colors)) {
        const fill = selectionTint(colors.primary, surface);
        expect(contrast(colors.primary, fill)).toBeGreaterThanOrEqual(3);
      }
    });

    // The accent is drawn as a line, an icon, a link and a border straight on
    // the page and card surfaces, so it owes the non-text floor there too.
    it('accent clears the 3:1 floor against the surfaces it is drawn on', () => {
      for (const surface of [colors.surface, colors.background, colors.card]) {
        expect(contrast(colors.primary, surface)).toBeGreaterThanOrEqual(3);
      }
    });

    // Links, text buttons and the active tab's label are the accent as text.
    it('accent text clears AA on the page, on cards and on the active tab', () => {
      for (const surface of [colors.surface, colors.background, colors.card]) {
        expect(contrast(colors.primaryStrong, surface)).toBeGreaterThanOrEqual(AA_NORMAL);
        // SimpleTabs' pill: the accent at 10% over the bar.
        expect(contrast(colors.primaryStrong, over(`${colors.primary}1A`, surface))).toBeGreaterThanOrEqual(AA_NORMAL);
      }
    });

    // `selected` is the flat fill behind a pressed or active row, under ordinary
    // body text.
    it('body text clears AA against the selected-row fill', () => {
      expect(contrast(colors.text, colors.selected)).toBeGreaterThanOrEqual(AA_NORMAL);
    });

    it('selected-row fill is distinguishable from the surface it sits on', () => {
      expect(contrast(colors.selected, colors.surface)).toBeGreaterThan(1.1);
    });

    // Paper's tonal surfaces (a tonal button, a selected segment).
    it('Paper container text clears AA against its container', () => {
      const paper = accentPaperColors(id, name, SYSTEM_ACCENT);
      expect(contrast(paper.onPrimaryContainer, paper.primaryContainer)).toBeGreaterThanOrEqual(AA_NORMAL);
    });

    // Paper's contained button sets `onPrimary` text on `primary`. `primary` is
    // tuned to be read as a line or a link on the page, not as a button fill, so
    // white on it only reaches the 3:1 large-text floor in the light scheme (the
    // default blue sits at ~4.0:1 there, and the new presets are no worse). The
    // dark scheme flips to near-black ink on the lifted accent and holds AA. The
    // default blue keeps the white it always had in both schemes (~2.6:1 on the
    // dark #4da3ff, the problem this file's header describes) because it is
    // byte-identical on purpose, so it is the one preset not held to this.
    it('Paper onPrimary holds its floor against the accent', () => {
      if (id === 'blue') return;
      const paper = accentPaperColors(id, name, SYSTEM_ACCENT);
      const floor = name === 'dark' ? AA_NORMAL : 3;
      expect(contrast(paper.onPrimary, colors.primary)).toBeGreaterThanOrEqual(floor);
    });
  });

  // The regression itself: what the chips used to do. A property of the blue
  // alone — a darker accent (graphite) legitimately carries white at AA, which is
  // exactly why the other presets are not asked to fail it.
  describe.each(['light', 'dark'])('default blue, %s theme', (name) => {
    it('is why white on a solid accent was replaced', () => {
      expect(contrast('#ffffff', paletteFor(name, 'blue').primary)).toBeLessThan(AA_NORMAL);
    });
  });
});
