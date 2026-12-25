import { requireOptionalNativeModule } from 'expo';

// The phone's Material You palette (android/src/main/java/expo/modules/pennysystemcolors), for the
// home-screen widgets and the "System" accent. Optional on purpose: runtimeVersion follows the SDK version, so an OTA
// bundle can run on a build that predates this module, and Jest has no native side at all. Null
// means "no system palette", and Penny keeps its own colours.
//
//   getPalette() -> { accent1, accent2, accent3, neutral1, neutral2 } | null
//     each palette { '0': '#ffffff', '10': '#…', '50', '100', …, '900', '1000': '#000000' };
//     null below Android 12
//
// Read through app/services/systemPalette.js.
export default requireOptionalNativeModule('PennySystemColors');
