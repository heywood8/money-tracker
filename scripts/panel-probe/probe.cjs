#!/usr/bin/env node
// Temporary: finds out why the screenshot flow stops in the Settings panels, and goes before
// anything is merged. Replays those steps of the flow on an emulator until they stop, and then
// writes down in words what is on the screen: which elements there are, where Android really
// has each view, what the app's threads are doing and what the app logged on the way there.
const { execFileSync, spawn, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const { PNG } = require('pngjs');

const APP = 'com.heywood8.monkeep';
const { BUILD = 'new', FLOW = 'settings' } = process.env;
const LOAD = Number(process.env.LOAD ?? 0);
const MINUTES = Number(process.env.MINUTES ?? 32);
const QUICK = Number(process.env.PROBE_SPEED ?? 1); // the dry run with a fake adb does not wait
const STOPS = Number(process.env.STOPS ?? 5); // enough of them: a job's log can be read only when it has ended
const REPAIR = process.env.REPAIR === '1'; // the trial repair in reanimated.patch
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
/** What uiautomator itself says it left out: a child it did not get, or one that is not visible to the user. */
const printLeftOut = () => {
  const all = sh('logcat -d -v brief -s AccessibilityNodeInfoDumper').split('\n').filter((line) => /child/i.test(line));
  const pid = all.at(-1)?.match(/\(\s*(\d+)\)/)?.[1];
  const lines = all.filter((line) => line.match(/\(\s*(\d+)\)/)?.[1] === pid);
  say(`left out of that list: ${lines.length}`);
  lines.slice(0, 14).forEach((line) => say(`   ${line.slice(0, 700)}`));
};
const look = (when) => {
  const list = elements();
  const has = (id) => Boolean(list?.some((one) => one['resource-id'] === id));
  if (list) say(`${when}: ${list.length} elements, ${list.filter((one) => one.isOurs).length} of them the app's; back arrow ${has('settings-subpanel-back')}, list ${has('settings-language-row') || has('settings-reset-row')}, tab bar ${has('tab-Settings')}, category form ${list.some((one) => one.text === 'Cancel')}`);
  return list;
};

/** Every view of the app as Android has it: `cmd window dump-visible-window-views` is a zip of ViewHierarchyEncoder's streams. */
const decodeViews = (data) => {
  let at = 0;
  const value = () => {
    const kind = String.fromCharCode(data[at]); at += 1;
    const take = (size, reader) => { const got = data[reader](at); at += size; return got; };
    if (kind === 'Z') return take(1, 'readUInt8') === 1;
    if (kind === 'B') return take(1, 'readInt8');
    if (kind === 'S') return take(2, 'readInt16BE');
    if (kind === 'I') return take(4, 'readInt32BE');
    if (kind === 'J') return Number(take(8, 'readBigInt64BE'));
    if (kind === 'F') return take(4, 'readFloatBE');
    if (kind === 'D') return take(8, 'readDoubleBE');
    if (kind === 'R') { const size = take(2, 'readUInt16BE'); at += size; return data.toString('utf8', at - size, at); }
    if (kind === 'M') { const map = new Map(); for (let key = value(); key !== 0; key = value()) map.set(key, value()); return map; }
    throw new Error(`unknown sign ${JSON.stringify(kind)} at ${at}`);
  };
  const root = value();
  const names = value();
  return { root, names };
};
const printViews = () => {
  const folder = 'probe-views';
  fs.rmSync(folder, { recursive: true, force: true });
  fs.mkdirSync(folder);
  try {
    fs.writeFileSync(`${folder}/views.zip`, adb('exec-out', 'cmd', 'window', 'dump-visible-window-views'));
    execFileSync('unzip', ['-q', '-o', 'views.zip'], { cwd: folder, stdio: 'pipe' });
  } catch (error) { say(`no dump of the views: ${String(error.stderr || error.message).slice(0, 200)}`); return; }
  const files = filesUnder(folder).filter((file) => !file.endsWith('views.zip'));
  say(`windows on the screen: ${files.map((file) => path.relative(folder, file)).join(', ')}`);
  let printed = 0;
  files.filter((file) => file.includes(APP)).forEach((file) => {
    const data = fs.readFileSync(file);
    try {
      const { root, names } = decodeViews(data);
      say(`   what is known of a view: ${[...names.values()].filter((name) => /access|visib|alpha|clip|scroll/i.test(String(name))).join(', ')}`);
      // The table holds the names in their place, under the numbers the views use.
      const nameOfKey = (key) => names.get(key);
      const walk = (view, depth, chain) => {
        const own = {}; const children = [];
        view.forEach((got, key) => {
          const name = nameOfKey(key);
          if (got instanceof Map) children.push(got); else own[name] = got;
        });
        const odd = [
          own['drawing:translationX'] ? `translationX ${own['drawing:translationX']}` : '',
          own['drawing:translationY'] ? `translationY ${own['drawing:translationY']}` : '',
          own['drawing:alpha'] !== undefined && own['drawing:alpha'] !== 1 ? `alpha ${own['drawing:alpha']}` : '',
          own['misc:visibility'] ? `visibility ${own['misc:visibility']}` : '',
          own['layout:width'] === 0 || own['layout:height'] === 0 ? 'no size' : '',
          own['accessibility:importantForAccessibility'] ? `important for accessibility ${own['accessibility:importantForAccessibility']}` : '',
          own['drawing:transitionAlpha'] !== undefined && own['drawing:transitionAlpha'] !== 1 ? `transition alpha ${own['drawing:transitionAlpha']}` : '',
          own['layout:scrollX'] || own['scrolling:scrollX'] ? `scrolled ${own['layout:scrollX'] ?? own['scrolling:scrollX']}` : '',
        ].filter(Boolean).join(', ');
        const line = `${String(own['meta:__name__']).split('.').pop()} #${own.id} at ${own['layout:left']},${own['layout:top']} ${own['layout:width']}x${own['layout:height']}${odd ? ` *** ${odd}` : ''}, ${children.length} inside`;
        const isBig = own['layout:width'] > 1000 && own['layout:height'] > 900;
        if ((isBig || (odd && depth < 34)) && (printed += 1) <= 160) say(`   ${String(depth).padStart(2)} ${' '.repeat(Math.min(depth, 30))}${line}`);
        children.forEach((child) => walk(child, depth + 1, [...chain, own]));
      };
      walk(root, 0, []);
    } catch (error) { say(`   cannot read ${file} (${data.length} bytes, begins ${JSON.stringify(data.toString('latin1', 0, 60))}): ${error.message}`); }
  });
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
  say(`the log of the last 75 s: ${late.length} lines${late.length > 600 ? ', the last 600 of them' : ''}`);
  late.slice(-600).forEach((line) => console.log(`LOG | ${logLine(line)}`));
};

/** What else the app's process wrote, and what the system did with it: relaunches, configurations, deaths. */
const printSystemLog = () => {
  const pid = sh(`pidof ${APP}`).trim().split(' ')[0];
  const isOdd = (line) => !/ (ReactNativeJS|PennyTrace) *:/.test(line);
  const own = /^\d+$/.test(pid) ? sh(`logcat -d -v threadtime --pid=${pid}`).split('\n').filter((line) => /^\d\d-\d\d /.test(line)).filter(isOdd) : [];
  // An exception outside JavaScript: React Native takes the whole screen down and Expo drops the exception.
  const told = own.filter((line) => / [WE] /.test(line) && /BridgelessReact|ReactHost|MountItem|SurfaceMounting|FabricUI|ReactNoCrash|SoftException|Exception|Error|\tat |: at |Caused by|surface/i.test(line));
  say(`other lines of the app's process: ${own.length}, ${told.length} of them about errors or the React host`);
  told.slice(0, 260).forEach((line) => console.log(`TOLD | ${line.slice(6, 420)}`));
  own.slice(-90).forEach((line) => console.log(`OWN | ${line.slice(6, 330)}`));
  const events = sh('logcat -d -b events -v threadtime').split('\n').filter((line) => /configuration_changed|wm_relaunch|wm_on_|wm_destroy|wm_finish|wm_create|wm_restart|am_proc_|am_kill|am_crash|am_anr|am_low_memory|am_wtf|am_mem/.test(line));
  say(`events of the system: ${events.length}`);
  events.slice(-70).forEach((line) => console.log(`EVENT | ${line.slice(6, 260)}`));
  sh('dumpsys activity activities').split('\n').filter((line) => /monkeep|ResumedActivity|LastReportedConfig|relaunch/i.test(line)).slice(0, 16).forEach((line) => say(`   activity: ${line.trim().slice(0, 300)}`));
};

/** What became of the position of every panel opened in the round, from React's first render of it to Android's view. */
const printPositions = (isFirst) => {
  const panels = new Map();
  sh('logcat -d -v threadtime -s ReactNativeJS PennyTrace').split('\n').filter((line) => /^\d\d-\d\d /.test(line)).forEach((line) => {
    const [h, m, s] = line.slice(6, 18).split(':').map(Number);
    const time = (h * 3600 + m * 60 + s) * 1000;
    const text = line.slice(line.indexOf(': ') + 2);
    const tag = text.match(/tag=(\d+)/)?.[1];
    const mounted = text.match(/^\[probe\] mounted (.*(?:panel|form).*) tag=/);
    if (mounted) panels.set(tag, { name: mounted[1], start: time, events: [] });
    const panel = panels.get(tag);
    if (!panel) return;
    const what = text.match(/^\s*\d+ (create|insert|update|remove|delete) /)?.[1]
      ?? text.match(/^(value|settled|changed since|dropped)/)?.[1]
      ?? text.match(/^\[probe\] (mounted|handed to React|unmounted)/)?.[1] ?? '?';
    const x = text.match(/"translateX":(-?[\d.]+)/)?.[1];
    panel.events.push({ at: Math.round(time - panel.start), what, x: x === undefined ? null : Math.round(Number(x)), isPutOff: text.endsWith(' put off') });
  });
  if (!panels.size) return;
  const told = [...panels].map(([tag, panel]) => {
    const of = (what) => panel.events.find((event) => event.what === what);
    const drawn = of('mounted')?.x; const created = of('create')?.x;
    // An update after the creation, or the creation itself if it says what was drawn ahead.
    const rest = panel.events.find((event) => event.x === 0 && (event.what === 'update' || (event.what === 'create' && drawn === 0)));
    return { tag, panel, isRecreated: created !== undefined && created !== null && created !== drawn, restAt: rest?.at ?? Infinity };
  });
  const recreated = told.filter((one) => one.isRecreated);
  const slow = told.filter((one) => one.restAt > 400);
  say(`positions: ${told.length} openings, ${recreated.length} created elsewhere than drawn ahead, ${slow.length} not at rest within 400 ms`);
  const shown = told.filter((one) => one.isRecreated || one.restAt > 400).slice(0, 6);
  (isFirst ? [...told.slice(0, 2), ...shown] : shown).forEach(({ tag, panel, restAt }) => say(`   ${panel.name} #${tag}, at rest after ${restAt} ms: ${panel.events.slice(0, 26)
    .map(({ at, what, x, isPutOff }) => `+${at} ${what}${x === null ? '' : ` ${x}`}${isPutOff ? ' (put off)' : ''}`).join('; ')}`));
};

/** How often an older tree was drawn over a newer one in the round, and what that looked like. */
const printOvertaken = () => {
  const lines = sh('logcat -d -v threadtime -s ReactNativeJS PennyTrace').split('\n').filter((line) => /^\d\d-\d\d /.test(line));
  const found = lines.flatMap((line, index) => (line.includes('OVERTAKEN') ? [index] : []));
  say(`an older tree over a newer one: ${found.length} times; behind: ${lines.filter((line) => line.includes('BEHIND')).length} times`);
  found.slice(0, 2).forEach((index) => lines.slice(Math.max(0, index - 50), index + 30).forEach((line) => console.log(`LOG | ${logLine(line)}`)));
};

const describeStop = () => {
  say(`focus: ${sh('dumpsys window | grep -E "mCurrentFocus|mFocusedApp"').trim().replace(/\s*\n\s*/g, ' | ')}`);
  const list = look('at once');
  if (list) printElements(list);
  printLeftOut();
  compareWithPictures();
  printViews();
  sh('dumpsys accessibility').split('\n').filter((line) => /Service|Window\[|window|enabled|ui automation/i.test(line)).slice(0, 40).forEach((line) => say(`   accessibility: ${line.trim().slice(0, 260)}`));
  printThreads();
  printLog();
  printSystemLog();
  sleep(5000); look('5 s later');
  sleep(25000); look('30 s later');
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
  sh(`setprop debug.penny.repair ${REPAIR ? 1 : 0}`);
  sh(`am start -n ${APP}/.MainActivity`);
  const start = maestro('probe-start.yaml');
  if (!start.isDone) { start.steps.slice(-15).forEach((line) => say(line)); describeStop(); throw new Error('the first launch did not get through'); }
};

const main = () => {
  firstLaunch();
  const load = Array.from({ length: LOAD }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' }));
  const until = Date.now() + (MINUTES * 60000) / QUICK;
  const seen = { rounds: 0, panels: 0, stops: [], late: [] };
  try {
    while (Date.now() < until) {
      seen.rounds += 1;
      sh('logcat -c');
      const { isDone, steps } = maestro('probe-round.yaml');
      const missing = missingPanels();
      const opened = Object.keys(pictures()).filter((name) => PANELS.test(name)).length;
      seen.panels += opened;
      seen.late.push(...missing);
      say(`round ${seen.rounds}: ${isDone ? 'through' : 'STOPPED'}, ${opened} panels${missing.length ? `, NOT ON THE PICTURE: ${missing.join(', ')}` : ''}`);
      printPositions(seen.rounds === 1);
      printOvertaken();
      if (isDone) continue;
      const failed = steps.filter((line) => /FAILED|not found|not visible|Exception|Unable/i.test(line)).slice(0, 4);
      seen.stops.push(failed[0] ?? 'no reason given');
      steps.slice(-14).forEach((line) => say(`   maestro: ${line.slice(0, 200)}`));
      describeStop();
      if (seen.stops.length >= STOPS) break;
      restart();
    }
  } finally {
    load.forEach((one) => one.kill('SIGKILL'));
    say(`SUMMARY ${BUILD} ${FLOW} load ${LOAD}${REPAIR ? ', repairing' : ''}: ${seen.stops.length} stops in ${seen.rounds} rounds, ${seen.late.length} of ${seen.panels} panels not on their picture`);
    seen.stops.forEach((stop) => say(`SUMMARY    stopped at: ${stop}`));
    if (seen.late.length) say(`SUMMARY    late: ${seen.late.join(', ')}`);
  }
};

module.exports = { decodeViews, describeStop, elements, firstLaunch, logLine, restart, say, sh, sleep };
if (require.main === module) main();
