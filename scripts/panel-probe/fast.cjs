#!/usr/bin/env node
// Temporary, like probe.cjs: opens and closes the Settings panels by plain taps, as fast as the
// app follows, and counts how often its whole screen goes empty. The levels of the fix take
// turns, on the same emulator, and a thread can be made to stall in the dangerous moment, so
// that it comes every time and not once in a few hundred (reanimated.patch).
const { spawn } = require('node:child_process');
const readline = require('node:readline');
const { describeStop, elements, firstLaunch, LEVELS, logLine, nameOfLevel, newMoves, newWaits, say, setLevel, sh } = require('./probe.cjs');

const { MODE = 'panels', STALL_UI = '0', STALL_JS = '0' } = process.env; // MODE: panels | form | browse | graphs | moves
const LOAD = Number(process.env.LOAD ?? 0); // busy loops beside the emulator
const GUEST_LOAD = Number(process.env.GUEST_LOAD ?? 0); // busy loops in it
const IS_MOVING = process.env.MOTION === '1'; // with animations, as most people have them
const MINUTES = Number(process.env.MINUTES ?? 20);
const TURN = Number(process.env.TURN ?? 2) * 60000;
const QUICK = Number(process.env.PROBE_SPEED ?? 1);
const APP = 'com.heywood8.monkeep';

const pause = (ms) => new Promise((resolve) => { setTimeout(resolve, ms / QUICK); });
const between = (from, to) => from + Math.random() * (to - from);

// ---- the log, as it comes

const lines = [];
const waiting = new Set();
let broken = null; // the exception that has taken the app's screen down
const WANTED = / (ReactNativeJS|PennyTrace|AndroidRuntime|unknown:MountItemDispatcher|unknown:BridgelessReact) *: /;
let logcat = null;
let isOver = false;
const follow = () => {
  logcat = spawn('adb', ['logcat', '-v', 'threadtime', '-T', '1', '*:I'], { stdio: ['ignore', 'pipe', 'ignore'] });
  readline.createInterface({ input: logcat.stdout }).on('line', (line) => {
    if (!/^\d\d-\d\d /.test(line) || !WANTED.test(line)) return;
    lines.push(line);
    if (line.includes('caught exception, displaying mount state')) broken = { at: lines.length, text: '', isFromReanimated: false };
    else if (broken && !broken.text && /Exception: /.test(line)) broken.text = line.slice(line.indexOf('Exception: ') + 11);
    else if (broken && line.includes('at com.swmansion.reanimated')) broken.isFromReanimated = true;
    waiting.forEach((one) => one(line));
  });
  logcat.on('exit', () => { if (!isOver) { say('the log broke off, following it anew'); follow(); } });
};
const waitFor = (pattern, ms) => new Promise((resolve) => {
  const finish = (isFound) => { clearTimeout(timer); waiting.delete(check); resolve(isFound); };
  const check = (line) => { if (broken) finish(false); else if (pattern.test(line)) finish(true); };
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
const newCounts = () => ({ rounds: 0, taps: 0, empty: 0, late: 0, lost: 0, minutes: 0 });
const counts = {};
const reasons = {};
let now = newCounts();
let told = 0;

/** One tap and the log line that says the app has taken it. A lost one is tried again: a panel that is only late takes it then. */
const tap = async (name, answer) => {
  if (broken) return false;
  const from = lines.length;
  now.taps += 1;
  // Not sooner: a tap that was only taken late must not be followed by one into what it opened.
  for (const [attempt, wait] of [3000, 3000, 6000].entries()) {
    const answered = waitFor(answer, wait);
    shell.stdin.write(`input tap ${places[name]}\n`);
    if (await answered) {
      if (attempt) now.late += 1;
      return true;
    }
    if (broken) return false;
  }
  now.lost += 1;
  say(`LOST: ${name} never answered`);
  if (told < 9) { told += 3; printLines(from - 160, lines.length); describeStop(); }
  return false;
};

const LIST = /\[probe\] Settings shows its list/;
const shows = (panel) => new RegExp(`\\[probe\\] Settings shows ${panel},`);
const PANELS = ['language', 'privacy', 'appearance', 'graphs'];
/**
 * Taps that do not wait for each other, so that a view goes while its layout animation still runs:
 * the category browser of the quick-add form, whose way in and way out are in one place, or the
 * two cards of the Graphs tab.
 */
const HURRIED = { browse: ['browse'], graphs: ['expense', 'income'] }[MODE];
const CARDS = ['expense', 'income'];
/** One tap at a time on a card of the Graphs tab: the block under the cards moves down or up to its end. */
const movingRound = async () => {
  now.taps += 1;
  const answered = waitFor(/move wanted .*graphs-below-panel/, 4000);
  shell.stdin.write(`input tap ${places[CARDS[Math.floor(Math.random() * CARDS.length)]]}\n`);
  if (!(await answered) && !broken) now.late += 1; // from one card to the other of the same height
  await pause(between(900, 1300));
  return !broken;
};
const hurriedRound = async () => {
  const answered = waitFor(/commit by React/, 6000);
  for (let number = 0; number < 12 && !broken; number += 1) {
    now.taps += 1;
    shell.stdin.write(`input tap ${places[HURRIED[Math.floor(Math.random() * HURRIED.length)]]}\n`);
    await pause(between(50, 420));
  }
  if (!(await answered) && !broken) { now.lost += 1; say('LOST: twelve taps and no answer'); if (told < 9) { told += 3; describeStop(); } return false; }
  await pause(500);
  return !broken;
};
const round = async (index) => {
  if (HURRIED) return hurriedRound();
  if (MODE === 'moves') return movingRound();
  if (MODE === 'form') {
    return await tap('categories', shows('categories')) && (await pause(between(350, 600)), true)
      && await tap('add', /\[probe\] Categories shows form/) && (await pause(between(350, 600)), true)
      && await tap('cancel', /\[probe\] Categories shows its list/) && (await pause(between(120, 400)), true)
      && await tap('back', LIST) && (await pause(between(120, 350)), !broken);
  }
  const panel = PANELS[index % PANELS.length];
  return await tap(panel, shows(panel)) && (await pause(between(350, 550)), true)
    && await tap('back', LIST) && (await pause(between(120, 350)), !broken);
};

const openTab = async () => { if (places.tab) shell.stdin.write(`input tap ${places.tab}\n`); await pause(2500); };
const restart = async () => {
  broken = null;
  sh(`am force-stop ${APP}`);
  await pause(1200);
  const isUp = waitFor(/\[probe\] tabs: on /, 25000);
  sh(`am start -n ${APP}/.MainActivity`);
  await isUp;
  await pause(3500);
  await openTab();
};

const reportEmpty = async (name) => {
  await pause(700);
  const { at, text, isFromReanimated } = broken;
  now.empty += 1;
  const reason = `${text.replace(/\d+/g, 'N').slice(0, 160)}, ${isFromReanimated ? "from Reanimated's update" : 'from another update'}`;
  reasons[reason] = (reasons[reason] ?? 0) + 1;
  say(`EMPTY: ${name}, ${text.slice(0, 200)}${isFromReanimated ? '' : " (not from Reanimated's update)"}`);
  if (told < 4) { told += 1; printLines(at - 40, at + 12); }
};

const locateSettings = async () => {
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
};

const main = async () => {
  const isOnGraphs = ['graphs', 'moves'].includes(MODE);
  if (IS_MOVING) ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'].forEach((scale) => sh(`settings put global ${scale} 1`));
  firstLaunch();
  if (MODE === 'browse') {
    await locate({ browse: byId('all-categories-button') });
  } else {
    await locate({ tab: byId(isOnGraphs ? 'tab-Graphs' : 'tab-Settings') });
    await openTab();
  }
  if (isOnGraphs) await locate({ expense: byId('expense-summary-card'), income: byId('income-summary-card') });
  if (!HURRIED && !isOnGraphs) await locateSettings();

  follow();
  const load = Array.from({ length: LOAD }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' }));
  const guests = Array.from({ length: GUEST_LOAD }, () => spawn('adb', ['shell', 'while :; do :; done'], { stdio: 'ignore' }));
  sh(`setprop debug.penny.stall_ui ${STALL_UI}`);
  sh(`setprop debug.penny.stall_js ${STALL_JS}`);
  const start = Date.now();
  let index = 0;
  let turn = -1;
  let name = '';
  const waits = {};
  const moves = {};
  waiting.add((line) => { waits[name]?.add(line); moves[name]?.add(line); });
  try {
    while (Date.now() - start < (MINUTES * 60000) / QUICK) {
      const current = Math.floor((Date.now() - start) / (TURN / QUICK));
      if (current !== turn) {
        // What the last closing led to belongs to the turn it was made in.
        await pause(1500);
        if (broken) { await reportEmpty(name); await restart(); }
        turn = current;
        const level = LEVELS[turn % LEVELS.length];
        name = nameOfLevel(level);
        waits[name] ??= newWaits();
        moves[name] ??= newMoves('graphs-below-panel');
        setLevel(level);
        now = counts[name] ??= newCounts();
        now.minutes += TURN / 60000;
        say(`minute ${Math.round(((Date.now() - start) * QUICK) / 60000)}: ${name}; so far ${JSON.stringify(counts)}`);
      }
      now.rounds += 1;
      const isDone = await round(index);
      if (broken) await reportEmpty(name);
      if (!isDone) await restart();
      index += 1;
      if (lines.length > 60000) lines.splice(0, 30000);
    }
  } finally {
    isOver = true;
    [...load, ...guests, logcat, shell].forEach((one) => one.kill('SIGKILL'));
    const how = `${MODE}, UI thread stalls ${STALL_UI} ms, JS thread ${STALL_JS} ms, load ${LOAD}, in it ${GUEST_LOAD}${IS_MOVING ? ', animated' : ''}`;
    Object.entries(counts).forEach(([which, count]) => {
      say(`SUMMARY fast ${how}, ${which}: ${count.empty} EMPTY SCREENS in ${count.rounds} rounds (${count.taps} taps, ${count.minutes} minutes); ${count.lost} taps lost, ${count.late} late`);
      say(`SUMMARY    ${waits[which].told()}`);
      if (isOnGraphs) say(`SUMMARY    ${moves[which].told()}`);
    });
    Object.entries(reasons).forEach(([reason, count]) => say(`SUMMARY    ${count} x ${reason}`));
  }
};

main().then(() => process.exit(0), (error) => { say(`FAILED: ${error.stack}`); process.exit(1); });
