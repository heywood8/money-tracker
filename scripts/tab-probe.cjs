#!/usr/bin/env node
// Temporary, for pull request 2108, and gone before it is merged. Leaves the app in two ways
// on an emulator and says which page is on the screen after the return. Every page is told by
// comparing the picture with one taken of it at rest.
const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { PNG } = require('pngjs');

const APP = 'com.heywood8.monkeep';
const VARIANT = process.env.VARIANT ?? 'after';
const TABS = ['Operations', 'Graphs', 'Budget', 'Settings'];
const QUICK = Number(process.env.PROBE_SPEED ?? 1); // the dry run with a fake adb does not wait

const say = (text) => console.log(`PROBE ${VARIANT} | ${text}`);
const adb = (...args) => execFileSync('adb', args, { timeout: 90000, maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });
const sh = (command) => {
  try { return adb('shell', command).toString(); } catch (error) { say(`adb failed: ${command.slice(0, 80)}: ${String(error.message).slice(0, 200)}`); return ''; }
};
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms / QUICK);

const nodes = () => {
  for (let attempt = 0; attempt < 6; attempt += 1) {
    if (/dumped to/i.test(sh('uiautomator dump /sdcard/ui.xml 2>&1'))) {
      return [...sh('cat /sdcard/ui.xml').matchAll(/<node ([^>]*)>/g)]
        .map(([, text]) => Object.fromEntries([...text.matchAll(/([\w-]+)="([^"]*)"/g)].map(([, key, value]) => [key, value])));
    }
    sleep(1500);
  }
  return [];
};
const boxOf = (list, id) => {
  const node = list.find((one) => one['resource-id'] === id);
  if (!node) return null;
  const [x1, y1, x2, y2] = node.bounds.match(/-?\d+/g).map(Number);
  return { x: Math.round((x1 + x2) / 2), y: Math.round((y1 + y2) / 2), y1, y2, isSelected: node.selected === 'true' };
};
const waitFor = (id, ms = 90000) => {
  for (let waited = 0; waited < ms; waited += 2500) {
    const box = boxOf(nodes(), id);
    if (box) return box;
    sleep(2500);
  }
  throw new Error(`${id} never came`);
};

const shot = () => PNG.sync.read(adb('exec-out', 'screencap', '-p'));
/** The share of the page, without the status bar and the tab bar, that looks different. */
const difference = (a, b) => {
  let changed = 0; let looked = 0;
  for (let y = Math.round(a.height * 0.06); y < a.height * 0.86; y += 3) {
    for (let x = 0; x < a.width * 0.98; x += 3) {
      const at = (y * a.width + x) * 4;
      looked += 1;
      if ([0, 1, 2].some((channel) => Math.abs(a.data[at + channel] - b.data[at + channel]) > 24)) changed += 1;
    }
  }
  return changed / looked;
};
/** A small copy of a picture in the log, for a person to look at. */
const printPicture = (name, png, width = 300) => {
  const step = png.width / width;
  const small = new PNG({ width, height: Math.round(png.height / step) });
  for (let y = 0; y < small.height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      for (let channel = 0; channel < 4; channel += 1) {
        let sum = 0; let count = 0;
        for (let sy = Math.floor(y * step); sy < Math.min(png.height, (y + 1) * step); sy += 1) {
          for (let sx = Math.floor(x * step); sx < Math.min(png.width, (x + 1) * step); sx += 1) { sum += png.data[(sy * png.width + sx) * 4 + channel]; count += 1; }
        }
        small.data[(y * width + x) * 4 + channel] = Math.round(sum / count);
      }
    }
  }
  const text = PNG.sync.write(small).toString('base64').match(/.{1,3000}/g);
  text.forEach((part, index) => console.log(`PICTURE ${VARIANT}-${name} ${index + 1}/${text.length} ${part}`));
};

const pages = {}; const at = {}; let key;
const pageOn = (png) => TABS.map((tab) => [tab, difference(png, pages[tab])]).sort((a, b) => a[1] - b[1]);
const results = [];
const look = (probe, label, expected, picture) => {
  const png = shot();
  const [[nearest, share], ...others] = pageOn(png);
  const page = share < 0.03 ? nearest : `something else, nearest to ${nearest}`;
  const list = nodes();
  const bar = TABS.filter((tab) => boxOf(list, `tab-${tab}`)?.isSelected).join() || '?';
  const isRight = page === expected;
  results.push([probe, isRight]);
  say(`${isRight ? 'right' : 'WRONG'} | ${label} | on the screen: ${page}, lit in the bar: ${bar} | ${[[nearest, share], ...others].map(([tab, part]) => `${tab} ${(part * 100).toFixed(1)}%`).join(', ')}`);
  if (picture) printPicture(picture, png);
};
const said = () => {
  sh('logcat -d -s ReactNativeJS').split('\n')
    .filter((line) => /\[nav\]|\[deck\] appstate/.test(line)).slice(-9)
    .forEach((line) => say(`      ${line.trim().slice(6, 210)}`));
};

const start = () => sh(`am start -n ${APP}/.MainActivity`);
const tap = ({ x, y }) => sh(`input tap ${x} ${y}`);
const restart = () => {
  sh(`am force-stop ${APP}`);
  start();
  for (let waited = 0; waited < 45000; waited += 2000) {
    sleep(2000);
    const [[page, share]] = pageOn(shot());
    if (page === 'Operations' && share < 0.03) { sleep(3000); return; }
  }
  say('the app did not come up on Operations');
};

const main = () => {
  const flow = path.join(os.tmpdir(), 'setup.yaml');
  const step = (id) => `- extendedWaitUntil:\n    visible:\n      id: "${id}"\n    timeout: 90000\n- tapOn:\n    id: "${id}"\n`;
  fs.writeFileSync(flow, `appId: ${APP}\n---\n${['tour-skip-all', 'tour-sample', 'getting-started-dismiss'].map(step).join('')}`);
  start();
  execFileSync('maestro', ['test', flow], { stdio: 'inherit', timeout: 420000 });

  // The rest with animations, as on a phone.
  ['window_animation_scale', 'transition_animation_scale', 'animator_duration_scale'].forEach((name) => sh(`settings put global ${name} 1`));
  sh(`am force-stop ${APP}`);
  start();
  waitFor('tab-Operations');
  sleep(6000);
  const list = nodes();
  TABS.forEach((tab) => { at[tab] = boxOf(list, `tab-${tab}`); });
  key = boxOf(list, 'calc-btn-1');
  say(`tabs ${JSON.stringify(at)}, key ${JSON.stringify(key)}, ${sh('wm size').trim()}, ${sh('wm density').trim()}`);
  [...TABS.slice(1), TABS[0]].forEach((tab) => { tap(at[tab]); sleep(4500); pages[tab] = shot(); });
  TABS.forEach((tab, index) => TABS.slice(index + 1).forEach((other) => say(`${tab} and ${other} differ by ${(difference(pages[tab], pages[other]) * 100).toFixed(1)}%`)));

  say('--- 1. From Settings to Operations, home right after, back 6 s later');
  [0.4, 0.6, 0.8, 1, 1.3].forEach((delay, index) => {
    restart();
    tap(at.Settings);
    sleep(5000);
    sh('logcat -c');
    sh(`input tap ${at.Operations.x} ${at.Operations.y}; sleep ${delay}; input keyevent KEYCODE_HOME`);
    sleep(6000);
    start();
    sleep(3000);
    look('switch', `gone ${delay} s after the tap, back`, 'Operations', index === 2 ? 'switch-back' : null);
    tap(key);
    sleep(2000);
    look('switch, then a tap', '   then a key of the quick-add form', 'Operations', index === 2 ? 'switch-tap' : null);
    said();
  });

  say('--- 2. Home with a finger on Budget, back 5 s later');
  [1, 2, 3, 4].forEach((round) => {
    restart();
    sh('logcat -c');
    sh(`input motionevent DOWN ${at.Budget.x} ${at.Budget.y}; sleep 0.2; input keyevent KEYCODE_HOME`);
    sleep(5000);
    start();
    sleep(3500);
    look('finger', `round ${round}`, 'Operations', round === 1 ? 'finger' : null);
    sh(`input motionevent UP ${at.Budget.x} ${at.Budget.y}`);
    said();
  });

  say('--- 3. The swipe home from the lower edge of the Budget button');
  [1, 2, 3].forEach((round) => {
    restart();
    sh('logcat -c');
    sh(`input swipe ${at.Budget.x} ${at.Budget.y2 - 6} ${at.Budget.x} ${Math.round(at.Budget.y2 * 0.35)} 200`);
    sleep(2000);
    const resumed = sh('dumpsys activity activities | grep -m1 -E "topResumedActivity|mResumedActivity"');
    sleep(4000);
    start();
    sleep(3500);
    look('swipe', `round ${round}, ${resumed.includes(APP) ? 'stayed in the app' : 'went home'}`, 'Operations');
    said();
  });

  say('--- 4. A real hold on Budget still switches to it');
  restart();
  sh('logcat -c');
  sh(`input swipe ${at.Budget.x} ${at.Budget.y} ${at.Budget.x} ${at.Budget.y} 2200`);
  sleep(3000);
  look('hold', 'held for 2.2 s', 'Budget');
  said();
};

try { main(); } catch (error) {
  say(`STOPPED ${error.stack?.slice(0, 600)}`);
  try { printPicture('stopped', shot()); } catch { /* no device */ }
  sh('logcat -d -s ReactNativeJS AndroidRuntime DEBUG').split('\n').slice(-60).forEach((line) => say(line.slice(0, 200)));
} finally {
  [...new Set(results.map(([probe]) => probe))].forEach((probe) => {
    const mine = results.filter(([name]) => name === probe);
    say(`SUMMARY ${probe}: wrong ${mine.filter(([, isRight]) => !isRight).length} of ${mine.length}`);
  });
}
