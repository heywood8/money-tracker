import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, Animated, Easing, Pressable, StatusBar, StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import IconButton from '../IconButton';
import useReviewText from '../../hooks/useReviewText';
import { storyCards } from '../../utils/yearReview';
import { isReduceMotionEnabled, motionDuration } from '../../utils/reducedMotion';
import { BORDER_RADIUS, HEIGHTS, SPACING } from '../../styles/designTokens';
import { CARD_COLORS } from './palette';
import { STORY_CARDS } from './StoryCards';
import { StoryText, STORY_TEXT } from './StoryText';
import YearShareSheet from './YearShareSheet';

/** How long a card stays before the next one comes on its own. */
export const CARD_DURATION_MS = 7000;
// Longer than this a press is a pause, not a tap.
const HOLD_MS = 250;
const CARD_RISE = 18;
const CARD_ENTER_MS = 420;

/**
 * Turns the cards over by themselves, with a bar that fills meanwhile.
 *
 * A pause keeps the time already spent. With "Remove animations" on, or a screen
 * reader running, nothing moves by itself: the bar stands full and the user taps.
 */
const useCardTimer = ({ index, isLast, isPaused, onDone }) => {
  const progress = useRef(new Animated.Value(0)).current;
  const elapsedRef = useRef(0);
  const [isManual, setIsManual] = useState(isReduceMotionEnabled);

  useEffect(() => {
    let isMounted = true;
    const apply = (isReading) => {
      if (isMounted) setIsManual(isReading || isReduceMotionEnabled());
    };
    Promise.resolve(AccessibilityInfo.isScreenReaderEnabled?.()).then(apply).catch(() => {});
    const subscription = AccessibilityInfo.addEventListener?.('screenReaderChanged', apply);
    return () => {
      isMounted = false;
      subscription?.remove?.();
    };
  }, []);

  // Before the timer below, which reads what this resets.
  useEffect(() => {
    elapsedRef.current = 0;
    progress.setValue(0);
  }, [index, progress]);

  useEffect(() => {
    if (isManual) {
      progress.setValue(1);
      return undefined;
    }
    if (isPaused) return undefined;
    const remaining = CARD_DURATION_MS - elapsedRef.current;
    const startedAt = Date.now();
    Animated.timing(progress, {
      toValue: 1, duration: remaining, easing: Easing.linear, useNativeDriver: true,
    }).start();
    const timer = isLast ? null : setTimeout(onDone, remaining);
    return () => {
      clearTimeout(timer);
      progress.stopAnimation();
      elapsedRef.current = Math.min(CARD_DURATION_MS, elapsedRef.current + Date.now() - startedAt);
    };
  }, [index, isManual, isPaused, isLast, onDone, progress]);

  return progress;
};

/** A card rising into place. Keyed on the card, so every one of them arrives. */
const CardEntrance = ({ children }) => {
  const progress = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(progress, {
      toValue: 1, duration: motionDuration(CARD_ENTER_MS), easing: Easing.out(Easing.cubic), useNativeDriver: true,
    }).start();
  }, [progress]);
  const style = useMemo(() => ({
    opacity: progress,
    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [CARD_RISE, 0] }) }],
  }), [progress]);
  return <Animated.View style={[styles.card, style]} pointerEvents="box-none">{children}</Animated.View>;
};

CardEntrance.propTypes = { children: PropTypes.node };

/**
 * A year as a story: one card at a time, tapped through or left to turn by itself.
 * A tap on the left goes back, anywhere else goes on, holding pauses.
 */
const YearStory = ({ review, currency, onClose, onAlbum }) => {
  const insets = useSafeAreaInsets();
  const text = useReviewText(currency);
  const cards = useMemo(() => storyCards(review), [review]);
  const [index, setIndex] = useState(0);
  const [isHeld, setIsHeld] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  const last = cards.length - 1;
  const name = cards[index];
  const colors = CARD_COLORS[name];
  const Card = STORY_CARDS[name];

  const goNext = useCallback(() => setIndex((current) => Math.min(current + 1, last)), [last]);
  const goBack = useCallback(() => setIndex((current) => Math.max(current - 1, 0)), []);
  const hold = useCallback(() => setIsHeld(true), []);
  const release = useCallback(() => setIsHeld(false), []);
  const openShare = useCallback(() => setIsSharing(true), []);
  const closeShare = useCallback(() => setIsSharing(false), []);

  const progress = useCardTimer({ index, isLast: index === last, isPaused: isHeld || isSharing, onDone: goNext });

  const tapZone = {
    onPressIn: hold,
    onPressOut: release,
    // Only so that the end of a long press is not taken for a tap.
    onLongPress: hold,
    delayLongPress: HOLD_MS,
    accessibilityRole: 'button',
  };

  return (
    <View style={[styles.story, { backgroundColor: colors.background }]} testID={`year-story-${name}`}>
      <StatusBar barStyle={colors.isDark ? 'light-content' : 'dark-content'} />
      <Pressable {...tapZone} onPress={goNext} accessibilityLabel={text.t('year_review_next_card')} style={styles.nextZone} testID="year-story-next" />
      <Pressable {...tapZone} onPress={goBack} accessibilityLabel={text.t('year_review_previous_card')} style={styles.previousZone} testID="year-story-previous" />

      <View style={[styles.top, { paddingTop: insets.top + SPACING.sm }]} pointerEvents="box-none">
        <View style={styles.segments} importantForAccessibility="no-hide-descendants">
          {cards.map((card, position) => (
            <View key={card} style={[styles.segment, { backgroundColor: colors.track }]}>
              {position <= index && (
                <Animated.View
                  style={[
                    styles.segmentFill,
                    { backgroundColor: colors.ink },
                    position === index && { transform: [{ scaleX: progress }] },
                  ]}
                />
              )}
            </View>
          ))}
        </View>
        <View style={styles.header} pointerEvents="box-none">
          <StoryText color={colors.ink} numberOfLines={1} style={[styles.title, STORY_TEXT.strong]}>
            {text.fill('year_review_title', { year: review.year })}
          </StoryText>
          <IconButton name="share-variant" size={20} color={colors.ink} label={text.t('year_review_share')} onPress={openShare} testID="year-story-share" />
          <IconButton name="close" color={colors.ink} label={text.t('close')} onPress={onClose} testID="year-story-close" />
        </View>
      </View>

      <View style={[styles.body, { paddingBottom: insets.bottom + SPACING.xxl }]} pointerEvents="box-none">
        <CardEntrance key={name}>
          {/* Every card but the last lets the taps through to the zones behind it. */}
          <View style={styles.card} pointerEvents={name === 'coin' ? 'box-none' : 'none'}>
            <Card review={review} text={text} onShare={openShare} onAlbum={onAlbum} />
          </View>
        </CardEntrance>
      </View>

      <YearShareSheet visible={isSharing} review={review} text={text} onClose={closeShare} />
    </View>
  );
};

YearStory.propTypes = {
  review: PropTypes.object.isRequired,
  currency: PropTypes.string.isRequired,
  onClose: PropTypes.func.isRequired,
  onAlbum: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  body: {
    flex: 1,
    paddingHorizontal: SPACING.xxl,
    paddingTop: SPACING.lg,
  },
  card: {
    flex: 1,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row',
    height: HEIGHTS.input,
    paddingLeft: SPACING.sm,
  },
  nextZone: {
    ...StyleSheet.absoluteFill,
    left: '33%',
  },
  previousZone: {
    ...StyleSheet.absoluteFill,
    right: '67%',
  },
  segment: {
    borderRadius: BORDER_RADIUS.pill,
    flex: 1,
    height: 3,
    overflow: 'hidden',
  },
  segmentFill: {
    height: 3,
    transformOrigin: 'left',
  },
  segments: {
    flexDirection: 'row',
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
  },
  story: {
    flex: 1,
    overflow: 'hidden',
  },
  title: {
    flex: 1,
  },
  top: {
    paddingHorizontal: SPACING.lg,
  },
});

export default YearStory;
