#!/usr/bin/env node
// Temporary, gone before anything is merged: makes Penny lose its screen on an emulator, in the ways
// named below, and looks whether it comes back by itself, closes, or stays empty.
const { execFileSync } = require('node:child_process');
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
const pidOf = () => sh(`pidof ${APP}`).trim().split(' ')[0];
const parse = (text) => text.split('\n').flatMap((line) => {
  const [, time, thread, tag, words] = line.match(/^\d\d-\d\d (\d\d:\d\d:\d\d\.\d{3}) +\d+ +(\d+) \w ([^:]*?) *: (.*)$/) ?? [];
  return time ? [{ at: inDay(time), thread, tag, text: words, line: line.slice(6) }] : [];
});
const clearLog = () => { if (/failed/i.test(sh('logcat -b all -c 2>&1'))) { sleep(500); sh('logcat -b all -c'); } };
const log = () => parse(sh('logcat -d -v threadtime -s ReactNativeJS PennyProbe AndroidRuntime'));
const crash = () => parse(sh('logcat -d -b crash -v threadtime'));
/** "main: java.lang.IllegalStateException: forced …", for each time the process went down. */
const crashes = () => {
  const lines = crash();
  return lines.flatMap(({ text }, index) => (text.startsWith('FATAL EXCEPTION') ? [`${text.slice(17)}: ${(lines[index + 2]?.text ?? '').slice(0, 130)}`] : []));
};

const elements = () => {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (/dumped to/i.test(sh('uiautomator dump /sdcard/ui.xml 2>&1'))) {
      return [...sh('cat /sdcard/ui.xml').matchAll(/<node ([^>]*?)\/?>/g)]
        .map(([, text]) => Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value])))
        .filter((one) => one.package === APP);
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
const isOnScreen = () => { const list = elements(); return list.length >= 14 && has(list, 'tab-Operations'); };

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
  sh('logcat -d -b events -v threadtime').split('\n').filter((line) => /wm_relaunch|wm_on_|wm_destroy|wm_finish|wm_create|wm_restart|am_proc_|am_kill|am_crash|am_anr/.test(line)).slice(-50)
    .forEach((line) => console.log(`EVENT | ${line.slice(6, 240)}`));
};

// ---- the app

const counts = {};
const count = (what, by = 1) => { counts[what] = (counts[what] ?? 0) + by; };
const times = { back: [], start: [] };

/** The first seconds after the content has come belong to expo-updates. */
const leaveFirstSeconds = (shownAt) => sleep(11500 - (phoneTime() - shownAt));
const start = ({ wait = true } = {}) => {
  sh(`am force-stop ${APP}`);
  sleep(1000);
  clearLog();
  const from = phoneTime();
  sh(`am start -W -n ${APP}/.MainActivity`);
  const shown = waitFor(() => log().find(({ text }) => text.includes('[probe] tabs: on')), 60);
  if (!shown) { describe('the app does not start'); throw new Error('the app does not start'); }
  times.start.push(shown.at - from);
  if (wait) leaveFirstSeconds(shown.at);
  return shown.at;
};
const ask = (what, { times: number = 1, gap = 0 } = {}) =>
  sh(`am broadcast -f 0x10000020 -n ${APP}/expo.modules.pennyrecovery.ProbeReceiver --es do ${what} --ei times ${number} --ei gap ${gap}`);

/** Waits for what becomes of the app after the screen was lost: back, closed or neither. */
const watch = (pid, seconds = 25) => {
  let lines = [];
  const what = waitFor(() => {
    lines = log();
    const lost = lines.find(({ text }) => text.startsWith('lost:'));
    const back = lost && lines.find(({ at, text }) => at >= lost.at && text.includes('[probe] tabs: on'));
    if (back) return { is: 'back', took: back.at - lost.at };
    return pidOf() === pid ? null : { is: 'closed' };
  }, seconds, 250) ?? { is: 'neither' };
  return { ...what, lines, restarts: lines.filter(({ text }) => text.startsWith('restart:')).length };
};

/** Whether the app that came back is all there: its screen, an answer to a tap, the report. */
const wrongAfterReturn = (pid, { reports = 1 } = {}) => {
  const wrong = [];
  if (!waitFor(isOnScreen, 8, 700)) wrong.push('the screen is empty');
  tap('tab-Settings');
  if (!waitFor(() => log().some(({ text }) => text.includes('[probe] tabs: on Settings')), 8)) wrong.push('no answer to a tap');
  else if (!waitFor(() => has(elements(), 'settings-language-row'), 8, 700)) wrong.push('Settings are empty');
  tap('tab-Operations');
  if (!waitFor(() => has(elements(), 'operation-item-0'), 8, 700)) wrong.push('no operations');
  const told = log().filter(({ text }) => text.includes('[recovery] the screen was lost and is back')).length;
  if (told !== reports) wrong.push(`told of ${told} returns, not of ${reports}`);
  if (pidOf() !== pid) wrong.push('the process is another one');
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
const loseOnce = (label, how, { reports = 1, ...options } = {}) => {
  const pid = pidOf();
  clearLog();
  ask(how, options);
  const { is, took, restarts, lines } = watch(pid);
  const wrong = is === 'back' ? wrongAfterReturn(pid, { reports }) : [];
  if (is === 'back' && restarts !== 1) wrong.push(`${restarts} restarts`);
  count(wrong.length ? 'WRONG' : is);
  if (is === 'back') times.back.push(took);
  const lost = lines.filter(({ text }) => text.startsWith('lost:'));
  say(`${label}, ${how}: ${is}${took ? ` in ${took} ms` : ''}${lost.length > 1 ? `, after ${lost.length} exceptions` : ''}${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ''}`);
  if (wrong.length || is === 'neither') describe(wrong.join('; ') || is);
  return { is, wrong, pid };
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
    ask(how);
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
    if (turn === 0) { sleep(3000); printReports(); }
  },

  /** One process, a loss every minute. */
  soak: (turn) => {
    if (turn === 0) start();
    const { is } = loseOnce(`loss ${turn + 1} of one process`, HOW[turn % HOW.length]);
    const from = phoneTime();
    const memory = sh(`dumpsys meminfo ${APP}`);
    const read = (name) => memory.match(new RegExp(`${name}:?\\s+(\\d+)`))?.[1] ?? '?';
    say(`   memory: ${Math.round(Number(read('TOTAL')) / 1024)} MB, Activities ${read('Activities')}, Views ${read('Views')}, ViewRootImpl ${read('ViewRootImpl')}, threads ${sh(`ls /proc/${pidOf()}/task`).trim().split(/\s+/).length}`);
    if (is !== 'back') { start(); return; }
    sleep(62000 - (phoneTime() - from));
  },

  /** A second one soon after: starting again has not helped. */
  again: (turn) => {
    start();
    const how = HOW[turn % HOW.length];
    const first = loseOnce('the first', how);
    if (first.is !== 'back') return;
    sleep(between(0, turn % 2 ? 40000 : 5000));
    clearLog();
    ask(how);
    const { is } = watch(first.pid, 15);
    const why = crashes();
    const isRight = is === 'closed' && why.length === 1 && /^main: .*forced/.test(why[0]);
    count(isRight ? 'closed at the second' : 'WRONG');
    say(`   the second soon after: ${is}, ${why.join('; ') || 'no crash on record'}; on the screen: ${sh('dumpsys window | grep mCurrentFocus').trim().slice(0, 120)}`);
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
    const shownAt = start({ wait: false });
    sleep(between(0, 8000));
    const age = phoneTime() - shownAt;
    const pid = pidOf();
    clearLog();
    const how = HOW[turn % HOW.length];
    ask(how);
    const { is, restarts } = watch(pid, 25);
    const why = crashes();
    const isRight = is === 'closed' && restarts === 0;
    count(isRight ? 'closed' : 'WRONG');
    say(`${age} ms after the start, ${how}: ${is}, ${why.join('; ') || 'no crash on record'}`);
    if (!isRight) describe(`${is}, ${restarts} restarts`);
    start({ wait: false });
    if (!waitFor(isOnScreen, 8, 700)) { count('WRONG'); describe('empty after the next start'); }
  },

  /** Out of sight, and opened again at once, a little later or after the return is over. */
  background: (turn) => {
    start();
    sh('input keyevent KEYCODE_HOME');
    sleep(between(100, 3000));
    const pid = pidOf();
    clearLog();
    const how = HOW[turn % HOW.length];
    ask(how);
    const away = [0, 400, 1500, 6000][turn % 4];
    sleep(away);
    sh(`am start -a android.intent.action.MAIN -c android.intent.category.LAUNCHER -n ${APP}/.MainActivity`);
    const { is, took } = watch(pid);
    const wrong = is === 'back' ? wrongAfterReturn(pid) : [is];
    count(wrong.length ? 'WRONG' : 'back');
    if (took) times.back.push(took);
    say(`lost in the background, ${how}, opened ${away} ms later: ${is}${took ? ` in ${took} ms` : ''}${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ''}`);
    if (wrong.length) describe(wrong.join('; '));
  },

  /** The settings of a widget are a window of their own, over the app's. */
  widget: (turn) => {
    sh(`appwidget grantbind --package ${APP} --user 0`);
    start();
    ask('widget');
    if (!waitFor(() => has(elements(), 'widget-forecast-cancel'), 20, 700)) { count('NO WIDGET SETTINGS'); describe('the settings of the widget did not open'); return; }
    const pid = pidOf();
    clearLog();
    const how = HOW[turn % HOW.length];
    ask(how);
    const restart = waitFor(() => log().find(({ text }) => text.startsWith('restart:')), 10);
    sleep(4000);
    const isBack = waitFor(() => has(elements(), 'widget-forecast-cancel'), 15, 700);
    sh('input keyevent KEYCODE_BACK');
    const isUnder = waitFor(isOnScreen, 12, 700);
    const wrong = [!isBack && 'the settings of the widget are empty', !isUnder && 'the app under them is empty', pidOf() !== pid && 'the process is another one', ...crashes()].filter(Boolean);
    count(wrong.length ? 'WRONG' : 'back');
    say(`two windows, ${how}: ${restart?.text ?? 'NO RESTART'}${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ', both are back'}`);
    if (wrong.length) describe(wrong.join('; '));
  },

  /** No window at all, as for a bank notification; opened afterwards. */
  headless: (turn) => {
    sh(`am force-stop ${APP}`);
    sleep(1000);
    clearLog();
    ask('start');
    sleep(6000);
    const how = ['ui', 'module', 'thread', 'js'][turn % 4];
    const pid = pidOf();
    ask(how);
    sleep([1000, 7000][turn % 2]);
    const is = pidOf() === pid ? 'alive' : 'closed';
    const why = crashes();
    clearLog();
    sh(`am start -W -n ${APP}/.MainActivity`);
    const isBack = waitFor(isOnScreen, 40, 700);
    sleep(12000);
    const isStill = waitFor(isOnScreen, 8, 700);
    const wrong = [!isBack && 'empty when opened', !isStill && 'gone 12 s later', ...crashes()].filter(Boolean);
    count(wrong.length ? 'WRONG' : 'opens');
    say(`without a window, ${how}: the process is ${is} (${why.join('; ') || 'no crash on record'}), then ${wrong.length ? `WRONG: ${wrong.join('; ')}` : 'opens as ever'}`);
    if (wrong.length) describe(wrong.join('; '));
  },

  /** What the user sees meanwhile: pictures taken on the phone, a few a second. */
  look: (turn) => {
    start();
    const before = screen();
    clearLog();
    sh('rm -f /data/local/tmp/look-*');
    const taking = 'for i in 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25; do date +%H:%M:%S.%N >> /data/local/tmp/look-times; screencap -p /data/local/tmp/look-$i.png; done';
    const spawned = require('node:child_process').spawn('adb', ['shell', taking], { stdio: 'ignore' });
    ask(HOW[turn % HOW.length]);
    waitFor(() => /look-25/.test(sh('ls /data/local/tmp/ | grep look-25')), 40, 1000);
    sleep(1500);
    spawned.kill();
    const lost = log().find(({ text }) => text.startsWith('lost:'));
    const moments = sh('cat /data/local/tmp/look-times').trim().split('\n').map((line) => inDay(line.slice(0, 12)) - (lost?.at ?? 0));
    say(`before: ${percent(before.share)} ${before.colour}, ${before.colours} colours`);
    moments.forEach((moment, index) => {
      let seen;
      try { seen = mostOfOneColour(PNG.sync.read(adb('exec-out', 'cat', `/data/local/tmp/look-${10 + index}.png`))); } catch { return; }
      say(`   ${moment} ms: ${percent(seen.share)} ${seen.colour}, ${seen.colours} colours`);
    });
    log().filter(({ at }) => at >= (lost?.at ?? 0)).slice(0, 14).forEach(({ at, text }) => say(`   ${at - lost.at} ms: ${text.slice(0, 110)}`));
    count('looked');
  },

  /** The fault itself: Reanimated without the patch, its thread held up (stall.patch). */
  real: () => {
    start();
    sh('setprop debug.penny.stall_ui 40');
    tap('tab-Settings');
    sleep(1500);
    const panels = ['language', 'privacy', 'appearance', 'graphs'];
    ['settings-subpanel-back', ...panels.map((panel) => `settings-${panel}-row`)].slice(1).forEach((id) => find(id));
    tap('settings-language-row');
    sleep(1500);
    find('settings-subpanel-back');
    const pid = pidOf();
    clearLog();
    let rounds = 0;
    tap('settings-subpanel-back');
    while (rounds < 30 && !log().some(({ text }) => text.startsWith('lost:'))) {
      rounds += 1;
      sleep(1000);
      if (log().some(({ text }) => text.startsWith('lost:'))) break;
      tap(`settings-${panels[rounds % panels.length]}-row`);
      sleep(1100);
      tap('settings-subpanel-back');
    }
    sh('setprop debug.penny.stall_ui 0');
    const { is, took, lines, restarts } = watch(pid);
    const lost = lines.filter(({ text }) => text.startsWith('lost:'));
    if (!lost.length) { count('not lost'); say(`${rounds + 1} closings and nothing lost`); return; }
    const wrong = is === 'back' ? wrongAfterReturn(pid) : [is];
    count(wrong.length ? 'WRONG' : 'back');
    if (took) times.back.push(took);
    say(`closing ${rounds + 1}: ${lost[0].text.slice(0, 190)}; ${is}${took ? ` in ${took} ms` : ''}, ${lost.length} exceptions, ${restarts} restarts${wrong.length ? `, WRONG: ${wrong.join('; ')}` : ''}`);
    if (wrong.length) describe(wrong.join('; '));
  },
};

const firstLaunch = () => {
  sh('logcat -G 16M');
  sh(`am start -W -n ${APP}/.MainActivity`);
  try {
    tap('tour-skip-all', 120);
    tap('tour-sample', 40);
    tap('getting-started-dismiss', 60);
  } catch (error) { describe(error.message); throw error; }
  sleep(1500);
};

const main = () => {
  firstLaunch();
  if (process.env.MOTION === '1') ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'].forEach((scale) => sh(`settings put global ${scale} 1`));
  const until = Date.now() + (MINUTES * 60000) / QUICK;
  try {
    for (let turn = Number(process.env.FROM || 0); Date.now() < until; turn += 1) {
      try { CASES[CASE](turn); } catch (error) { count('PROBE FAILED'); say(`turn ${turn} failed: ${error.message}`); describe(error.message); }
    }
  } finally {
    const spread = (list) => {
      const sorted = [...list].sort((a, b) => a - b);
      return sorted.length ? `${sorted[Math.floor(sorted.length / 2)]} ms in the middle, ${sorted[0]} to ${sorted[sorted.length - 1]}` : 'none';
    };
    say(`SUMMARY ${CASE}, Android ${sh('getprop ro.build.version.sdk').trim()}: ${Object.entries(counts).map(([what, number]) => `${what} ${number}`).join(', ')}`);
    say(`SUMMARY    from the exception to the tabs: ${spread(times.back)}; a cold start: ${spread(times.start)}`);
  }
};

main();
