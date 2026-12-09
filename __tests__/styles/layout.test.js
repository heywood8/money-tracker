/**
 * Layout Constants Tests
 *
 * Tests for layout.js (backward compatibility re-exports)
 * and designTokens.js (source of truth for design system)
 */

import {
  HORIZONTAL_PADDING,
  TOP_CONTENT_SPACING,
  SPACING,
  BORDER_RADIUS,
  HEIGHTS,
} from '../../app/styles/layout';

import {
  HORIZONTAL_PADDING as DT_HORIZONTAL_PADDING,
  TOP_CONTENT_SPACING as DT_TOP_CONTENT_SPACING,
  SPACING as DT_SPACING,
  BORDER_RADIUS as DT_BORDER_RADIUS,
  HEIGHTS as DT_HEIGHTS,
  FONT_SIZE,
  FONT_WEIGHT,
  ICON_SIZE,
  ELEVATION,
  OPACITY,
  DURATION,
  Z_INDEX,
  COLD_START,
} from '../../app/styles/designTokens';

describe('Layout Constants', () => {
  describe('Re-exports from designTokens', () => {
    it('HORIZONTAL_PADDING matches designTokens', async () => {
      expect(HORIZONTAL_PADDING).toBe(DT_HORIZONTAL_PADDING);
    });

    it('TOP_CONTENT_SPACING matches designTokens', async () => {
      expect(TOP_CONTENT_SPACING).toBe(DT_TOP_CONTENT_SPACING);
    });

    it('SPACING matches designTokens', async () => {
      expect(SPACING).toBe(DT_SPACING);
    });

    it('BORDER_RADIUS matches designTokens', async () => {
      expect(BORDER_RADIUS).toBe(DT_BORDER_RADIUS);
    });

    it('HEIGHTS matches designTokens', async () => {
      expect(HEIGHTS).toBe(DT_HEIGHTS);
    });
  });

  describe('SPACING scale (4px grid)', () => {
    it('has all expected size keys', async () => {
      expect(SPACING).toHaveProperty('xs');
      expect(SPACING).toHaveProperty('sm');
      expect(SPACING).toHaveProperty('md');
      expect(SPACING).toHaveProperty('lg');
      expect(SPACING).toHaveProperty('xl');
      expect(SPACING).toHaveProperty('xxl');
    });

    it('follows 4px grid system', async () => {
      expect(SPACING.xs).toBe(4);
      expect(SPACING.sm).toBe(8);
      expect(SPACING.md).toBe(12);
      expect(SPACING.lg).toBe(16);
      expect(SPACING.xl).toBe(20);
      expect(SPACING.xxl).toBe(24);
    });

    it('all values are positive numbers', async () => {
      Object.values(SPACING).forEach(value => {
        expect(typeof value).toBe('number');
        expect(value).toBeGreaterThan(0);
      });
    });

    it('all values are multiples of 4', async () => {
      Object.values(SPACING).forEach(value => {
        expect(value % 4).toBe(0);
      });
    });
  });

  describe('BORDER_RADIUS', () => {
    // The scale started at seven arbitrary values and was cut to three. The
    // guard is not the number 3 — it is that the set is enumerated here, so
    // widening it costs a deliberate edit to this test rather than happening by
    // accident one component at a time.
    it('is exactly the enumerated scale', async () => {
      expect(Object.keys(BORDER_RADIUS)).toEqual(['sm', 'md', 'lg', 'xl', 'pill']);
    });

    it('has correct values', async () => {
      expect(BORDER_RADIUS.sm).toBe(4);
      expect(BORDER_RADIUS.md).toBe(8);
      expect(BORDER_RADIUS.lg).toBe(12);
      expect(BORDER_RADIUS.xl).toBe(28);
    });

    it('size values increase in order', async () => {
      expect(BORDER_RADIUS.sm).toBeLessThan(BORDER_RADIUS.md);
      expect(BORDER_RADIUS.md).toBeLessThan(BORDER_RADIUS.lg);
      expect(BORDER_RADIUS.lg).toBeLessThan(BORDER_RADIUS.xl);
    });

    // `pill` is a "fully round" sentinel rather than a size — any value past
    // half the element's height clamps to the same shape — so it sits outside
    // the ordered scale on purpose.
    it('pill is large enough to round any action button', async () => {
      expect(BORDER_RADIUS.pill).toBeGreaterThan(BORDER_RADIUS.xl * 2);
    });
  });

  describe('HEIGHTS', () => {
    it('has all expected component height keys', async () => {
      expect(HEIGHTS).toHaveProperty('input');
      expect(HEIGHTS).toHaveProperty('listItem');
      expect(HEIGHTS).toHaveProperty('calculator');
      expect(HEIGHTS).toHaveProperty('fab');
      expect(HEIGHTS).toHaveProperty('tabBar');
    });

    it('has correct values', async () => {
      expect(HEIGHTS.input).toBe(48);
      expect(HEIGHTS.listItem).toBe(48);
      expect(HEIGHTS.calculator).toBe(44);
      expect(HEIGHTS.fab).toBe(56);
      expect(HEIGHTS.tabBar).toBe(80);
    });

    it('input height meets minimum touch target (48px)', async () => {
      expect(HEIGHTS.input).toBeGreaterThanOrEqual(48);
    });

    it('list item height meets minimum touch target (48px)', async () => {
      expect(HEIGHTS.listItem).toBeGreaterThanOrEqual(48);
    });
  });

  describe('Backward compatibility exports', () => {
    it('HORIZONTAL_PADDING equals SPACING.lg (16px)', async () => {
      expect(HORIZONTAL_PADDING).toBe(SPACING.lg);
      expect(HORIZONTAL_PADDING).toBe(16);
    });

    it('TOP_CONTENT_SPACING equals SPACING.sm', async () => {
      expect(TOP_CONTENT_SPACING).toBe(SPACING.sm);
    });
  });
});

describe('Design Tokens', () => {
  describe('FONT_SIZE', () => {
    it('has all expected size keys', async () => {
      expect(FONT_SIZE).toHaveProperty('xs');
      expect(FONT_SIZE).toHaveProperty('sm');
      expect(FONT_SIZE).toHaveProperty('md');
      expect(FONT_SIZE).toHaveProperty('base');
      expect(FONT_SIZE).toHaveProperty('lg');
      expect(FONT_SIZE).toHaveProperty('xl');
      expect(FONT_SIZE).toHaveProperty('xxl');
    });

    it('has correct values', async () => {
      expect(FONT_SIZE.xs).toBe(10);
      expect(FONT_SIZE.sm).toBe(12);
      expect(FONT_SIZE.md).toBe(14);
      expect(FONT_SIZE.base).toBe(16);
      expect(FONT_SIZE.lg).toBe(18);
      expect(FONT_SIZE.xl).toBe(20);
      expect(FONT_SIZE.xxl).toBe(24);
    });

    it('all values are positive numbers', async () => {
      Object.values(FONT_SIZE).forEach(value => {
        expect(typeof value).toBe('number');
        expect(value).toBeGreaterThan(0);
      });
    });

    it('values increase in order', async () => {
      expect(FONT_SIZE.xs).toBeLessThan(FONT_SIZE.sm);
      expect(FONT_SIZE.sm).toBeLessThan(FONT_SIZE.md);
      expect(FONT_SIZE.md).toBeLessThan(FONT_SIZE.base);
      expect(FONT_SIZE.base).toBeLessThan(FONT_SIZE.lg);
      expect(FONT_SIZE.lg).toBeLessThan(FONT_SIZE.xl);
      expect(FONT_SIZE.xl).toBeLessThan(FONT_SIZE.xxl);
    });
  });

  describe('FONT_WEIGHT', () => {
    it('has all expected weight keys', async () => {
      expect(FONT_WEIGHT).toHaveProperty('regular');
      expect(FONT_WEIGHT).toHaveProperty('medium');
      expect(FONT_WEIGHT).toHaveProperty('semibold');
      expect(FONT_WEIGHT).toHaveProperty('bold');
    });

    it('has correct string values', async () => {
      expect(FONT_WEIGHT.regular).toBe('400');
      expect(FONT_WEIGHT.medium).toBe('500');
      expect(FONT_WEIGHT.semibold).toBe('600');
      expect(FONT_WEIGHT.bold).toBe('700');
    });

    it('all values are numeric strings', async () => {
      Object.values(FONT_WEIGHT).forEach(value => {
        expect(typeof value).toBe('string');
        expect(Number(value)).not.toBeNaN();
      });
    });
  });

  describe('ICON_SIZE', () => {
    it('has all expected size keys', async () => {
      expect(ICON_SIZE).toHaveProperty('xs');
      expect(ICON_SIZE).toHaveProperty('sm');
      expect(ICON_SIZE).toHaveProperty('md');
      expect(ICON_SIZE).toHaveProperty('base');
      expect(ICON_SIZE).toHaveProperty('lg');
      expect(ICON_SIZE).toHaveProperty('xl');
    });

    it('has correct values', async () => {
      expect(ICON_SIZE.xs).toBe(16);
      expect(ICON_SIZE.sm).toBe(18);
      expect(ICON_SIZE.md).toBe(22);
      expect(ICON_SIZE.base).toBe(24);
      expect(ICON_SIZE.lg).toBe(32);
      expect(ICON_SIZE.xl).toBe(48);
    });

    it('values increase in order', async () => {
      expect(ICON_SIZE.xs).toBeLessThan(ICON_SIZE.sm);
      expect(ICON_SIZE.sm).toBeLessThan(ICON_SIZE.md);
      expect(ICON_SIZE.md).toBeLessThan(ICON_SIZE.base);
      expect(ICON_SIZE.base).toBeLessThan(ICON_SIZE.lg);
      expect(ICON_SIZE.lg).toBeLessThan(ICON_SIZE.xl);
    });
  });

  describe('ELEVATION', () => {
    it('has all expected elevation keys', async () => {
      expect(ELEVATION).toHaveProperty('none');
      expect(ELEVATION).toHaveProperty('low');
      expect(ELEVATION).toHaveProperty('medium');
      expect(ELEVATION).toHaveProperty('high');
    });

    it('none has zero elevation', async () => {
      expect(ELEVATION.none.elevation).toBe(0);
      expect(ELEVATION.none.shadowOpacity).toBe(0);
    });

    it('low has elevation 2', async () => {
      expect(ELEVATION.low.elevation).toBe(2);
    });

    it('medium has elevation 3', async () => {
      expect(ELEVATION.medium.elevation).toBe(3);
    });

    it('high has elevation 5', async () => {
      expect(ELEVATION.high.elevation).toBe(5);
    });

    it('all elevations have required shadow properties', async () => {
      Object.values(ELEVATION).forEach(el => {
        expect(el).toHaveProperty('shadowColor');
        expect(el).toHaveProperty('shadowOffset');
        expect(el).toHaveProperty('shadowOpacity');
        expect(el).toHaveProperty('shadowRadius');
        expect(el).toHaveProperty('elevation');
      });
    });

    it('shadowOffset has width and height', async () => {
      Object.values(ELEVATION).forEach(el => {
        expect(el.shadowOffset).toHaveProperty('width');
        expect(el.shadowOffset).toHaveProperty('height');
      });
    });

    it('elevation values increase in order', async () => {
      expect(ELEVATION.none.elevation).toBeLessThan(ELEVATION.low.elevation);
      expect(ELEVATION.low.elevation).toBeLessThan(ELEVATION.medium.elevation);
      expect(ELEVATION.medium.elevation).toBeLessThan(ELEVATION.high.elevation);
    });
  });

  describe('OPACITY', () => {
    it('has all expected opacity keys', async () => {
      expect(OPACITY).toHaveProperty('disabled');
      expect(OPACITY).toHaveProperty('overlay');
      expect(OPACITY).toHaveProperty('subtle');
      expect(OPACITY).toHaveProperty('semiTransparent');
    });

    it('has correct values', async () => {
      expect(OPACITY.disabled).toBe(0.5);
      expect(OPACITY.overlay).toBe(0.3);
      expect(OPACITY.subtle).toBe(0.6);
      expect(OPACITY.semiTransparent).toBe(0.12);
    });

    it('all values are between 0 and 1', async () => {
      Object.values(OPACITY).forEach(value => {
        expect(value).toBeGreaterThan(0);
        expect(value).toBeLessThanOrEqual(1);
      });
    });
  });

  describe('DURATION', () => {
    it('has all expected duration keys', async () => {
      expect(DURATION).toHaveProperty('fastest');
      expect(DURATION).toHaveProperty('fast');
      expect(DURATION).toHaveProperty('normal');
      expect(DURATION).toHaveProperty('slow');
    });

    it('has correct values in milliseconds', async () => {
      expect(DURATION.fastest).toBe(100);
      expect(DURATION.fast).toBe(200);
      expect(DURATION.normal).toBe(300);
      expect(DURATION.slow).toBe(500);
    });

    it('values increase in order', async () => {
      expect(DURATION.fastest).toBeLessThan(DURATION.fast);
      expect(DURATION.fast).toBeLessThan(DURATION.normal);
      expect(DURATION.normal).toBeLessThan(DURATION.slow);
    });

    it('all values are positive numbers', async () => {
      Object.values(DURATION).forEach(value => {
        expect(typeof value).toBe('number');
        expect(value).toBeGreaterThan(0);
      });
    });

    it('COLD_START holds only positive millisecond values', async () => {
      Object.values(COLD_START).forEach(value => {
        expect(typeof value).toBe('number');
        expect(value).toBeGreaterThan(0);
      });
    });

    const hopEnd = () => COLD_START.hold
      + COLD_START.crouch
      + COLD_START.rise
      + COLD_START.fall
      + COLD_START.landSquash
      + COLD_START.landRecover;

    it('COLD_START hops and lands within the ~600 ms budget for the sequence', async () => {
      // The hop is the only part with an end; the idle repeats for as long as
      // the reads take and eases back to rest underneath the cross-fade, so it
      // gates nothing.
      expect(hopEnd()).toBeLessThanOrEqual(600);
    });

    it('COLD_START has her stretch off the ground inside the rise', async () => {
      // The squash timeline fits the stretch into the lift's rise, and the
      // rest of the flight into what is left.
      expect(COLD_START.stretch).toBeLessThan(COLD_START.rise);
    });

    it('COLD_START leaves the old arm and coin keys behind', async () => {
      const keys = Object.keys(COLD_START);

      expect(keys.filter((key) => /^(arm|coin|firstCoin)/.test(key))).toEqual([]);
    });
  });

  describe('Z_INDEX', () => {
    it('has all expected z-index keys', async () => {
      expect(Z_INDEX).toHaveProperty('base');
      expect(Z_INDEX).toHaveProperty('dropdown');
      expect(Z_INDEX).toHaveProperty('sticky');
      expect(Z_INDEX).toHaveProperty('overlay');
      expect(Z_INDEX).toHaveProperty('modal');
      expect(Z_INDEX).toHaveProperty('popover');
      expect(Z_INDEX).toHaveProperty('toast');
    });

    it('has correct values', async () => {
      expect(Z_INDEX.base).toBe(0);
      expect(Z_INDEX.dropdown).toBe(10);
      expect(Z_INDEX.sticky).toBe(20);
      expect(Z_INDEX.overlay).toBe(30);
      expect(Z_INDEX.modal).toBe(40);
      expect(Z_INDEX.popover).toBe(50);
      expect(Z_INDEX.toast).toBe(60);
    });

    it('values increase in proper stacking order', async () => {
      expect(Z_INDEX.base).toBeLessThan(Z_INDEX.dropdown);
      expect(Z_INDEX.dropdown).toBeLessThan(Z_INDEX.sticky);
      expect(Z_INDEX.sticky).toBeLessThan(Z_INDEX.overlay);
      expect(Z_INDEX.overlay).toBeLessThan(Z_INDEX.modal);
      expect(Z_INDEX.modal).toBeLessThan(Z_INDEX.popover);
      expect(Z_INDEX.popover).toBeLessThan(Z_INDEX.toast);
    });

    it('toast has highest z-index for visibility', async () => {
      const maxZIndex = Math.max(...Object.values(Z_INDEX));
      expect(Z_INDEX.toast).toBe(maxZIndex);
    });
  });
});
