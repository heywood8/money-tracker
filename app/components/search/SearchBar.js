import React, { useState, useCallback, useEffect, useRef, useImperativeHandle, forwardRef } from 'react';
import { View, TextInput, TouchableOpacity, StyleSheet, Text, Keyboard, Platform, ActivityIndicator, useWindowDimensions } from 'react-native';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, interpolateColor } from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { BORDER_RADIUS, FONT_SIZE, HORIZONTAL_PADDING, PILL_BORDER_ALPHA, PILL_SURFACE_ALPHA, SPACING } from '../../styles/designTokens';
import { withAlpha, selectionTint } from '../../utils/colorUtils';
import { TIMING_ENTER, TIMING_EXIT, DURATION_ENTER, DURATION_EXIT } from '../../utils/motion';
import { isReduceMotionEnabled } from '../../utils/reducedMotion';


// Both states share one pill of this height so the resting bar matches the
// Расход/Доход/Перевод type buttons and the open bar is exactly the same size.
const SEARCH_PILL_HEIGHT = 38;
// Resting pill spans ~70% of the available width; it grows to the full width
// when opened. The width is tweened (both ways) so one morphs into the other.
const COLLAPSED_WIDTH_RATIO = 0.7;
// How far the content travels while it crossfades: the magnifier gives way to the
// back arrow with a short slide, not a flight across the pill.
const CONTENT_SLIDE = 12;

// The curve and length of a change of state. Arriving at the open field is the
// part the user watches, so it decelerates over 260 ms; leaving it is a decision
// already made, so it accelerates away over 200 ms (see CLAUDE.md, subpanel
// pattern). `reduceMotion: 'system'` rides along in the shared timing configs.
const ENTER_TIMING = { ...TIMING_ENTER, duration: DURATION_ENTER };
const EXIT_TIMING = { ...TIMING_EXIT, duration: DURATION_EXIT };
// A ghost outlives its fade by a little, so it is never cut off on a late frame.
const GHOST_LINGER = DURATION_ENTER + 40;
// How long after a tween's nominal end the pill hands its resting look back to
// React. Same slack as the ghost, so a late frame still lands first.
const SETTLE_SLACK = 40;
// An arriving layer once its fade is over, as plain React props.
const SETTLED_LAYER = { opacity: 1, transform: [{ translateX: 0 }] };

// Why the resting pill is drawn from static styles: it must not depend on a
// UI-thread tween having been applied. The first Drive backup of the day flips
// the pill to its status line (and back) right at launch, under the cold-start
// screen, and there the tween's last frame could be lost, leaving the pill blank
// (content at opacity 0) and at full width until the user opened and left
// search. So the animated styles carry only the transition; once it is over,
// the end state comes from static styles that every React commit sets.

// The four things the pill can say. `open` is the field itself; the other three
// are the resting pill's `pillContent` (see PILL_CONTENT).
const MODE = {
  open: 'open',
  status: 'status',
  applied: 'applied',
  plain: 'plain',
};

// What the resting (collapsed) pill says. One value, chosen by the host:
//   plain   - the "Search" affordance;
//   applied - the accent-tinted list of what is applied, with an X that resets it;
//   status  - a background job's status line (today the Drive backup).
export const PILL_CONTENT = {
  plain: 'plain',
  applied: 'applied',
  status: 'status',
};

// One layer of the crossfade inside the pill. A layer that arrives (`out` false)
// fades in from nothing and slides in from `dir`; a ghost (`out`) is the picture
// of the state that just left, fading out and sliding the other way. Each layer
// owns its progress, which is read once at mount: a new state is a new layer, so
// a change of state while another is mid-flight never re-targets a running value.
// The timing runs on the UI thread.
const FadeLayer = ({ out = false, animate = false, dir = 0, timing = ENTER_TIMING, style = undefined, children }) => {
  const progress = useSharedValue(out || !animate ? 1 : 0);
  useEffect(() => {
    if (animate) progress.value = withTiming(out ? 0 : 1, timing);
  }, [animate, out, timing, progress]);
  const layerStyle = useAnimatedStyle(() => ({
    opacity: progress.value,
    transform: [{ translateX: (out ? -dir : dir) * CONTENT_SLIDE * (1 - progress.value) }],
  }), [out, dir]);
  // An arriving layer drops its animated style once the fade is over (or never
  // takes it, when it does not fade), so its content cannot be left at the
  // fade's starting opacity. A ghost is removed by its host instead.
  const [faded, setFaded] = useState(!animate);
  useEffect(() => {
    if (!animate || out) return undefined;
    const timer = setTimeout(() => setFaded(true), (timing.duration ?? DURATION_ENTER) + SETTLE_SLACK);
    return () => clearTimeout(timer);
  }, [animate, out, timing]);
  const settled = !out && faded;
  return (
    <Animated.View
      style={settled ? [style, SETTLED_LAYER] : [style, layerStyle]}
      pointerEvents={out ? 'none' : undefined}
      importantForAccessibility={out ? 'no-hide-descendants' : undefined}
      accessibilityElementsHidden={out || undefined}
    >
      {children}
    </Animated.View>
  );
};

FadeLayer.propTypes = {
  out: PropTypes.bool,
  animate: PropTypes.bool,
  dir: PropTypes.number,
  timing: PropTypes.shape({ duration: PropTypes.number }),
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  children: PropTypes.node,
};

// What a leaving state looked like, redrawn as a picture: no testIDs, no touch
// targets and hidden from TalkBack, so the controls that are really there stay
// the only ones (tests, Maestro and screen readers all find exactly one of each).
const GhostContent = ({ desc, colors, t }) => {
  if (desc.mode === MODE.status) {
    return (
      <View style={styles.statusRow}>
        <ActivityIndicator size="small" color={colors.primary} />
        <Text style={[styles.statusLabel, { color: colors.text }]} numberOfLines={1}>{desc.statusLabel}</Text>
        {desc.cancellable && <View style={styles.iconButton}><Icon name="close" size={22} color={colors.text} /></View>}
      </View>
    );
  }
  if (desc.mode === MODE.applied) {
    return (
      <View style={styles.appliedRow}>
        <View style={styles.appliedTouchable}>
          <Icon name="magnify" size={18} color={colors.primaryStrong || colors.primary} />
          <Text
            style={[styles.appliedLabel, { color: colors.primaryStrong || colors.primary }]}
            numberOfLines={1}
            ellipsizeMode="tail"
          >
            {desc.appliedLabel}
          </Text>
        </View>
        <View style={styles.iconButton}>
          <Icon name="close" size={20} color={colors.primaryStrong || colors.primary} />
        </View>
      </View>
    );
  }
  if (desc.mode === MODE.open) {
    return (
      <View style={styles.openRow}>
        <View style={styles.iconButton}><Icon name="arrow-left" size={22} color={colors.text} /></View>
        <View style={styles.searchInputContainer}>
          <Text
            style={[styles.searchInput, styles.ghostInputText, { color: desc.text ? colors.text : colors.mutedText }]}
            numberOfLines={1}
          >
            {desc.text || t('search_operations_placeholder')}
          </Text>
        </View>
      </View>
    );
  }
  return (
    <View style={styles.collapsedTouchable}>
      <Icon name="magnify" size={18} color={colors.text} />
      <Text style={[styles.collapsedLabel, { color: colors.mutedText }]} numberOfLines={1}>{t('search')}</Text>
    </View>
  );
};

GhostContent.propTypes = {
  desc: PropTypes.shape({
    mode: PropTypes.string.isRequired,
    appliedLabel: PropTypes.string,
    statusLabel: PropTypes.string,
    cancellable: PropTypes.bool,
    text: PropTypes.string,
  }).isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
};

const SearchBar = forwardRef(({
  searchText,
  onSearchTextChange,
  // Leaves search. Never touches the filters: the way out and the way to erase
  // are different controls (the X below only erases). Called with the text the
  // field holds at that moment, already sent through `onSearchTextChange`, so the
  // host can tell whether the search it is leaving holds text its own state has
  // not caught up with yet (the 300 ms debounce below).
  onClose,
  colors,
  t,
  collapsed = false,
  onCollapsedPress = undefined,
  pillContent = PILL_CONTENT.plain,
  // The applied text and facet values, already joined, for the `applied` pill.
  appliedLabel = '',
  // The X on the `applied` pill: resets the whole search (the host offers undo).
  onReset = undefined,
  statusLabel = null,
  onCancelStatus = undefined,
}, ref) => {
  const [localText, setLocalText] = useState(searchText);
  // Track the last value we sent to the parent so we can distinguish
  // "the parent just received our debounced update" (no-op) from
  // "the parent changed searchText externally" (e.g. clear-all).
  const lastSentRef = useRef(searchText);
  const localTextRef = useRef(localText);
  localTextRef.current = localText;
  const onChangeRef = useRef(onSearchTextChange);
  onChangeRef.current = onSearchTextChange;

  // Debounce local text into parent state.
  // Skip the initial mount call — there's nothing new to send.
  const isInitialMountRef = useRef(true);
  useEffect(() => {
    if (isInitialMountRef.current) {
      isInitialMountRef.current = false;
      return undefined;
    }
    const timer = setTimeout(() => {
      // Already sent (a flush on exit, or the clear button, beat the timer).
      if (lastSentRef.current === localText) return;
      lastSentRef.current = localText;
      onSearchTextChange(localText);
    }, 300);
    return () => clearTimeout(timer);
  }, [localText, onSearchTextChange]);

  // Sync local text when searchText changes externally (e.g. clear-all from outside).
  useEffect(() => {
    if (searchText !== lastSentRef.current) {
      lastSentRef.current = searchText;
      setLocalText(searchText);
    }
  }, [searchText]);

  // Flush any pending debounced change on unmount so closing the search bar
  // mid-typing doesn't discard the last keystrokes.
  useEffect(() => {
    return () => {
      if (lastSentRef.current !== localTextRef.current) {
        onChangeRef.current(localTextRef.current);
      }
    };
  }, []);

  // A background job (today: the Drive backup) borrows the pill to say what it is
  // doing. It takes over only the resting bar: a pill the user has opened is one
  // they are typing into, and a status that swallowed the query mid-word would
  // cost more than the notice is worth. The host decides whether the pill is free
  // to carry it (see `pillContent`); a pill listing applied filters is not, and
  // the host shows the status elsewhere.
  const showStatus = collapsed && pillContent === PILL_CONTENT.status && Boolean(statusLabel);
  const showApplied = collapsed && !showStatus && pillContent === PILL_CONTENT.applied;

  // ---- width morph between collapsed (~70%) and open (100%) ----
  // The width is animated in PIXELS (smooth numeric tween, both directions) via
  // Reanimated, so the tween runs on the UI thread and stays smooth even while
  // the JS thread is busy with filter/search work. The content sits in a
  // fixed-width holder that the pill clips with overflow:hidden, so the content
  // lays out exactly once — only the pill's visible width changes per frame,
  // which keeps open AND close animating identically (an animated percentage
  // re-flows the flex content every frame).
  // Seed only — onLayout below replaces it with the real measurement. Read live
  // rather than once at module load so a fold or rotation before the first
  // layout does not seed the width of the screen the app started on.
  const { width: screenWidth } = useWindowDimensions();
  const [available, setAvailable] = useState(() => Math.max(0, screenWidth - 2 * HORIZONTAL_PADDING));
  // Full width for the open bar, for a status line (a label, a spinner and a
  // cancel button) and for the applied-filters list, which would clip at the
  // resting 70%.
  const expanded = !collapsed || showStatus || showApplied;
  // 0 = collapsed (~70%), 1 = open (100%). Driven by withTiming on the UI thread.
  const morph = useSharedValue(expanded ? 1 : 0);
  // 0 = plain surface, 1 = the accent-tinted applied pill. The tint is tweened
  // with the content, so applied -> open does not swap colour on the first frame.
  const tint = useSharedValue(showApplied ? 1 : 0);

  // Only animate on actual open/close transitions, not on first mount — the bar
  // should appear in its current state without animating in. Opening the pill
  // decelerates, closing it accelerates away (see ENTER_TIMING / EXIT_TIMING); the
  // OS "remove animations" setting skips the tween and lands on the end state.
  const morphMountedRef = useRef(false);
  useEffect(() => {
    if (!morphMountedRef.current) {
      morphMountedRef.current = true;
      morph.value = expanded ? 1 : 0;
      tint.value = showApplied ? 1 : 0;
      return;
    }
    if (isReduceMotionEnabled()) {
      morph.value = expanded ? 1 : 0;
      tint.value = showApplied ? 1 : 0;
      return;
    }
    const timing = expanded ? ENTER_TIMING : EXIT_TIMING;
    morph.value = withTiming(expanded ? 1 : 0, timing);
    tint.value = withTiming(showApplied ? 1 : 0, timing);
  }, [expanded, showApplied, morph, tint]);

  // The pill's width and colours rest on static styles; the animated ones are
  // attached only while the morph or the tint is under way (see SETTLE_SLACK).
  // Read while rendering, so the frame that starts a transition already has them.
  const pillKey = `${expanded}|${showApplied}`;
  const [restingKey, setRestingKey] = useState(pillKey);
  const pillSettled = restingKey === pillKey;
  useEffect(() => {
    if (pillSettled) return undefined;
    if (isReduceMotionEnabled()) {
      setRestingKey(pillKey);
      return undefined;
    }
    const duration = expanded ? DURATION_ENTER : DURATION_EXIT;
    const timer = setTimeout(() => setRestingKey(pillKey), duration + SETTLE_SLACK);
    return () => clearTimeout(timer);
  }, [pillSettled, pillKey, expanded]);

  // ---- crossfade between what the pill says ----
  // The pill's content changes with its state (the field, the status line, the
  // applied list, the Search affordance). The new content is mounted at once, at
  // zero opacity, and fades in; a picture of the old one (`ghost`) fades out on
  // top and is dropped when it is gone. Detected while rendering, so the first
  // frame of the new state already carries both and nothing flashes in full.
  const mode = !collapsed ? MODE.open : showStatus ? MODE.status : showApplied ? MODE.applied : MODE.plain;
  const [prevMode, setPrevMode] = useState(mode);
  const [motion, setMotion] = useState({ animate: false, dir: 0, timing: ENTER_TIMING });
  const [ghost, setGhost] = useState(null);
  // The last state that was on screen, for the ghost to draw. Written in an effect
  // so it is only ever a committed render.
  const shownRef = useRef({ mode });
  const hasCancel = !!onCancelStatus;
  useEffect(() => {
    shownRef.current = { mode, appliedLabel, statusLabel, text: localText, cancellable: hasCancel };
  });
  if (mode !== prevMode) {
    setPrevMode(mode);
    const animate = !isReduceMotionEnabled();
    setMotion({
      animate,
      // Into the field the content arrives from the left, where the back arrow
      // lives; out of it, from the right. Between the resting states it only fades.
      dir: mode === MODE.open ? -1 : prevMode === MODE.open ? 1 : 0,
      timing: prevMode === MODE.open ? EXIT_TIMING : ENTER_TIMING,
    });
    setGhost(animate ? { ...shownRef.current, id: (ghost?.id || 0) + 1 } : null);
  }
  const ghostId = ghost?.id;
  useEffect(() => {
    if (ghostId === undefined) return undefined;
    const timer = setTimeout(() => setGhost(null), GHOST_LINGER);
    return () => clearTimeout(timer);
  }, [ghostId]);

  const handleContainerLayout = useCallback((e) => {
    setAvailable(Math.max(0, e.nativeEvent.layout.width - 2 * HORIZONTAL_PADDING));
  }, []);

  // Interpolate the pill width on the UI thread. Reanimated animates layout
  // props (width) directly, so the pill grows from the left just like before.
  const pillAnimatedStyle = useAnimatedStyle(() => {
    const collapsedWidth = available * COLLAPSED_WIDTH_RATIO;
    return {
      width: collapsedWidth + (available - collapsedWidth) * morph.value,
    };
  }, [available]);

  // The colours the pill settles on are in the static style below; this carries
  // them across while the tint tweens.
  const plainBackground = withAlpha(colors.surface, PILL_SURFACE_ALPHA);
  const plainBorder = withAlpha(colors.border, PILL_BORDER_ALPHA);
  const appliedBackground = selectionTint(colors.primary, colors.surface);
  const tintAnimatedStyle = useAnimatedStyle(() => ({
    backgroundColor: interpolateColor(tint.value, [0, 1], [plainBackground, appliedBackground]),
    borderColor: interpolateColor(tint.value, [0, 1], [plainBorder, colors.primary]),
  }), [plainBackground, plainBorder, appliedBackground, colors.primary]);

  const handleClear = useCallback(() => {
    setLocalText('');
    lastSentRef.current = '';
    onSearchTextChange('');
  }, [onSearchTextChange]);

  // Sends whatever the field holds to the parent now instead of after the
  // debounce, and returns it. Leaving search inside the 300 ms window would
  // otherwise close it over a state that does not have the last keystrokes yet,
  // and the resting pill would show "plain" and then jump to "applied".
  const flush = useCallback(() => {
    const text = localTextRef.current;
    if (lastSentRef.current !== text) {
      lastSentRef.current = text;
      onChangeRef.current(text);
    }
    return text;
  }, []);

  // The system back button leaves search from the screen, which cannot see the
  // field's text; it flushes through this handle first.
  useImperativeHandle(ref, () => ({ flush }), [flush]);

  const handleExit = useCallback(() => {
    Keyboard.dismiss();
    onClose(flush());
  }, [onClose, flush]);

  return (
    <View
      testID="search-bar-container"
      style={styles.container}
      onLayout={handleContainerLayout}
      pointerEvents="box-none"
    >
      <Animated.View
        testID="search-pill"
        style={[
          styles.pill,
          // The colours the pill ends on. They are what a test or a reduced-motion
          // frame sees; while the tint tweens the animated style below carries it.
          showApplied
            ? { backgroundColor: appliedBackground, borderColor: colors.primary }
            : { backgroundColor: plainBackground, borderColor: plainBorder },
          // At rest the width is static too; the animated styles ride along only
          // while the pill changes (see pillSettled).
          ...(pillSettled
            ? [{ width: expanded ? available : available * COLLAPSED_WIDTH_RATIO }]
            : [pillAnimatedStyle, tintAnimatedStyle]),
        ]}
      >
        {/* Fixed-width content holder — laid out once at the full width and
            clipped by the (animating) pill, so only the pill's width changes.
            It is also the layer that fades in when the state changes; keyed on
            the mode so each state is a fresh layer with its own fade. */}
        <FadeLayer
          key={mode}
          animate={motion.animate}
          dir={motion.dir}
          timing={motion.timing}
          style={[styles.contentHolder, { width: available }]}
        >
          {showStatus ? (
            <View style={styles.statusRow} testID="search-bar-status">
              <ActivityIndicator size="small" color={colors.primary} />
              {/* Live region rather than a progressbar role: the phase changes
                  several times during a run, and TalkBack should read the new
                  line without the user having to go looking for it. */}
              <Text
                style={[styles.statusLabel, { color: colors.text }]}
                numberOfLines={1}
                accessibilityLiveRegion="polite"
              >
                {statusLabel}
              </Text>
              {!!onCancelStatus && (
                <TouchableOpacity
                  testID="cancel-status-button"
                  onPress={onCancelStatus}
                  style={styles.iconButton}
                  hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                  accessibilityRole="button"
                  accessibilityLabel={t('cancel')}
                >
                  <Icon name="close" size={22} color={colors.text} />
                </TouchableOpacity>
              )}
            </View>
          ) : showApplied ? (
            <View style={styles.appliedRow} testID="search-bar-applied">
              {/* Tapping anywhere but the X reopens search with the same state. */}
              <TouchableOpacity
                testID="search-input-container"
                activeOpacity={0.6}
                onPress={onCollapsedPress}
                accessibilityRole="button"
                accessibilityLabel={`${t('search')}: ${appliedLabel}`}
                style={styles.appliedTouchable}
              >
                <Icon name="magnify" size={18} color={colors.primaryStrong || colors.primary} />
                <Text
                  testID="search-applied-label"
                  style={[styles.appliedLabel, { color: colors.primaryStrong || colors.primary }]}
                  numberOfLines={1}
                  ellipsizeMode="tail"
                >
                  {appliedLabel}
                </Text>
              </TouchableOpacity>
              <TouchableOpacity
                testID="reset-search-button"
                onPress={onReset}
                style={styles.iconButton}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={t('reset_all_filters')}
              >
                <Icon name="close" size={20} color={colors.primaryStrong || colors.primary} />
              </TouchableOpacity>
            </View>
          ) : collapsed ? (
            <TouchableOpacity
              testID="search-input-container"
              activeOpacity={0.6}
              onPress={onCollapsedPress}
              accessibilityRole="button"
              accessibilityLabel={t('search')}
              style={styles.collapsedTouchable}
            >
              <Icon name="magnify" size={18} color={colors.text} />
              <Text style={[styles.collapsedLabel, { color: colors.mutedText }]} numberOfLines={1}>
                {t('search')}
              </Text>
            </TouchableOpacity>
          ) : (
            <View style={styles.openRow}>
              <TouchableOpacity
                testID="exit-search-button"
                onPress={handleExit}
                style={styles.iconButton}
                hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
                accessibilityRole="button"
                accessibilityLabel={t('exit_search')}
              >
                <Icon name="arrow-left" size={22} color={colors.text} />
              </TouchableOpacity>
              <View testID="search-input-container" style={styles.searchInputContainer}>
                <TextInput
                  style={[styles.searchInput, { color: colors.text }]}
                  value={localText}
                  onChangeText={setLocalText}
                  placeholder={t('search_operations_placeholder')}
                  placeholderTextColor={colors.mutedText}
                  autoFocus
                  autoCorrect={false}
                  autoCapitalize="none"
                />
                {localText.length > 0 && (
                  <TouchableOpacity
                    testID="clear-search-button"
                    onPress={handleClear}
                    style={styles.clearTextButton}
                    hitSlop={{ top: 10, bottom: 10, left: 4, right: 4 }}
                    accessibilityRole="button"
                    accessibilityLabel={t('clear_text')}
                  >
                    <Icon name="close-circle" size={20} color={colors.mutedText} />
                  </TouchableOpacity>
                )}
              </View>
            </View>
          )}
        </FadeLayer>
        {/* The state that just left, fading out over the new one. */}
        {ghost && (
          <FadeLayer
            key={`ghost-${ghost.id}`}
            out
            animate
            dir={motion.dir}
            timing={motion.timing}
            style={[styles.ghostLayer, { width: available }]}
          >
            <GhostContent desc={ghost} colors={colors} t={t} />
          </FadeLayer>
        )}
      </Animated.View>
    </View>
  );
});

SearchBar.displayName = 'SearchBar';

SearchBar.propTypes = {
  searchText: PropTypes.string.isRequired,
  onSearchTextChange: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  colors: PropTypes.shape({
    surface: PropTypes.string.isRequired,
    border: PropTypes.string.isRequired,
    text: PropTypes.string.isRequired,
    mutedText: PropTypes.string.isRequired,
    primary: PropTypes.string.isRequired,
    primaryStrong: PropTypes.string,
  }).isRequired,
  t: PropTypes.func.isRequired,
  collapsed: PropTypes.bool,
  onCollapsedPress: PropTypes.func,
  pillContent: PropTypes.oneOf(Object.values(PILL_CONTENT)),
  appliedLabel: PropTypes.string,
  onReset: PropTypes.func,
  statusLabel: PropTypes.string,
  onCancelStatus: PropTypes.func,
};

const styles = StyleSheet.create({
  appliedLabel: {
    flexShrink: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: '600',
  },
  appliedRow: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.xs,
  },
  appliedTouchable: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    height: '100%',
  },
  clearTextButton: {
    alignItems: 'center',
    height: 36,
    justifyContent: 'center',
    width: 44,
  },
  collapsedLabel: {
    fontSize: FONT_SIZE.md,
  },
  // Fills the holder so a tap anywhere on the resting pill opens search,
  // with the icon + label centered inside.
  collapsedTouchable: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'center',
  },
  container: {
    alignItems: 'center',
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: SPACING.xs,
    width: '100%',
  },
  contentHolder: {
    flexDirection: 'row',
    height: '100%',
  },
  ghostInputText: {
    textAlignVertical: 'center',
  },
  // The ghost sits over the live content, same width, same row. No `left`: with
  // no inset on the main axis the pill's justifyContent places it, exactly as it
  // places the live holder, so the two stay aligned while the pill is narrower
  // than the content.
  ghostLayer: {
    flexDirection: 'row',
    height: '100%',
    position: 'absolute',
    top: 0,
  },
  iconButton: {
    alignItems: 'center',
    borderRadius: 6,
    height: 36,
    justifyContent: 'center',
    width: 44,
  },
  openRow: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    paddingLeft: SPACING.xs,
    paddingRight: SPACING.xs,
  },
  pill: {
    alignSelf: 'center',
    borderRadius: BORDER_RADIUS.pill,
    borderWidth: 1,
    flexDirection: 'row',
    height: SEARCH_PILL_HEIGHT,
    justifyContent: 'center',
    overflow: 'hidden',
    ...Platform.select({
      android: {
        elevation: 8,
      },
      ios: {
        shadowColor: '#000',
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.15,
        shadowRadius: 12,
      },
    }),
  },
  searchInput: {
    flex: 1,
    fontSize: FONT_SIZE.base,
    height: '100%',
    paddingVertical: 0,
  },
  searchInputContainer: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.xs,
    height: '100%',
  },
  statusLabel: {
    flex: 1,
    fontSize: FONT_SIZE.md,
  },
  statusRow: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.md,
    paddingLeft: SPACING.lg,
    paddingRight: SPACING.xs,
  },
});

export default SearchBar;
