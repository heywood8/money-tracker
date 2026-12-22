import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

/**
 * The one place the app talks to expo-haptics. Call sites use the semantic
 * functions below and never import `expo-haptics` themselves, so the mapping
 * from "what just happened" to "what the phone does" lives in one table.
 *
 * Android goes through `performAndroidHapticsAsync`, which hands the effect to
 * the system's own haptic engine (`View.performHapticFeedback`). The iOS-style
 * calls (`impactAsync`, `notificationAsync`) are simulated on Android with
 * `Vibrator`, which expo-haptics documents as not recommended: it needs the
 * VIBRATE permission and ignores the user's "touch feedback" system setting,
 * while the system engine respects it. A user who switched touch feedback off
 * gets silence from this module too.
 *
 * Fire-and-forget by contract. Every function returns `undefined` immediately,
 * never throws and never rejects: a missing native module, an unsupported
 * device or a vendor quirk must not be able to break the tap that triggered it.
 */

const { AndroidHaptics } = Haptics;

// Constants the platform only knows from a given API level; an older system
// silently does nothing for them, so each level-gated one names a fallback that
// older systems do support.
const API_CONFIRM_REJECT = 30;
const API_SEGMENT_TICK = 34;

const atLeast = (api) => typeof Platform.Version === 'number' && Platform.Version >= api;

const resolveHaptic = {
  // A choice registered: tab changed, chip toggled, month stepped.
  selection: () => (atLeast(API_SEGMENT_TICK) ? AndroidHaptics.Segment_Tick : AndroidHaptics.Clock_Tick),
  // A plain button press (add button, opening quick add).
  tapLight: () => AndroidHaptics.Virtual_Key,
  // A key of the app's own keypad, like the system keyboard's.
  keyPress: () => AndroidHaptics.Keyboard_Tap,
  // Something was saved.
  success: () => (atLeast(API_CONFIRM_REJECT) ? AndroidHaptics.Confirm : AndroidHaptics.Context_Click),
  // Something was removed; the undo bar is on screen.
  warning: () => AndroidHaptics.Context_Click,
  // The input was refused.
  error: () => (atLeast(API_CONFIRM_REJECT) ? AndroidHaptics.Reject : AndroidHaptics.Long_Press),
  // A long press that opened a menu.
  longPress: () => AndroidHaptics.Long_Press,
};

const perform = (kind) => {
  try {
    // `performAndroidHapticsAsync` is async, so a failure is a rejection, but a
    // missing module can also throw synchronously before any promise exists.
    Promise.resolve(Haptics.performAndroidHapticsAsync(resolveHaptic[kind]())).catch(() => {});
  } catch {
    // Haptics are decoration; nothing to recover.
  }
};

/** A choice was registered: tab switch, chip toggle, month step. */
export const selection = () => perform('selection');

/** A button was pressed: the add button, opening quick add. */
export const tapLight = () => perform('tapLight');

/** A key of the amount keypad went down. Not for its repeats while held. */
export const keyPress = () => perform('keyPress');

/** A save went through. Call after the save resolves, never before. */
export const success = () => perform('success');

/** A delete went through and the undo bar is up. */
export const warning = () => perform('warning');

/** A save was refused by validation. */
export const error = () => perform('error');

/** A long press opened an action menu. */
export const longPress = () => perform('longPress');
