#!/usr/bin/env node
// Temporary, like probe.cjs: goes through the first launch again and again, as a new user who
// takes the sample data, and counts how often the app that takes the tour's place comes up empty.
const { spawn } = require('node:child_process');
const { appLog, describeStop, elements, LEVELS, logLine, nameOfLevel, newWaits, say, setLevel, sh, sleep } = require('./probe.cjs');

const { STALL_UI = '0', STALL_JS = '0' } = process.env;
const MINUTES = Number(process.env.MINUTES ?? 16);
const LOAD = Number(process.env.LOAD ?? 0);
const QUICK = Number(process.env.PROBE_SPEED ?? 1);
const BUILD = process.env.APP_BUILD || 'the probe build';
const APP = 'com.heywood8.monkeep';
const SLOW = LOAD ? 1.6 : 1;

const setMotion = (scale) => ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'].forEach((name) => sh(`settings put global ${name} ${scale}`));
const startAnew = () => {
  sh(`am force-stop ${APP}`);
  sh(`pm clear ${APP}`);
  sleep(700); // clearing removes the old task, and would take the new process with it
  sh('logcat -c');
  sh(`am start -W -n ${APP}/.MainActivity`);
};
const has = (list, id) => list.some((one) => one['resource-id'] === id);
const placeOf = (id) => {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const [left, top, right, bottom] = ((elements() ?? []).find((one) => one['resource-id'] === id)?.bounds ?? '').match(/\d+/g)?.map(Number) ?? [];
    if (right) return `${Math.round((left + right) / 2)} ${Math.round((top + bottom) / 2)}`;
    sleep(2000);
  }
  describeStop();
  throw new Error(`not on the screen: ${id}`);
};

const EMPTY = 'caught exception, displaying mount state';
const main = () => {
  // Where the two buttons are, found once, while nothing moves.
  setMotion(0);
  sh('logcat -G 16M');
  sh(`setprop debug.penny.hook ${Number(STALL_UI) || Number(STALL_JS) ? 1 : 0}`);
  startAnew();
  sleep(6000 * SLOW);
  const skip = placeOf('tour-skip-all');
  sh(`input tap ${skip}`);
  sleep(2500);
  const sample = placeOf('tour-sample');
  say(`places: skip ${skip}, sample ${sample}`);
  setMotion(1);

  const load = Array.from({ length: LOAD }, () => spawn(process.execPath, ['-e', 'for (;;) {}'], { stdio: 'ignore' }));
  const until = Date.now() + (MINUTES * 60000) / QUICK;
  const seen = {};
  const waits = {};
  let told = 0;
  try {
    for (let turn = 0; Date.now() < until; turn += 1) {
      const level = LEVELS[turn % LEVELS.length];
      const name = nameOfLevel(level);
      const count = seen[name] ??= { rounds: 0, empty: 0, missed: 0, left: 0, reasons: {} };
      waits[name] ??= newWaits();
      setLevel(level);
      startAnew();
      sleep(5500 * SLOW);
      sh(`input tap ${skip}`);
      sleep(2500 * SLOW);
      // Only the moment in which the app takes the tour's place is to be long.
      sh(`setprop debug.penny.stall_ui ${STALL_UI}; setprop debug.penny.stall_js ${STALL_JS}; input tap ${sample}`);
      sleep(6000 * SLOW);
      sh('setprop debug.penny.stall_ui 0; setprop debug.penny.stall_js 0');
      const log = appLog();
      log.forEach((line) => waits[name].add(line));
      const broken = log.findIndex((line) => line.includes(EMPTY));
      const list = elements() ?? [];
      const ours = list.filter((one) => one.isOurs).length;
      const isTour = has(list, 'tour') || has(list, 'tour-sample') || has(list, 'tour-skip-all');
      const isApp = has(list, 'tab-Settings');
      if (broken >= 0) {
        const text = log.slice(broken).find((line) => /Exception: /.test(line)) ?? '';
        const reason = text.slice(text.indexOf('Exception: ') + 11).replace(/\d+/g, 'N').slice(0, 160);
        const isFromReanimated = log.slice(broken, broken + 40).some((line) => line.includes('at com.swmansion.reanimated'));
        count.rounds += 1;
        count.empty += 1;
        count.reasons[`${reason}, ${isFromReanimated ? "from Reanimated's update" : 'from another update'}`] = (count.reasons[`${reason}, ${isFromReanimated ? "from Reanimated's update" : 'from another update'}`] ?? 0) + 1;
        say(`EMPTY: turn ${turn}, ${name}, ${ours} elements of the app, ${reason}`);
        if (told < 3) {
          told += 1;
          log.slice(Math.max(0, broken - 70), broken + 6).filter((line) => !/ {2}\d+ (create|insert|update|remove|delete) /.test(line)).forEach((line) => console.log(`LOG | ${logLine(line).slice(0, 300)}`));
        }
      } else if (isApp) {
        count.rounds += 1;
        if (isTour) { count.left += 1; say(`LEFT: turn ${turn}, ${name}, the tour is still there beside the app`); describeStop(); }
      } else {
        count.missed += 1;
        say(`MISSED: turn ${turn}, ${name}, ${ours} elements of the app${isTour ? ', still in the tour' : ''}`);
        if (!isTour && told < 6) { told += 1; describeStop(); }
      }
      if (turn % 12 === 11) say(`after ${turn + 1} turns: ${JSON.stringify(seen)}`);
    }
  } finally {
    load.forEach((one) => one.kill('SIGKILL'));
    Object.entries(seen).forEach(([name, one]) => {
      say(`SUMMARY tour, ${BUILD}, UI thread stalls ${STALL_UI} ms, JS thread ${STALL_JS} ms, load ${LOAD}, ${name}: ${one.empty} EMPTY SCREENS in ${one.rounds} first launches; ${one.missed} missed, the tour left over ${one.left} times`);
      Object.entries(one.reasons).forEach(([reason, times]) => say(`SUMMARY    ${times} x ${reason}`));
      say(`SUMMARY    ${waits[name].told()}`);
    });
  }
};

main();
