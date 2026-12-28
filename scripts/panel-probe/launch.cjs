#!/usr/bin/env node
// Temporary, like probe.cjs: starts the app again and again, as a new user does it, and counts
// how often it crashes on the way. Prints where the crash was.
const { spawn } = require('node:child_process');
const { LEVELS, nameOfLevel, say, setLevel, sh, sleep } = require('./probe.cjs');

const MINUTES = Number(process.env.MINUTES ?? 20);
const LOAD = Number(process.env.LOAD ?? 0);
const QUICK = Number(process.env.PROBE_SPEED ?? 1);
const BUILD = process.env.APP_BUILD || 'the probe build';
const IS_MOVING = process.env.MOTION === '1';
const APP = 'com.heywood8.monkeep';

// How the app is started: as it is, as a new user has it, and that with nothing of it in memory.
const KINDS = {
  'again': [],
  'for the first time': [`pm clear ${APP}`],
  'for the first time, from the disk': [`pm clear ${APP}`, 'sync; echo 3 > /proc/sys/vm/drop_caches'],
};

const describeCrash = () => {
  const lines = sh('logcat -d -b crash -v threadtime').split('\n').filter((line) => /^\d\d-\d\d /.test(line));
  lines.slice(0, 90).forEach((line) => console.log(`CRASH | ${line.slice(6, 330)}`));
};
const main = () => {
  ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'].forEach((scale) => sh(`settings put global ${scale} ${IS_MOVING ? 1 : 0}`));
  const load = Array.from({ length: LOAD }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' }));
  const until = Date.now() + (MINUTES * 60000) / QUICK;
  const seen = {};
  let crashes = 0;
  try {
    for (let turn = 0; Date.now() < until; turn += 1) {
      const kind = Object.keys(KINDS)[turn % 3];
      const level = LEVELS[Math.floor(turn / 3) % LEVELS.length];
      setLevel(level);
      const count = seen[`${nameOfLevel(level)}, ${kind}`] ??= { started: 0, crashed: 0, other: 0 };
      sh(`am force-stop ${APP}`);
      KINDS[kind].forEach((command) => sh(command));
      sh('logcat -b events -c; logcat -b crash -c; logcat -b main -c');
      sh(`am start -W -n ${APP}/.MainActivity`);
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
      if (turn % 30 === 29) say(`after ${turn + 1} starts: ${JSON.stringify(seen)}`);
    }
  } finally {
    load.forEach((one) => one.kill('SIGKILL'));
    Object.entries(seen).forEach(([name, one]) => say(`SUMMARY launch, ${BUILD}, load ${LOAD}${IS_MOVING ? ', animated' : ''}, ${name}: ${one.crashed} CRASHES in ${one.started} starts, gone without one ${one.other}`));
  }
};

main();
