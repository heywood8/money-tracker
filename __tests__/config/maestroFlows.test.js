const fs = require('fs');
const path = require('path');

/**
 * The Maestro flows find elements by testID and only run on demand, so an id renamed
 * in the app breaks them unnoticed: one flow once spent months tapping buttons that
 * no longer existed. These checks tie the flows to the code on every test run.
 */

const ROOT = path.join(__dirname, '..', '..');
const read = (file) => fs.readFileSync(path.join(ROOT, file), 'utf8');

const filesUnder = (dir, extension) => fs.readdirSync(path.join(ROOT, dir), { recursive: true })
  .filter((file) => file.endsWith(extension))
  .map((file) => path.join(dir, file));

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const flowFiles = filesUnder('.maestro', '.yaml');
const flows = flowFiles.map((file) => ({ file, source: read(file) }));

// Every quoted string in the app, and every template literal that starts with fixed
// text (`calc-btn-${value}`) as a pattern.
const appSource = filesUnder('app', '.js').map(read).join('\n');
const literals = new Set([...appSource.matchAll(/["']([\w-]+)["']/g)].map((match) => match[1]));
const patterns = [...appSource.matchAll(/`([\w-]+-\$\{[^`]*)`/g)].map((match) => {
  const fixedParts = match[1].split(/\$\{.*?\}(?=[\w-]*(?:\$\{|$))/);
  return new RegExp(`^${fixedParts.map(escapeRegExp).join('.+')}$`);
});
// A shared component names its parts after its host: testIDPrefix="graphs-period"
// there and `${testIDPrefix}-prev` here.
const hostPrefixes = [...appSource.matchAll(/testIDPrefix="([\w-]+)"/g)].map((match) => match[1]);
const sharedParts = [...appSource.matchAll(/`\$\{testIDPrefix\}(-[\w-]+)`/g)].map((match) => match[1]);
const prefixed = new Set(hostPrefixes.flatMap((prefix) => sharedParts.map((part) => prefix + part)));
const existsInApp = (id) => (
  literals.has(id) || prefixed.has(id) || patterns.some((pattern) => pattern.test(id))
);

describe('Maestro flows', () => {
  it('only look for testIDs that exist in the app', () => {
    const missing = flows.flatMap(({ file, source }) => (
      [...source.matchAll(/(?:\bid|\bROW): "([^"]+)"/g)]
        .map((match) => match[1].replace('${THEME}', 'light'))
        .filter((id) => id !== '${ROW}' && !existsInApp(id))
        .map((id) => `${file}: ${id}`)
    ));

    expect(missing).toEqual([]);
  });

  it('would notice an id that is gone', () => {
    expect(existsInApp('settings-close-button')).toBe(false);
    expect(existsInApp('planned-add-fab')).toBe(false);
    expect(existsInApp('graphs-period-gone')).toBe(false);
  });

  it('include only files that exist', () => {
    const missing = flows.flatMap(({ file, source }) => (
      [...source.matchAll(/\bfile: (\S+)/g)]
        .map((match) => path.join(path.dirname(file), match[1]))
        .filter((included) => !fs.existsSync(path.join(ROOT, included)))
    ));

    expect(missing).toEqual([]);
  });

  // The ones that are not a part of another.
  it('are all run by the workflow', () => {
    const workflow = read('.github/workflows/emulator-screenshots.yml');
    const idle = flowFiles.filter((file) => path.dirname(file) === '.maestro')
      .filter((file) => !workflow.includes(`maestro test --test-output-dir maestro-out ${file}`));

    expect(idle).toEqual([]);
  });

  // A comment's run belongs to main, so what it saved would reach every later build there,
  // and it builds the code of a PR.
  it('save no Gradle cache from the run a PR comment starts', () => {
    const steps = read('.github/workflows/emulator-screenshots.yml').split(/\n {6}- /);
    const saving = steps.filter((step) => /uses: actions\/cache(\/save)?@/.test(step));

    expect(saving).toHaveLength(1);
    expect(saving[0]).toMatch(/if: .*github\.event_name != 'issue_comment'/);
  });

  // Android removes the old task a moment after `pm clear` returns, along with an app that
  // was started right behind it. The flow then fails at its first step, on the launcher.
  it('start the app a moment after wiping it', () => {
    const workflow = read('.github/workflows/emulator-screenshots.yml');
    const [, between] = workflow.match(/pm clear com\.heywood8\.monkeep\n([\s\S]*?)adb shell am start/);

    expect(between.trim()).toMatch(/^sleep [2-9]$/);
  });

  // The light pass leaves the settings list at its end, and the dark one taps its rows
  // from the first on. Stopping at a later row leaves the first out of reach.
  it('scroll the settings list back to its first row', () => {
    const [, firstRow] = read('app/components/settings/SettingsList.js').match(/testID="([\w-]+)"/);
    const [, scrolledTo] = read('.maestro/flows/set-theme.yaml')
      .match(/scrollUntilVisible:\s+element:\s+id: "([^"]+)"/);

    expect(scrolledTo).toBe(firstRow);
  });

  it('photograph exactly the screens the PR comment lists', () => {
    const photographed = flows.flatMap(({ source }) => (
      [...source.matchAll(/(?:takeScreenshot|SHOT): "?([^\s"]+)"?/g)].map((match) => match[1])
    )).filter((name) => name !== '${SHOT}');
    const themed = photographed
      .filter((name) => name.endsWith('_${THEME}'))
      .map((name) => name.replace('_${THEME}', ''));
    const single = photographed.filter((name) => !name.endsWith('_${THEME}'));

    const workflow = read('.github/workflows/emulator-screenshots.yml');
    const listed = [...workflow.matchAll(/\{ file: '([^']+)', desc:/g)].map((match) => match[1]);

    expect([...single, ...themed].sort()).toEqual(listed.sort());
  });
});
