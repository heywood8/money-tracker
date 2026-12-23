const fs = require('fs');
const os = require('os');
const path = require('path');
const { PNG } = require('pngjs');
const {
  CHANNEL_TOLERANCE,
  IGNORED,
  MIN_CHANGED_PIXELS,
  compareFolders,
  comparePngs,
} = require('../../scripts/compare-screenshots');

const SIZE = 100;

/** A light grey square, with `paint(x, y)` naming the grey of any pixel that differs. */
const image = (paint = () => null, size = SIZE) => {
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const i = (y * size + x) * 4;
      png.data.fill(paint(x, y) ?? 200, i, i + 3);
      png.data[i + 3] = 255;
    }
  }
  return png;
};

/** The first `count` pixels painted black. */
const withDots = (count) => image((x, y) => (y * SIZE + x < count ? 0 : null));

describe('compare-screenshots', () => {
  describe('comparePngs', () => {
    it('finds nothing in two equal images', () => {
      expect(comparePngs(image(), image()).changedPixels).toBe(0);
    });

    it('counts the changed pixels and paints them red', () => {
      const { changedPixels, diff } = comparePngs(image(), withDots(5));

      expect(changedPixels).toBe(5);
      expect([...diff.data.subarray(0, 3)]).toEqual([230, 0, 40]);
      expect(diff.data[5 * 4]).toBe(diff.data[5 * 4 + 1]);
    });

    it('forgives a shade nobody could see', () => {
      const slightlyDarker = image(() => 200 - CHANNEL_TOLERANCE);
      const darker = image(() => 200 - CHANNEL_TOLERANCE - 1);

      expect(comparePngs(image(), slightlyDarker).changedPixels).toBe(0);
      expect(comparePngs(image(), darker).changedPixels).toBe(SIZE * SIZE);
    });

    it('forgives a shift by one pixel, but not by more', () => {
      const barAt = (left) => image((x) => (x >= left && x < left + 10 ? 0 : null));

      expect(comparePngs(barAt(40), barAt(41)).changedPixels).toBe(0);
      expect(comparePngs(barAt(40), barAt(43)).changedPixels).toBeGreaterThan(MIN_CHANGED_PIXELS);
    });

    it('notices a hairline that appears or goes', () => {
      const line = image((x, y) => (y === 50 ? 0 : null));

      expect(comparePngs(image(), line).changedPixels).toBe(SIZE);
      expect(comparePngs(line, image()).changedPixels).toBe(SIZE);
    });

    it('leaves an ignored box out', () => {
      const black = image(() => 0);

      expect(comparePngs(image(), black, [[0, 0, 1, 0.5]]).changedPixels).toBe((SIZE * SIZE) / 2);
    });

    it('treats another size as a change, with no picture of it', () => {
      const { changedPixels, diff } = comparePngs(image(), image(undefined, SIZE + 1));

      expect(changedPixels).toBeGreaterThan(MIN_CHANGED_PIXELS);
      expect(diff).toBeNull();
    });
  });

  describe('compareFolders', () => {
    let root;
    const dir = (name) => path.join(root, name);
    const save = (folder, name, png) => {
      fs.mkdirSync(dir(folder), { recursive: true });
      fs.writeFileSync(path.join(dir(folder), `${name}.png`), PNG.sync.write(png));
    };

    beforeEach(() => { root = fs.mkdtempSync(path.join(os.tmpdir(), 'screens-')); });
    afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

    it('sorts the screens and draws the changed ones only', () => {
      save('before', '01_operations_light', image());
      save('after', '01_operations_light', withDots(MIN_CHANGED_PIXELS));
      save('before', '02_graphs_light', image());
      save('after', '02_graphs_light', withDots(MIN_CHANGED_PIXELS - 1));
      save('before', '31_settings_logs_dark', image());
      save('after', '31_settings_logs_dark', image(() => 0));
      save('before', '08_budget_light', image());
      save('after', '33_new_light', image());

      const result = compareFolders(dir('before'), dir('after'), dir('out'));

      expect(result).toEqual({
        changed: [{ name: '01_operations_light', changedPixels: MIN_CHANGED_PIXELS, hasDiff: true }],
        unchanged: ['02_graphs_light'],
        skipped: ['31_settings_logs_dark'],
        added: ['33_new_light'],
        removed: ['08_budget_light'],
      });
      expect(fs.readdirSync(dir('out')).sort()).toEqual(['01_operations_light.png', 'result.json']);
      expect(JSON.parse(fs.readFileSync(path.join(dir('out'), 'result.json'), 'utf8'))).toEqual(result);
    });
  });

  it('leaves out the scrollbar on every screen', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'screens-'));
    const save = (folder, png) => {
      fs.mkdirSync(path.join(root, folder));
      fs.writeFileSync(path.join(root, folder, '20_account_form_light.png'), PNG.sync.write(png));
    };
    try {
      save('before', image());
      save('after', image((x) => (x === SIZE - 1 ? 0 : null)));

      const result = compareFolders(path.join(root, 'before'), path.join(root, 'after'), path.join(root, 'out'));

      expect(result.unchanged).toEqual(['20_account_form_light']);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  // Where the row stands in CI's frames, in hundredths of the height.
  it.each([['dark', 79], ['light', 84]])('leaves out the version in Settings, but not its row: %s', (_, top) => {
    const version = image((x, y) => (x >= 78 && x < 90 && y >= top && y < top + 3 ? 0 : null));
    const rowTitle = image((x, y) => (x >= 12 && x < 44 && y >= top && y < top + 3 ? 0 : null));

    expect(comparePngs(image(), version, IGNORED['07_settings']).changedPixels).toBe(0);
    expect(comparePngs(image(), rowTitle, IGNORED['07_settings']).changedPixels).toBeGreaterThan(MIN_CHANGED_PIXELS);
  });

  it('ignores only screens the flow photographs', () => {
    const flow = fs.readFileSync(path.join(__dirname, '..', '..', '.maestro/flows/screens.yaml'), 'utf8');

    expect(Object.keys(IGNORED).filter((screen) => !flow.includes(screen))).toEqual([]);
  });
});
