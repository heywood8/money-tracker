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
  withRepeat,
  withSequence,
  withSpring,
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
import {
  CROUCH_SCALE,
  HOP_LIFT,
  IDLE_BOB,
  LAND_SCALE,
  STRETCH_SCALE,
  TAIL_DRAG,
  TAIL_SPRING,
  TAIL_SWAY,
} from './pennyPose';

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
export const SETTLED_AT = LANDS_AT + T.tailSettle;

// The hop is a throw: quick off the ground, slowing towards the top, and
// quicker again coming down.
const RISE_EASING = Easing.out(Easing.quad);
const FALL_EASING = Easing.in(Easing.quad);
// The idle motions are rocking, so they want to be slow at both ends of every
// swing.
const IDLE_EASING = Easing.inOut(Easing.sin);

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

  // Rest is the identity for every one of these, which is what makes the first
  // frame the native splash's.
  const lift = useSharedValue(0);
  const bob = useSharedValue(0);
  const squash = useSharedValue(1);
  const tail = useSharedValue(0);
  const sway = useSharedValue(0);
  const overlayOpacity = useSharedValue(1);
  const captionOpacity = useSharedValue(0);
  const pose = useRef([lift, bob, squash, tail, sway]).current;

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

    // With reduced motion Penny just stands there: no hop, no loop.
    if (!reduced) {
      // The body: press down, spring off the ground, come back down, land.
      lift.value = withDelay(LEAVES_GROUND_AT, withSequence(
        withTiming(HOP_LIFT, { duration: T.rise, easing: RISE_EASING }),
        withTiming(0, { duration: T.fall, easing: FALL_EASING }),
      ));
      // The squash is its own timeline, which has to add up to the lift's: the
      // flight is whatever is left of rise + fall once the stretch is out of it.
      squash.value = withDelay(T.hold, withSequence(
        withTiming(CROUCH_SCALE, { duration: T.crouch, easing: IDLE_EASING }),
        withTiming(STRETCH_SCALE, { duration: T.stretch, easing: RISE_EASING }),
        withTiming(1, { duration: T.rise + T.fall - T.stretch, easing: IDLE_EASING }),
        withTiming(LAND_SCALE, { duration: T.landSquash, easing: FALL_EASING }),
        withTiming(1, { duration: T.landRecover, easing: RISE_EASING }),
      ));
      // The ponytail is left behind on the way up and held there until she is
      // down, then springs back past rest — a spring rather than a timing, so
      // how far it overshoots and how long it takes to settle are the
      // spring's to say.
      tail.value = withDelay(LEAVES_GROUND_AT, withSequence(
        withTiming(TAIL_DRAG, { duration: T.rise + T.fall, easing: RISE_EASING }),
        withSpring(0, TAIL_SPRING),
      ));
      // Idle repeats for as long as the reads take. Nothing here knows how long
      // that is, and an animation that ran out would leave her standing still
      // in front of a screen that is plainly still working. Each starts from
      // rest, so its first half-swing is the ramp in.
      bob.value = withDelay(SETTLED_AT, withRepeat(withSequence(
        withTiming(IDLE_BOB, { duration: T.bobHalf, easing: IDLE_EASING }),
        withTiming(0, { duration: T.bobHalf, easing: IDLE_EASING }),
      ), -1, false));
      sway.value = withDelay(SETTLED_AT, withRepeat(withSequence(
        withTiming(TAIL_SWAY, { duration: T.swayHalf, easing: IDLE_EASING }),
        withTiming(-TAIL_SWAY, { duration: T.swayHalf, easing: IDLE_EASING }),
      ), -1, false));
    }

    // The slow path needs words on both routes: reduced motion makes the wait
    // no shorter.
    captionOpacity.value = withDelay(
      T.captionThreshold,
      withTiming(1, { duration: T.captionFade }),
    );

    return () => {
      if (dissolveTimer.current) clearTimeout(dissolveTimer.current);
      pose.forEach(cancelAnimation);
      cancelAnimation(overlayOpacity);
      cancelAnimation(captionOpacity);
    };
  }, []);

  // The data decides when this ends.
  useEffect(() => {
    if (!ready || done.current) return;

    // Nothing is worth saying any more.
    if (captionOpacity.value === 0) cancelAnimation(captionOpacity);

    if (!reduced) {
      // Wherever the hop or the idle had got to, she eases back to rest. The
      // new animation replaces whatever the value was running — the endless
      // repeats and a hop still waiting to start included — so there is
      // nothing to cancel first. It rides the cross-fade rather than delaying
      // it: a cold start is not the place to spend time finishing a gesture
      // nobody is waiting on.
      const easing = Easing.out(Easing.quad);
      lift.value = withTiming(0, { duration: dissolveMs, easing });
      bob.value = withTiming(0, { duration: dissolveMs, easing });
      squash.value = withTiming(1, { duration: dissolveMs, easing });
      tail.value = withTiming(0, { duration: dissolveMs, easing });
      sway.value = withTiming(0, { duration: dissolveMs, easing });
    }

    startDissolve();
  }, [ready, reduced, dissolveMs, captionOpacity, lift, bob, squash, tail, sway, startDissolve]);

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
        <PennyMark
          size={MARK_SIZE}
          lift={lift}
          bob={bob}
          squash={squash}
          tail={tail}
          sway={sway}
        />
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
