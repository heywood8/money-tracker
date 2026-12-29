import { requireOptionalNativeModule } from 'expo';

// Penny coming back by itself after React Native took its whole interface down
// (android/src/main/java/expo/modules/pennyrecovery/ScreenRecovery.kt). The recovery is native and
// needs nothing from here: this only tells the JS that starts after one what it was for. Optional
// on purpose: runtimeVersion follows the SDK version, so an OTA bundle can run on a build that
// predates this module, and Jest has no native side at all.
//
//   takeCause() -> 'java.lang.IllegalStateException' | null
//     the class of the exception, once per recovery; null when there was none
//
// Read through app/services/screenRecovery.js.
export default requireOptionalNativeModule('PennyRecovery');
