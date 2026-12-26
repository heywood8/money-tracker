import React, { useCallback, useEffect, useRef } from 'react';
import { Animated, StyleSheet } from 'react-native';
import { useAccountsData } from '../../contexts/AccountsDataContext';
import { useLocalization } from '../../contexts/LocalizationContext';
import { useTourActions, useTourState } from '../../contexts/TourContext';
import { TOUR_STATE, rememberTour } from '../../services/tourState';
import { DURATION } from '../../styles/designTokens';
import IconButton from '../IconButton';
import { WHITE } from '../yearReview/palette';
import Tour from './Tour';

/**
 * The tour over the app: the same pages, without the ones that open the first books. All
 * it writes is that it has been seen.
 */
const TourOverlay = () => {
  const { t, language } = useLocalization();
  const { visibleAccounts } = useAccountsData();
  const { closeTour } = useTourActions();
  const opacity = useRef(new Animated.Value(0)).current;
  const fade = useCallback((toValue, onEnd) => {
    Animated.timing(opacity, { toValue, duration: DURATION.normal, useNativeDriver: true }).start(onEnd);
  }, [opacity]);
  // Remembered once the app is out of sight: the card that offers the tour goes with it.
  useEffect(() => { fade(1, () => rememberTour(TOUR_STATE.seen)); }, [fade]);
  const close = useCallback(() => fade(0, closeTour), [fade, closeTour]);

  return (
    <Animated.View style={[StyleSheet.absoluteFill, { opacity }]} testID="tour-replay">
      <Tour
        language={language}
        t={t}
        hasSetup={false}
        isReplay
        ownCurrency={visibleAccounts[0]?.currency}
        corner={<IconButton name="close" color={WHITE} label={t('close')} onPress={close} testID="tour-close" />}
        onDone={close}
      />
    </Animated.View>
  );
};

/** Mounted once, beside the app's content (see App.js), and nothing until it is asked for. */
const TourHost = () => (useTourState() ? <TourOverlay /> : null);

export default TourHost;
