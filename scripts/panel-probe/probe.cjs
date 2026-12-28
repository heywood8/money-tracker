#!/usr/bin/env node
// Temporary, gone before anything is merged: whether the patch to Reanimated keeps the screenshot
// flow from stopping in the Settings panels. Replays those steps of the flow on an emulator, with
// the fix off in every other round, and writes down in words what is on the screen when they stop.
const { execFileSync, spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const APP = 'com.heywood8.monkeep';
const { FLOW = 'settings', STALL_UI = '0', STALL_JS = '0' } = process.env;
const LOAD = Number(process.env.LOAD ?? 0);
const MINUTES = Number(process.env.MINUTES ?? 32);
const QUICK = Number(process.env.PROBE_SPEED ?? 1); // the dry run with a fake adb does not wait
const STOPS = Number(process.env.STOPS ?? 5); // enough of them: a job's log can be read only when it has ended
// Which version of the patch is on, by turns (reanimated.patch): 0 none, 1 React waits for the UI
// thread, 2 the UI thread waits for React as well, 3 nobody waits, the changes stand in line.
const LEVELS = (process.env.LEVELS || '3').split(',').map(Number);
const nameOfLevel = (level) => (level ? `fix ${level}` : 'NO FIX');
const setLevel = (level) => sh(`setprop debug.penny.fix ${level}`);
const FLOWS = '.maestro/flows';
const OUT = 'probe-out';

const say = (text) => console.log(`PROBE | ${text}`);
const adb = (...args) => execFileSync('adb', args, { timeout: 60000, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (command) => {
  try { return adb('shell', command).toString(); } catch (error) { return `(adb failed: ${String(error.message).split('\n')[0].slice(0, 160)})`; }
};
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms / QUICK);

// ---- the flow

/** The steps of flows/screens.yaml to repeat, with one more picture: the list scrolled to its end. */
const writeFlows = () => {
  const whole = fs.readFileSync(`${FLOWS}/screens.yaml`, 'utf8');
  const scrolled = '- scroll\n- waitForAnimationToEnd:\n    timeout: 1000\n';
  if (whole.split(scrolled).length !== 2 || !whole.includes('# SETTINGS\n')) throw new Error('screens.yaml is not what the probe expects');
  const steps = whole.replace(scrolled, `${scrolled}- takeScreenshot: 07b_settings_end_\${THEME}\n`);
  const header = 'appId: com.heywood8.monkeep\n---\n';
  fs.writeFileSync(`${FLOWS}/probe-steps.yaml`, FLOW === 'full' ? steps : `${header}${steps.split('# SETTINGS\n')[1]}`);
  const pass = (theme) => ['set-theme', 'probe-steps'].map((file) => `- runFlow:\n    file: ${file}.yaml\n    env:\n      THEME: ${theme}\n`).join('');
  fs.writeFileSync(`${FLOWS}/probe-round.yaml`, `${header}${pass('light')}${pass('dark')}`);
  const step = (id) => `- extendedWaitUntil:\n    visible:\n      id: "${id}"\n    timeout: 90000\n- tapOn:\n    id: "${id}"\n`;
  fs.writeFileSync(`${FLOWS}/probe-start.yaml`, `${header}${['tour-skip-all', 'tour-sample', 'getting-started-dismiss'].map(step).join('')}`);
};
const maestro = (file) => {
  fs.rmSync(OUT, { recursive: true, force: true });
  const run = spawnSync('maestro', ['test', '--test-output-dir', OUT, `${FLOWS}/${file}`], { encoding: 'utf8', timeout: 15 * 60000, maxBuffer: 1 << 28 });
  const steps = `${run.stdout ?? ''}${run.stderr ?? ''}`.split(/[\r\n]+/).map((line) => line.trim()).filter(Boolean);
  return { isDone: run.status === 0, steps };
};

// ---- the pictures

const filesUnder = (folder) => (fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }) : [])
  .flatMap((entry) => (entry.isDirectory() ? filesUnder(path.join(folder, entry.name)) : [path.join(folder, entry.name)]));
const pictures = () => Object.fromEntries(filesUnder(OUT)
  .filter((file) => file.includes('takeScreenshot') && file.endsWith('.png'))
  .map((file) => [path.basename(file, '.png'), file]));
const read = (file) => PNG.sync.read(fs.readFileSync(file));
/** The share of points that differ between two heights of the screen, given as shares of it. */
const difference = (a, b, from = 0.05, to = 0.86) => {
  let changed = 0; let looked = 0;
  for (let y = Math.round(a.height * from); y < a.height * to; y += 4) {
    for (let x = 0; x < a.width * 0.98; x += 4) {
      const at = (y * a.width + x) * 4;
      looked += 1;
      if ([0, 1, 2].some((channel) => Math.abs(a.data[at + channel] - b.data[at + channel]) > 24)) changed += 1;
    }
  }
  return looked ? changed / looked : 1;
};
const percent = (share) => `${(share * 100).toFixed(1)}%`;
const PANELS = /^(03|04|24|25|26|27|28|29|30|31|32)_/;
/** The panels whose picture shows the Settings list instead: they came late, or not at all. */
const missingPanels = () => {
  const taken = pictures();
  return Object.keys(taken).filter((name) => PANELS.test(name)).filter((name) => {
    const theme = name.endsWith('_dark') ? 'dark' : 'light';
    const png = read(taken[name]);
    return ['07_settings', '07b_settings_end'].some((list) => {
      const file = taken[`${list}_${theme}`];
      return file && difference(png, read(file)) < 0.01;
    });
  });
};
const compareWithPictures = () => {
  let now;
  try { now = PNG.sync.read(adb('exec-out', 'screencap', '-p')); } catch (error) { say(`no picture of the screen: ${error.message.slice(0, 120)}`); return; }
  const colours = new Map();
  for (let at = 0; at < now.data.length; at += 4 * 97) { const key = now.data.subarray(at, at + 3).toString('hex'); colours.set(key, (colours.get(key) ?? 0) + 1); }
  const all = [...colours.values()].reduce((sum, count) => sum + count, 0);
  say(`colours on the screen: ${[...colours].sort((a, b) => b[1] - a[1]).slice(0, 4).map(([key, count]) => `#${key} ${percent(count / all)}`).join(', ')}, ${colours.size} in all`);
  const near = Object.entries(pictures()).map(([name, file]) => ({ name, png: read(file) }))
    .map((one) => ({ ...one, share: difference(now, one.png, 0.05, 0.98) })).sort((a, b) => a.share - b.share);
  say(`looks most like: ${near.slice(0, 4).map(({ name, share }) => `${name} (${percent(share)} different)`).join(', ') || 'no pictures to compare with'}`);
  near.slice(0, 2).forEach(({ name, png }) => {
    const bands = Array.from({ length: 20 }, (_, band) => [band * 5, difference(now, png, band / 20, (band + 1) / 20)]).filter(([, share]) => share > 0.005);
    say(`   against ${name}, by height: ${bands.map(([top, share]) => `${top}-${top + 5}%: ${percent(share)}`).join(', ') || 'the same'}`);
  });
};

// ---- what is on the screen

const unescape = (text) => text.replace(/&#10;/g, ' / ').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
const elements = () => {
  const answer = sh('uiautomator dump --windows /sdcard/ui.xml 2>&1');
  if (!/dumped to/i.test(answer)) { say(`no list of elements: ${answer.trim().split('\n').slice(0, 2).join(' ')}`); return null; }
  const xml = sh('cat /sdcard/ui.xml; rm /sdcard/ui.xml');
  let depth = 0;
  let isOurs = false;
  return [...xml.matchAll(/<(\/?)(\w+)([^>]*?)(\/?)>/g)].flatMap(([, isEnd, kind, text, isEmpty]) => {
    if (isEnd) { depth -= 1; return []; }
    const own = Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, unescape(value)]));
    if (kind === 'window') isOurs = own.title === 'Penny' || own.title?.includes(APP);
    const one = { ...own, kind, depth, isOurs };
    if (!isEmpty) depth += 1;
    return kind === 'window' || kind === 'node' ? [one] : [];
  });
};
const nameOf = (one) => [one['resource-id'], one.text || one['content-desc'] ? `"${(one.text || one['content-desc']).slice(0, 60)}"` : ''].filter(Boolean).join(' ');
/** All of the app's window, without a name as well when there is little in it, and the names of the rest. */
const printElements = (list) => {
  const isBare = list.filter((one) => one.isOurs).length < 40;
  const lines = list.map((one) => {
    if (one.kind === 'window') return `== window ${JSON.stringify(one).slice(0, 220)}`;
    if (!nameOf(one) && !(one.isOurs && isBare)) return '';
    return `${one.isOurs ? ' '.repeat(Math.min(one.depth, 30)) : ''}${one.bounds} ${nameOf(one)}${one.isOurs && isBare ? ` ${one.class} of ${one.package}` : ''}${one.selected === 'true' ? ' (selected)' : ''}`;
  }).filter(Boolean);
  lines.slice(0, 110).forEach((line) => say(`   ${line}`));
  if (lines.length > 110) say(`   and ${lines.length - 110} more`);
};
const look = (when) => {
  const list = elements();
  const has = (id) => Boolean(list?.some((one) => one['resource-id'] === id));
  if (list) say(`${when}: ${list.length} elements, ${list.filter((one) => one.isOurs).length} of them the app's; back arrow ${has('settings-subpanel-back')}, list ${has('settings-language-row') || has('settings-reset-row')}, tab bar ${has('tab-Settings')}, category form ${list.some((one) => one.text === 'Cancel')}`);
  return list;
};

const printThreads = () => {
  const pid = sh(`pidof ${APP}`).trim();
  say(`the app's process: ${pid || 'none'}`);
  if (!/^\d+$/.test(pid)) return;
  const threads = sh(`debuggerd -b ${pid}`).split(/\n(?=")/);
  threads.filter((block) => new RegExp(`sysTid=${pid}\\b|mqt_|ReactNativeJS`).test(block.split('\n')[0]))
    .forEach((block) => block.split('\n').filter(Boolean).slice(0, 16).forEach((line) => say(`   ${line.trim().slice(0, 190)}`)));
};
const logLine = (line) => `${line.slice(6, 18)} ${line.slice(19).replace(/^\s*\d+\s+(\d+) \w /, '$1 ').slice(0, 420)}`;
const printLog = () => {
  const lines = sh("logcat -d -v threadtime -s ReactNativeJS PennyTrace AndroidRuntime DEBUG ActivityManager WindowManager ReactNative Choreographer unknown:FabricUIManager").split('\n').filter((line) => /^\d\d-\d\d /.test(line));
  const secondOf = (line) => { const [h, m, s] = line.slice(6, 18).split(':').map(Number); return h * 3600 + m * 60 + s; };
  const end = secondOf(sh("date '+01-01 %H:%M:%S.000'"));
  const late = lines.filter((line) => { const age = end - secondOf(line); return age >= 0 && age < 75; });
  say(`the log of the last 75 s: ${late.length} lines${late.length > 200 ? ', the last 200 of them' : ''}`);
  late.slice(-200).forEach((line) => console.log(`LOG | ${logLine(line)}`));
};

/** What else the app's process wrote, and what the system did with it: relaunches, configurations, deaths. */
const printSystemLog = () => {
  const pid = sh(`pidof ${APP}`).trim().split(' ')[0];
  const isOdd = (line) => !/ (ReactNativeJS|PennyTrace) *:/.test(line);
  const own = /^\d+$/.test(pid) ? sh(`logcat -d -v threadtime --pid=${pid}`).split('\n').filter((line) => /^\d\d-\d\d /.test(line)).filter(isOdd) : [];
  // An exception outside JavaScript: React Native takes the whole screen down and Expo drops the exception.
  const told = own.filter((line) => / [WE] /.test(line) && !/updateAndRelease|resource failed/.test(line)
    && /BridgelessReact|ReactHost|MountItem|SurfaceMounting|FabricUI|ReactNoCrash|SoftException|Exception|Error|\tat |: at |Caused by|surface/i.test(line));
  const caught = told.findIndex((line) => line.includes('caught exception, displaying mount state'));
  say(`other lines of the app's process: ${own.length}, ${told.length} of them about errors or the React host; an exception while drawing: ${caught >= 0 ? 'yes' : 'no'}`);
  (caught >= 0 ? told.slice(Math.max(0, caught - 6), caught + 70) : told.slice(-70)).forEach((line) => console.log(`TOLD | ${line.slice(6, 420)}`));
  own.slice(-40).forEach((line) => console.log(`OWN | ${line.slice(6, 330)}`));
  const events = sh('logcat -d -b events -v threadtime').split('\n').filter((line) => /configuration_changed|wm_relaunch|wm_on_|wm_destroy|wm_finish|wm_create|wm_restart|am_proc_|am_kill|am_crash|am_anr|am_low_memory|am_wtf|am_mem/.test(line));
  say(`events of the system: ${events.length}`);
  events.slice(-70).forEach((line) => console.log(`EVENT | ${line.slice(6, 260)}`));
  sh('dumpsys activity activities').split('\n').filter((line) => /monkeep|ResumedActivity|LastReportedConfig|relaunch/i.test(line)).slice(0, 16).forEach((line) => say(`   activity: ${line.trim().slice(0, 300)}`));
};

const clock = (line) => { const [, hours, minutes, seconds] = line.match(/ (\d\d):(\d\d):(\d\d\.\d+) /) ?? []; return (hours * 3600 + minutes * 60 + Number(seconds)) * 1000; };
const spread = (list, digits = 1) => {
  const sorted = [...list].sort((a, b) => a - b);
  const at = (share) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))].toFixed(digits) : '0');
  return { middle: at(0.5), oneInTen: at(0.9), longest: at(1) };
};
/** How smoothly a block of the screen moves by a layout animation, by the trace of its steps (reanimated.patch). */
const newMoves = (name) => {
  const running = new Map(); const done = []; let cutShort = 0;
  const frame = (text) => text.match(/(-?[\d.]+),(-?[\d.]+) (-?[\d.]+)x(-?[\d.]+)/)?.slice(1).map(Number) ?? [0, 0, 0, 0];
  const finish = (tag) => {
    const { askedAt, steps } = running.get(tag);
    running.delete(tag);
    const seen = steps.filter(({ share }) => share > 0.01);
    if (!seen.length) return;
    const all = [{ at: askedAt, share: 0 }, ...seen];
    const between = (field) => Math.max(...all.slice(1).map((step, index) => step[field] - all[index][field]));
    done.push({ late: seen[0].at - askedAt, first: seen[0].share, jump: between('share'), gap: between('at'), steps: seen.length, length: seen[seen.length - 1].at - askedAt });
  };
  return {
    add: (line) => {
      const asked = line.match(/move wanted tag=(\d+) (\S+) from (.+) to (.+)$/);
      if (asked && asked[2] === name) {
        const [, tag, , from, to] = asked;
        if (running.delete(tag)) cutShort += 1;
        const [start, end] = [frame(from), frame(to)];
        const axis = [0, 1, 2, 3].reduce((best, one) => (Math.abs(end[one] - start[one]) > Math.abs(end[best] - start[best]) ? one : best));
        if (Math.abs(end[axis] - start[axis]) >= 8) running.set(tag, { axis, from: start[axis], to: end[axis], askedAt: clock(line), steps: [] });
        return;
      }
      if (!line.includes(' steps tag=')) return;
      [...line.matchAll(/tag=(\d+) ([^;]+);/g)].forEach(([, tag, text]) => {
        const move = running.get(tag);
        if (!move) return;
        const share = (frame(text)[move.axis] - move.from) / (move.to - move.from);
        move.steps.push({ at: clock(line), share });
        if (share > 0.995) finish(tag);
      });
    },
    told: () => {
      const of = (field, factor, unit, digits) => { const { middle, oneInTen, longest } = spread(done.map((one) => one[field] * factor), digits); return `${middle}${unit} (one in ten ${oneInTen}${unit}, at the most ${longest}${unit})`; };
      return `${name} moved ${done.length} times, ${cutShort} cut short: the first step after ${of('late', 1, ' ms', 0)}, at ${of('first', 100, '%', 0)} of the way; the biggest jump ${of('jump', 100, '%', 0)}; the longest pause ${of('gap', 1, ' ms', 0)}; ${of('steps', 1, '', 0)} steps in ${of('length', 1, ' ms', 0)}`;
    },
  };
};

/** How long React waited for the UI thread, and how often a thread was held up on purpose (reanimated.patch). */
const newWaits = () => {
  const times = []; let inVain = 0; const stalls = { UI: 0, JS: 0 }; const steps = { putOff: 0, last: 0 }; const values = { paused: 0, notPaused: 0 }; let commits = 0;
  // How long values lie there for the screen while none is drawn.
  const stills = []; let stillFrom = null;
  // How long Reanimated keeps quiet after a commit by React: an animation stands still meanwhile.
  const pauses = []; let pausedAt = null; let isStill = false; let still = 0;
  // The line in which the changes stand: how often some waited, and who took them on.
  const inLine = { waited: 0, byReact: 0, byUI: 0, notItsTurn: 0 };
  // Last steps of layout animations that never came, and how far from its place each left its view.
  const lost = [];
  return {
    add: (line) => {
      if (/in line: \d+ wait$/.test(line)) inLine.waited += 1;
      else if (line.includes(' that waited go on')) inLine[line.includes('of the UI thread') ? 'byUI' : 'byReact'] += 1;
      else if (line.includes('not the turn of the UI thread')) inLine.notItsTurn += 1;
      else if (line.includes('last step lost')) {
        const [from = [], to = []] = [...line.matchAll(/(-?[\d.]+),(-?[\d.]+) (-?[\d.]+)x(-?[\d.]+) o(-?[\d.]+)/g)].map((one) => one.slice(1).map(Number));
        lost.push({ px: Math.max(0, ...from.slice(0, 4).map((value, index) => Math.abs(value - to[index]))), opacity: Math.abs((from[4] ?? 0) - (to[4] ?? 0)) });
      }
      if (line.includes(' put off')) stillFrom ??= clock(line);
      else if (line.includes('commit by Reanimated: 0') && stillFrom !== null) { stills.push(clock(line) - stillFrom); stillFrom = null; }
      if (line.includes(' put off, not paused')) values.notPaused += 1;
      else if (line.includes('value ') && line.includes(' put off')) values.paused += 1;
      if (/stall: (put into|not wanted)/.test(line)) { pausedAt = null; stillFrom = null; } // the app has started anew
      else if (line.includes('commit by React')) { if (pausedAt === null) { pausedAt = clock(line); isStill = false; } }
      else if (line.includes(' put off')) isStill = true;
      else if (line.includes('mounted, by React') && pausedAt !== null) {
        const length = clock(line) - pausedAt;
        pauses.push(length);
        if (length > 300 && isStill) still += 1;
        pausedAt = null;
      }
      const time = line.match(/React waited (\d+) us/)?.[1];
      if (time) times.push(Number(time) / 1000);
      if (line.includes(', in vain')) inVain += 1;
      const thread = line.match(/ (UI|JS) thread stalls with/)?.[1];
      if (thread) stalls[thread] += 1;
      if (line.includes('layout steps put off')) steps.putOff += 1;
      if (line.includes("last step along with React's changes")) steps.last += 1;
      if (line.includes('commit by React')) commits += 1;
    },
    told: () => {
      const inWords = (list) => { const { middle, oneInTen, longest } = spread(list); return `${list.length} times: ${middle} ms in the middle, ${oneInTen} ms for one in ten, ${longest} ms at the longest`; };
      const far = (field, digits) => { const { middle, longest } = spread(lost.map((one) => one[field]), digits); return `${middle} (${longest} at the most)`; };
      return `React waited for the UI thread ${inWords(times)}, ${inVain} in vain; in line: React's changes waited ${inLine.waited} times, ${inLine.byUI} times the UI thread took them along, ${inLine.byReact} times React handed them over, ${inLine.notItsTurn} frames of the UI thread were not its turn; ${lost.length} last steps lost${lost.length ? `, by ${far('px', 1)} px and ${far('opacity', 3)} of opacity` : ''}; Reanimated paused ${inWords(pauses)}, ${still} times an animation stood still for more than 300 ms; held up on purpose: UI thread ${stalls.UI} times, JS thread ${stalls.JS} times; ${commits} commits by React; put off: ${values.paused} values in the library's own pause, ${values.notPaused} outside it, ${steps.putOff} times steps of layout animations, ${steps.last} last steps went along with React; values waited ${inWords(stills)}`;
    },
  };
};
const waits = newWaits();
const readWaits = () => {
  const own = newWaits();
  sh('logcat -d -v threadtime -s PennyTrace').split('\n').forEach((line) => { own.add(line); waits.add(line); });
  return own.told();
};

/** How often an older tree was drawn over a newer one in the round, and what that looked like. */
const printOvertaken = () => {
  const lines = sh('logcat -d -v threadtime -s ReactNativeJS PennyTrace').split('\n').filter((line) => /^\d\d-\d\d /.test(line));
  const found = lines.flatMap((line, index) => (line.includes('OVERTAKEN') ? [index] : []));
  say(`an older tree over a newer one: ${found.length} times; behind: ${lines.filter((line) => line.includes('BEHIND')).length} times`);
  found.slice(0, 2).forEach((index) => lines.slice(Math.max(0, index - 50), index + 30).forEach((line) => console.log(`LOG | ${logLine(line)}`)));
};

/** What the app, the probe and React Native's drawing wrote since the log was cleared. */
const appLog = () => sh("logcat -d -v threadtime '*:I'").split('\n')
  .filter((line) => /^\d\d-\d\d .* (ReactNativeJS|PennyTrace|unknown:MountItemDispatcher) *: /.test(line));

/** The stack of a native crash, if there was one since the buffer was cleared. */
const describeCrash = () => sh('logcat -d -b crash -v threadtime').split('\n').filter((line) => /^\d\d-\d\d /.test(line))
  .slice(0, 90).forEach((line) => console.log(`CRASH | ${line.slice(6, 330)}`));

const describeStop = () => {
  describeCrash();
  say(`focus: ${sh('dumpsys window | grep -E "mCurrentFocus|mFocusedApp"').trim().replace(/\s*\n\s*/g, ' | ')}`);
  const list = look('at once');
  if (list) printElements(list);
  compareWithPictures();
  printThreads();
  printLog();
  printSystemLog();
  sleep(5000); look('5 s later');
  // What the app itself thinks is open: back closes that.
  sh('input keyevent KEYCODE_BACK'); sleep(3000);
  const after = look('after the back key');
  if (after) printElements(after.filter((one) => /^(settings-|tab-|categories-)/.test(one['resource-id'] ?? '')));
  sh('logcat -d -v threadtime -s ReactNativeJS').split('\n').slice(-12).forEach((line) => console.log(`LOG | after back: ${line.slice(6, 300)}`));
};

// ---- the rounds

const restart = () => { sh(`am force-stop ${APP}`); sleep(1500); sh(`am start -n ${APP}/.MainActivity`); sleep(9000); };

const firstLaunch = () => {
  writeFlows();
  sh('logcat -G 16M');
  // Read when the app starts: whether it puts itself into React Native's table at all (PennyStall.h).
  sh(`setprop debug.penny.hook ${Number(STALL_UI) || Number(STALL_JS) ? 1 : 0}`);
  sh(`am start -n ${APP}/.MainActivity`);
  const start = maestro('probe-start.yaml');
  if (!start.isDone) { start.steps.slice(-15).forEach((line) => say(line)); describeStop(); throw new Error('the first launch did not get through'); }
};

const main = () => {
  firstLaunch();
  sh(`setprop debug.penny.stall_ui ${STALL_UI}`);
  sh(`setprop debug.penny.stall_js ${STALL_JS}`);
  const load = Array.from({ length: LOAD }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' }));
  const until = Date.now() + (MINUTES * 60000) / QUICK;
  const seen = Object.fromEntries(LEVELS.map((level) => [nameOfLevel(level), { rounds: 0, panels: 0, stops: [] }]));
  try {
    for (let number = 1; Date.now() < until; number += 1) {
      const level = LEVELS[(number - 1) % LEVELS.length];
      const name = nameOfLevel(level);
      const count = seen[name];
      setLevel(level);
      sh('logcat -c');
      const { isDone, steps } = maestro('probe-round.yaml');
      const missing = missingPanels();
      const opened = Object.keys(pictures()).filter((one) => PANELS.test(one)).length;
      count.rounds += 1;
      count.panels += opened;
      say(`round ${number}, ${name}: ${isDone ? 'through' : 'STOPPED'}, ${opened} panels${missing.length ? `, NOT ON THE PICTURE: ${missing.join(', ')}` : ''}`);
      say(`   ${readWaits()}`);
      printOvertaken();
      if (isDone) continue;
      const failed = steps.filter((line) => /FAILED|not found|not visible|Exception|Unable/i.test(line)).slice(0, 4);
      count.stops.push(failed[0] ?? 'no reason given');
      steps.slice(-14).forEach((line) => say(`   maestro: ${line.slice(0, 200)}`));
      describeStop();
      if (count.stops.length >= STOPS) break;
      restart();
    }
  } finally {
    load.forEach((one) => one.kill('SIGKILL'));
    Object.entries(seen).filter(([, count]) => count.rounds).forEach(([name, count]) => {
      say(`SUMMARY ${FLOW}, UI thread stalls ${STALL_UI} ms, JS thread ${STALL_JS} ms, load ${LOAD}, ${name}: ${count.stops.length} STOPS in ${count.rounds} rounds, ${count.panels} panels`);
      count.stops.forEach((stop) => say(`SUMMARY    stopped at: ${stop}`));
    });
    say(`SUMMARY    ${waits.told()}`);
  }
};

module.exports = { appLog, describeCrash, describeStop, elements, firstLaunch, LEVELS, logLine, nameOfLevel, newMoves, newWaits, restart, say, setLevel, sh, sleep };
if (require.main === module) main();
