const fs = require('fs');
const path = require('path');

/**
 * Every translation key exists in eleven files, so a key nothing reads costs eleven
 * lines and a translator's time. This finds the ones left behind when a screen goes.
 */

const ROOT = path.join(__dirname, '..', '..');

// Keys the code puts together at runtime: t(`period_${preset}`) and the like.
const BUILT_AT_RUNTIME = /^(currency|log_level|notification_template_field|period)_/;

const sourcesIn = (entry) => {
  const full = path.join(ROOT, entry);
  if (!fs.statSync(full).isDirectory()) return [fs.readFileSync(full, 'utf8')];
  return fs.readdirSync(full, { withFileTypes: true }).flatMap((child) => {
    const childPath = path.join(entry, child.name);
    if (child.isDirectory()) return sourcesIn(childPath);
    return /\.(js|json)$/.test(child.name) ? [fs.readFileSync(path.join(ROOT, childPath), 'utf8')] : [];
  });
};

// The default categories name their translation keys in a JSON file under assets/.
const assetData = fs.readdirSync(path.join(ROOT, 'assets')).filter((file) => file.endsWith('.json'));

const words = new Set(
  ['app', 'plugins', 'App.js', 'index.js', 'app.config.js', ...assetData.map((file) => `assets/${file}`)]
    .flatMap(sourcesIn)
    .flatMap((source) => source.match(/\w+/g) || []),
);

const unusedAmong = (keys) => keys.filter((key) => !words.has(key) && !BUILT_AT_RUNTIME.test(key));

describe('translation keys', () => {
  it('are all used by the app', () => {
    const en = JSON.parse(fs.readFileSync(path.join(ROOT, 'assets/i18n/en.json'), 'utf8'));

    expect(unusedAmong(Object.keys(en))).toEqual([]);
  });

  it('would be noticed if nothing used them', () => {
    expect(unusedAmong(['settings', 'a_key_nobody_reads'])).toEqual(['a_key_nobody_reads']);
  });
});
