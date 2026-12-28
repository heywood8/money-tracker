#!/usr/bin/env node
// Temporary, like probe.cjs: makes Android create the app's activity anew, by the changes of
// configuration that the app does not take itself, and looks whether the app comes back.
const { execFileSync } = require('node:child_process');
const { PNG } = require('pngjs');
const { describeStop, elements, firstLaunch, LEVELS, nameOfLevel, restart, say, setLevel, sh, sleep } = require('./probe.cjs');

const { STALL_UI = '0', STALL_JS = '0' } = process.env;
const MINUTES = Number(process.env.MINUTES ?? 13);
const QUICK = Number(process.env.PROBE_SPEED ?? 1);

/** The share of the most common colour: near 1 on an empty page. */
const mostOfOneColour = () => {
  const png = PNG.sync.read(execFileSync('adb', ['exec-out', 'screencap', '-p'], { maxBuffer: 1 << 28 }));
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
  const seen = Object.fromEntries(LEVELS.map((level) => [nameOfLevel(level), { done: 0, relaunched: 0, empty: 0 }]));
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
        const share = mostOfOneColour();
        const isEmpty = ours < 14;
        const isRelaunched = events.some((line) => /wm_relaunch|wm_on_create/.test(line));
        seen[fix].done += 1;
        seen[fix].relaunched += isRelaunched ? 1 : 0;
        seen[fix].empty += isEmpty ? 1 : 0;
        say(`${fix}, ${name}, turn ${turn}: ${isRelaunched ? 'relaunched' : 'not relaunched'}, ${ours} elements of the app, ${(share * 100).toFixed(1)}% of one colour${isEmpty ? ', EMPTY' : ''}${answer ? ` (${answer.slice(0, 100)})` : ''}`);
        if (turn === 0 || isEmpty) events.slice(0, 14).forEach((line) => console.log(`EVENT | ${line.slice(6, 230)}`));
        if (isEmpty) {
          if (described < 2) { described += 1; describeStop(); }
          restart();
        }
      }
    }
  } finally {
    Object.entries(seen).forEach(([name, one]) => say(`SUMMARY relaunch, UI thread stalls ${STALL_UI} ms, JS thread ${STALL_JS} ms, ${name}: ${one.empty} EMPTY SCREENS, relaunched ${one.relaunched} of ${one.done}`));
  }
};

main();
