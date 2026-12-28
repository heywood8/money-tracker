/**
 * Reanimated is ahead of the version the Expo SDK asks for (expo.install.exclude in
 * package.json) for two fixes that only a phone can show, so this looks at the version:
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
const { version } = require('react-native-reanimated/package.json');

const hasBothFixes = () => {
  const [major, minor, patch] = version.split('.').map(Number);
  if (major !== 4 || minor >= 6) return major >= 4;
  return (minor === 3 || minor === 5) && patch >= 4;
};

describe('Reanimated', () => {
  it('is a version that draws every view where its animation left it', () => {
    expect({ version, hasBothFixes: hasBothFixes() }).toEqual({ version, hasBothFixes: true });
  });
});
