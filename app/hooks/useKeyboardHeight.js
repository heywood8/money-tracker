import { useEffect, useRef } from 'react';
import { Keyboard } from 'react-native';
import { useSharedValue, withTiming } from 'react-native-reanimated';
import PennyKeyboard from '../../modules/penny-keyboard';

const KEYBOARD_SHOW_MS = 220;
const KEYBOARD_HIDE_MS = 180;

const always = (follow) => follow();

/**
 * How much of the screen the keyboard takes, as a shared value that moves with it:
 * dp above the navigation bar, 0 while there is none. The window runs edge to edge
 * and does not resize for the keyboard, so whatever has a field in it makes the room
 * itself: `BottomSheet` through `useSheetMotion`, a screen through `KeyboardAvoider`.
 *
 * @param {object}   [options]
 * @param {boolean}  [options.enabled]  Whether to listen at all.
 * @param {Function} [options.when]  Called with `follow` each time the keyboard comes
 *   up or changes its height. Calls it if this keyboard is the caller's concern.
 */
export default function useKeyboardHeight({ enabled = true, when = always } = {}) {
  const keyboardHeight = useSharedValue(0);
  const whenRef = useRef(when);
  whenRef.current = when;

  useEffect(() => {
    if (!enabled) return undefined;
    // What the height was last sent to, so that a keyboard nobody here followed does
    // not start an animation from 0 to 0 when it goes.
    let target = 0;
    keyboardHeight.value = 0;
    // A keyboard already up has sent its event before anyone here was listening.
    const shown = Keyboard.metrics?.()?.height ?? 0;
    if (shown > 0) {
      whenRef.current(() => {
        target = shown;
        keyboardHeight.value = shown;
      });
    }
    const follow = (height, duration) => whenRef.current(() => {
      target = height;
      keyboardHeight.value = withTiming(height, { duration });
    });

    const showSub = Keyboard.addListener('keyboardDidShow', (event) => {
      follow(event?.endCoordinates?.height ?? 0, event?.duration || KEYBOARD_SHOW_MS);
    });
    // One that grows or shrinks while it is up: from an amount to a text field, say.
    const resizeSub = PennyKeyboard?.addListener('onHeightChange', ({ height }) => {
      follow(height, KEYBOARD_SHOW_MS);
    });
    const hideSub = Keyboard.addListener('keyboardDidHide', (event) => {
      if (target === 0) return;
      target = 0;
      keyboardHeight.value = withTiming(0, { duration: event?.duration || KEYBOARD_HIDE_MS });
    });
    return () => {
      showSub.remove();
      resizeSub?.remove();
      hideSub.remove();
    };
  }, [enabled, keyboardHeight]);

  return keyboardHeight;
}
