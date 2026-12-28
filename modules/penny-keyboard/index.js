import { requireOptionalNativeModule } from 'expo';

// The keyboard's height while it is up (android/src/main/java/expo/modules/pennykeyboard).
// React Native reports a keyboard that appears or goes away, but on Android 11+ not one that
// changes its height in between: the digits give way to letters, a suggestions strip or the
// emoji appear. Optional on purpose: runtimeVersion follows the SDK version, so an OTA bundle
// can run on a build that predates this module, and Jest has no native side at all. Null means
// "only React Native's own events".
//
//   addListener('onHeightChange', ({ height }) => …) -> { remove() }
//     height in dp above the navigation bar, as in keyboardDidShow. The first listener is also
//     told of a keyboard that is already up. Never sent for one that goes away, and nothing below
//     Android 11, where keyboardDidShow covers a change of height too.
//
// See app/hooks/useKeyboardHeight.js for the use.
export default requireOptionalNativeModule('PennyKeyboard');
