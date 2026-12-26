/**
 * The patch to Reanimated (patches/). When an Android view is given two values in one
 * frame, 4.3.1 draws the earlier one: with animations off, a panel that is put off the
 * screen and opened right away stays off the screen. Only a phone can show that, so this
 * looks at the library's source instead.
 *
 * It fails when an upgrade leaves the patch behind on a version that still needs it, as
 * 4.4 does. 4.3.4 and 4.5.5 have the fix: from there on the patch and this test can go.
 */
const fs = require('fs');
const path = require('path');

const library = path.dirname(require.resolve('react-native-reanimated/package.json'));

describe('the patched Reanimated', () => {
  it('draws the later of two values set in one frame', () => {
    const source = fs.readFileSync(path.join(library, 'Common/cpp/reanimated/Fabric/ShadowTreeCloner.cpp'), 'utf8');
    // merge() prefers its second argument.
    expect(source).toContain('dynamic::merge(newPropsDynamic, props');
  });
});
