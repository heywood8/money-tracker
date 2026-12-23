const fs = require('fs');
const path = require('path');

/**
 * /verify-pr picks its scenarios by matching changed files against app-map.json.
 * Nothing else reads these files, so they went on describing the Planned tab long
 * after it was gone. These checks fail when a mapped file disappears.
 */

const ROOT = path.join(__dirname, '..', '..');
const readJson = (file) => JSON.parse(fs.readFileSync(path.join(ROOT, 'scripts/e2e', file), 'utf8'));

const appMap = readJson('app-map.json');
const scenarios = readJson('scenarios.json');
const ids = scenarios.map(({ id }) => id);

const appFiles = fs.readdirSync(path.join(ROOT, 'app'), { recursive: true })
  .map((file) => path.join('app', file));

describe('E2E scenarios of /verify-pr', () => {
  it('map only files that exist', () => {
    const stale = Object.keys(appMap).filter((pattern) => {
      const prefix = pattern.replace(/\*$/, '');
      return !appFiles.some((file) => file.startsWith(prefix));
    });

    expect(stale).toEqual([]);
  });

  it('map only scenarios that are described', () => {
    const unknown = Object.values(appMap).flat().filter((id) => !ids.includes(id));

    expect(unknown).toEqual([]);
  });

  it('are each described once and reachable from some file', () => {
    const mapped = new Set(Object.values(appMap).flat());

    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.filter((id) => !mapped.has(id))).toEqual([]);
  });
});
