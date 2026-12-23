#!/usr/bin/env node
/**
 * Compares two folders of screenshots by name and says which screens changed.
 *
 * Used by the emulator-screenshots workflow: "before" is what main looks like,
 * "after" is the pull request. The runs are made repeatable by
 * scripts/prepare-screenshot-device.sh; what still differs for reasons other than
 * the app's look is listed in IGNORED.
 *
 * Writes <out>/result.json and, for every changed screen, <out>/<name>.png: the new
 * screen faded to grey with the changed pixels in red.
 *
 * Usage: node scripts/compare-screenshots.js <before> <after> <out>
 */

const fs = require('fs');
const path = require('path');
const { PNG } = require('pngjs');

// Below this a channel's change is rendering noise (anti-aliasing, blur), not a
// change anyone could see.
const CHANNEL_TOLERANCE = 16;

// A screen counts as changed from this many differing pixels, about a comma's worth
// on the 1440 px wide emulator.
const MIN_CHANGED_PIXELS = 30;

// Centred text lands a pixel to the side on some runs, so a pixel also matches its
// neighbours this far away.
const SHIFT_TOLERANCE = 1;

/**
 * What to leave out, by the screen's name without its theme. `true` skips the whole
 * screen; a list holds boxes as shares of the width and height: [left, top, right, bottom].
 */
const IGNORED = {
  // The app's version beside "Check for updates", on CI's 1440x3120 emulator and on a
  // 1080x2400 one alike. The list is scrolled further in the dark frame (the first box)
  // than in the light one. Measure both again when a row is added to Settings.
  '07_settings': [[0.7, 0.785, 0.92, 0.83], [0.7, 0.835, 0.92, 0.87]],
  // Timestamps and whatever the run happened to log.
  '31_settings_logs': true,
};

// The scrollbar, on every screen: whether it has faded out yet is a matter of timing.
const SCROLLBAR = [0.99, 0, 1, 1];

const screenOf = (name) => name.replace(/_(light|dark)$/, '');

const isSameColour = (a, i, b, j) => (
  Math.abs(a.data[i] - b.data[j]) <= CHANNEL_TOLERANCE
  && Math.abs(a.data[i + 1] - b.data[j + 1]) <= CHANNEL_TOLERANCE
  && Math.abs(a.data[i + 2] - b.data[j + 2]) <= CHANNEL_TOLERANCE
);

/** Whether the pixel of `a` at x, y is found in `b` there or within SHIFT_TOLERANCE. */
const isFoundNearby = (a, b, x, y) => {
  const { width, height } = a;
  const i = (y * width + x) * 4;
  for (let ny = Math.max(0, y - SHIFT_TOLERANCE); ny <= Math.min(height - 1, y + SHIFT_TOLERANCE); ny += 1) {
    for (let nx = Math.max(0, x - SHIFT_TOLERANCE); nx <= Math.min(width - 1, x + SHIFT_TOLERANCE); nx += 1) {
      if (isSameColour(a, i, b, (ny * width + nx) * 4)) return true;
    }
  }
  return false;
};

const comparePngs = (before, after, boxes = []) => {
  const { width, height } = after;
  if (before.width !== width || before.height !== height) {
    return { changedPixels: width * height, diff: null };
  }

  const pixelBoxes = boxes.map(([left, top, right, bottom]) => [
    Math.floor(left * width), Math.floor(top * height), Math.ceil(right * width), Math.ceil(bottom * height),
  ]);
  const isIgnored = (x, y) => pixelBoxes.some(([left, top, right, bottom]) => (
    x >= left && x < right && y >= top && y < bottom
  ));

  const diff = new PNG({ width, height });
  let changedPixels = 0;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * 4;
      // Looked for both ways: a thin line that is gone leaves only background, which
      // is found beside where the line was.
      const changed = !isSameColour(before, i, after, i)
        && !isIgnored(x, y)
        && !(isFoundNearby(after, before, x, y) && isFoundNearby(before, after, x, y));

      if (changed) {
        changedPixels += 1;
        diff.data[i] = 230;
        diff.data[i + 1] = 0;
        diff.data[i + 2] = 40;
      } else {
        // Three quarters of the way to white, so that red stands out in both themes.
        const grey = (after.data[i] + after.data[i + 1] + after.data[i + 2]) / 3;
        const faded = Math.round(191 + grey / 4);
        diff.data[i] = faded;
        diff.data[i + 1] = faded;
        diff.data[i + 2] = faded;
      }
      diff.data[i + 3] = 255;
    }
  }
  return { changedPixels, diff };
};

const namesIn = (dir) => fs.readdirSync(dir)
  .filter((file) => file.endsWith('.png'))
  .map((file) => file.slice(0, -'.png'.length))
  .sort();

const compareFolders = (beforeDir, afterDir, outDir) => {
  fs.mkdirSync(outDir, { recursive: true });
  const read = (dir, name) => PNG.sync.read(fs.readFileSync(path.join(dir, `${name}.png`)));
  const beforeNames = namesIn(beforeDir);
  const afterNames = namesIn(afterDir);

  const result = {
    changed: [],
    unchanged: [],
    skipped: [],
    added: afterNames.filter((name) => !beforeNames.includes(name)),
    removed: beforeNames.filter((name) => !afterNames.includes(name)),
  };

  afterNames.filter((name) => beforeNames.includes(name)).forEach((name) => {
    const ignored = IGNORED[screenOf(name)];
    if (ignored === true) {
      result.skipped.push(name);
      return;
    }
    const boxes = [SCROLLBAR, ...(ignored ?? [])];
    const { changedPixels, diff } = comparePngs(read(beforeDir, name), read(afterDir, name), boxes);
    if (changedPixels < MIN_CHANGED_PIXELS) {
      result.unchanged.push(name);
      return;
    }
    if (diff) fs.writeFileSync(path.join(outDir, `${name}.png`), PNG.sync.write(diff));
    result.changed.push({ name, changedPixels, hasDiff: Boolean(diff) });
  });

  fs.writeFileSync(path.join(outDir, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
  return result;
};

const main = () => {
  const [beforeDir, afterDir, outDir] = process.argv.slice(2);
  if (!beforeDir || !afterDir || !outDir) {
    console.error('Usage: node scripts/compare-screenshots.js <before> <after> <out>');
    process.exit(2);
  }
  const result = compareFolders(beforeDir, afterDir, outDir);
  console.log(`${result.changed.length} changed, ${result.unchanged.length} unchanged, ${result.skipped.length} skipped, ${result.added.length} new, ${result.removed.length} missing`);
  result.changed.forEach(({ name, changedPixels }) => console.log(`  ${name}: ${changedPixels} px`));
};

if (require.main === module) main();

module.exports = { CHANNEL_TOLERANCE, IGNORED, MIN_CHANGED_PIXELS, compareFolders, comparePngs };
