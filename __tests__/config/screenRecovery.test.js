/**
 * The way back from a lost screen (modules/penny-recovery, docs/SCREEN_RECOVERY.md) is Kotlin
 * and hangs on what Expo, expo-updates and Sentry do with the same exception. Nothing here runs
 * it. This fails when it is no longer linked, or when an upgrade changes what it relies on.
 */
const { execFileSync } = require('child_process');
const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '../..');
const read = (...parts) => fs.readFileSync(path.join(root, ...parts), 'utf8');
const readFrom = (library, file) =>
  read(path.relative(root, path.dirname(require.resolve(`${library}/package.json`))), file);

// Which native packages the build takes along: what Gradle asks at prebuild.
const linkedPackages = () => {
  const cli = require.resolve('expo-modules-autolinking/bin/expo-modules-autolinking.js');
  const { modules } = JSON.parse(
    execFileSync(process.execPath, [cli, 'resolve', '--platform', 'android', '--json'], { cwd: root, encoding: 'utf8' }),
  );
  return modules.flatMap(({ projects }) => projects.flatMap(({ packages }) => packages ?? []));
};

describe('the way back from a lost screen', () => {
  const own = read('modules/penny-recovery/android/src/main/java/expo/modules/pennyrecovery/PennyRecoveryPackage.kt');

  it('is linked, and so is the handler that reports the exception to Sentry', () => {
    const packages = linkedPackages();
    expect(packages).toContain('expo.modules.pennyrecovery.PennyRecoveryPackage');
    expect(packages).toContain('io.sentry.react.expo.SentryExpoPackage');
  });

  it('hears of the exceptions that take React Native down', () => {
    expect(own).toMatch(/createReactNativeHostHandlers[\s\S]*override fun onReactInstanceException\([\s\S]*ScreenRecovery\.onLost\(/);
  });

  /**
   * SDK 59 closes the app over an exception that no handler takes, and asks them through
   * handleReactInstanceException. When this fails, override that one in PennyRecoveryPackage
   * and return true from it, or Penny closes before it can come back.
   */
  it('is asked by Expo the way it answers', () => {
    const host = readFrom('expo', 'android/src/main/java/expo/modules/ExpoReactHostFactory.kt');
    expect(host).toContain('handler.onReactInstanceException(');
    expect(host).not.toContain('handleReactInstanceException');
  });

  /** ScreenRecovery leaves the first seconds to expo-updates: UPDATES_WATCH_MS and UPDATES_TURN_MS. */
  it('takes over when expo-updates has had its turn', () => {
    const updates = 'android/src/main/java/expo/modules/updates/errorrecovery';
    const watch = readFrom('expo-updates', `${updates}/ErrorRecovery.kt`);
    expect(watch).toMatch(/ReactMarkerConstants\.CONTENT_APPEARED/);
    expect(watch).toMatch(/postDelayed\(\{ unregisterErrorHandler\(\) \}, 10000\)/);
    expect(readFrom('expo-updates', `${updates}/ErrorRecoveryHandler.kt`)).toContain('REMOTE_LOAD_TIMEOUT_MS = 5000L');
  });
});
