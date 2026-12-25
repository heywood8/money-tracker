import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, useWindowDimensions, View } from 'react-native';
import PropTypes from 'prop-types';
import BottomSheet from '../BottomSheet';
import { SwitchCard, SwitchCardRow } from '../SwitchCard';
import Tappable from '../Tappable';
import { useThemeColors } from '../../contexts/ThemeColorsContext';
import { shareViewAsImage } from '../../services/shareImage';
import { BUTTON_PILL, BUTTON_TEXT, MODAL_TITLE } from '../../styles/componentStyles';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, SPACING } from '../../styles/designTokens';
import { GOLD, NAVY, NAVY_LINE, NAVY_MUTED, WHITE } from './palette';
import { reviewFacts } from './StoryCards';
import YearCoin from './YearCoin';

// The picture is laid out at the size it is sent in (9:16, the shape of a phone
// story) and only scaled down to be looked at, so the preview is the picture.
const PICTURE_WIDTH = 360;
const PICTURE_HEIGHT = 640;
const PREVIEW_MAX_HEIGHT = 384;
const PREVIEW_SHARE = 0.45;

const PictureLine = ({ label, value }) => (
  <View style={styles.line}>
    <Text allowFontScaling={false} style={styles.lineLabel}>{label}</Text>
    <Text allowFontScaling={false} numberOfLines={1} style={styles.lineValue}>{value}</Text>
  </View>
);

PictureLine.propTypes = { label: PropTypes.string.isRequired, value: PropTypes.string.isRequired };

/** What gets sent: the coin, the character and a few figures. */
const SharePicture = ({ review, text, withSums }) => (
  <View style={styles.picture}>
    <YearCoin
      year={review.year}
      activeMonths={review.activeMonths}
      metal={review.metal}
      icon={text.categoryIcon(review.topCategories[0]?.id)}
      size={236}
    />
    <Text allowFontScaling={false} numberOfLines={2} adjustsFontSizeToFit style={styles.character}>
      {text.character(review)}
    </Text>
    <View style={styles.spacer} />
    <PictureLine label={text.t('year_review_records')} value={text.number(review.records)} />
    {reviewFacts(review, text).map((fact) => (
      <PictureLine key={fact.key} label={fact.label} value={fact.value} />
    ))}
    {withSums ? <PictureLine label={text.t('year_review_spent')} value={text.money(review.spent)} /> : null}
    <Text allowFontScaling={false} style={styles.footer}>{text.t('year_review_share_footer')}</Text>
  </View>
);

SharePicture.propTypes = {
  review: PropTypes.object.isRequired,
  text: PropTypes.object.isRequired,
  withSums: PropTypes.bool.isRequired,
};

/**
 * Sharing a year: the picture as it will be sent, and whether it says sums. Sums
 * are off until asked for each time, and cannot be asked for at all while the app
 * hides balances.
 */
const YearShareSheet = ({ visible, review, text, onClose }) => {
  const { colors } = useThemeColors();
  const { height } = useWindowDimensions();
  const pictureRef = useRef(null);
  const [withSums, setWithSums] = useState(false);
  // null | 'sending' | 'failed'
  const [status, setStatus] = useState(null);

  const scale = Math.min(PREVIEW_MAX_HEIGHT, height * PREVIEW_SHARE) / PICTURE_HEIGHT;

  const close = useCallback(() => {
    setWithSums(false);
    setStatus(null);
    onClose();
  }, [onClose]);

  const send = useCallback(async () => {
    setStatus('sending');
    try {
      await shareViewAsImage(pictureRef, `penny-${review.year}`);
      setStatus(null);
    } catch (error) {
      console.error('[YearShareSheet] Failed to share the year:', error);
      setStatus('failed');
    }
  }, [review.year]);

  const isSending = status === 'sending';

  return (
    <BottomSheet
      visible={visible}
      onDismiss={close}
      heightShare={0.92}
      testID="year-share-sheet"
      header={(
        <Text style={[styles.sheetTitle, { color: colors.text }]}>{text.t('year_review_share_title')}</Text>
      )}
    >
      <View style={styles.sheet}>
        <View style={[styles.preview, { width: PICTURE_WIDTH * scale, height: PICTURE_HEIGHT * scale }]}>
          <View style={[styles.pictureScaler, { transform: [{ scale }] }]}>
            <View ref={pictureRef} collapsable={false} testID="year-share-picture">
              <SharePicture review={review} text={text} withSums={withSums} />
            </View>
          </View>
        </View>
        {text.hideBalances ? null : (
          <SwitchCard>
            <SwitchCardRow
              title={text.t('year_review_share_sums')}
              hint={text.t('year_review_share_sums_hint')}
              value={withSums}
              onValueChange={setWithSums}
              testID="year-share-sums"
            />
          </SwitchCard>
        )}
        {status === 'failed' ? (
          <Text style={[styles.error, { color: colors.destructive }]} accessibilityLiveRegion="polite">
            {text.t('year_review_share_failed')}
          </Text>
        ) : null}
        <Tappable
          onPress={send}
          disabled={isSending}
          style={[styles.send, { backgroundColor: colors.primaryFill }]}
          accessibilityRole="button"
          accessibilityLabel={text.t('year_review_share_send')}
          accessibilityState={{ disabled: isSending, busy: isSending }}
          testID="year-share-send"
        >
          {isSending
            ? <ActivityIndicator color={colors.onPrimaryFill} />
            : <Text style={[BUTTON_TEXT, { color: colors.onPrimaryFill }]}>{text.t('year_review_share_send')}</Text>}
        </Tappable>
      </View>
    </BottomSheet>
  );
};

YearShareSheet.propTypes = {
  visible: PropTypes.bool.isRequired,
  review: PropTypes.object.isRequired,
  text: PropTypes.object.isRequired,
  onClose: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  character: {
    color: GOLD,
    fontSize: 28,
    fontWeight: '900',
    lineHeight: 34,
    marginTop: SPACING.xl,
    textAlign: 'center',
  },
  error: {
    fontSize: FONT_SIZE.sm,
    marginTop: SPACING.sm,
  },
  footer: {
    color: NAVY_MUTED,
    fontSize: FONT_SIZE.base,
    marginTop: SPACING.lg,
  },
  line: {
    alignSelf: 'stretch',
    borderTopColor: NAVY_LINE,
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: SPACING.md,
    justifyContent: 'space-between',
    paddingVertical: SPACING.sm,
  },
  lineLabel: {
    color: NAVY_MUTED,
    fontSize: FONT_SIZE.lg,
  },
  lineValue: {
    color: WHITE,
    flexShrink: 1,
    fontSize: FONT_SIZE.lg,
    fontWeight: FONT_WEIGHT.bold,
  },
  picture: {
    alignItems: 'center',
    backgroundColor: NAVY,
    height: PICTURE_HEIGHT,
    paddingBottom: SPACING.xxl,
    paddingHorizontal: SPACING.xxl,
    paddingTop: SPACING.xxl,
    width: PICTURE_WIDTH,
  },
  pictureScaler: {
    height: PICTURE_HEIGHT,
    transformOrigin: 'top left',
    width: PICTURE_WIDTH,
  },
  preview: {
    alignSelf: 'center',
    borderRadius: BORDER_RADIUS.lg,
    marginVertical: SPACING.sm,
    overflow: 'hidden',
  },
  send: {
    ...BUTTON_PILL,
    marginTop: SPACING.md,
    minHeight: HEIGHTS.input,
  },
  sheet: {
    paddingHorizontal: SPACING.xxl,
  },
  sheetTitle: {
    ...MODAL_TITLE,
    paddingBottom: SPACING.sm,
    paddingHorizontal: SPACING.xxl,
  },
  spacer: {
    flex: 1,
  },
});

export default YearShareSheet;
