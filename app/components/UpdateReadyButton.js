import React, { memo, useCallback } from 'react';
import PropTypes from 'prop-types';
import { Pressable, StyleSheet, View } from 'react-native';
import { Text } from 'react-native-paper';
import MaterialCommunityIcons from '@expo/vector-icons/MaterialCommunityIcons';
import { useUpdateDownload } from '../contexts/UpdateDownloadContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { BUTTON, BUTTON_TEXT } from '../styles/componentStyles';
import { BORDER_RADIUS, ICON_SIZE, SPACING } from '../styles/designTokens';

/**
 * "Install update", floating just above the tab bar once a downloaded update is waiting.
 *
 * It replaces the dialog that used to cover the whole screen the moment a download finished:
 * the button asks nothing, and it stays until the update is installed. The tap starts the
 * install at once. Hidden while a download or install is running (the Settings tab shows that
 * progress), and by the host where it would compete with the update panel's own buttons.
 *
 * `bottom` is the tab bar's measured height, so the button sits clear of it whatever the
 * safe-area inset; until that is measured it is not drawn, rather than over the tab bar. It is
 * docked bottom-left and stops short of the add button's column on the right, so a long
 * translated label never runs under it. The row around the button lets taps beside it through.
 */
function UpdateReadyButton({ bottom, hidden = false }) {
  const { isUpdateReady, isDownloading, installReadyUpdate } = useUpdateDownload();
  const { t } = useLocalization();
  const { colors } = useThemeColors();

  const handlePress = useCallback(() => { installReadyUpdate(); }, [installReadyUpdate]);

  if (!isUpdateReady || isDownloading || hidden || bottom <= 0) return null;

  const label = t('update_ready_button') || 'Install update';

  return (
    <View pointerEvents="box-none" style={[styles.row, { bottom: bottom + SPACING.sm }]}>
      <Pressable
        onPress={handlePress}
        style={({ pressed }) => [
          styles.button,
          { backgroundColor: colors.primaryFill, opacity: pressed ? 0.85 : 1 },
        ]}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityHint={t('update_ready_hint') || 'Penny will close while it installs.'}
        testID="update-ready-button"
      >
        <MaterialCommunityIcons name="download" size={ICON_SIZE.sm} color={colors.onPrimaryFill} />
        <Text
          style={[styles.text, { color: colors.onPrimaryFill }]}
          numberOfLines={1}
          adjustsFontSizeToFit
        >
          {label}
        </Text>
      </Pressable>
    </View>
  );
}

UpdateReadyButton.propTypes = {
  bottom: PropTypes.number.isRequired,
  hidden: PropTypes.bool,
};

// The add button's column: its width (56) and right margin (SPACING.lg), plus a gap.
const FAB_COLUMN = 56 + SPACING.lg + SPACING.sm;

const styles = StyleSheet.create({
  button: {
    ...BUTTON,
    borderRadius: BORDER_RADIUS.pill,
    elevation: 6,
    flexDirection: 'row',
    gap: SPACING.sm,
    maxWidth: '100%',
  },
  row: {
    alignItems: 'flex-start',
    // Above the tab bar's wrapper (elevation 8), so nothing it draws covers the button.
    elevation: 9,
    left: SPACING.lg,
    position: 'absolute',
    right: FAB_COLUMN,
  },
  text: { ...BUTTON_TEXT, flexShrink: 1 },
});

export default memo(UpdateReadyButton);
