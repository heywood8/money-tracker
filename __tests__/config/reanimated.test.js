/**
 * Reanimated is ahead of the version the Expo SDK asks for (expo.install.exclude in
 * package.json) and patched (patches/), both for faults that only a phone can show. So this
 * looks at the version and at the library's source.
 */
const fs = require('fs');
const path = require('path');
const { version } = require('react-native-reanimated/package.json');

/**
 * Two fixes the app needs:
 *
 * - Reanimated remembers where an animation left a view until React has taken the place
 *   over, which a timer sees to about a second later. Up to 4.3.2 it forgot a place older
 *   than two seconds, taken over or not, and Android stops the timers of an app that is
 *   left. Switch the tab, leave at once, come back: the old tab was on the screen.
 * - Of two values a view is given in one frame, up to 4.3.3 it drew the earlier one. With
 *   animations off, a panel put off the screen and opened right away stayed off it.
 *
 * Both are in 4.3.4, 4.5.4 and everything from 4.6 on, never in 4.4. This fails when an
 * upgrade of Expo brings a version without them.
 */
const hasBothFixes = () => {
  const [major, minor, patch] = version.split('.').map(Number);
  if (major !== 4 || minor >= 6) return major >= 4;
  return (minor === 3 || minor === 5) && patch >= 4;
};

/** The body of a C++ function of the library, from its name to the brace that ends it. */
const bodyOf = (file, name) => {
  const library = path.dirname(require.resolve('react-native-reanimated/package.json'));
  const source = fs.readFileSync(path.join(library, 'Common/cpp/reanimated', file), 'utf8');
  const start = source.indexOf(`${name}(`);
  return start < 0 ? '' : source.slice(start, source.indexOf('\n}\n', start));
};

describe('Reanimated', () => {
  it('is a version that draws every view where its animation left it', () => {
    expect({ version, hasBothFixes: hasBothFixes() }).toEqual({ version, hasBothFixes: true });
  });

  /**
   * The patch. React and Reanimated change the views from a thread each, and on Android
   * nothing kept the two in order: React could remove a view while the last step of its
   * animation was still on the way to it. React Native answers an update of a view that is
   * gone by taking the whole screen down, and expo-updates swallows the exception, so the app
   * stayed open and empty. With the patch React waits for the step that is under way.
   *
   * This fails when an upgrade leaves the patch behind. No Reanimated up to 4.9 does without
   * it: make it anew with `bun patch`. It can go with a React Native that hands changes to the
   * views on the UI thread alone (enableMountingCoordinatorPullModelAndroid, off in 0.89).
   */
  it('lets an animation finish its step before React removes the view', () => {
    const step = bodyOf('NativeModules/ReanimatedModuleProxy.cpp', 'ReanimatedModuleProxy::performOperations');
    expect(step.indexOf('lockMount()')).toBeGreaterThan(0);
    expect(step.indexOf('lockMount()')).toBeLessThan(step.indexOf('notifyDelegatesOfUpdates()'));
    expect(step.indexOf('lockMount()')).toBeLessThan(step.indexOf('commitUpdates('));

    const commit = bodyOf('Fabric/ReanimatedCommitHook.cpp', 'ReanimatedCommitHook::shadowTreeWillCommit');
    expect(commit.indexOf('waitForMount()')).toBeGreaterThan(0);
    // The UI thread needs that lock to finish: waiting with it in hand would stop both.
    expect(commit.indexOf('waitForMount()')).toBeLessThan(commit.indexOf('updatesRegistryManager_->lock()'));
  });
});
