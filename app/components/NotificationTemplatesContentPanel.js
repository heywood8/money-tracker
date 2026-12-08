import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import {
  View, StyleSheet, ScrollView, ActivityIndicator, RefreshControl, TouchableOpacity, Switch, Pressable,
} from 'react-native';
import { Text } from 'react-native-paper';
import Ionicons from '@expo/vector-icons/Ionicons';
import { Swipeable } from 'react-native-gesture-handler';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { useCategories } from '../contexts/CategoriesContext';
import { getCategoryDisplayName } from '../utils/categoryUtils';
import { withAlpha } from '../utils/colorUtils';
import EmptyState from './EmptyState';
import AppAvatar from './notifications/AppAvatar';
import {
  BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, HORIZONTAL_PADDING, SPACING,
} from '../styles/designTokens';
import {
  BUTTON_PILL, BUTTON_TEXT, LIST_GROUP, LIST_ROW, LIST_ROW_SUBTITLE, LIST_ROW_TITLE, SECTION_LABEL,
} from '../styles/componentStyles';
import { BANK_PARSERS } from '../services/notifications/bankParsers';
import { appDisplayName } from '../services/notifications/appLabels';
import {
  deleteCustomTemplate,
  reloadCustomTemplates,
  setCustomTemplateEnabled,
} from '../services/notifications/customTemplates';

// The fields a template can read, in the order the coverage bar draws them.
const TEMPLATE_FIELDS = ['amount', 'currency', 'merchant', 'card', 'date', 'time'];
const TYPE_TILE = 28;
const AVATAR_SIZE = 36;

/**
 * "Templates" subpanel — every way Penny knows how to read a notification, in
 * one list (the notification-processing panel's Templates tab).
 *
 * Two sections, because the two kinds of parser answer different questions:
 *
 *   1. **Your templates** — the ones built by marking fields in a captured
 *      notification, as a grouped list: type, name, app, a switch, a bar of the
 *      six fields it reads, and the keywords it waits for. Tap a row to edit it;
 *      swipe it left to delete it (two taps: Delete, then confirm on the row).
 *   2. **Built in** — the parsers that ship with the app, as compact rows; a tap
 *      unfolds every kind each recognizes. They are here so the list answers "is my bank
 *      already supported?" rather than only "what have I built?" — without that,
 *      an empty list would read as "Penny can't read anything".
 *
 * A template is switched off rather than deleted when it misfires: the marking
 * work is worth keeping while the user figures out what to change, and a
 * disabled template stops affecting ingestion immediately.
 */
export default function NotificationTemplatesContentPanel({ active = true, onEdit = null, bottomInset = 0 }) {
  const { colors } = useThemeColors();
  const { t } = useLocalization();
  const { categories } = useCategories();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [templates, setTemplates] = useState([]);
  // The row awaiting delete confirmation, or null. Two-tap, mirroring the
  // bindings panel, so a stray tap never drops work that took marking to build.
  const [pendingDelete, setPendingDelete] = useState(null);
  // The built-in parser whose kinds are unfolded, or null.
  const [openBuiltIn, setOpenBuiltIn] = useState(null);
  // Each row's Swipeable, so arming a delete can close the action it came from.
  const swipeRefs = useRef({});

  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  // Reads through the parser's cache rather than the DB directly, so opening
  // this panel also brings the cache back in step. That matters because this is
  // where a user comes when a template "isn't working" — the panel should be
  // the thing that fixes a stale cache, not another view of it.
  const reload = useCallback(async () => {
    const list = await reloadCustomTemplates();
    if (!mountedRef.current) return;
    setTemplates(Array.isArray(list) ? list : []);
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

  // The page stays mounted behind the panel's tab pager, so returning to it
  // after saving a template elsewhere has to re-read the list — and re-reading
  // it is also what brings the parser's cache back in step (see reload above).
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

  const handleToggle = useCallback(async (template, enabled) => {
    // Optimistic: the switch has to feel immediate, and a failed write is
    // reconciled by the reload that follows.
    setTemplates((prev) => prev.map((item) => (
      item.id === template.id ? { ...item, enabled } : item
    )));
    try {
      await setCustomTemplateEnabled(template.id, enabled);
    } catch (error) {
      // fall through to the reload below, which restores the real state
    }
    await reload();
  }, [reload]);

  const handleDelete = useCallback(async (template) => {
    setPendingDelete(null);
    await deleteCustomTemplate(template.id).catch(() => {});
    await reload();
  }, [reload]);

  // Arming a delete closes the swiped row: the confirmation is on the row itself.
  const armDelete = useCallback((template) => {
    swipeRefs.current[template.id]?.close?.();
    setPendingDelete(template.id);
  }, []);

  /** Which fields a template extracts, for the row's summary line. */
  const fieldSummary = useCallback((template) => {
    const names = {
      amount: t('notification_template_field_amount') || 'Amount',
      currency: t('notification_template_field_currency') || 'Currency',
      merchant: t('notification_template_field_merchant') || 'Name',
      card: t('notification_template_field_card') || 'Card',
      date: t('notification_template_field_date') || 'Date',
      time: t('notification_template_field_time') || 'Time',
    };
    return TEMPLATE_FIELDS.filter((key) => (template.fields || {})[key])
      .map((key) => names[key])
      .join(' · ');
  }, [t]);

  const builtIns = useMemo(() => BANK_PARSERS.map((parser) => ({
    displayName: parser.displayName || parser.packageNames[0],
    packageName: parser.packageNames[0],
    kinds: parser.knownKinds || [],
  })), []);

  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const deleteLabel = t('delete') || 'Delete';
  const editable = (template) => !!(onEdit && (template.sample?.text || template.sample?.title));

  const divider = (first) => (first ? null : {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  });

  // The swipe action: one tap arms the row's own confirmation.
  const renderDeleteAction = (template) => (
    <Pressable
      testID={`template-delete-${template.id}`}
      style={[styles.swipeDelete, { backgroundColor: colors.destructive }]}
      onPress={() => armDelete(template)}
      accessibilityRole="button"
      accessibilityLabel={deleteLabel}
    >
      <Ionicons name="trash-outline" size={20} color={colors.onDestructive || '#ffffff'} />
      <Text style={[styles.swipeDeleteText, { color: colors.onDestructive || '#ffffff' }]} numberOfLines={1}>
        {deleteLabel}
      </Text>
    </Pressable>
  );

  // A bar of the six fields a template can read, filled for each it does.
  const renderCoverage = (template) => {
    const fields = template.fields || {};
    return (
      <View style={styles.coverage}>
        <View style={styles.coverageBar} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
          {TEMPLATE_FIELDS.map((key) => (
            <View
              key={key}
              style={[
                styles.coverageSegment,
                { backgroundColor: fields[key] ? colors.primary : withAlpha(colors.mutedText, 0.25) },
              ]}
            />
          ))}
        </View>
        <Text style={[styles.coverageText, { color: colors.mutedText }]} numberOfLines={1}>
          {fieldSummary(template)}
        </Text>
      </View>
    );
  };

  const renderTemplateRow = (template, index) => {
    const income = template.type === 'income';
    const tone = income ? (colors.income || colors.success || colors.primary) : (colors.expense || colors.destructive);
    const subtitle = [
      template.packageName ? appDisplayName(template.packageName) : (t('notification_templates_any_app') || 'Any app'),
      template.categoryId ? getCategoryDisplayName(template.categoryId, categories, t) : null,
    ].filter(Boolean).join(' · ');

    if (pendingDelete === template.id) {
      return (
        <View key={template.id} style={[styles.confirmRow, divider(index === 0)]}>
          <Text style={[styles.confirmText, { color: colors.text }]} numberOfLines={2}>
            {`${deleteLabel}: ${template.name}?`}
          </Text>
          <TouchableOpacity
            onPress={() => setPendingDelete(null)}
            style={styles.pillButton}
            accessibilityRole="button"
            accessibilityLabel={t('cancel') || 'Cancel'}
          >
            <Text style={[styles.pillButtonText, { color: colors.primary }]}>{t('cancel') || 'Cancel'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => handleDelete(template)}
            style={[styles.pillButton, { backgroundColor: colors.destructive }]}
            accessibilityRole="button"
            accessibilityLabel={deleteLabel}
            testID={`template-delete-confirm-${template.id}`}
          >
            <Text style={[styles.pillButtonText, { color: colors.onDestructive || '#ffffff' }]}>{deleteLabel}</Text>
          </TouchableOpacity>
        </View>
      );
    }

    const canEdit = editable(template);
    const row = (
      <Pressable
        // Not `disabled` when it cannot be edited: a disabled row is announced
        // as such, and its delete action is the only way a screen reader has to
        // remove it.
        onPress={canEdit ? () => onEdit(template) : undefined}
        android_ripple={colors.ripple ? { color: colors.ripple } : undefined}
        style={[styles.templateRow, { backgroundColor: colors.surface }, divider(index === 0)]}
        accessibilityRole={canEdit ? 'button' : undefined}
        accessibilityLabel={[template.name, subtitle].join(', ')}
        accessibilityHint={canEdit ? (t('edit') || 'Edit') : undefined}
        // Swiping is not available to a screen reader: offer the delete as an action.
        accessibilityActions={[{ name: 'delete', label: deleteLabel }]}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'delete') armDelete(template);
        }}
        testID={canEdit ? `template-edit-${template.id}` : `template-row-${template.id}`}
      >
        <View style={styles.templateHeader}>
          <View style={[styles.typeTile, { backgroundColor: withAlpha(tone, 0.18) }]}>
            <Ionicons name={income ? 'arrow-down' : 'arrow-up'} size={16} color={tone} />
          </View>
          <View style={styles.rowText}>
            <Text
              style={[styles.rowTitle, { color: template.enabled ? colors.text : colors.mutedText }]}
              numberOfLines={1}
            >
              {template.name}
            </Text>
            <Text style={[styles.rowSubtitle, { color: colors.mutedText }]} numberOfLines={1}>
              {subtitle}
            </Text>
          </View>
          <Switch
            value={template.enabled}
            onValueChange={(value) => handleToggle(template, value)}
            trackColor={{ false: colors.border, true: colors.primary }}
            testID={`template-toggle-${template.id}`}
            accessibilityLabel={t('notification_templates_enabled') || 'Enabled'}
          />
        </View>
        {renderCoverage(template)}
        {template.triggers && template.triggers.length > 0 ? (
          <View style={styles.keywordRow}>
            {template.triggers.map((trigger) => (
              <View key={trigger} style={[styles.keyword, { backgroundColor: colors.background }]}>
                <Text style={[styles.keywordText, { color: colors.text }]}>{trigger}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </Pressable>
    );

    return (
      <Swipeable
        key={template.id}
        ref={(ref) => { swipeRefs.current[template.id] = ref; }}
        renderRightActions={() => renderDeleteAction(template)}
        overshootRight={false}
        friction={2}
        rightThreshold={60}
        // Leftward drags only: a rightward one passes through to the panel's
        // own swipe gestures, as on the feed's rows.
        dragOffsetFromLeftEdge={Number.MAX_SAFE_INTEGER}
      >
        {row}
      </Swipeable>
    );
  };

  const renderBuiltInRow = (parser, index) => {
    const open = openBuiltIn === parser.packageName;
    return (
      <Pressable
        key={parser.packageName}
        onPress={() => setOpenBuiltIn(open ? null : parser.packageName)}
        android_ripple={colors.ripple ? { color: colors.ripple } : undefined}
        style={[styles.row, divider(index === 0)]}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={`${parser.displayName}, ${parser.kinds.join(', ')}`}
        testID={`builtin-${parser.packageName}`}
      >
        <AppAvatar packageName={parser.packageName} colors={colors} size={AVATAR_SIZE} />
        <View style={styles.rowText}>
          <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
            {parser.displayName}
          </Text>
          <Text
            style={[styles.rowSubtitle, { color: colors.mutedText }]}
            numberOfLines={open ? undefined : 1}
          >
            {parser.kinds.join(' · ')}
          </Text>
        </View>
        <Ionicons name={open ? 'chevron-up' : 'chevron-down'} size={18} color={colors.mutedText} />
      </Pressable>
    );
  };

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={{ paddingBottom: bottomInset, paddingHorizontal: HORIZONTAL_PADDING }}
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      {/* ── Custom templates ── */}
      <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
        {`${(t('notification_templates_custom') || 'Your templates').toUpperCase()} · ${templates.length}`}
      </Text>

      {templates.length === 0 ? (
        <EmptyState
          icon="create-outline"
          iconSet="ionicons"
          iconSize={40}
          fill={false}
          style={styles.emptyState}
          message={t('notification_templates_empty')
            || 'No templates yet. Long-press a notification in the list to build one.'}
        />
      ) : (
        <>
          <View style={[styles.group, { backgroundColor: colors.surface }]}>
            {templates.map(renderTemplateRow)}
          </View>
          <Text style={[styles.sectionHint, { color: colors.mutedText }]}>
            {t('notification_templates_hint') || 'Tap a template to edit it. Swipe it left to delete it.'}
          </Text>
        </>
      )}

      {/* ── Built-in parsers ── */}
      <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
        {`${(t('notification_templates_builtin') || 'Built in').toUpperCase()} · ${builtIns.length}`}
      </Text>
      <View style={[styles.group, { backgroundColor: colors.surface }]}>
        {builtIns.map(renderBuiltInRow)}
      </View>
      <Text style={[styles.sectionHint, { color: colors.mutedText }]}>
        {t('notification_templates_builtin_hint')
          || 'Shipped with Penny. A template you build for the same app takes priority.'}
      </Text>
    </ScrollView>
  );
}

NotificationTemplatesContentPanel.propTypes = {
  // Whether this is the panel's showing tab. False keeps the page mounted (so a
  // swipe reveals it fully drawn) but tells it its data may have gone stale.
  active: PropTypes.bool,
  // Called with a template row to open it in the editor. Omitted when the host
  // has nowhere to open it.
  onEdit: PropTypes.func,
  bottomInset: PropTypes.number,
};

const styles = StyleSheet.create({
  centered: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingVertical: SPACING.xl,
  },
  confirmRow: {
    ...LIST_ROW,
    gap: SPACING.sm,
  },
  confirmText: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
  coverage: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  coverageBar: {
    flexDirection: 'row',
    gap: SPACING.xs,
    width: '40%',
  },
  coverageSegment: {
    borderRadius: BORDER_RADIUS.sm,
    flex: 1,
    height: SPACING.xs,
  },
  coverageText: {
    flex: 1,
    fontSize: FONT_SIZE.sm,
  },
  emptyState: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: SPACING.xl,
  },
  group: LIST_GROUP,
  keyword: {
    borderRadius: BORDER_RADIUS.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  keywordRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
  },
  keywordText: {
    fontFamily: 'monospace',
    fontSize: FONT_SIZE.sm,
  },
  pillButton: BUTTON_PILL,
  pillButtonText: BUTTON_TEXT,
  row: LIST_ROW,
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
  swipeDelete: {
    alignItems: 'center',
    gap: SPACING.xs,
    justifyContent: 'center',
    minHeight: HEIGHTS.listItem,
    paddingHorizontal: SPACING.md,
    width: 88,
  },
  swipeDeleteText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.semibold,
  },
  templateHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
  },
  templateRow: {
    gap: SPACING.sm,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  typeTile: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    height: TYPE_TILE,
    justifyContent: 'center',
    width: TYPE_TILE,
  },
});
