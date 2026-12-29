#!/usr/bin/env node
// Temporary, gone before anything is merged: makes Penny lose its screen on an emulator, in the ways
// named below, and looks whether it comes back by itself, closes, or stays empty.
const { execFileSync, spawn } = require('node:child_process');
const { randomUUID } = require('node:crypto');
const { appendFileSync, existsSync, readFileSync, writeFileSync } = require('node:fs');
const { createServer } = require('node:http');
const { tmpdir } = require('node:os');
const { PNG } = require('pngjs');

const APP = 'com.heywood8.monkeep';
const { CASE = 'single' } = process.env;
const MINUTES = Number(process.env.MINUTES ?? 12);
const QUICK = Number(process.env.PROBE_SPEED ?? 1); // the dry run with a stand-in for adb does not wait

const say = (text) => console.log(`PROBE | ${text}`);
const adb = (...args) => execFileSync('adb', args, { timeout: 90000, maxBuffer: 1 << 29, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (command) => {
  try { return adb('shell', command).toString(); } catch (error) { return `(adb failed: ${String(error.message).split('\n')[0].slice(0, 160)})`; }
};
const sleep = (ms) => { if (ms > 0) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms / QUICK); };
const waitFor = (check, seconds, step = 300) => {
  const until = Date.now() + (seconds * 1000) / QUICK;
  for (;;) {
    const found = check();
    if (found || Date.now() > until) return found;
    sleep(step);
  }
};
const between = (from, to) => from + Math.random() * (to - from);
const percent = (share) => `${(share * 100).toFixed(1)}%`;

// ---- what the phone says

const inDay = (text) => { const [h, m, s] = text.split(':').map(Number); return Math.round((h * 3600 + m * 60 + s) * 1000); };
const phoneTime = () => inDay(sh("date '+%H:%M:%S.%N'").trim().slice(0, 12));
const pidOf = () => sh(`pidof ${APP}`).match(/^\d+/)?.[0] ?? '';
const parse = (text) => text.split('\n').flatMap((line) => {
  const [, time, pid, tag, words] = line.match(/^\d\d-\d\d (\d\d:\d\d:\d\d\.\d{3}) +(\d+) +\d+ \w ([^:]*?) *: (.*)$/) ?? [];
  return time ? [{ at: inDay(time), pid, tag, text: words, line: line.slice(6) }] : [];
});
const clearLog = () => { if (/failed/i.test(sh('logcat -b all -c 2>&1'))) { sleep(500); sh('logcat -b all -c'); } };
const log = () => parse(sh('logcat -d -v threadtime -s ReactNativeJS PennyProbe AndroidRuntime:E dev.expo.updates Choreographer'));
const crash = () => parse(sh('logcat -d -b crash -v threadtime'));
/** "main: java.lang.IllegalStateException: forced …", for each time the process went down. */
const crashes = () => {
  const lines = crash();
  return lines.flatMap(({ text }, index) => (text.startsWith('FATAL EXCEPTION') ? [`${text.slice(17)}: ${(lines[index + 2]?.text ?? '').slice(0, 130)}`] : []));
};

/** Android's word that another app does not answer lies over Penny (the home screen, on a slow emulator): it goes with its app. */
const isWayCleared = () => {
  const [, name] = sh('dumpsys window | grep mCurrentFocus').match(/Application (?:Not Responding|Error): ([\w.]+)/) ?? [];
  if (!name || name === APP) return false;
  count(`${name} does not answer`);
  sh(`kill -9 $(pidof ${name})`);
  sleep(2000);
  return true;
};
const elements = () => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (/dumped to/i.test(sh('uiautomator dump /sdcard/ui.xml 2>&1'))) {
      const list = [...sh('cat /sdcard/ui.xml').matchAll(/<node ([^>]*?)\/?>/g)]
        .map(([, text]) => Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value])))
        .filter((one) => one.package === APP);
      if (list.length || !isWayCleared()) return list;
    }
    sleep(700);
  }
  return [];
};
const has = (list, id) => list.some((one) => one['resource-id'] === id);
const centre = (one) => {
  const [left, top, right, bottom] = (one?.bounds ?? '').match(/\d+/g)?.map(Number) ?? [];
  return right ? `${Math.round((left + right) / 2)} ${Math.round((top + bottom) / 2)}` : null;
};
const places = {};
const find = (id, seconds = 20) => {
  const spot = places[id] ?? waitFor(() => centre(elements().find((one) => one['resource-id'] === id)), seconds, 700);
  if (!spot) throw new Error(`not on the screen: ${id}`);
  if (/^(tab-|settings-.*-row$|settings-subpanel-back$)/.test(id)) places[id] = spot;
  return spot;
};
const tap = (id, seconds) => sh(`input tap ${find(id, seconds)}`);
const isOnScreen = () => {
  const list = elements();
  // Penny offers its new version when it gets to the net after all.
  const later = has(list, 'update-modal-scrim') && centre(list.find((one) => one.text === 'Later'));
  if (later) { count('update dialog'); sh(`input tap ${later}`); return false; }
  return list.length >= 14 && has(list, 'tab-Operations');
};

/** The share of the most common colour below the status bar, near 1 on an empty page. */
const mostOfOneColour = (png) => {
  const seen = new Map();
  let all = 0;
  for (let y = Math.round(png.height * 0.06); y < png.height * 0.96; y += 8) {
    for (let x = 0; x < png.width; x += 8) {
      const key = png.data.readUInt32BE((y * png.width + x) * 4);
      seen.set(key, (seen.get(key) ?? 0) + 1);
      all += 1;
    }
  }
  const [[colour, count]] = [...seen].sort((a, b) => b[1] - a[1]);
  return { share: count / all, colour: `#${colour.toString(16).padStart(8, '0').slice(0, 6)}`, colours: seen.size };
};
const screen = () => { try { return mostOfOneColour(PNG.sync.read(adb('exec-out', 'screencap', '-p'))); } catch (error) { return { share: 0, colour: 'none', colours: 0, error: error.message.slice(0, 80) }; } };

let described = 0;
const describe = (why) => {
  described += 1;
  if (described > 5) return;
  say(`   WHY: ${why}; process ${pidOf() || 'none'}; ${sh('dumpsys window | grep -E "mCurrentFocus|mFocusedApp"').trim().replace(/\s*\n\s*/g, ' | ')}`);
  const list = elements();
  const { share, colour, colours } = screen();
  say(`   ${list.length} elements of the app, ${percent(share)} of the screen is ${colour}, ${colours} colours in all`);
  list.slice(0, 40).filter((one) => one['resource-id'] || one.text).forEach((one) => say(`      ${one.bounds} ${one['resource-id']} "${(one.text ?? '').slice(0, 50)}"`));
  log().slice(-60).forEach(({ line }) => console.log(`LOG | ${line.slice(0, 300)}`));
  crash().slice(0, 45).forEach(({ line }) => console.log(`CRASH | ${line.slice(0, 260)}`));
  if (/neither|does not start|screen is empty/.test(why) && pidOf()) {
    say(`   GWP-ASan in it: ${sh(`grep -c GWP-ASan /proc/${pidOf()}/maps`).trim()}`);
    sh(`debuggerd -b ${pidOf()}`).split(/\n(?=")/).filter((one) => /^"(\S*monkeep|main|mqt_v_js|expo-updates\S*)"/.test(one))
      .forEach((one) => one.split('\n').slice(0, 16).forEach((line) => console.log(`STACK | ${line.slice(0, 200)}`)));
  }
  sh('logcat -d -b events -v threadtime').split('\n').filter((line) => /configuration_changed|wm_relaunch|wm_on_|wm_destroy|wm_finish|wm_create|wm_restart|am_proc_|am_kill|am_crash|am_anr/.test(line)).slice(-50)
    .forEach((line) => console.log(`EVENT | ${line.slice(6, 240)}`));
};

// ---- the app

const counts = {};
const count = (what, by = 1) => { counts[what] = (counts[what] ?? 0) + by; };
const times = { back: [], start: [] };

const since = (at) => Math.round((Date.now() - at) * QUICK);
/** The first seconds after the content has come belong to expo-updates. By this machine's clock: the phone's own jumps. */
const leaveFirstSeconds = (seenAt) => sleep(11500 - since(seenAt));
/** Penny forgets when it last started anew: each turn is to be the first loss. */
const forget = () => sh(`rm -f /data/data/${APP}/shared_prefs/penny_recovery.xml*`);
const start = ({ wait = true } = {}) => {
  sh(`am force-stop ${APP}`);
  sleep(1000);
  forget();
  clearLog();
  const from = phoneTime();
  sh(`am start -W -n ${APP}/.MainActivity`);
  const shown = waitFor(() => log().find(({ text }) => text.includes('[probe] tabs: on')), 60);
  const seenAt = Date.now();
  if (!shown) { describe('the app does not start'); throw new Error('the app does not start'); }
  if (shown.at > from) times.start.push(shown.at - from);
  if (wait) leaveFirstSeconds(seenAt);
  return seenAt;
};
let losses = 0;
const ask = (what, { times: number = 1, gap = 0, event = 'none' } = {}) =>
  sh(`am broadcast -f 0x10000020 -n ${APP}/expo.modules.pennyrecovery.ProbeReceiver --es do ${what} --ei times ${number} --ei gap ${gap} --ei id ${losses} --es event ${event}`);
/** Throws, and is told from the others by a number of its own. */
const lose = (how, options) => { losses += 1; ask(how, options); };
/** Whether Sentry has written the report of the last loss to the phone. */
const isReported = () => Number(sh(`grep -rl '#${losses}[^0-9]' /data/data/${APP}/cache/sentry 2>/dev/null | wc -l`)) > 0;

const isLost = ({ text }) => text.startsWith('lost:');
const isEnd = ({ text }) => text.startsWith('ends the process');
/** Lost in the seconds of expo-updates. An error in JavaScript takes several lines, with this at the end of the last. */
const isUpToUpdates = (lines) => lines.some(({ text }) => text.endsWith('up to updates: true'));
/** Waits for what becomes of the app after the screen was lost: back, closed or neither. */
const watch = (seconds = 35) => {
  let lines = [];
  const what = waitFor(() => {
    lines = log();
    const lost = lines.find(isLost);
    const back = lost && lines.find(({ at, text }) => at >= lost.at && text.includes('[probe] tabs: on'));
    if (back) return { is: 'back', took: back.at - lost.at, isSameProcess: back.pid === lost.pid };
    return crash().some(({ text }) => text.startsWith('FATAL EXCEPTION')) ? { is: 'closed' } : null;
  }, seconds, 250) ?? { is: pidOf() ? 'neither' : 'gone' };
  return { ...what, lines, ends: lines.filter(isEnd).length };
};

/** Whether the app that came back is all there: its screen, an answer to a tap, the report. */
const wrongAfterReturn = ({ returns = 1, isReportDue = true } = {}) => {
  const wrong = [];
  const due = isReportDue && isReported();
  if (isReportDue) count(due ? 'exception reported' : 'EXCEPTION NOT REPORTED');
  if (!waitFor(isOnScreen, 8, 700)) wrong.push('the screen is empty');
  tap('tab-Settings');
  if (!waitFor(() => log().some(({ text }) => text.includes('[probe] tabs: on Settings')), 8)) wrong.push('no answer to a tap');
  else if (!waitFor(() => has(elements(), 'settings-language-row'), 8, 700)) wrong.push('Settings are empty');
  tap('tab-Operations');
  if (!waitFor(() => has(elements(), 'operation-item-0'), 8, 700)) wrong.push('no operations');
  const told = log().filter(({ text }) => text.includes('[recovery] the screen was lost and is back')).length;
  if (returns !== null && told !== returns) wrong.push(`told of ${told} returns, not of ${returns}`);
  const windows = sh('dumpsys activity activities').split('\n').filter((line) => /Hist +#/.test(line) && line.includes(`${APP}/`));
  if (windows.length !== 1) wrong.push(`${windows.length} windows on record`);
  if (crashes().length) wrong.push(`crashed: ${crashes().join('; ')}`);
  return wrong;
};

const HOW = ['ui', 'module', 'thread', 'js'];
const WHERE = {
  Operations: () => {},
  'a Settings panel': () => { tap('tab-Settings'); sleep(1200); tap('settings-language-row'); sleep(1200); },
  'an operation in its form': () => { tap('operation-item-0'); sleep(2000); },
  'the search with the keyboard': () => { tap('search-input-container'); sleep(1500); sh('input text cof'); sleep(1000); },
};
const WHERES = Object.keys(WHERE);

/** Loses the screen once and says what became of it. */
const loseOnce = (label, how, options) => {
  clearLog();
  lose(how, options);
  const { is, took, ends, lines, isSameProcess } = watch();
  const wrong = is === 'back' ? wrongAfterReturn() : [];
  if (is === 'back' && ends !== 1) wrong.push(`${ends} ends of the process`);
  if (is === 'back' && isSameProcess) wrong.push('the process is the old one');
  count(wrong.length ? 'WRONG' : is);
  if (is === 'back') times.back.push(took);
  const lost = lines.filter(isLost);
  say(`${label}, ${how}: ${is}${is === 'closed' ? ` by ${crashes().join('; ') || 'nobody knows'}` : ''}${took ? ` in ${took} ms` : ''}${lost.length > 1 ? `, after ${lost.length} exceptions` : ''}${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ''}`);
  if (wrong.length || !['back', 'closed'].includes(is)) describe(wrong.join('; ') || is);
  return { is, wrong };
};

/** What waits in Sentry's folder on the phone, by what tells the events apart. */
const printReports = () => {
  const files = sh(`find /data/data/${APP}/cache/sentry -type f 2>/dev/null`).split('\n').filter((file) => /envelope/.test(file));
  say(`reports on the phone for Sentry: ${files.length} files`);
  files.slice(-60).forEach((file) => {
    let body;
    try { body = adb('exec-out', `cat '${file.trim()}'`).toString('utf8'); } catch { return; }
    body.split('\n').forEach((line) => {
      let one;
      try { one = JSON.parse(line); } catch { return; }
      if (!one.event_id || !(one.exception || one.message || one.logentry)) return;
      const [error] = one.exception?.values?.slice(-1) ?? [];
      say(`   REPORT ${one.level ?? 'no level'}, ${error ? `${error.type}: ${error.value}, by ${error.mechanism?.type}, handled ${error.mechanism?.handled}` : `message ${JSON.stringify(one.message?.formatted ?? one.message ?? one.logentry)}`}, tag lost_to: ${one.tags?.lost_to ?? 'none'}`);
    });
  });
};

// ---- updates: a server for expo-updates on this machine, with one bad update at most

const UPDATE = `${tmpdir()}/probe-update.json`;
const SERVED = `${tmpdir()}/probe-served.txt`;
const offer = (update) => writeFileSync(UPDATE, JSON.stringify(update));
const served = () => (existsSync(SERVED) ? readFileSync(SERVED, 'utf8') : '');
const serve = () => createServer((request, response) => {
  const { id, createdAt, code } = JSON.parse(readFileSync(UPDATE, 'utf8'));
  appendFileSync(SERVED, `${request.url}\n`);
  if (id && request.url === `/bundle-${id}`) {
    response.writeHead(200, { 'content-type': 'application/javascript' }).end(code);
  } else if (id && request.url === '/manifest') {
    response.writeHead(200, { 'content-type': 'application/expo+json', 'expo-protocol-version': '1', 'expo-sfv-version': '0', 'cache-control': 'private, max-age=0' }).end(JSON.stringify({
      id, createdAt, runtimeVersion: request.headers['expo-runtime-version'], assets: [], metadata: {}, extra: {},
      launchAsset: { key: `bundle-${id}`, contentType: 'application/javascript', url: `http://127.0.0.1:3737/bundle-${id}` },
    }));
  } else response.writeHead(204, { 'expo-protocol-version': '1', 'expo-sfv-version': '0' }).end();
}).listen(3737, '127.0.0.1');

// ---- the cases, each until the time is up

const CASES = {
  /** Without the net: is the forced exception the fault at all? */
  control: (turn) => {
    start();
    WHERE[WHERES[turn % WHERES.length]]();
    ask('off');
    const pid = pidOf();
    clearLog();
    const how = HOW[turn % HOW.length];
    lose(how);
    sleep(14000);
    const list = elements();
    const { share, colour } = screen();
    const is = pidOf() !== pid ? 'closed' : list.length < 14 ? 'EMPTY' : 'still there';
    count(is);
    say(`without the net, ${WHERES[turn % WHERES.length]}, ${how}: ${is}, ${list.length} elements, ${percent(share)} of the screen is ${colour}`);
    if (is !== 'EMPTY') describe(is);
  },

  single: (turn) => {
    start();
    // By turns that pair every way with every place.
    const how = HOW[turn % HOW.length];
    const where = WHERES[(turn + Math.floor(turn / HOW.length)) % WHERES.length];
    WHERE[where]();
    loseOnce(where, how);
    if (turn === Number(process.env.FROM || 0)) {
      sleep(3000);
      printReports();
      // What Android takes the end of the process for: a crash or not.
      sh(`dumpsys activity exit-info ${APP}`).split('\n').filter((line) => /reason=|description=/.test(line)).slice(0, 4).forEach((line) => say(`   EXIT ${line.trim().slice(0, 220)}`));
      say(`   EXIT crashes on the events log: ${sh('logcat -d -b events | grep -c am_crash').trim()}`);
    }
  },

  /** A second one: in the first seconds, within the minute, and after it. */
  again: (turn) => {
    start();
    const how = HOW[turn % HOW.length];
    const first = loseOnce('the first', how);
    if (first.is !== 'back') return;
    if (turn % 3 === 2) {
      sleep(62000);
      loseOnce('a minute later', how);
      return;
    }
    const wait = turn % 3 ? between(8000, 35000) : 0;
    sleep(wait);
    clearLog();
    lose(how);
    const { is, ends, lines } = watch(25);
    const why = crashes();
    const isTheirs = isUpToUpdates(lines);
    const isRight = is === 'closed' && ends === 0 && why.length === 1 && (isTheirs ? /updates/ : /^main: .*forced/).test(why[0]);
    count(isRight ? `closed at the second by ${isTheirs ? 'expo-updates' : 'us'}` : 'WRONG');
    say(`   the second about ${Math.round(wait / 1000) + 5} s later: ${is}, ${why.join('; ') || 'no crash on record'}; on the screen: ${sh('dumpsys window | grep mCurrentFocus').trim().slice(0, 120)}`);
    if (!isRight) describe('the second did not close the app');
    // Opened again it is as good as new.
    start({ wait: false });
    if (!waitFor(isOnScreen, 8, 700)) { count('WRONG'); describe('empty after the next start'); }
  },

  /** One fault often throws many times. */
  burst: (turn) => {
    start();
    WHERE[WHERES[turn % WHERES.length]]();
    loseOnce(WHERES[turn % WHERES.length], turn % 2 ? 'thread' : 'ui', { times: 8, gap: 12 });
  },

  /** The first seconds: expo-updates has the say. */
  first: (turn) => {
    const seenAt = start({ wait: false });
    sleep(between(0, 8000));
    const age = since(seenAt);
    clearLog();
    const how = HOW[turn % HOW.length];
    lose(how);
    const { is, ends } = watch(25);
    const why = crashes();
    const isRight = is === 'closed' && ends === 0;
    count(isRight ? 'closed' : 'WRONG');
    say(`${age} ms after the start, ${how}: ${is}, ${why.join('; ') || 'no crash on record'}`);
    if (!isRight) describe(`${is}, ${ends} ends of the process`);
    start({ wait: false });
    if (!waitFor(isOnScreen, 8, 700)) { count('WRONG'); describe('empty after the next start'); }
  },

  /** expo-updates cannot keep its files and minds nothing: Penny waits its turn out, unless the user has brought the screen back before. */
  unwatched: (turn) => {
    const folder = `/data/data/${APP}/files/.expo-internal`;
    sh(`am force-stop ${APP}`);
    sh(`rm -rf ${folder}; echo x > ${folder}`);
    start({ wait: false });
    clearLog();
    const how = HOW[turn % HOW.length];
    const before = pidOf();
    lose(how);
    let touched = '';
    if (turn % 3) sleep(between(500, 3000));
    if (turn % 3 === 1) {
      touched = 'closed and opened again';
      const [, task] = sh('dumpsys activity activities').match(new RegExp(`${APP}/\\.MainActivity t(\\d+)`)) ?? [];
      sh(`am stack remove ${task}`); // as a swipe in the list of apps does; the listener for notifications keeps the process
      sleep(1500);
      if (pidOf() !== before) { count('the process went with the window'); return; }
      sh(`am start -W -n ${APP}/.MainActivity`);
    }
    if (turn % 3 === 2) {
      touched = 'its window made anew'; // as after a new font size
      ask('recreate');
    }
    const { is, took, isSameProcess, lines } = watch(45);
    const wrong = is === 'back' ? [] : [is];
    if (!isUpToUpdates(lines)) wrong.push('not lost in the first seconds');
    if (is === 'back' && isSameProcess !== Boolean(touched)) wrong.push(isSameProcess ? 'the process is the old one' : 'the process is a new one');
    if (touched) {
      sleep(27000);
      if (pidOf() !== before || log().some(isEnd)) wrong.push('ended after it was back');
      if (!waitFor(isOnScreen, 8, 700)) wrong.push('empty');
    } else {
      if (took < 19000) wrong.push('too early');
      wrong.push(...wrongAfterReturn());
    }
    count(wrong.length ? 'WRONG' : touched || 'nobody touches it');
    say(`nobody watches, ${how}, ${touched || 'nobody touches it'}: ${is}${took ? ` in ${took} ms` : ''}${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ''}`);
    if (wrong.length) describe(wrong.join('; '));
    sh(`rm -f ${folder}`);
  },

  /** Out of sight, and opened again: at once, just when the process ends, and later. */
  background: (turn) => {
    start();
    const key = turn % 3 === 2 ? 'KEYCODE_BACK' : 'KEYCODE_HOME';
    sh(`input keyevent ${key}`);
    sleep(between(1000, 3000));
    clearLog();
    const how = HOW[turn % HOW.length];
    lose(how);
    const away = [0, 500, 900, 1300, 8000][turn % 5];
    sleep(away);
    sh(`am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${APP}/.MainActivity`);
    const { is, took, lines } = watch(40);
    const wrong = is === 'back' ? wrongAfterReturn({ returns: null }) : [is];
    count(wrong.length ? 'WRONG' : 'back');
    if (took) times.back.push(took);
    say(`lost in the background (${key.slice(8)}), ${how}, opened ${away} ms later: ${is}${took ? ` in ${took} ms` : ''}, ${lines.filter(isEnd).map(({ text }) => text).join('; ')}${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ''}`);
    if (wrong.length) describe(wrong.join('; '));
  },

  /** The settings of a widget are a window of their own, over the app's. */
  widget: (turn) => {
    sh(`appwidget grantbind --package ${APP} --user 0`);
    start();
    ask('widget');
    if (!waitFor(() => has(elements(), 'widget-forecast-cancel'), 20, 700)) { count('NO WIDGET SETTINGS'); describe('the settings of the widget did not open'); return; }
    sleep(1500);
    clearLog();
    const how = HOW[turn % HOW.length];
    lose(how);
    const end = waitFor(() => log().find(isEnd), 10);
    sleep(2500);
    const focus = sh('dumpsys window | grep mCurrentFocus').trim().slice(0, 120);
    const isGone = !has(elements(), 'widget-forecast-cancel');
    sh(`am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${APP}/.MainActivity`);
    const wrong = [!end && 'the process did not end', !isGone && 'the settings of the widget are still there', !waitFor(isOnScreen, 30, 700) && 'the app is empty', ...crashes()].filter(Boolean);
    count(wrong.length ? 'WRONG' : 'the app is well');
    say(`the settings of a widget, ${how}: ${end?.text}; then ${focus}${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ''}`);
    if (wrong.length) describe(wrong.join('; '));
  },

  /** No window at all, as for a bank notification; opened afterwards. */
  headless: (turn) => {
    sh(`am force-stop ${APP}`);
    sleep(1000);
    forget();
    clearLog();
    ask('start');
    sleep(6000);
    const how = HOW[turn % HOW.length];
    const pid = pidOf();
    lose(how);
    sleep([1000, 7000][turn % 2]);
    const is = pidOf() === pid ? 'alive' : 'closed';
    const why = crashes();
    clearLog();
    sh(`am start -W -n ${APP}/.MainActivity`);
    const isBack = waitFor(isOnScreen, 40, 700);
    sleep(22000);
    const isStill = waitFor(isOnScreen, 8, 700);
    const late = crashes();
    // expo-updates closes Penny over an exception in the first seconds, and this one was kept until the window opened.
    if (!isBack && late.length === 1 && late[0].startsWith('expo-updates')) {
      sh(`am start -W -n ${APP}/.MainActivity`);
      const isWell = waitFor(isOnScreen, 40, 700);
      count(isWell ? 'closed by expo-updates when opened, then opens' : 'WRONG');
      say(`without a window, ${how}: the process is ${is}, closed when opened: ${late[0]}; then ${isWell ? 'opens as ever' : 'WRONG: empty'}`);
      return;
    }
    const wrong = [!isBack && 'empty when opened', !isStill && 'gone 22 s later', ...late].filter(Boolean);
    count(wrong.length ? 'WRONG' : 'opens');
    say(`without a window, ${how}: the process is ${is} (${why.join('; ') || 'no crash on record'}), then ${wrong.length ? `WRONG: ${wrong.join('; ')}` : 'opens as ever'}`);
    if (wrong.length) describe(wrong.join('; '));
  },

  /** Lost half way through a save: can Penny still save? Every other turn the way it was first built. */
  save: (turn) => {
    start();
    const isOldWay = turn % 2 === 1;
    if (isOldWay) ask('off');
    clearLog();
    ask('tell', { event: 'transaction' });
    if (!waitFor(() => log().some(({ text }) => text.includes('[probe] half way through a save')), 10)) throw new Error('no save to cut off');
    lose(HOW[(turn >> 1) % HOW.length]);
    if (isOldWay) { sleep(2500); ask('recreate'); }
    const { is, took } = watch();
    sleep(4000);
    clearLog();
    ask('tell', { event: 'save' });
    const answer = waitFor(() => log().find(({ text }) => /\[probe\] (saved|NOT SAVED)/.test(text))?.text, 15) || 'no answer';
    const isRight = is === 'back' && (isOldWay ? /NOT SAVED/ : /saved, 0 accounts half way/).test(answer);
    count(isRight ? (isOldWay ? 'locked in the old process' : 'saved in the new process') : 'WRONG');
    say(`lost half way through a save, ${isOldWay ? 'only the windows anew' : 'a new process'}: ${is}${took ? ` in ${took} ms` : ''}; the next save: ${answer.slice(0, 200)}`);
    if (!isRight) describe('the save after the return');
  },

  /** An update that fails at its start, before there is anything to see. Every other turn the next one fails as well. */
  update: (turn) => {
    offer({});
    start();
    const id = randomUUID();
    offer({ id, createdAt: new Date().toISOString(), code: `throw new Error('forced: a bad update #${turn}');` });
    // The next start takes it along, the one after that runs it.
    start({ wait: false });
    if (!waitFor(() => served().includes(`/bundle-${id}`), 30)) throw new Error('the update was not taken');
    sleep(5000);
    sh(`am force-stop ${APP}`);
    const isSecondBad = turn % 2 === 1;
    if (isSecondBad) offer({ id: randomUUID(), createdAt: new Date().toISOString(), code: `throw new Error('forced: the next one is bad too #${turn}');` });
    sleep(1000);
    clearLog();
    sh(`am start -n ${APP}/.MainActivity`);
    const { is, took, lines, isSameProcess } = watch(60);
    const lost = lines.find(isLost);
    const wrong = is === 'back' ? wrongAfterReturn({ returns: null, isReportDue: false }) : [];
    if (is === 'neither' || is === 'gone' || !lost) wrong.push(lost ? is : 'the update did not fail');
    // Ours is not to close what expo-updates has brought back.
    if (is === 'back') { sleep(24000); if (!isOnScreen()) wrong.push('gone 24 s later'); }
    count(wrong.length ? 'WRONG' : `${is}${is === 'back' ? (isSameProcess ? ' by expo-updates' : ' in a new process') : ''}`);
    say(`${isSecondBad ? 'two bad updates' : 'a bad update'}, ${lines.filter(isLost).length} losses: ${is}${took ? ` in ${took} ms` : ''}${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ''}`);
    if (turn < 2) lines.filter(({ at }) => lost && at >= lost.at - 1500).slice(0, 30).forEach(({ at, pid, text }) => say(`   ${at - lost.at} ms, ${pid}: ${text.slice(0, 170)}`));
    if (wrong.length) describe(wrong.join('; '));
    offer({});
    start({ wait: false });
    if (!waitFor(isOnScreen, 8, 700)) { count('WRONG'); describe('empty after the next start'); }
  },

  /** Bank notifications that come while Penny starts anew. What counts is the record on the phone: the app reads that. */
  notify: (turn) => {
    start();
    const active = () => Number(sh('dumpsys notification --noredact | grep -c "NotificationRecord(.*pkg=com.android.shell"').trim());
    if (turn === 0) {
      say(`   who may listen: ${sh('settings get secure enabled_notification_listeners').trim()}`);
      say(`   a try: ${sh("su shell cmd notification post -t try try0 hello 2>&1").trim().replace(/\s+/g, ' ').slice(0, 200)}; active: ${active()}`);
      sleep(1500);
      say(`   noted: ${log().filter(({ text }) => text.startsWith('noted:')).map(({ text }) => text).join('; ') || 'nothing'}`);
    }
    sh('rm -f /data/local/tmp/notified');
    clearLog();
    // Each under a tag of its own: a phone keeps 25 of one app, and sheds quick changes of the same one.
    const posting = spawn('adb', ['shell', `su shell sh -c 'for i in $(seq 1 24); do cmd notification post -t t${turn}n$i probe$i paid$i > /dev/null 2>&1; echo $i $(date +%H:%M:%S.%N) >> /data/local/tmp/notified; sleep 0.2; done'`], { stdio: 'ignore' });
    sleep(2500);
    lose(HOW[turn % HOW.length]);
    const { is, lines } = watch();
    const posted = waitFor(() => { const all = sh('cat /data/local/tmp/notified').trim().split('\n'); return all.length >= 24 && all; }, 60, 1000) || [];
    posting.kill();
    sleep(3000);
    const lost = lines.find(isLost)?.at ?? 0;
    const ended = lines.find(isEnd)?.at ?? 0;
    const noted = new Map();
    const again = []; // of a turn before: still there to be seen, and long on record
    const both = []; // came just when Android bound the listener, which hands it over and has it in the shade
    log().forEach(({ at, pid, text }) => {
      const [, of, number] = text.match(/^noted: t(\d+)n(\d+)$/) ?? [];
      if (!number) return;
      if (Number(of) !== turn) again.push(`t${of}n${number}`);
      else if (noted.has(number)) both.push(`n${number}, ${at - noted.get(number).at} ms apart`);
      else noted.set(number, { at, pid });
    });
    const file = sh(`cat /data/data/${APP}/shared_prefs/penny_notification_access.xml`);
    const [, record] = file.match(/name="recent_notifications">([^<]*)</) ?? [];
    if (!record) throw new Error(`no record to be read: ${file.slice(0, 120)}`);
    const entries = JSON.parse(record.replaceAll('&quot;', '"').replaceAll('&lt;', '<').replaceAll('&gt;', '>').replaceAll('&amp;', '&'));
    const onRecord = (line) => entries.filter(({ title }) => title === `t${turn}n${line.split(' ')[0]}`).length;
    const twice = [...again, ...posted.filter((line) => onRecord(line) > 1).map((line) => `n${line.split(' ')[0]}`)];
    const at = (line) => inDay(line.split(' ')[1].slice(0, 12)) - lost;
    const number = (line) => line.split(' ')[0];
    // What the phone itself did not take: not in its shade either, and it says so in its log.
    const shade = new Set([...sh('dumpsys notification --noredact').matchAll(/NotificationRecord\([^\n]*?pkg=com\.android\.shell [^\n]*?tag=probe(\d+) /g)].map(([, one]) => one));
    const refusals = sh('logcat -d -s NotificationService').split('\n').filter((line) => /Not showing more/i.test(line));
    const notTaken = posted.filter((line) => !onRecord(line) && !shade.has(number(line)));
    const refused = refusals.length >= notTaken.length ? notTaken : [];
    const missed = posted.filter((line) => !onRecord(line) && !refused.includes(line));
    const caughtUp = posted.filter((line) => noted.has(number(line)) && noted.get(number(line)).at - lost - at(line) > 250);
    const isRight = is === 'back' && posted.length && !missed.length && !twice.length;
    count(isRight ? is : 'WRONG');
    count('notifications', posted.length);
    count('caught up', caughtUp.length);
    count('missed', missed.length);
    count('refused by the phone', refused.length);
    count('twice on record', twice.length);
    count('handed over both ways', both.length);
    say(`${posted.length} notifications, ${posted.length ? `${at(posted[0])} to ${at(posted[posted.length - 1])} ms` : ''} around a loss: ${is}, the process ends at ${ended - lost} ms, ${missed.length} missed (${missed.map(at).join(', ')}), ${refused.length} refused by the phone (${refused.map((line) => `n${number(line)}`).join(', ')}; ${shade.size} of 24 in the shade; it says: ${refusals[0]?.replace(/^.*?NotificationService:? ?/, '').slice(0, 150) ?? 'nothing'}), ${twice.length} twice on record (${twice.join(', ')}), ${both.length} handed over both ways (${both.join('; ')}), ${caughtUp.length} caught up${caughtUp.length ? `: posted at ${caughtUp.map(at).join(', ')} ms, noted at ${noted.get(number(caughtUp[0])).at - lost}` : ''}; active: ${active()}`);
    if (!isRight) describe('the notifications');
  },

  /** What the user sees meanwhile: pictures taken on the phone, a few a second. */
  look: (turn) => {
    start();
    const before = screen();
    clearLog();
    sh('rm -f /data/local/tmp/look-*');
    const taking = 'for i in 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25 26 27 28 29; do date +%H:%M:%S.%N >> /data/local/tmp/look-times; screencap -p /data/local/tmp/look-$i.png; done';
    const spawned = spawn('adb', ['shell', taking], { stdio: 'ignore' });
    lose(HOW[turn % HOW.length]);
    waitFor(() => /look-29/.test(sh('ls /data/local/tmp/ | grep look-29')), 60, 1000);
    sleep(1500);
    spawned.kill();
    const lost = log().find(isLost);
    const moments = sh('cat /data/local/tmp/look-times').trim().split('\n').map((line) => inDay(line.slice(0, 12)) - (lost?.at ?? 0));
    say(`before: ${percent(before.share)} ${before.colour}, ${before.colours} colours`);
    moments.forEach((moment, index) => {
      let seen;
      const file = `/data/local/tmp/look-${10 + index}.png`;
      try { seen = mostOfOneColour(PNG.sync.read(adb('exec-out', 'cat', file))); } catch (error) { say(`   ${moment} ms: no picture, ${error.message.slice(0, 100)}; ${sh(`ls -l ${file}`).trim().slice(0, 120)}`); return; }
      say(`   ${moment} ms: ${percent(seen.share)} ${seen.colour}, ${seen.colours} colours`);
    });
    log().filter(({ at }) => at >= (lost?.at ?? 0)).slice(0, 14).forEach(({ at, pid, text }) => say(`   ${at - lost.at} ms, ${pid}: ${text.slice(0, 110)}`));
    count('looked');
  },

  /** The fault itself: Reanimated without the patch, its thread held up (stall.patch). */
  real: () => {
    start();
    clearLog();
    losses = 0;
    // It can go as early as the first panel comes in.
    const isGone = () => log().some(isLost);
    sh('setprop debug.penny.stall_ui 40');
    tap('tab-Settings');
    sleep(1500);
    const panels = ['language', 'privacy', 'appearance', 'graphs'];
    if (!isGone()) {
      panels.forEach((panel) => find(`settings-${panel}-row`));
      tap('settings-language-row');
      sleep(1500);
    }
    let rounds = 0;
    if (!isGone()) tap('settings-subpanel-back');
    while (rounds < 30 && !isGone()) {
      rounds += 1;
      sleep(1000);
      if (isGone()) break;
      tap(`settings-${panels[rounds % panels.length]}-row`);
      sleep(1100);
      tap('settings-subpanel-back');
    }
    sh('setprop debug.penny.stall_ui 0');
    if (!isGone()) { count('not lost'); say(`${rounds + 1} closings and nothing lost`); return; }
    const { is, took, lines, ends, isSameProcess } = watch();
    const lost = lines.filter(isLost);
    const wrong = is === 'back' ? wrongAfterReturn({ isReportDue: false }) : [is];
    if (isSameProcess) wrong.push('the process is the old one');
    count(wrong.length ? 'WRONG' : 'back');
    if (took) times.back.push(took);
    say(`closing ${rounds + 1}: ${lost[0].text.slice(0, 190)}; ${is}${took ? ` in ${took} ms` : ''}, ${lost.length} exceptions, ${ends} ends of the process${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ''}`);
    if (wrong.length) describe(wrong.join('; '));
  },

  /** The first launch over and over: the tour gives way to the app. Nothing is thrown here, and nothing is to be lost. */
  fresh: (turn) => {
    sh(`am force-stop ${APP}`);
    sh(`pm clear ${APP}`);
    sleep(4000);
    clearLog();
    sh(`am start -W -n ${APP}/.MainActivity`);
    tap('tour-skip-all', 60);
    const spot = find('tour-sample', 40);
    sleep(between(500, 2500));
    const { PROVOKE = '' } = process.env;
    const spawned = {
      busy: 'for i in 1 2 3 4 5 6; do timeout 5 sh -c "while :; do :; done" & done; wait',
      size: 'for i in $(seq 1 14); do wm size 1440x3060; sleep 0.15; wm size reset; sleep 0.15; done',
    }[PROVOKE];
    const provoking = spawned && spawn('adb', ['shell', spawned], { stdio: 'ignore' });
    if (PROVOKE === 'busy') sleep(400);
    sh(`input tap ${spot}`);
    const isThere = waitFor(() => log().some(isLost) || log().some(({ text }) => text.includes('[probe] tabs: on')), 40);
    sleep(7000);
    if (provoking) { provoking.kill(); sh('wm size reset'); }
    const lost = log().filter(isLost);
    const isWell = !lost.length && isThere && waitFor(isOnScreen, 12, 700);
    const most = Math.max(0, ...log().map(({ text }) => Number(text.match(/^Skipped (\d+) frames/)?.[1] ?? 0)));
    count(lost.length ? 'LOST' : isWell ? 'well' : 'NOT WELL');
    say(`first launch ${turn}: ${lost.length ? lost[0].text : isWell ? 'well' : 'NOT WELL'}, at most ${most} frames skipped at once`);
    if (!isWell) describe(lost.length ? 'the screen was lost' : 'the app is not on the screen');
  },
};

/** Nothing from outside: no new version of Penny is offered, and no dialog of Android's keeps a closed app alive. */
const prepare = () => {
  const rule = '! -o lo -m owner --uid-owner 10000-19999 -j REJECT';
  if (process.env.NET !== '1') say(`off the net: ${sh(`iptables -I OUTPUT ${rule} && ip6tables -I OUTPUT ${rule} && echo yes 2>&1`).trim().slice(0, 200)}`);
  sh('settings put global hide_error_dialogs 1');
  // It is read again when the configuration changes.
  sh('cmd uimode night yes');
  sleep(1500);
  sh('cmd uimode night no');
  sleep(3000);
  say(`dialogs of Android: ${sh('dumpsys activity | grep -i -m1 showDialogs').trim() || 'not told'}`);
};

const firstLaunch = () => {
  sh('logcat -G 16M');
  sh(`cmd notification allow_listener ${APP}/${APP}.PennyNotificationListenerService`);
  sh(`am start -W -n ${APP}/.MainActivity`);
  try {
    tap('tour-skip-all', 120);
    tap('tour-sample', 40);
    tap('getting-started-dismiss', 60);
  } catch (error) {
    describe(error.message);
    count('WRONG AT THE FIRST LAUNCH');
    // The accounts are there by now, so the next start is one like any other.
    start({ wait: false });
    tap('getting-started-dismiss', 60);
  }
  sleep(1500);
};

const main = () => {
  offer({});
  prepare();
  const server = CASE === 'update' && spawn(process.execPath, [__filename, 'serve'], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (server) adb('reverse', 'tcp:3737', 'tcp:3737');
  if (CASE === 'fresh') sh('logcat -G 16M');
  else firstLaunch();
  if (process.env.MOTION === '1') ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'].forEach((scale) => sh(`settings put global ${scale} 1`));
  const until = Date.now() + (MINUTES * 60000) / QUICK;
  try {
    for (let turn = Number(process.env.FROM || 0); Date.now() < until; turn += 1) {
      try { CASES[CASE](turn); } catch (error) { count('PROBE FAILED'); say(`turn ${turn} failed: ${error.message}`); describe(error.message); }
    }
  } finally {
    if (server) server.kill();
    const spread = (list) => {
      const sorted = [...list].sort((a, b) => a - b);
      return sorted.length ? `${sorted[Math.floor(sorted.length / 2)]} ms in the middle, ${sorted[0]} to ${sorted[sorted.length - 1]}` : 'none';
    };
    say(`SUMMARY ${CASE}, Android ${sh('getprop ro.build.version.sdk').trim()}: ${Object.entries(counts).map(([what, number]) => `${what} ${number}`).join(', ')}`);
    say(`SUMMARY    from the exception to the tabs: ${spread(times.back)}; a cold start: ${spread(times.start)}`);
  }
};

if (process.argv[2] === 'serve') serve();
else main();
