#!/usr/bin/env node
// Temporary, like probe.cjs: makes Android create the app's activity anew, by the changes of
// configuration that the app does not take itself, and looks whether the app comes back.
const { execFileSync, spawn } = require('node:child_process');
const { PNG } = require('pngjs');
const { describeStop, elements, firstLaunch, LEVELS, logLine, nameOfLevel, restart, say, setLevel, sh, sleep } = require('./probe.cjs');

const APP = 'com.heywood8.monkeep';

const { STALL_UI = '0', STALL_JS = '0' } = process.env;
const MINUTES = Number(process.env.MINUTES ?? 13);
const LOAD = Number(process.env.LOAD ?? 0);
const QUICK = Number(process.env.PROBE_SPEED ?? 1);

const picture = () => PNG.sync.read(execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
/** The share of the most common colour: near 1 on an empty page. */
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
  return Math.max(...seen.values()) / all;
};
const eventsSince = (mark) => sh('logcat -d -b events -v threadtime').split('\n').filter((line) => line.slice(6, 18) > mark && /configuration_changed|wm_relaunch|wm_on_(create|destroy|resume)|wm_destroy|am_proc_died/.test(line));
const now = () => sh("date '+%H:%M:%S.000'").trim();

/** Where on the screen a picture differs from a good one: the height in 26 bands, the width in 6. */
const tellDifference = (one, good) => {
  const bands = [];
  for (let band = 0; band < 26; band += 1) {
    const cells = Array.from({ length: 6 }, (_, column) => {
      let changed = 0; let looked = 0;
      for (let y = Math.floor((band * one.height) / 26); y < ((band + 1) * one.height) / 26; y += 6) {
        for (let x = Math.floor((column * one.width) / 6); x < ((column + 1) * one.width) / 6; x += 6) {
          const at = (y * one.width + x) * 4;
          looked += 1;
          if ([0, 1, 2].some((channel) => Math.abs(one.data[at + channel] - good.data[at + channel]) > 24)) changed += 1;
        }
      }
      return Math.round((changed / looked) * 100);
    });
    if (cells.some((cell) => cell > 0)) bands.push(`${Math.round((band * 100) / 26)}%: ${cells.join(' ')}`);
  }
  say(`against a good picture, percent of the points that differ, by height and six columns: ${bands.join(' | ') || 'the same'}`);
};

/** What the app itself holds: its window's root and the views in it, with V or I or G for visible, invisible, gone. */
const tellViews = (howMany) => {
  const lines = sh(`dumpsys activity ${APP}/.MainActivity`).split('\n');
  const from = lines.findIndex((line) => /View Hierarchy/.test(line));
  const root = lines.findIndex((line) => /ViewRoot:/.test(line));
  if (root >= 0) lines.slice(root, Math.min(from < 0 ? root + 40 : from, root + 46)).forEach((line) => console.log(`ROOT | ${line.slice(0, 200)}`));
  const views = from < 0 ? [] : lines.slice(from + 1).filter((line) => /[{@]/.test(line));
  say(`views of the app by its own list: ${views.length}`);
  views.slice(0, howMany).forEach((line) => console.log(`VIEW | ${line.slice(4, 190)}`));
  sh(`dumpsys window windows | grep -A60 "Window #.*${APP}"`).split('\n').filter((line) => /mHasSurface|isOnScreen|isVisible|mDrawState|mViewVisibility|mSurface=|Surface:|shown=|mAnimatingExit|Requested|mGlobalConfiguration|mLastFreezeDuration/.test(line))
    .slice(0, 14).forEach((line) => console.log(`WINDOW | ${line.trim().slice(0, 200)}`));
};

/** The app's own lines since a moment, without the long lists of properties. */
const tellTrace = (mark, howMany) => {
  const all = sh("logcat -d -v threadtime -s ReactNativeJS PennyTrace ReactNative unknown:BridgelessReact unknown:SurfaceMountingManager unknown:MountItemDispatcher unknown:IntBufferBatchMountItem AndroidRuntime")
    .split('\n').filter((line) => /^\d\d-\d\d /.test(line));
  // Not by the time alone: the clock is set back when the emulator is made ready.
  const before = all.findLastIndex((line) => line.slice(6, 18) < mark || line.slice(6, 18) > `${mark.slice(0, 3)}${String(Number(mark.slice(3, 5)) + 2).padStart(2, '0')}`);
  const lines = all.slice(before + 1);
  const told = lines.filter((line) => !/ (update|create) tag=|value tag=|dropped from the registry|settled, to React|handed to React|\[nav\]|outcome|fromStrip|not the turn/.test(line) && !(/ (insert|remove|delete) tag=/.test(line) && !/ in=\d*1 /.test(line)));
  say(`the app's lines since the change: ${lines.length}, ${told.length} without the lists`);
  told.slice(0, howMany).forEach((line) => console.log(`TRACE | ${logLine(line).slice(0, 210)}`));
};

const overlays = () => sh('cmd overlay list android').split('\n').map((line) => line.match(/^\[( |x)\] (\S+)/)).filter(Boolean).map(([, state, name]) => ({ isOn: state === 'x', name }));
const main = () => {
  firstLaunch();
  const known = overlays();
  say(`overlays of the system: ${known.map(({ isOn, name }) => `${isOn ? '+' : '-'}${name.replace('com.android.', '')}`).join(' ')}`);
  const corner = known.find(({ name }) => /cutout.*(corner|double|tall|hole)/.test(name))?.name;
  const changes = [
    ['the size of the font', (turn) => `settings put system font_scale ${turn % 2 ? '1.0' : '1.15'}`],
    ['the density', (turn) => `wm density ${turn % 2 ? 'reset' : '540'}`],
    ['an overlay of the system', (turn) => `cmd overlay ${turn % 2 ? 'disable' : 'enable'} ${corner}`],
    ['the bold font', (turn) => `settings put secure font_weight_adjustment ${turn % 2 ? '0' : '300'}`],
  ];
  const seen = Object.fromEntries(LEVELS.map((level) => [nameOfLevel(level), { done: 0, relaunched: 0, empty: 0, hidden: 0 }]));
  const good = {};
  const shownGood = new Set();
  const load = Array.from({ length: LOAD }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' }));
  sh(`setprop debug.penny.stall_ui ${STALL_UI}`);
  sh(`setprop debug.penny.stall_js ${STALL_JS}`);
  const until = Date.now() + (MINUTES * 60000) / QUICK;
  let described = 0;
  try {
    for (let turn = 0; Date.now() < until; turn += 1) {
      // Two turns each: every change is made and taken back at every level of the fix.
      const level = LEVELS[Math.floor(turn / 2) % LEVELS.length];
      const fix = nameOfLevel(level);
      setLevel(level);
      for (const [name, command] of changes) {
        const mark = now();
        const answer = sh(command(turn)).trim();
        sleep(9000);
        const events = eventsSince(mark);
        const list = elements() ?? [];
        const ours = list.filter((one) => one.isOurs).length;
        const png = picture();
        const share = mostOfOneColour(png);
        const isBad = ours < 14;
        // Two different things: nothing on the screen, and a picture whose views a screen reader does not get.
        const isEmpty = isBad && share > 0.9;
        const place = `${name}, ${turn % 2}`;
        const isRelaunched = events.some((line) => /wm_relaunch|wm_on_create/.test(line));
        seen[fix].done += 1;
        seen[fix].relaunched += isRelaunched ? 1 : 0;
        seen[fix].empty += isEmpty ? 1 : 0;
        seen[fix].hidden += isBad && !isEmpty ? 1 : 0;
        say(`${fix}, ${name}, turn ${turn}: ${isRelaunched ? 'relaunched' : 'not relaunched'}, ${ours} elements of the app, ${(share * 100).toFixed(1)}% of one colour${isEmpty ? ', EMPTY' : ''}${isBad && !isEmpty ? ', NO ELEMENTS' : ''}${answer ? ` (${answer.slice(0, 100)})` : ''}`);
        if (isBad) {
          if (described < 3) {
            described += 1;
            if (good[place]) tellDifference(png, good[place]);
            tellViews(70);
            tellTrace(mark, 260);
            sleep(4000);
            say(`4 s later: ${(elements() ?? []).filter((one) => one.isOurs).length} elements of the app`);
            sh('input swipe 720 1500 720 1300 300');
            sleep(2500);
            say(`after a swipe: ${(elements() ?? []).filter((one) => one.isOurs).length} elements of the app, ${(mostOfOneColour(picture()) * 100).toFixed(1)}% of one colour`);
            describeStop();
          }
          restart();
        } else {
          good[place] ??= png;
          if (!shownGood.has(fix)) { shownGood.add(fix); say('and this is a good one:'); tellViews(26); tellTrace(mark, 120); }
        }
      }
    }
  } finally {
    load.forEach((one) => one.kill('SIGKILL'));
    Object.entries(seen).forEach(([name, one]) => say(`SUMMARY relaunch, UI thread stalls ${STALL_UI} ms, JS thread ${STALL_JS} ms, load ${LOAD}, ${name}: ${one.empty} EMPTY SCREENS and ${one.hidden} WITHOUT ELEMENTS, relaunched ${one.relaunched} of ${one.done}`));
  }
};

main();
