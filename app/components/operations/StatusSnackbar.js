import React, { memo } from 'react';
import { View, Text, ActivityIndicator, StyleSheet } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Tappable from '../Tappable';
import { SPACING, FONT_SIZE, ICON_SIZE } from '../../styles/designTokens';
import { CARD_SURFACE } from '../../styles/componentStyles';

/**
 * StatusSnackbar
 *
 * A background job's status line (today the Drive backup) for the moments the
 * search pill is not free to carry it: search is open or the pill is listing
 * applied filters. It sits in the same bottom slot as UndoSnackbar, looks like
 * it, and says what the pill would have said, with the same cancel action.
 *
 * Unlike the undo bar it never dismisses itself: it is mounted for as long as
 * the job has a status and goes away when the host stops rendering it.
 */
const StatusSnackbar = ({ message, cancelLabel, colors, onCancel = undefined }) => (
  <View
    testID="status-snackbar"
    style={[
      styles.container,
      { backgroundColor: colors.altRow || colors.surface, borderColor: colors.border },
    ]}
  >
    <View style={styles.content}>
      <ActivityIndicator size="small" color={colors.primary} />
      {/* Live region: the phase changes several times during a run, and TalkBack
          should read the new line without the user having to go looking for it. */}
      <Text
        testID="status-snackbar-message"
        style={[styles.message, { color: colors.text }]}
        numberOfLines={1}
        accessibilityLiveRegion="polite"
      >
        {message}
      </Text>
      {!!onCancel && (
        <Tappable
          testID="status-snackbar-cancel"
          onPress={onCancel}
          style={styles.actionButton}
          accessibilityRole="button"
          accessibilityLabel={cancelLabel}
          hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
        >
          <Icon name="close" size={ICON_SIZE.sm} color={colors.primaryStrong} />
          <Text style={[styles.actionText, { color: colors.primaryStrong }]}>{cancelLabel}</Text>
        </Tappable>
      )}
    </View>
  </View>
);

const styles = StyleSheet.create({
  actionButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
    minHeight: 44,
    paddingHorizontal: SPACING.sm,
  },
  actionText: {
    fontSize: FONT_SIZE.md,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  container: {
    ...CARD_SURFACE,
    elevation: 6,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 3 },
    shadowOpacity: 0.25,
    shadowRadius: 6,
  },
  content: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.xs,
  },
  message: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: '500',
  },
});

StatusSnackbar.propTypes = {
  message: PropTypes.string.isRequired,
  cancelLabel: PropTypes.string.isRequired,
  colors: PropTypes.shape({
    surface: PropTypes.string.isRequired,
    border: PropTypes.string.isRequired,
    primary: PropTypes.string.isRequired,
    primaryStrong: PropTypes.string,
    text: PropTypes.string.isRequired,
    altRow: PropTypes.string,
  }).isRequired,
  onCancel: PropTypes.func,
};

export default memo(StatusSnackbar);
