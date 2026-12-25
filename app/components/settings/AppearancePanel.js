import React, { useCallback, useMemo } from 'react';
import PropTypes from 'prop-types';
import { StyleSheet, ScrollView, View } from 'react-native';
import { Text } from 'react-native-paper';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useThemeColors } from '../../contexts/ThemeColorsContext';
import { useThemeConfig } from '../../contexts/ThemeConfigContext';
import { useLocalization } from '../../contexts/LocalizationContext';
import { useDisplaySettings } from '../../contexts/DisplaySettingsContext';
import { SettingToggleRow, SETTINGS_LIST_CONTENT } from './SettingsRows';
import SegmentedControl from '../SegmentedControl';
import Tappable from '../Tappable';
import {
  ACCENT_IDS, ACCENT_PRESETS, SYSTEM_ACCENT_ID, accentColors, drawnAccentId,
} from '../../styles/accentPresets';
import { CARD_SURFACE, SECTION_LABEL } from '../../styles/componentStyles';
import {
  BORDER_RADIUS,
  FONT_SIZE,
  FONT_WEIGHT,
  HORIZONTAL_PADDING,
  ICON_SIZE,
  SPACING,
} from '../../styles/designTokens';

// The selected tile is outlined in the accent at this width, the rest at a
// hairline. The tile's padding gives the difference back, so choosing one does
// not nudge its contents (or the row beneath) by the border it just grew.
const SELECTED_BORDER = 2;

const THEME_OPTIONS = [
  { key: 'system', labelKey: 'theme_system', fallback: 'System' },
  { key: 'light', labelKey: 'theme_light', fallback: 'Light' },
  { key: 'dark', labelKey: 'theme_dark', fallback: 'Dark' },
];

// One swatch: a filled circle in the accent's own fill colour for the scheme in
// use, so the circle is the colour the accent will actually be on screen, and
// its name. The selected tile carries a check in the colour that sits on that
// fill, so the state is not told by the outline alone.
const AccentTile = ({ id, selected, scheme, systemAccent = null, label, colors, onSelect }) => {
  const swatch = accentColors(id, scheme, systemAccent);

  return (
    <Tappable
      onPress={() => onSelect(id)}
      style={[
        styles.tile,
        { backgroundColor: colors.surface, borderColor: selected ? colors.primary : colors.border },
        selected && styles.tileSelected,
      ]}
      accessibilityRole="radio"
      accessibilityState={{ selected, checked: selected }}
      accessibilityLabel={label}
      testID={`settings-accent-${id}`}
    >
      <View style={[styles.swatch, { backgroundColor: swatch.primaryFill }]}>
        {selected && <Ionicons name="checkmark" size={ICON_SIZE.base} color={swatch.onPrimaryFill} />}
      </View>
      <Text style={[styles.tileLabel, { color: colors.text }]} numberOfLines={2}>
        {label}
      </Text>
    </Tappable>
  );
};

AccentTile.propTypes = {
  id: PropTypes.string.isRequired,
  selected: PropTypes.bool.isRequired,
  scheme: PropTypes.string.isRequired,
  systemAccent: PropTypes.object,
  label: PropTypes.string.isRequired,
  colors: PropTypes.object.isRequired,
  onSelect: PropTypes.func.isRequired,
};

// Everything that decides how the app looks and which tabs it offers. These five
// toggles used to sit on the settings root, where they took up more than half a
// screen of two-line rows and pushed everything else below the fold — they are
// set once and then left alone, which is exactly the kind of setting that
// belongs one tap in rather than in the way.
export default function AppearancePanel({ bottomInset }) {
  const { colors } = useThemeColors();
  const { theme, colorScheme, setTheme, accent, systemAccent, setAccent } = useThemeConfig();
  const { t } = useLocalization();
  const selectedAccent = drawnAccentId(accent, systemAccent);
  // The phone's own accent leads, as "System" does in the theme row above, and is
  // offered only where there is one to show (Android 12+).
  const accentIds = systemAccent ? [SYSTEM_ACCENT_ID, ...ACCENT_IDS] : ACCENT_IDS;
  const {
    showAccountsTab, setShowAccountsTab,
    showBudgetTab, setShowBudgetTab,
    showQuickAddPanel, setShowQuickAddPanel,
  } = useDisplaySettings();

  const themeOptions = useMemo(() => THEME_OPTIONS.map(({ key, labelKey, fallback }) => ({
    key,
    label: t(labelKey) || fallback,
    testID: `settings-theme-${key}`,
  })), [t]);

  const handleSelectTheme = useCallback((next) => {
    // As with the accent: a failed write is logged and the theme stays applied.
    Promise.resolve(setTheme(next)).catch(() => {});
  }, [setTheme]);

  const handleSelectAccent = useCallback((id) => {
    // PreferencesDB has already logged a failed write; the colour stays applied
    // for the session and the next launch falls back to the stored one.
    Promise.resolve(setAccent(id)).catch(() => {});
  }, [setAccent]);

  const handleToggleShowAccountsTab = useCallback(() => {
    setShowAccountsTab(!showAccountsTab);
  }, [showAccountsTab, setShowAccountsTab]);

  const handleToggleShowBudgetTab = useCallback(() => {
    setShowBudgetTab(!showBudgetTab);
  }, [showBudgetTab, setShowBudgetTab]);

  const handleToggleShowQuickAddPanel = useCallback(() => {
    setShowQuickAddPanel(!showQuickAddPanel);
  }, [showQuickAddPanel, setShowQuickAddPanel]);

  return (
    <ScrollView contentContainerStyle={[styles.content, { paddingBottom: bottomInset }]}>
      <Text variant="labelLarge" style={[styles.sectionLabel, { color: colors.mutedText }]}>
        {t('theme') || 'Theme'}
      </Text>
      <SegmentedControl
        colors={colors}
        value={theme}
        onChange={handleSelectTheme}
        options={themeOptions}
        style={styles.themeSegments}
        testID="settings-theme-row"
      />

      <Text variant="labelLarge" style={[styles.sectionLabel, { color: colors.mutedText }]}>
        {t('accent') || 'Accent'}
      </Text>
      <View style={styles.accentGrid} accessibilityRole="radiogroup" testID="settings-accent-grid">
        {accentIds.map((id) => (
          <View key={id} style={styles.accentCell}>
            <AccentTile
              id={id}
              selected={id === selectedAccent}
              scheme={colorScheme}
              systemAccent={systemAccent}
              label={t(id === SYSTEM_ACCENT_ID ? 'accent_system' : ACCENT_PRESETS[id].labelKey)}
              colors={colors}
              onSelect={handleSelectAccent}
            />
          </View>
        ))}
      </View>

      <SettingToggleRow
        icon="flash-outline"
        label={t('show_quickadd_panel') || 'Show Quick add panel on operations screen'}
        hint={t('show_quickadd_panel_hint') || 'Keep the quick add form open; off collapses it behind the + button'}
        value={showQuickAddPanel}
        onToggle={handleToggleShowQuickAddPanel}
        testID="settings-show-quickadd-panel-row"
      />

      {/* Only the two tab toggles belong under this heading — the quick-add
        panel above is on the operations screen, not in the bottom navigation. */}
      <Text variant="labelLarge" style={[styles.sectionLabel, { color: colors.mutedText }]}>
        {t('main_menu') || 'Main menu'}
      </Text>

      <SettingToggleRow
        icon="grid-outline"
        label={t('show_accounts_in_menu') || 'Show accounts in main menu'}
        hint={t('show_accounts_in_menu_hint') || 'Add an Accounts tab to the bottom navigation'}
        value={showAccountsTab}
        onToggle={handleToggleShowAccountsTab}
        testID="settings-show-accounts-tab-row"
      />

      <SettingToggleRow
        icon="pie-chart-outline"
        label={t('show_budget_in_menu') || 'Show Budget in main menu'}
        hint={t('show_budget_in_menu_hint') || 'Show the Budget tab in the bottom navigation'}
        value={showBudgetTab}
        onToggle={handleToggleShowBudgetTab}
        testID="settings-show-budget-tab-row"
      />
    </ScrollView>
  );
}

AppearancePanel.propTypes = {
  bottomInset: PropTypes.number,
};

const styles = StyleSheet.create({
  accentCell: {
    flexBasis: '33.3333%',
    flexGrow: 1,
    padding: SPACING.xs,
  },
  // Three columns. Each tile sits in a cell a third of the row wide with a half
  // gutter all round, and the grid pulls that half gutter back out at the edges,
  // so the tiles line up with the rows above and below and the gap between two
  // of them is one full gutter. A short last row (the five
  // presets leave two; with the system's accent the rows are full) shares
  // the full width between its tiles instead of ending in an empty cell.
  accentGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    marginHorizontal: HORIZONTAL_PADDING - SPACING.xs,
    paddingBottom: SPACING.sm,
  },
  content: {
    ...SETTINGS_LIST_CONTENT,
  },
  sectionLabel: {
    ...SECTION_LABEL,
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: SPACING.sm,
  },
  swatch: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.pill,
    height: ICON_SIZE.lg + SPACING.xs,
    justifyContent: 'center',
    width: ICON_SIZE.lg + SPACING.xs,
  },
  themeSegments: {
    marginBottom: SPACING.sm,
    marginHorizontal: HORIZONTAL_PADDING,
  },
  // `flex: 1` so a tile whose name wraps to a second line (Armenian "violet" is
  // the long one) does not leave its neighbours in the row shorter than it.
  tile: {
    ...CARD_SURFACE,
    alignItems: 'center',
    flex: 1,
    gap: SPACING.sm,
    padding: SPACING.md,
  },
  tileLabel: {
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.medium,
    textAlign: 'center',
  },
  tileSelected: {
    borderWidth: SELECTED_BORDER,
    padding: SPACING.md - SELECTED_BORDER + StyleSheet.hairlineWidth,
  },
});
