#!/usr/bin/env node
// Temporary, like probe.cjs: starts the app again and again, as a new user does it or as one who
// has records, and counts how often it crashes on the way or comes up empty. Prints where.
const { execFileSync, spawn } = require('node:child_process');
const { appLog, describeCrash, firstLaunch, LEVELS, logLine, nameOfLevel, say, setLevel, sh, sleep } = require('./probe.cjs');

const MINUTES = Number(process.env.MINUTES ?? 20);
const LOAD = Number(process.env.LOAD ?? 0);
const QUICK = Number(process.env.PROBE_SPEED ?? 1);
const BUILD = process.env.APP_BUILD || 'the probe build';
const IS_MOVING = process.env.MOTION === '1';
const { STALL_UI = '0', STALL_JS = '0' } = process.env;
const HAS_RECORDS = process.env.MODE === 'records';
// Android 14 and later switches its checker of memory (GWP-ASan) on in about one start of a
// hundred. With this it does so in every start of the app.
const IS_GUARDED = process.env.MODE === 'guarded';
const APP = 'com.heywood8.monkeep';

// How the app is started: as it is, as a new user has it, and that with nothing of it in memory.
const KINDS = HAS_RECORDS ? { 'with records': [] } : {
  'again': [],
  'for the first time': [`pm clear ${APP}`],
  'for the first time, from the disk': [`pm clear ${APP}`, 'sync; echo 3 > /proc/sys/vm/drop_caches'],
};

const guard = () => {
  const adb = (...args) => execFileSync('adb', args, { encoding: 'utf8', timeout: 60000 }).trim();
  say(`adb root: ${adb('root')}`);
  adb('wait-for-device');
  sleep(3000);
  sh(`setprop libc.debug.gwp_asan.process_sampling.${APP} 1`);
  sh('setprop libc.debug.gwp_asan.process_sampling.app_default 1');
  say(`properties: ${sh('getprop | grep gwp_asan').trim().replace(/\n/g, ' ')}`);
};
const isGuarded = () => /GWP-ASan/.test(sh(`cat /proc/$(pidof ${APP})/maps | grep -m 1 GWP-ASan`));
const main = () => {
  ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'].forEach((scale) => sh(`settings put global ${scale} ${IS_MOVING ? 1 : 0}`));
  if (HAS_RECORDS) firstLaunch();
  if (IS_GUARDED) guard();
  sh(`setprop debug.penny.hook ${Number(STALL_UI) || Number(STALL_JS) ? 1 : 0}`);
  sh(`setprop debug.penny.stall_ui ${STALL_UI}; setprop debug.penny.stall_js ${STALL_JS}`);
  const load = Array.from({ length: LOAD }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' }));
  const until = Date.now() + (MINUTES * 60000) / QUICK;
  const seen = {};
  let crashes = 0;
  let empties = 0;
  try {
    for (let turn = 0; Date.now() < until; turn += 1) {
      const kinds = Object.keys(KINDS);
      const kind = kinds[turn % kinds.length];
      const level = LEVELS[Math.floor(turn / kinds.length) % LEVELS.length];
      setLevel(level);
      const count = seen[`${nameOfLevel(level)}, ${kind}`] ??= { started: 0, crashed: 0, other: 0, empty: 0, guarded: 0 };
      sh(`am force-stop ${APP}`);
      KINDS[kind].forEach((command) => sh(command));
      if (KINDS[kind].length) sleep(700); // clearing removes the old task, and would take the new process with it
      sh('logcat -b events -c; logcat -b crash -c; logcat -b main -c');
      sh(`am start -W -n ${APP}/.MainActivity`);
      if (IS_GUARDED && isGuarded()) count.guarded += 1;
      sleep(5500);
      const events = sh('logcat -d -b events -v threadtime').split('\n').filter((line) => line.includes(APP));
      const crash = events.find((line) => / am_crash/.test(line));
      count.started += 1;
      if (crash) {
        count.crashed += 1;
        crashes += 1;
        say(`CRASH ${crashes}, start ${turn}, ${nameOfLevel(level)}, ${kind}: ${crash.slice(6)}`);
        events.filter((line) => /wm_create_activity|am_proc_start|wm_on_(create|resume)|am_crash/.test(line)).forEach((line) => console.log(`EVENT | ${line.slice(6, 200)}`));
        if (crashes <= 8) describeCrash();
      } else if (!/^\d+/.test(sh(`pidof ${APP}`).trim())) {
        count.other += 1;
        say(`GONE without a crash, start ${turn}, ${kind}`);
        events.slice(-12).forEach((line) => console.log(`EVENT | ${line.slice(6, 220)}`));
      }
      const log = appLog();
      const broken = log.findIndex((line) => line.includes('caught exception, displaying mount state'));
      if (broken >= 0) {
        count.empty += 1;
        empties += 1;
        const text = log.slice(broken).find((line) => /Exception: /.test(line)) ?? '';
        say(`EMPTY ${empties}, start ${turn}, ${nameOfLevel(level)}, ${kind}: ${text.slice(text.indexOf('Exception: ') + 11, 260)}`);
        if (empties <= 4) log.slice(Math.max(0, broken - 60), broken + 45).forEach((line) => console.log(`LOG | ${logLine(line).slice(0, 260)}`));
      }
      if (turn % 30 === 29) say(`after ${turn + 1} starts: ${JSON.stringify(seen)}`);
    }
  } finally {
    load.forEach((one) => one.kill('SIGKILL'));
    Object.entries(seen).forEach(([name, one]) => say(`SUMMARY launch, ${BUILD}, UI thread stalls ${STALL_UI} ms, JS thread ${STALL_JS} ms, load ${LOAD}${IS_MOVING ? ', animated' : ''}, ${name}: ${one.crashed} CRASHES and ${one.empty} EMPTY SCREENS in ${one.started} starts, gone without one ${one.other}${IS_GUARDED ? `, watched by Android's checker ${one.guarded}` : ''}`));
  }
};

main();
