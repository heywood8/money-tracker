#!/usr/bin/env node
// Temporary, like probe.cjs: opens and closes the Settings panels by plain taps, as fast as the
// app follows, to learn how often a tap is lost and how often an older tree is drawn over a
// newer one. The trial repair (reanimated.patch) is off and on by turns, on the same emulator.
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const { describeStop, elements, firstLaunch, logLine, restart, say, sh } = require('./probe.cjs');

const { MODE = 'panels' } = process.env; // panels | form
const LOAD = Number(process.env.LOAD ?? 0); // busy loops beside the emulator
const GUEST_LOAD = Number(process.env.GUEST_LOAD ?? 0); // busy loops in it
const IS_MOVING = process.env.MOTION === '1'; // with animations, as most people have them
const MINUTES = Number(process.env.MINUTES ?? 24);
const TURN = 4 * 60000;
const QUICK = Number(process.env.PROBE_SPEED ?? 1);

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms / QUICK); });
const between = (from, to) => from + Math.random() * (to - from);

// ---- the app's log, as it comes

const lines = [];
const waiting = new Set();
const logcat = spawn('adb', ['logcat', '-v', 'threadtime', '-T', '1', '-s', 'ReactNativeJS', 'PennyTrace', 'AndroidRuntime'], { stdio: ['ignore', 'pipe', 'ignore'] });
readline.createInterface({ input: logcat.stdout }).on('line', (line) => {
  if (!/^\d\d-\d\d /.test(line)) return;
  lines.push(line);
  waiting.forEach((one) => one(line));
});
const waitFor = (pattern, ms) => new Promise((resolve) => {
  const finish = (isFound) => { clearTimeout(timer); waiting.delete(check); resolve(isFound); };
  const check = (line) => { if (pattern.test(line)) finish(true); };
  const timer = setTimeout(() => finish(false), ms / QUICK);
  waiting.add(check);
});
const printLines = (from, to) => lines.slice(Math.max(0, from), to).forEach((line) => console.log(`LOG | ${logLine(line).slice(0, 330)}`));

// ---- the taps

const shell = spawn('adb', ['shell'], { stdio: ['pipe', 'ignore', 'ignore'] });
const places = {};
/** Remembers where the elements are that the probe taps, all of which stay in one place. */
const locate = async (wanted) => {
  const missing = new Set(Object.keys(wanted));
  for (let attempt = 0; missing.size && attempt < 8; attempt += 1) {
    if (attempt) await pause(1500);
    const list = elements() ?? [];
    [...missing].forEach((name) => {
      const [left, top, right, bottom] = (list.find(wanted[name])?.bounds ?? '').match(/\d+/g)?.map(Number) ?? [];
      if (!right) return;
      places[name] = `${Math.round((left + right) / 2)} ${Math.round((top + bottom) / 2)}`;
      missing.delete(name);
    });
  }
  say(`places: ${JSON.stringify(places)}`);
  if (missing.size) { describeStop(); throw new Error(`not on the screen: ${[...missing].join(', ')}`); }
};
const byId = (id) => (one) => one['resource-id'] === id;
const counts = { off: null, on: null };
const newCounts = () => ({ cycles: 0, taps: 0, late: 0, lost: 0, overtaken: 0, behind: 0 });
let now = newCounts();
let told = 0;

/** One tap and the log line that says the app has taken it. A lost one is tried again: a panel that is only late takes it then. */
const tap = async (name, answer) => {
  const from = lines.length;
  now.taps += 1;
  // Not sooner: a tap that was only taken late must not be followed by one into what it opened.
  for (const [attempt, wait] of [2500, 2500, 5000].entries()) {
    const answered = waitFor(answer, wait);
    shell.stdin.write(`input tap ${places[name]}\n`);
    if (await answered) {
      if (attempt) {
        now.late += 1;
        say(`LATE: ${name} answered tap ${attempt + 1}`);
        if (told < 6) { told += 1; printLines(from - 60, from + 120); }
      }
      return true;
    }
  }
  now.lost += 1;
  say(`LOST: ${name} never answered`);
  if (told < 9) { told += 3; printLines(from - 160, lines.length); describeStop(); }
  return false;
};

const LIST = /\[probe\] Settings shows its list/;
const shows = (panel) => new RegExp(`\\[probe\\] Settings shows ${panel},`);
const PANELS = ['language', 'privacy', 'appearance', 'graphs'];
const cycle = async (index) => {
  if (MODE === 'form') {
    return await tap('categories', shows('categories')) && (await pause(between(350, 600)), true)
      && await tap('add', /\[probe\] Categories shows form/) && (await pause(between(350, 600)), true)
      && await tap('cancel', /\[probe\] Categories shows its list/) && (await pause(between(120, 400)), true)
      && await tap('back', LIST) && (await pause(between(120, 350)), true);
  }
  const panel = PANELS[index % PANELS.length];
  return await tap(panel, shows(panel)) && (await pause(between(350, 550)), true)
    && await tap('back', LIST) && (await pause(between(120, 350)), true);
};

const openSettings = async () => {
  shell.stdin.write(`input tap ${places.settings}\n`);
  await pause(2500);
};

const main = async () => {
  if (IS_MOVING) ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'].forEach((scale) => sh(`settings put global ${scale} 1`));
  firstLaunch();
  await locate({ settings: byId('tab-Settings') });
  await openSettings();
  await locate(Object.fromEntries([...PANELS, 'categories'].map((panel) => [panel, byId(`settings-${panel}-row`)])));
  shell.stdin.write(`input tap ${places.categories}\n`);
  await pause(3000);
  await locate({ back: byId('settings-subpanel-back'), add: byId('categories-add-fab') });
  shell.stdin.write(`input tap ${places.add}\n`);
  await pause(3000);
  await locate({ cancel: (one) => one.text === 'Cancel' });
  shell.stdin.write(`input tap ${places.cancel}\n`);
  await pause(2000);
  shell.stdin.write(`input tap ${places.back}\n`);
  await pause(2000);

  const load = Array.from({ length: LOAD }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' }));
  const guests = Array.from({ length: GUEST_LOAD }, () => spawn('adb', ['shell', 'while :; do :; done'], { stdio: 'ignore' }));
  const start = Date.now();
  let index = 0;
  let turn = -1;
  let overtakenTold = 0;
  waiting.add((line) => {
    if (line.includes('BEHIND')) now.behind += 1;
    if (!line.includes('OVERTAKEN')) return;
    now.overtaken += 1;
    if (overtakenTold >= 5) return;
    overtakenTold += 1;
    const at = lines.length;
    setTimeout(() => { say(`an older tree over a newer one, number ${now.overtaken} of this turn:`); printLines(at - 45, at + 45); }, 700 / QUICK);
  });
  try {
    while (Date.now() - start < (MINUTES * 60000) / QUICK) {
      const current = Math.floor((Date.now() - start) / (TURN / QUICK));
      if (current !== turn) {
        turn = current;
        const name = turn % 2 ? 'on' : 'off';
        sh(`setprop debug.penny.repair ${turn % 2}`);
        counts[name] ??= newCounts();
        now = counts[name];
        say(`minute ${Math.round((Date.now() - start) / 60000)}: repair ${name}; so far ${JSON.stringify(counts)}`);
      }
      now.cycles += 1;
      if (!await cycle(index)) { restart(); await openSettings(); }
      index += 1;
      if (lines.length > 60000) lines.splice(0, 30000);
    }
  } finally {
    [...load, ...guests, logcat, shell].forEach((one) => one.kill('SIGKILL'));
    Object.entries(counts).filter(([, count]) => count).forEach(([name, count]) => say(`SUMMARY fast ${MODE}, load ${LOAD}, in it ${GUEST_LOAD}${IS_MOVING ? ', animated' : ''}, repair ${name}: ${count.lost} taps lost for good and ${count.late} late in ${count.cycles} rounds (${count.taps} taps); older over newer ${count.overtaken}, behind ${count.behind}`));
  }
};

main().then(() => process.exit(0), (error) => { say(`FAILED: ${error.stack}`); process.exit(1); });
