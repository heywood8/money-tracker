import React, { useCallback, useEffect, useRef } from 'react';
import { ActivityIndicator, Animated, BackHandler, StatusBar, StyleSheet, Text, View } from 'react-native';
import PropTypes from 'prop-types';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import IconButton from '../IconButton';
import Tappable from '../Tappable';
import { useLocalization } from '../../contexts/LocalizationContext';
import { useThemeColors } from '../../contexts/ThemeColorsContext';
import { useYearReviewActions, useYearReviewState } from '../../contexts/YearReviewContext';
import useYearReviews from '../../hooks/useYearReviews';
import { BUTTON_COMPACT, BUTTON_TEXT } from '../../styles/componentStyles';
import { DURATION, FONT_SIZE, SPACING } from '../../styles/designTokens';
import { GOLD, NAVY, NAVY_MUTED, WHITE } from './palette';
import YearAlbum from './YearAlbum';
import YearStory from './YearStory';

/**
 * Shown until the figures are there, and in their place when they cannot be read.
 * Painted as the page to come, so that nothing flashes in between: the story's
 * cover is navy, the album is the app's own background.
 */
const WaitingPage = ({ isStory, hasFailed, onRetry, onClose }) => {
  const { colors } = useThemeColors();
  const { t } = useLocalization();
  const insets = useSafeAreaInsets();
  return (
    <View style={[styles.waiting, { backgroundColor: isStory ? NAVY : colors.background, paddingTop: insets.top }]}>
      {isStory ? <StatusBar barStyle="light-content" /> : null}
      <View style={styles.waitingHeader}>
        <IconButton name="close" color={isStory ? WHITE : colors.text} label={t('close')} onPress={onClose} testID="year-review-close" />
      </View>
      <View style={styles.waitingBody}>
        {hasFailed ? (
          <>
            <Text style={[styles.failed, { color: isStory ? NAVY_MUTED : colors.mutedText }]}>{t('year_review_failed')}</Text>
            <Tappable onPress={onRetry} style={BUTTON_COMPACT} accessibilityRole="button" accessibilityLabel={t('retry')} testID="year-review-retry">
              <Text style={[BUTTON_TEXT, { color: isStory ? GOLD : colors.primaryStrong }]}>{t('retry')}</Text>
            </Tappable>
          </>
        ) : <ActivityIndicator color={isStory ? GOLD : colors.primary} size="large" />}
      </View>
    </View>
  );
};

WaitingPage.propTypes = {
  isStory: PropTypes.bool.isRequired,
  hasFailed: PropTypes.bool.isRequired,
  onRetry: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};

const YearReviewOverlay = ({ shown }) => {
  const { screen, year, currency, fromAlbum } = shown;
  const { openStory, openAlbum, close } = useYearReviewActions();
  // From the album every year is there already, so a coin opens at once.
  const isAlbumRead = screen === 'album' || Boolean(fromAlbum);
  const { status, reviews, reload } = useYearReviews({
    year: isAlbumRead ? null : year, currency,
  });

  // The overlay is not a native window, so the back button is ours to handle.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      close();
      return true;
    });
    return () => subscription.remove();
  }, [close]);

  const opacity = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    Animated.timing(opacity, { toValue: 1, duration: DURATION.fast, useNativeDriver: true }).start();
  }, [opacity]);

  const openYear = useCallback((opened) => openStory({ year: opened, currency }), [openStory, currency]);
  const showAlbum = useCallback(() => openAlbum({ currency }), [openAlbum, currency]);

  const review = reviews.get(year);
  let content;
  if (status === 'ready' && screen === 'album') {
    content = <YearAlbum reviews={reviews} currency={currency} onOpen={openYear} onClose={close} />;
  } else if (status === 'ready' && review) {
    content = (
      <YearStory
        review={review}
        currency={currency}
        onClose={close}
        onAlbum={showAlbum}
      />
    );
  } else {
    // "Ready" without the year is a year whose records are gone: a failure too.
    content = <WaitingPage isStory={screen === 'story'} hasFailed={status !== 'loading'} onRetry={reload} onClose={close} />;
  }

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} testID="year-review">
      {content}
    </Animated.View>
  );
};

YearReviewOverlay.propTypes = {
  shown: PropTypes.shape({
    screen: PropTypes.oneOf(['story', 'album']).isRequired,
    year: PropTypes.number,
    currency: PropTypes.string,
    fromAlbum: PropTypes.bool,
  }).isRequired,
};

/**
 * Draws the Year in Review over the whole app. Mounted once, beside the app's
 * content (see App.js), and nothing at all until something is opened.
 */
const YearReviewHost = () => {
  const shown = useYearReviewState();
  return shown ? <YearReviewOverlay shown={shown} /> : null;
};

const styles = StyleSheet.create({
  failed: {
    fontSize: FONT_SIZE.base,
    textAlign: 'center',
  },
  waiting: {
    flex: 1,
  },
  waitingBody: {
    alignItems: 'center',
    flex: 1,
    gap: SPACING.md,
    justifyContent: 'center',
    padding: SPACING.xxl,
  },
  waitingHeader: {
    alignItems: 'flex-end',
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.lg,
  },
});

export default YearReviewHost;
