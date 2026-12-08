import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { View, StyleSheet, ScrollView, ActivityIndicator, RefreshControl, TouchableOpacity } from 'react-native';
import { Text, Switch } from 'react-native-paper';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import {
  BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HORIZONTAL_PADDING, SPACING,
} from '../styles/designTokens';
import { withAlpha } from '../utils/colorUtils';
import {
  isBankNotificationsEnabled,
  setBankNotificationsEnabled,
  processBankNotifications,
} from '../services/notifications/processBankNotifications';
import {
  isBackgroundAlertsEnabled,
  setBackgroundAlertsEnabled,
  syncBackgroundBankTaskRegistrationAsync,
} from '../services/notifications/backgroundBankTask';
import { requestNotificationsPermission } from '../services/notifications/localNotifications';
import {
  isNotificationAccessEnabled,
  openNotificationAccessSettings,
  getRecentNotifications,
} from '../services/NotificationAccess';
import {
  getHiddenPackages,
  registerSeenPackages,
  togglePackageVisibility,
  isPackageHidden,
} from '../services/notifications/notificationFilters';
import { ensureCustomTemplatesLoaded } from '../services/notifications/customTemplates';
import { appDisplayName, isBankApp } from '../services/notifications/appLabels';
import {
  BUTTON_PILL, BUTTON_TEXT, LIST_GROUP, LIST_ROW, LIST_ROW_SUBTITLE, LIST_ROW_TITLE, SECTION_LABEL,
} from '../styles/componentStyles';
import EmptyState from './EmptyState';
import AppAvatar from './notifications/AppAvatar';

// How many other (non-bank) apps show before "Show all": a phone collects
// dozens, and the banks are the ones worth finding at a glance.
const OTHER_APPS_PREVIEW = 5;
const ICON_TILE = 36;

/**
 * "Filters" page of the notification-processing panel (its rightmost tab).
 *
 * Groups the controls that govern what Penny does with notifications:
 *   1. Processing, one grouped list: notification access (grant/manage the OS
 *      notification-listener permission), the toggle that turns purchase
 *      notifications into operations, and background alerts.
 *   2. App filters: every app Penny has seen (plus shipped defaults), each with a
 *      checkbox, split into the banks Penny can read (a built-in parser or one of
 *      the user's templates) and every other app. Apps are shown by default;
 *      unchecking one hides its notifications from the feed. The other apps fold
 *      to the first few behind "Show all".
 */
export default function NotificationFiltersContentPanel({ active = true, bottomInset = 0 }) {
  const { colors } = useThemeColors();
  const { t } = useLocalization();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accessEnabled, setAccessEnabled] = useState(false);
  const [enabled, setEnabled] = useState(false);
  const [backgroundAlerts, setBackgroundAlerts] = useState(false);
  // Set when the user tried to enable background alerts but the OS notification
  // permission was denied — surfaces an inline hint under the toggle.
  const [permissionDenied, setPermissionDenied] = useState(false);
  const [known, setKnown] = useState([]);
  const [hidden, setHidden] = useState([]);
  // The user's templates: an app one of them reads is listed with the banks.
  const [templates, setTemplates] = useState([]);
  // Whether every other (non-bank) app is listed, not just the first few.
  const [showAllOthers, setShowAllOthers] = useState(false);
  // Guards the async setters below from firing after the panel unmounts (it is
  // unmounted/remounted whenever the user toggles between the main and filters
  // views), which would otherwise update state on a dead component.
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  const reload = useCallback(async () => {
    const [access, isOn, alertsOn] = await Promise.all([
      isNotificationAccessEnabled(),
      isBankNotificationsEnabled(),
      isBackgroundAlertsEnabled(),
    ]);
    if (!mountedRef.current) return;
    setAccessEnabled(access);
    setEnabled(isOn);
    setBackgroundAlerts(alertsOn);
    // Fold any apps in the current feed into the persisted known list so the
    // filter list stays complete even after they age out of the native window.
    const recent = await getRecentNotifications();
    const recentList = Array.isArray(recent) ? recent : [];
    const knownList = await registerSeenPackages(recentList.map((n) => n.packageName));
    const hiddenList = await getHiddenPackages();
    // Loaded here rather than read from the cache: this tab can be the first
    // to need them, and an app read only by a template would otherwise be
    // filed (and folded) under "Other apps".
    const templateList = await ensureCustomTemplatesLoaded().catch(() => []);
    if (!mountedRef.current) return;
    setKnown(Array.isArray(knownList) ? knownList : []);
    setHidden(Array.isArray(hiddenList) ? hiddenList : []);
    setTemplates(Array.isArray(templateList) ? templateList : []);
  }, []);

  useEffect(() => {
    (async () => {
      setLoading(true);
      try {
        await reload();
      } catch (error) {
        // Non-fatal; show whatever loaded.
      } finally {
        if (mountedRef.current) setLoading(false);
      }
    })();
  }, [reload]);

  // The page stays mounted behind the panel's tab pager, so what it read when
  // the panel opened would otherwise still be on screen days later. Reload when
  // it becomes the active tab again — not on the first activation, which the
  // mount effect above already covered.
  const wasActiveRef = useRef(active);
  useEffect(() => {
    if (active && !wasActiveRef.current) {
      reload().catch(() => {});
    }
    wasActiveRef.current = active;
  }, [active, reload]);

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await reload();
    } finally {
      if (mountedRef.current) setRefreshing(false);
    }
  }, [reload]);

  const handleToggle = useCallback(async (value) => {
    setEnabled(value);
    try {
      await setBankNotificationsEnabled(value);
      if (value) {
        // Enabling should act immediately on whatever is already captured.
        await processBankNotifications();
      }
      // Background alerts require processing to be on, so reconcile the OS task
      // registration whenever this master toggle changes.
      await syncBackgroundBankTaskRegistrationAsync();
    } catch (error) {
      // Persisting/processing failed — revert the optimistic switch so the UI
      // matches the still-unchanged stored state.
      if (mountedRef.current) setEnabled(!value);
    }
  }, []);

  const handleToggleBackgroundAlerts = useCallback(async (value) => {
    if (value) {
      // Enabling requires the OS notification permission (Android 13+). Ask
      // first; if it is denied, leave the toggle off and show a hint.
      const granted = await requestNotificationsPermission();
      if (!granted) {
        if (mountedRef.current) setPermissionDenied(true);
        return;
      }
      if (mountedRef.current) {
        setPermissionDenied(false);
        setBackgroundAlerts(true);
      }
      try {
        await setBackgroundAlertsEnabled(true);
        await syncBackgroundBankTaskRegistrationAsync();
      } catch (error) {
        if (mountedRef.current) setBackgroundAlerts(false);
      }
      return;
    }
    if (mountedRef.current) setBackgroundAlerts(false);
    try {
      await setBackgroundAlertsEnabled(false);
      await syncBackgroundBankTaskRegistrationAsync();
    } catch (error) {
      if (mountedRef.current) setBackgroundAlerts(true);
    }
  }, []);

  const handleToggleApp = useCallback(async (packageName) => {
    try {
      // Flip from the persisted source of truth (no reliance on a possibly-stale
      // `hidden` snapshot), so rapid taps can't desync the checkbox.
      const next = await togglePackageVisibility(packageName);
      if (mountedRef.current) setHidden(Array.isArray(next) ? next : []);
    } catch (error) {
      // Write failed — resync from storage so the row reflects reality.
      try {
        const current = await getHiddenPackages();
        if (mountedRef.current) setHidden(Array.isArray(current) ? current : []);
      } catch (resyncError) {
        // Leave the row as-is; nothing more we can do.
      }
    }
  }, []);

  // Enabled (visible) apps first, then hidden ones — each group sorted
  // alphabetically. Recomputed from the persisted lists so toggling a row moves
  // it into the right group. `known` already arrives sorted, but re-sorting here
  // keeps the two groups internally alphabetical regardless of input order.
  const orderedApps = useMemo(() => {
    const hiddenSet = new Set(hidden);
    return [...known].sort((a, b) => {
      const aHidden = hiddenSet.has(a);
      const bHidden = hiddenSet.has(b);
      if (aHidden !== bHidden) return aHidden ? 1 : -1;
      return a.localeCompare(b);
    });
  }, [known, hidden]);

  // Banks first, in a list of their own: they are the apps the feed is for.
  const { bankApps, otherApps } = useMemo(() => {
    const banks = [];
    const others = [];
    orderedApps.forEach((pkg) => (isBankApp(pkg, templates) ? banks : others).push(pkg));
    return { bankApps: banks, otherApps: others };
  }, [orderedApps, templates]);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const divider = (first) => (first ? null : {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  });

  const renderAppRow = (pkg, index) => {
    const checked = !isPackageHidden(pkg, hidden);
    const name = appDisplayName(pkg);
    return (
      <TouchableOpacity
        key={pkg}
        onPress={() => handleToggleApp(pkg)}
        style={[styles.row, divider(index === 0)]}
        accessibilityRole="checkbox"
        accessibilityState={{ checked }}
        accessibilityLabel={name === pkg ? pkg : `${name}, ${pkg}`}
        testID={`app-filter-${pkg}`}
      >
        <AppAvatar packageName={pkg} colors={colors} muted={!checked} size={ICON_TILE} />
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, { color: checked ? colors.text : colors.mutedText }]} numberOfLines={1}>
            {name}
          </Text>
          {name !== pkg ? (
            <Text style={[styles.rowSubtitle, { color: colors.mutedText }]} numberOfLines={1}>{pkg}</Text>
          ) : null}
        </View>
        <Ionicons
          name={checked ? 'checkbox' : 'square-outline'}
          size={22}
          color={checked ? colors.primary : colors.mutedText}
        />
      </TouchableOpacity>
    );
  };

  const shownOthers = showAllOthers ? otherApps : otherApps.slice(0, OTHER_APPS_PREVIEW);
  const foldedOthers = otherApps.length - shownOthers.length;
  const accessTone = accessEnabled ? (colors.success || colors.income || colors.primary) : (colors.warning || colors.primary);

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={{ paddingBottom: bottomInset, paddingHorizontal: HORIZONTAL_PADDING }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      {/* ── Processing ── */}
      <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
        {(t('notification_filter_processing') || 'Processing').toUpperCase()}
      </Text>
      <View style={[styles.group, { backgroundColor: colors.surface }]}>
        <View style={styles.row}>
          <View style={[styles.iconTile, { backgroundColor: withAlpha(accessTone, 0.18) }]}>
            <Ionicons name={accessEnabled ? 'checkmark' : 'alert'} size={20} color={accessTone} />
          </View>
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>
              {t('notification_access') || 'Notification access'}
            </Text>
            <Text style={[styles.rowSubtitle, { color: colors.mutedText }]}>
              {accessEnabled
                ? (t('notification_access_granted') || 'Penny can read notifications in the background.')
                : (t('notification_access_hint') || 'Allow Penny to read notifications in the background')}
            </Text>
          </View>
          <TouchableOpacity
            onPress={openNotificationAccessSettings}
            style={[
              styles.pillButton,
              accessEnabled
                ? { backgroundColor: withAlpha(colors.primary, 0.16) }
                : { backgroundColor: colors.primaryFill || colors.primary },
            ]}
            accessibilityRole="button"
            testID="notification-access-button"
          >
            <Text
              style={[
                styles.pillButtonText,
                { color: accessEnabled ? colors.primary : (colors.onPrimaryFill || '#ffffff') },
              ]}
            >
              {accessEnabled ? (t('manage') || 'Manage') : (t('grant_access') || 'Grant')}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={[styles.row, divider(false)]}>
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>
              {t('bank_notifications_enable') || 'Process bank notifications'}
            </Text>
            <Text style={[styles.rowSubtitle, { color: colors.mutedText }]}>
              {t('bank_notifications_enable_hint') ||
                'Turn purchase notifications into operations automatically'}
            </Text>
          </View>
          <Switch
            value={enabled}
            onValueChange={handleToggle}
            color={colors.primary}
            testID="bank-notifications-toggle"
          />
        </View>

        <View style={[styles.row, divider(false), !enabled && styles.rowDisabled]}>
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]}>
              {t('bank_notifications_background_alerts') || 'Background alerts'}
            </Text>
            <Text style={[styles.rowSubtitle, { color: colors.mutedText }]}>
              {t('bank_notifications_background_alerts_hint') ||
                'Check in the background and notify you when there are transactions to review'}
            </Text>
            {permissionDenied ? (
              <Text style={[styles.rowSubtitle, { color: colors.warning || colors.primary }]}>
                {t('bank_notifications_permission_denied') ||
                  'Enable notifications in system settings to receive background alerts'}
              </Text>
            ) : null}
          </View>
          <Switch
            value={backgroundAlerts}
            onValueChange={handleToggleBackgroundAlerts}
            disabled={!enabled}
            color={colors.primary}
            testID="bank-notifications-background-alerts-toggle"
          />
        </View>
      </View>

      {/* ── App filters ── */}
      {known.length === 0 ? (
        <>
          <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
            {(t('notification_filter_apps') || 'Apps').toUpperCase()}
          </Text>
          <EmptyState
            icon="apps-outline"
            iconSet="ionicons"
            iconSize={40}
            fill={false}
            style={styles.emptyState}
            message={t('notification_filter_apps_empty') ||
              "No apps yet. They'll appear here as notifications arrive."}
          />
        </>
      ) : (
        <>
          {bankApps.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
                {`${(t('notification_filter_banks') || 'Banks').toUpperCase()} · ${bankApps.length}`}
              </Text>
              <View style={[styles.group, { backgroundColor: colors.surface }]}>
                {bankApps.map(renderAppRow)}
              </View>
            </>
          )}
          {otherApps.length > 0 && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
                {`${(t('notification_filter_other_apps') || 'Other apps').toUpperCase()} · ${otherApps.length}`}
              </Text>
              <View style={[styles.group, { backgroundColor: colors.surface }]}>
                {shownOthers.map(renderAppRow)}
                {(foldedOthers > 0 || (showAllOthers && otherApps.length > OTHER_APPS_PREVIEW)) && (
                  <TouchableOpacity
                    onPress={() => setShowAllOthers((v) => !v)}
                    style={[styles.row, styles.moreRow, divider(false)]}
                    accessibilityRole="button"
                    accessibilityState={{ expanded: showAllOthers }}
                    testID="app-filter-show-all"
                  >
                    <Text style={[styles.moreText, { color: colors.primary }]}>
                      {showAllOthers
                        ? (t('notification_filter_show_less') || 'Show fewer')
                        : (t('notification_filter_show_all') || 'Show all {count}').replace('{count}', String(otherApps.length))}
                    </Text>
                    <Ionicons name={showAllOthers ? 'chevron-up' : 'chevron-down'} size={18} color={colors.primary} />
                  </TouchableOpacity>
                )}
              </View>
            </>
          )}
          <Text style={[styles.sectionHint, { color: colors.mutedText }]}>
            {t('notification_filter_apps_hint') ||
              'Uncheck an app to hide its notifications from the feed'}
          </Text>
        </>
      )}
    </ScrollView>
  );
}

NotificationFiltersContentPanel.propTypes = {
  // Whether this is the panel's showing tab. False keeps the page mounted (so a
  // swipe reveals it fully drawn) but tells it its data may have gone stale.
  active: PropTypes.bool,
  bottomInset: PropTypes.number,
};

const styles = StyleSheet.create({
  centered: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingVertical: SPACING.xl,
  },
  emptyState: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: SPACING.xl,
  },
  group: LIST_GROUP,
  iconTile: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    height: ICON_TILE,
    justifyContent: 'center',
    width: ICON_TILE,
  },
  moreRow: {
    justifyContent: 'space-between',
  },
  moreText: {
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.semibold,
  },
  pillButton: BUTTON_PILL,
  pillButtonText: BUTTON_TEXT,
  row: LIST_ROW,
  rowDisabled: {
    opacity: 0.5,
  },
  rowSubtitle: LIST_ROW_SUBTITLE,
  rowText: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: LIST_ROW_TITLE,
  scroll: {
    flex: 1,
  },
  sectionHint: {
    fontSize: FONT_SIZE.sm,
    lineHeight: 17,
    marginTop: SPACING.sm,
    paddingHorizontal: SPACING.xs,
  },
  sectionTitle: {
    ...SECTION_LABEL,
    marginBottom: SPACING.sm,
    marginTop: SPACING.xl,
  },
});
