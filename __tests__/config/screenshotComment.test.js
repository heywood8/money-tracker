const fs = require('fs');
const os = require('os');
const path = require('path');

/**
 * The PR comment of "/screenshots" is built by a script inside the workflow, and
 * GitHub runs that workflow from main only: a mistake in it shows up after the merge.
 * So the script is run here, on folders laid out the way the job leaves them.
 */

const WORKFLOW = path.join(__dirname, '..', '..', '.github/workflows/emulator-screenshots.yml');
const SHA = 'abc123';
const BASELINE_SHA = 'def456';

const commentScript = (compareOutcome = 'success') => {
  const [, step] = fs.readFileSync(WORKFLOW, 'utf8').split('id: set-screenshot-results');
  const [, body] = step.split(/script: \|\n/);
  return body.split(/\n {6}- uses:/)[0]
    .replace(/\$\{\{ steps\.resolve-pr\.outputs\.pr_number \}\}/g, '7')
    .replace(/\$\{\{ steps\.publish\.outputs\.sha \|\| 'ci-screenshots' \}\}/g, SHA)
    .replace(/\$\{\{ steps\.compare\.outputs\.baseline_sha \}\}/g, BASELINE_SHA)
    .replace(/\$\{\{ steps\.compare\.outcome \}\}/g, compareOutcome);
};

describe('screenshots PR comment', () => {
  let root;
  const write = (file, content = '') => {
    const full = path.join(root, file);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content);
  };

  const buildComment = (compareOutcome) => {
    const inRoot = {
      existsSync: (file) => fs.existsSync(path.join(root, file)),
      readFileSync: (file, encoding) => fs.readFileSync(path.join(root, file), encoding),
    };
    const outputs = {};
    new Function('require', 'context', 'core', commentScript(compareOutcome))(
      () => inRoot,
      { serverUrl: 'https://github.com', repo: { owner: 'o', repo: 'r' }, runId: 1 },
      { setOutput: (key, value) => { outputs[key] = value; } },
    );
    return outputs.message;
  };

  const withResult = (result) => {
    write('baseline/commit.txt', 'main-sha\n');
    write('comparison/result.json', JSON.stringify({
      changed: [], unchanged: [], skipped: [], added: [], removed: [], ...result,
    }));
  };

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'comment-'));
    write('screenshots/00_tour_hello.png');
    write('screenshots/02_graphs_light.png');
    write('screenshots/02_graphs_dark.png');
  });
  afterEach(() => { fs.rmSync(root, { recursive: true, force: true }); });

  it('has no unfilled workflow expression left', () => {
    expect(commentScript()).not.toContain('${{');
  });

  it('shows a changed screen before, after and as a difference, pinned to commits', () => {
    withResult({
      changed: [{ name: '02_graphs_dark', changedPixels: 900, hasDiff: true }],
      unchanged: ['00_tour_hello', '02_graphs_light'],
    });

    const comment = buildComment();
    const raw = 'https://raw.githubusercontent.com/o/r';

    expect(comment).toContain('**1 of 3 screens look different** from main at main-sha.');
    const row = comment.split('\n').find((line) => line.startsWith('| **Graphs**, dark |'));
    expect(row).toContain(`${raw}/${BASELINE_SHA}/baseline/02_graphs_dark.png`);
    expect(row).toContain(`${raw}/${SHA}/pr-7/02_graphs_dark.png`);
    expect(row).toContain(`${raw}/${SHA}/pr-7/diff/02_graphs_dark.png`);
  });

  it('says so when nothing changed, and names a screen that is new', () => {
    withResult({ unchanged: ['02_graphs_light'], added: ['00_tour_hello'] });

    const comment = buildComment();

    expect(comment).toContain('None of the 1 compared screens looks different from main at main-sha.');
    expect(comment).toContain('New, nothing to compare with: **Tour: Hello**.');
    expect(comment).not.toContain('| Before |');
  });

  it('still shows the screens when there is no baseline', () => {
    const comment = buildComment();

    expect(comment).toContain('There is no baseline of main to compare with yet.');
    expect(comment).toContain('<details><summary>All screens</summary>');
    expect(comment).toContain('| **Tour: Hello** | <img src="https://raw.githubusercontent.com/o/r/abc123/pr-7/00_tour_hello.png"');
    expect(comment).toContain('pr-7/02_graphs_light.png');
  });

  it('names the pictures the flow did not get to, of both kinds', () => {
    const comment = buildComment();

    expect(comment).toContain('> The flow did not finish');
    expect(comment).toContain('`38_tour_setup`');
    expect(comment).toContain('`01_operations_light`');
    expect(comment).not.toContain('`00_tour_hello`');
  });

  it('says when a new user would not get through the first launch', () => {
    expect(buildComment()).toContain('> **The first launch does not get through**');

    write('first-launch-finished');

    expect(buildComment()).not.toContain('The first launch');
  });

  it('does not pass a failed comparison off as a missing baseline', () => {
    const comment = buildComment('failure');

    expect(comment).toContain('The comparison with main failed');
    expect(comment).not.toContain('no baseline');
  });

  it('fits into one GitHub comment even when every screen changed', () => {
    const screens = [...commentScript().matchAll(/\{ file: '([^']+)', desc:/g)]
      .flatMap(([, file]) => [`${file}_light`, `${file}_dark`]);
    screens.forEach((name) => write(`screenshots/${name}.png`));
    withResult({ changed: screens.map((name) => ({ name, changedPixels: 900, hasDiff: true })) });

    // 60 extra characters per link stand in for a real commit id and repository name.
    const links = (buildComment().match(/raw\.githubusercontent/g) || []).length;
    expect(buildComment().length + links * 60).toBeLessThan(65536);
  });
});
