/**
 * The brand images, checked through their pixels.
 *
 * Nothing about a launcher or splash image shows up in a diff, and the ways they
 * go wrong are silent until a device shows them: a ponytail cut off by a
 * circular launcher mask, a splash mark clipped by Android 12's icon mask, a
 * themed icon that is not one colour, a navy that is almost the navy next to it.
 * The numbers are pinned here.
 */

const fs = require('fs');
const path = require('path');
const { decodePng } = require('../../scripts/generate-notification-icon');
const { BRAND } = require('../../app/styles/semanticColors');

const ASSETS = path.join(__dirname, '../../assets');
const asset = (name) => path.join(ASSETS, name);

const config = require('../../app.config').expo;

const SIZE = 1024;
const CENTRE = SIZE / 2;

/** Largest distance from the canvas centre of any pixel at least this opaque. */
const reach = ({ pixels, width, height }, minAlpha = 8) => {
  let furthest = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] >= minAlpha) {
        furthest = Math.max(furthest, Math.hypot(x + 0.5 - CENTRE, y + 0.5 - CENTRE));
      }
    }
  }
  return furthest;
};

const alphaAt = ({ pixels, width }, x, y) => pixels[(y * width + x) * 4 + 3];

/** The bounding box of the pixels at least this opaque. */
const boundsOf = ({ pixels, width, height }, minAlpha = 8) => {
  const box = { minX: width, minY: height, maxX: -1, maxY: -1 };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      if (pixels[(y * width + x) * 4 + 3] >= minAlpha) {
        box.minX = Math.min(box.minX, x);
        box.maxX = Math.max(box.maxX, x);
        box.minY = Math.min(box.minY, y);
        box.maxY = Math.max(box.maxY, y);
      }
    }
  }
  return box;
};

const hex = (value) => `#${value.toString(16).padStart(2, '0')}`;

describe('brand images', () => {
  describe('sizes', () => {
    it.each(['icon.png', 'adaptive-icon.png', 'monochrome-icon.png', 'splash-icon.png'])(
      '%s is 1024x1024',
      (name) => {
        const { width, height } = decodePng(asset(name));

        expect([width, height]).toEqual([SIZE, SIZE]);
      },
    );
  });

  describe('the one brand navy', () => {
    const splash = config.plugins.find((plugin) => Array.isArray(plugin) && plugin[0] === 'expo-splash-screen')[1];

    it('is the launcher background, the native splash and the cold-start surface', () => {
      expect(config.android.adaptiveIcon.backgroundColor).toBe(BRAND.surface);
      expect(splash.backgroundColor).toBe(BRAND.surface);
    });

    it('is the navy behind the logo in icon.png', () => {
      const { pixels } = decodePng(asset('icon.png'));
      const corner = hex(pixels[0]) + hex(pixels[1]).slice(1) + hex(pixels[2]).slice(1);

      expect(corner).toBe(BRAND.surface);
    });

    it('is wired to the images that exist', () => {
      expect(config.icon).toBe('./assets/icon.png');
      expect(config.android.adaptiveIcon.foregroundImage).toBe('./assets/adaptive-icon.png');
      expect(config.android.adaptiveIcon.monochromeImage).toBe('./assets/monochrome-icon.png');
      expect(splash.image).toBe('./assets/splash-icon.png');
      [config.icon, config.android.adaptiveIcon.foregroundImage, config.android.adaptiveIcon.monochromeImage, splash.image]
        .forEach((file) => expect(fs.existsSync(path.join(__dirname, '../..', file))).toBe(true));
    });
  });

  describe('the launcher foreground', () => {
    const image = decodePng(asset('adaptive-icon.png'));

    it('is Penny on a transparent canvas', () => {
      expect(alphaAt(image, 0, 0)).toBe(0);
      expect(alphaAt(image, SIZE - 1, SIZE - 1)).toBe(0);
      expect(alphaAt(image, CENTRE, CENTRE)).toBe(255);
    });

    it('stays inside the centre 66%, so no launcher mask cuts into the ponytail', () => {
      // The adaptive safe zone is a circle of 66% of the canvas.
      expect(reach(image)).toBeLessThanOrEqual(SIZE * 0.33);
    });

    it('is not shrunk to a speck inside it', () => {
      expect(reach(image)).toBeGreaterThan(SIZE * 0.25);
    });
  });

  describe('the themed launcher icon', () => {
    const image = decodePng(asset('monochrome-icon.png'));

    it('is white wherever it is drawn: the launcher tints it, so the colour is not its own', () => {
      let coloured = 0;
      for (let i = 0; i < SIZE * SIZE; i += 1) {
        const [r, g, b, a] = image.pixels.subarray(i * 4, i * 4 + 4);
        if (a > 0 && (r < 250 || g < 250 || b < 250)) coloured += 1;
      }

      expect(coloured).toBe(0);
    });

    it('stays inside the centre 66%', () => {
      expect(reach(image)).toBeLessThanOrEqual(SIZE * 0.33);
    });

    // A flat silhouette of a coin is a disc. What makes it Penny is what is cut
    // out of it, and the coordinates are the logo's own, through the window the
    // launcher images are drawn in (viewBox -59 -50 630 630).
    const px = (art, origin) => Math.round(((art - origin) * SIZE) / 630);

    it('is a solid coin', () => {
      expect(alphaAt(image, px(256, -59), px(380, -50))).toBe(255);
    });

    it('has the smile and the inner ring cut out of it', () => {
      expect(alphaAt(image, px(256, -59), px(313, -50))).toBe(0); // bottom of the smile
      expect(alphaAt(image, px(256, -59), px(144, -50))).toBe(0); // the ring, at the top
    });

    it('has its ponytail set off from the rim', () => {
      // Past the coin on the upper right, where the tuft is, and nowhere near
      // the face.
      expect(alphaAt(image, px(388, -59), px(128, -50))).toBe(255);
    });
  });

  describe('the splash image', () => {
    const image = decodePng(asset('splash-icon.png'));

    it('is Penny alone, on a transparent canvas: the navy is the splash background', () => {
      expect(alphaAt(image, 0, 0)).toBe(0);
      expect(alphaAt(image, SIZE - 1, 0)).toBe(0);
      expect(alphaAt(image, CENTRE, CENTRE)).toBe(255);
    });

    it('fits the circle Android 12+ masks it to, with room to spare', () => {
      // The icon is shown 200 dp wide inside a 288 dp canvas and masked to a
      // circle two thirds of that canvas, so 96 dp from the centre.
      expect(reach(image)).toBeLessThanOrEqual((96 / 200) * SIZE);
    });

    it('is centred, so it sits where the cold-start mark does', () => {
      const box = boundsOf(image);

      expect(Math.abs((box.minX + box.maxX) / 2 - CENTRE)).toBeLessThan(8);
      expect(Math.abs((box.minY + box.maxY) / 2 - CENTRE)).toBeLessThan(8);
    });
  });

  describe('the old mascot', () => {
    it('is gone: no body-without-an-arm image', () => {
      expect(fs.existsSync(asset('penny-body.png'))).toBe(false);
    });
  });
});
