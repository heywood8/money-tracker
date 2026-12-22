import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { View, StyleSheet, Animated, Easing, ScrollView, ActivityIndicator, RefreshControl, TouchableOpacity, Pressable } from 'react-native';
import { Text } from 'react-native-paper';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { parseBankNotification } from '../services/notifications/parseBankNotification';
import {
  notificationHighlights,
  segmentHighlights,
} from '../services/notifications/notificationHighlights';
import { appDisplayName } from '../services/notifications/appLabels';
import * as Currency from '../services/currency';
import { normalizeMerchantLabel } from '../utils/labelUtils';
import { cardMaskLast4 } from '../utils/cardMask';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, HORIZONTAL_PADDING, SPACING } from '../styles/designTokens';
import { motionDuration } from '../utils/reducedMotion';
import {
  LIST_GROUP, LIST_ROW, LIST_ROW_SUBTITLE, LIST_ROW_TITLE, SECTION_LABEL,
} from '../styles/componentStyles';
import AppAvatar from './notifications/AppAvatar';

// The leading app tile of a feed row; the unfolded details indent past it.
const AVATAR_SIZE = 40;

/**
 * Tint for a highlighted span, by what the parser read it as.
 *
 * Two hues, not seven. The amount carries real meaning — money in or money out —
 * so it takes the operation-type colour the rest of the app uses for that. Every
 * other parsed span (the keyword that classified the notification, the payee,
 * the card, the date) is tinted with one accent: the point is "these words are
 * what Penny read", and a different colour per field would turn the card into a
 * legend the reader has to learn.
 *
 * The tint is the colour at 0x1f alpha with the normal text colour on top, so it
 * stays legible on both the light and dark card backgrounds — the same treatment
 * budget rows use for their status colours.
 *
 * @param {string} field - highlight field name
 * @param {string} type - descriptor operation type
 * @param {Object} colors - theme palette
 * @returns {string} a hex colour with an alpha channel
 */
const highlightTint = (field, type, colors) => {
  if (field !== 'amount' && field !== 'currency') return `${colors.primary}1f`;
  if (type === 'income') return `${colors.income}33`;
  if (type === 'transfer') return `${colors.transfer}33`;
  return `${colors.expense}33`;
};

/**
 * Render a notification string with its parsed spans tinted in place.
 *
 * Highlighted spans are nested <Text> elements inside the paragraph, so the text
 * still wraps and copies as one block — the tint rides along with the words
 * instead of being positioned over them.
 *
 * @param {string} value - the original string
 * @param {Array} ranges - from notificationHighlights
 * @param {string} type - descriptor operation type (drives the amount's tint)
 * @param {Object} colors
 * @returns {React.ReactNode}
 */
const renderHighlighted = (value, ranges, type, colors) => {
  if (!ranges || ranges.length === 0) return value;
  return segmentHighlights(value, ranges).map((segment, index) => (
    segment.field ? (
      <Text
        // Segments are positional and the string is immutable for this render,
        // so the index is the stable identity here.
        key={`${segment.field}-${index}`}
        style={[styles.highlight, { backgroundColor: highlightTint(segment.field, type, colors) }]}
      >
        {segment.text}
      </Text>
    ) : segment.text
  ));
};

// Renders the "date · time" label for a notification's post time. Mirrors the
// update panel's timestamp treatment so the two subpanels read alike.
const formatPostTime = (postTime, language) => {
  if (!postTime) return null;
  const parsed = new Date(postTime);
  if (Number.isNaN(parsed.getTime())) return null;
  const datePart = parsed.toLocaleDateString(language || undefined, { month: 'short', day: 'numeric' });
  const timePart = parsed.toLocaleTimeString(language || undefined, { hour: '2-digit', minute: '2-digit' });
  return `${datePart} · ${timePart}`;
};

// Just the clock time, for the row's trailing column: the day is already the
// heading of the group the row sits in.
const formatClockTime = (postTime, language) => {
  if (!postTime) return null;
  const parsed = new Date(postTime);
  if (Number.isNaN(parsed.getTime())) return null;
  try {
    return parsed.toLocaleTimeString(language || undefined, { hour: '2-digit', minute: '2-digit' });
  } catch (error) {
    return parsed.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  }
};

/**
 * The parsed amount as the row's headline figure: signed for money out and in
 * (a transfer moves money between the user's own accounts, so it carries no
 * sign), grouped and with the currency's symbol, in the app's language.
 *
 * @param {Object} descriptor - from parseBankNotification
 * @param {string} [language]
 * @returns {string|null}
 */
export const formatDescriptorAmount = (descriptor, language) => {
  if (!descriptor || descriptor.amount == null || descriptor.amount === '') return null;
  const currency = descriptor.currency || '';
  let body;
  try {
    body = currency
      ? Currency.formatMoney(descriptor.amount, currency, { language })
      : String(descriptor.amount);
  } catch (error) {
    body = `${descriptor.amount} ${currency}`.trim();
  }
  if (descriptor.type === 'expense') return `−${body}`;
  if (descriptor.type === 'income') return `+${body}`;
  return body;
};

/**
 * One notification in the feed, as a list row: who sent it, what Penny read
 * from it, and how much.
 *
 * The raw text is what the old card led with, and it is the least useful thing
 * about a notification once Penny has read it: the row leads with the result
 * (the shop, the amount, the account its card is bound to) and keeps the text,
 * with the words Penny read tinted, one tap away. A notification Penny cannot
 * read shows its own title and text, since that is all there is to show.
 *
 * Rows sit in a grouped list (one surface per day), so the row draws only the
 * divider above itself (`first` skips it) and no card of its own.
 */
export function NotificationFeedRow({
  notification,
  colors,
  t,
  language = undefined,
  descriptor: descriptorProp = undefined,
  first = false,
  status = null,
  accountName = null,
  onReAdd = null,
  reAddState = undefined,
  animateIn = false,
  onCreateTemplate = null,
  testID = undefined,
}) {
  const { title, text, packageName, postTime } = notification;
  const [expanded, setExpanded] = useState(false);
  // The host has usually parsed the feed already (to count and group it); a
  // row rendered on its own parses itself.
  const parsed = useMemo(
    () => (descriptorProp === undefined ? parseBankNotification(notification) : null),
    [descriptorProp, notification],
  );
  const descriptor = descriptorProp === undefined ? parsed : descriptorProp;
  const isBank = descriptor != null;
  // …and in the unfolded text, the words the parser actually read are tinted,
  // so "why did this become a 3,900 AMD purchase at GURMAN" is answerable by
  // looking at the message rather than by trusting the row.
  const highlights = useMemo(
    () => (expanded ? notificationHighlights(notification, descriptor) : null),
    [expanded, notification, descriptor],
  );
  const appName = appDisplayName(packageName);

  // Entry animation: a freshly-captured row fades and slides down into place.
  // `animateIn` is read once at mount — the row only animates the first time it
  // appears (its stable key keeps it mounted across auto-refreshes), so existing
  // rows never re-animate. Non-animated callers get it at rest (value 1).
  const enterAnim = useRef(new Animated.Value(animateIn ? 0 : 1)).current;
  useEffect(() => {
    if (!animateIn) return;
    Animated.timing(enterAnim, {
      toValue: 1,
      duration: motionDuration(320),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
    // Mount-only: capture the initial `animateIn`; later prop changes are ignored.
  }, []);
  const enterStyle = {
    opacity: enterAnim,
    transform: [
      { translateY: enterAnim.interpolate({ inputRange: [0, 1], outputRange: [-12, 0] }) },
    ],
  };

  let rowTitle;
  let rowSubtitle;
  if (isBank) {
    rowTitle = normalizeMerchantLabel(descriptor.merchant) || descriptor.kind || title || text;
    const last4 = cardMaskLast4(descriptor.cardMask);
    rowSubtitle = [appName, accountName || (last4 ? `•• ${last4}` : null)].filter(Boolean).join(' · ');
  } else {
    // Laid out the way a messaging app lists a notification: who (the title)
    // over what (the text). The app is the avatar's letter; its name is in the
    // unfolded details. A notification with only one of the two shows that one,
    // over the app's name.
    rowTitle = title || text || t('notification_no_text') || 'No text';
    rowSubtitle = title && text ? text : appName;
  }
  const pending = isBank && status === 'pending';
  if (pending) rowSubtitle = t('notification_status_review') || 'Waiting for review';
  const amountLabel = isBank ? formatDescriptorAmount(descriptor, language) : null;
  const timeLabel = formatClockTime(postTime, language);

  // Long-press turns any captured notification into a new parse template. It is
  // offered on parsed rows too — that is how a user overrides a built-in parser
  // that reads their bank's message wrongly — but only the *unparsed* ones get a
  // visible button, since those are the ones that need the invitation.
  const handleLongPress = onCreateTemplate ? () => onCreateTemplate(notification) : undefined;
  const toggle = useCallback(() => setExpanded((value) => !value), []);

  return (
    <Animated.View
      style={[
        { backgroundColor: colors.surface },
        !first && { borderTopColor: colors.border, borderTopWidth: StyleSheet.hairlineWidth },
        enterStyle,
      ]}
    >
      <Pressable
        onPress={toggle}
        onLongPress={handleLongPress}
        delayLongPress={400}
        android_ripple={colors.ripple ? { color: colors.ripple } : undefined}
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        accessibilityLabel={[rowTitle, amountLabel, rowSubtitle, timeLabel].filter(Boolean).join(', ')}
        accessibilityHint={handleLongPress
          ? (t('notification_template_create_hint')
            || 'Teach Penny to read this app’s notifications')
          : undefined}
        style={styles.row}
        testID={testID || (handleLongPress ? 'notification-card-longpress' : 'notification-row')}
      >
        <AppAvatar packageName={packageName} colors={colors} muted={!isBank} size={AVATAR_SIZE} />
        <View style={styles.rowText}>
          <Text
            style={[styles.rowTitle, { color: isBank ? colors.text : colors.mutedText }]}
            numberOfLines={1}
          >
            {rowTitle}
          </Text>
          {rowSubtitle ? (
            <Text
              style={[styles.rowSubtitle, { color: pending ? colors.warning : colors.mutedText }]}
              numberOfLines={1}
            >
              {rowSubtitle}
            </Text>
          ) : null}
        </View>
        <View style={styles.rowTrailing}>
          {amountLabel ? (
            <Text
              style={[
                styles.rowAmount,
                { color: descriptor.type === 'income' ? colors.income : colors.text },
              ]}
              numberOfLines={1}
            >
              {amountLabel}
            </Text>
          ) : null}
          {timeLabel ? (
            <Text style={[styles.rowTime, { color: colors.mutedText }]}>{timeLabel}</Text>
          ) : null}
        </View>
      </Pressable>

      {expanded ? (
        <View style={styles.details}>
          <View style={[styles.rawBox, { backgroundColor: colors.background }]}>
            {title ? (
              <Text style={[styles.rawTitle, { color: colors.text }]}>
                {renderHighlighted(title, highlights?.title, descriptor?.type, colors)}
              </Text>
            ) : null}
            {text ? (
              <Text style={[styles.rawText, { color: colors.text }]}>
                {renderHighlighted(text, highlights?.text, descriptor?.type, colors)}
              </Text>
            ) : null}
            {!title && !text ? (
              <Text style={[styles.rawText, { color: colors.mutedText }]}>
                {t('notification_no_text') || 'No text'}
              </Text>
            ) : null}
            <Text style={[styles.rawMeta, { color: colors.mutedText }]} numberOfLines={1}>
              {[packageName, formatPostTime(postTime, language)].filter(Boolean).join(' · ')}
            </Text>
          </View>

          {/* Re-add lets the user turn an already-processed bank notification into
            an operation again (e.g. after deleting the original or dismissing it). */}
          {isBank && onReAdd ? (
            <View style={styles.actionsRow}>
              {reAddState === 'loading' ? (
                <ActivityIndicator size="small" color={colors.primary} />
              ) : reAddState === 'created' ? (
                <View style={styles.feedback}>
                  <Ionicons name="checkmark-circle" size={16} color={colors.success || colors.primary} />
                  <Text style={[styles.feedbackText, { color: colors.success || colors.primary }]}>
                    {t('bank_notifications_readd_created') || 'Operation added'}
                  </Text>
                </View>
              ) : reAddState === 'pending' ? (
                <View style={styles.feedback}>
                  <Ionicons name="list-outline" size={16} color={colors.mutedText} />
                  <Text style={[styles.feedbackText, { color: colors.mutedText }]}>
                    {t('bank_notifications_readd_queued') || 'Added to review queue'}
                  </Text>
                </View>
              ) : (
                <TouchableOpacity
                  onPress={() => onReAdd(notification)}
                  style={[styles.actionButton, { borderColor: colors.border }]}
                  accessibilityRole="button"
                  accessibilityLabel={t('bank_notifications_readd') || 'Re-add operation'}
                >
                  <Ionicons name="add" size={16} color={colors.primaryStrong} />
                  <Text style={[styles.actionText, { color: colors.primaryStrong }]}>
                    {t('bank_notifications_readd') || 'Re-add operation'}
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          ) : null}
          {/* An app Penny can't read yet is the whole reason parse templates
            exist, so its row carries the invitation rather than hiding it
            behind the long-press. */}
          {!isBank && onCreateTemplate ? (
            <View style={styles.actionsRow}>
              <TouchableOpacity
                onPress={() => onCreateTemplate(notification)}
                style={[styles.actionButton, { borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel={t('notification_template_create') || 'Create parse template'}
                testID="notification-create-template"
              >
                <Ionicons name="create-outline" size={16} color={colors.primaryStrong} />
                <Text style={[styles.actionText, { color: colors.primaryStrong }]}>
                  {t('notification_template_create') || 'Create parse template'}
                </Text>
              </TouchableOpacity>
            </View>
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );
}

NotificationFeedRow.propTypes = {
  notification: PropTypes.shape({
    title: PropTypes.string,
    text: PropTypes.string,
    packageName: PropTypes.string,
    postTime: PropTypes.number,
  }).isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  // The app's language, for grouping and separators in the amount.
  language: PropTypes.string,
  // The notification as parseBankNotification read it (null: not a bank
  // notification). Omitted: the row parses it itself.
  descriptor: PropTypes.object,
  // True for the first row of its group, which draws no divider above it.
  first: PropTypes.bool,
  // 'pending' while the notification waits in the review queue.
  status: PropTypes.oneOf(['pending']),
  // The account the notification's card is bound to, when it is bound.
  accountName: PropTypes.string,
  // Optional: when provided, bank rows offer a "Re-add operation" action.
  onReAdd: PropTypes.func,
  // Optional: 'loading' | 'created' | 'pending' feedback state for this row.
  reAddState: PropTypes.oneOf(['loading', 'created', 'pending']),
  // Optional: when true, the row plays a fade + slide-in animation on mount.
  animateIn: PropTypes.bool,
  // Optional: when provided, a long-press (and, on unparsed rows, a button)
  // starts a new parse template from this notification.
  onCreateTemplate: PropTypes.func,
  // The row's own testID, for a host listing many.
  testID: PropTypes.string,
};

export default function NotificationsContentPanel({ isLoading = false, notifications = [], onRefresh = null, bottomInset = 0 }) {
  const { colors } = useThemeColors();
  const { t, language } = useLocalization();
  const contentAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isLoading) {
      contentAnim.setValue(0);
      return;
    }
    Animated.timing(contentAnim, {
      toValue: 1,
      duration: motionDuration(280),
      easing: Easing.out(Easing.quad),
      useNativeDriver: true,
    }).start();
  }, [isLoading, contentAnim]);

  if (isLoading) {
    return (
      <View style={styles.centeredContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
        <Text style={[styles.centeredText, { color: colors.text }]}>
          {t('notifications_loading') || 'Loading recent notifications…'}
        </Text>
      </View>
    );
  }

  if (!notifications || notifications.length === 0) {
    return (
      <View style={styles.centeredContainer}>
        <Ionicons name="notifications-off-outline" size={48} color={colors.mutedText} style={styles.emptyIcon} />
        <Text style={[styles.centeredText, { color: colors.text }]}>
          {t('notifications_empty') || 'No notifications recorded yet. New notifications will appear here.'}
        </Text>
      </View>
    );
  }

  return (
    <Animated.View style={[styles.resultContainer, { opacity: contentAnim }]}>
      <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
        {t('notifications_recent') || 'Recent notifications'}
      </Text>
      <ScrollView
        style={styles.scroll}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={{ paddingBottom: bottomInset }}
        refreshControl={onRefresh ? <RefreshControl refreshing={false} onRefresh={onRefresh} /> : undefined}
      >
        <View style={[styles.group, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          {notifications.map((notification, index) => (
            <NotificationFeedRow
              // Notifications carry no stable id; the post time + index keeps keys
              // unique even when two arrive at the same millisecond.
              key={`${notification.postTime || 0}-${index}`}
              notification={notification}
              colors={colors}
              t={t}
              language={language}
              first={index === 0}
            />
          ))}
        </View>
      </ScrollView>
    </Animated.View>
  );
}

NotificationsContentPanel.propTypes = {
  isLoading: PropTypes.bool,
  notifications: PropTypes.arrayOf(
    PropTypes.shape({
      title: PropTypes.string,
      text: PropTypes.string,
      packageName: PropTypes.string,
      postTime: PropTypes.number,
    }),
  ),
  onRefresh: PropTypes.func,
  bottomInset: PropTypes.number,
};

const styles = StyleSheet.create({
  actionButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.pill,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: SPACING.xs,
    minHeight: HEIGHTS.badge * 2,
    paddingHorizontal: SPACING.md,
  },
  actionText: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
  actionsRow: {
    alignItems: 'flex-start',
    marginTop: SPACING.sm,
  },
  centeredContainer: {
    alignItems: 'center',
    flex: 1,
    gap: SPACING.lg,
    justifyContent: 'center',
    paddingHorizontal: HORIZONTAL_PADDING * 2,
  },
  centeredText: {
    fontSize: FONT_SIZE.row,
    lineHeight: 22,
    textAlign: 'center',
  },
  // The unfolded part of a row: indented to the text column so it reads as
  // belonging to the row above it, not as the next row.
  details: {
    paddingBottom: SPACING.md,
    paddingLeft: SPACING.lg + AVATAR_SIZE + SPACING.md,
    paddingRight: SPACING.lg,
  },
  emptyIcon: {
    marginBottom: SPACING.xs,
  },
  feedback: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    paddingVertical: SPACING.xs,
  },
  feedbackText: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
  group: LIST_GROUP,
  highlight: {
    fontWeight: FONT_WEIGHT.bold,
  },
  rawBox: {
    borderRadius: BORDER_RADIUS.md,
    gap: SPACING.xs,
    padding: SPACING.md,
  },
  rawMeta: {
    fontSize: FONT_SIZE.xs,
    marginTop: SPACING.xs,
  },
  rawText: {
    fontSize: FONT_SIZE.md,
    lineHeight: 20,
  },
  rawTitle: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.bold,
    lineHeight: 20,
  },
  resultContainer: {
    flex: 1,
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingTop: SPACING.lg,
  },
  row: LIST_ROW,
  rowAmount: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.semibold,
  },
  rowSubtitle: LIST_ROW_SUBTITLE,
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTime: {
    fontSize: FONT_SIZE.sm,
    marginTop: 2,
  },
  rowTitle: LIST_ROW_TITLE,
  rowTrailing: {
    alignItems: 'flex-end',
    maxWidth: '45%',
  },
  scroll: {
    flex: 1,
    marginTop: SPACING.sm,
  },
  sectionTitle: {
    ...SECTION_LABEL,
    marginTop: SPACING.md,
  },
});
