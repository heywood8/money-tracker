import React, { useCallback, useEffect, useRef, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Animated, {
  Easing,
  cancelAnimation,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from 'react-native-reanimated';
import { useLocalization } from '../../contexts/LocalizationContext';
import { useAccountsData } from '../../contexts/AccountsDataContext';
import { useCategories } from '../../contexts/CategoriesContext';
import { useOperationsData } from '../../contexts/OperationsDataContext';
import { useThemeConfig } from '../../contexts/ThemeConfigContext';
import { COLD_START, FONT_SIZE, SPACING, Z_INDEX } from '../../styles/designTokens';
import { BRAND } from '../../styles/semanticColors';
import PennyMark from './PennyMark';
import { HOP_LENGTH, freeze, hop, idle, settle, usePennyPose } from './pennyMoves';

const T = COLD_START;

// MARK_SIZE must stay equal to `imageWidth` in the expo-splash-screen plugin
// config (app.config.js): the whole point of the screen is that the mark does
// not move or resize when the native splash hands over.
export const MARK_SIZE = 200;

/**
 * Moments on the timeline, in ms from the start of the sequence. Exported for
 * the tests; the screen itself only ever hands them to the UI thread.
 */
export const LEAVES_GROUND_AT = T.hold + T.crouch;
export const LANDS_AT = LEAVES_GROUND_AT + T.rise + T.fall;
// The idle waits for the tail's spring, not just for her to stand up: the sway
// is summed onto the tail's rotation, so starting it while the spring still
// rings would make it the ringing plus a sway.
export const SETTLED_AT = T.hold + HOP_LENGTH;

/**
 * Whether the cold-start sequence has already run in this launch.
 *
 * Deliberately module scope rather than component state or a ref: the sequence
 * belongs to the process, not to a mounted component. Returning from the
 * background, switching tabs and re-mounting a screen must all leave it alone,
 * and module scope lives for exactly as long as the JS runtime does.
 */
let played = false;

export const hasColdStartPlayed = () => played;

let showing = false;

/** Whether the screen is over the app right now, for a motion that is to be seen. */
export const isColdStartShowing = () => showing;

/**
 * The screen shown while the first database reads of a launch are in flight.
 *
 * It continues the native splash rather than replacing it — same mark, same
 * size, same position, same background — then has Penny hop, land with a squash
 * while her ponytail springs, and idle with a slow bob and a swaying ponytail
 * for as long as the reads take, before cross-fading into the app.
 *
 * The whole sequence is handed to the UI thread as one set of delayed
 * animations at mount. That is the point of the screen: the JS thread is busy
 * reading the database, so nothing about the motion may depend on it. Only the
 * hand-off runs on a JS timer, and by then the reads have finished.
 */
const ColdStartScreen = ({ onFinish }) => {
  const { t, isLoading: languageLoading } = useLocalization() || {};
  const { loading: accountsLoading } = useAccountsData() || {};
  const { loading: categoriesLoading } = useCategories() || {};
  const { loading: operationsLoading } = useOperationsData() || {};
  const { colorScheme, isThemeLoaded } = useThemeConfig() || {};

  const ready = !languageLoading && !accountsLoading && !categoriesLoading && !operationsLoading;

  const pose = usePennyPose();
  const overlayOpacity = useSharedValue(1);
  const captionOpacity = useSharedValue(0);

  const done = useRef(false);       // the cross-fade has begun
  const dissolveTimer = useRef(null);
  // Once the surface starts fading the app is visible through it, so taps
  // belong to the app — even if the unmount that follows is late.
  const [dissolving, setDissolving] = useState(false);

  // Reanimated reads the OS setting at startup and hands it back synchronously,
  // so the very first frame already knows which path it is on.
  const reduced = useReducedMotion();

  const onFinishRef = useRef(onFinish);
  useEffect(() => { onFinishRef.current = onFinish; }, [onFinish]);

  // The brand surface and a light app differ more than the brand surface and a
  // dark one, so the same cross-fade would read as a flash on the light theme.
  // Until the stored theme has been read, `colorScheme` is only the OS scheme —
  // so the longer, always-safe fade is used rather than a guess.
  const dissolveMs = isThemeLoaded && colorScheme === 'dark' ? T.dissolve : T.dissolveToLight;

  const startDissolve = useCallback(() => {
    if (done.current) return;
    done.current = true;
    setDissolving(true);
    overlayOpacity.value = withTiming(0, { duration: dissolveMs, easing: Easing.out(Easing.quad) });
    dissolveTimer.current = setTimeout(() => { onFinishRef.current?.(); }, dissolveMs);
  }, [dissolveMs, overlayOpacity]);

  // Hand the whole sequence to the UI thread. Runs once: it is tied to the
  // launch, not to a render.
  useEffect(() => {
    played = true;
    showing = true;

    // With reduced motion Penny just stands there: no hop, no loop.
    if (!reduced) {
      hop(pose, T.hold);
      // Idle repeats for as long as the reads take. Nothing here knows how long
      // that is, and an animation that ran out would leave her standing still
      // in front of a screen that is plainly still working.
      idle(pose, SETTLED_AT);
    }

    // The slow path needs words on both routes: reduced motion makes the wait
    // no shorter.
    captionOpacity.value = withDelay(
      T.captionThreshold,
      withTiming(1, { duration: T.captionFade }),
    );

    return () => {
      showing = false;
      if (dissolveTimer.current) clearTimeout(dissolveTimer.current);
      freeze(pose);
      cancelAnimation(overlayOpacity);
      cancelAnimation(captionOpacity);
    };
  }, []);

  // The data decides when this ends.
  useEffect(() => {
    if (!ready || done.current) return;

    // Nothing is worth saying any more.
    if (captionOpacity.value === 0) cancelAnimation(captionOpacity);

    // Wherever the hop or the idle had got to, she eases back to rest. It rides
    // the cross-fade rather than delaying it: a cold start is not the place to
    // spend time finishing a gesture nobody is waiting on.
    if (!reduced) settle(pose, dissolveMs);

    startDissolve();
  }, [ready, reduced, dissolveMs, captionOpacity, pose, startDissolve]);

  const overlayStyle = useAnimatedStyle(() => ({ opacity: overlayOpacity.value }));
  const captionStyle = useAnimatedStyle(() => ({ opacity: captionOpacity.value }));

  const caption = t ? t('loading_operations') : '';

  // Positioning lives on a plain View and the animated surface fills it with
  // flex: 1 — under Reanimated 4 / RN 0.85's Yoga an absolute-fill stretch
  // applied directly to an Animated.View can be dropped (see SettingsScreen).
  return (
    <View
      style={styles.host}
      testID="cold-start-screen"
      pointerEvents={dissolving ? 'none' : 'auto'}
      accessible
      accessibilityRole="progressbar"
      accessibilityLabel={caption}
    >
      <Animated.View style={[styles.overlay, overlayStyle]}>
        {/* Centred by the overlay, and nothing else shares its flow, so the
            caption below cannot push her off the spot the native splash left
            her in. */}
        <PennyMark size={MARK_SIZE} {...pose} />
        <Animated.Text
          testID="cold-start-caption"
          style={[styles.caption, captionStyle]}
          numberOfLines={1}
        >
          {caption}
        </Animated.Text>
      </Animated.View>
    </View>
  );
};

ColdStartScreen.propTypes = {
  onFinish: PropTypes.func,
};

const styles = StyleSheet.create({
  caption: {
    color: BRAND.faceCoinTop,
    fontSize: FONT_SIZE.md,
    marginTop: MARK_SIZE / 2 + SPACING.lg,
    position: 'absolute',
    textAlign: 'center',
    top: '50%',
  },
  host: {
    ...StyleSheet.absoluteFill,
    zIndex: Z_INDEX.overlay,
  },
  overlay: {
    alignItems: 'center',
    backgroundColor: BRAND.surface,
    flex: 1,
    justifyContent: 'center',
  },
});

export default ColdStartScreen;
