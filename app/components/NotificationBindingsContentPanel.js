import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import { View, StyleSheet, ScrollView, ActivityIndicator, RefreshControl, TouchableOpacity } from 'react-native';
import { Text } from 'react-native-paper';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { useAccountsData } from '../contexts/AccountsDataContext';
import { useAccountsActions } from '../contexts/AccountsActionsContext';
import { useCategories } from '../contexts/CategoriesContext';
import SimplePicker from './SimplePicker';
import CategoryGridSelector from './CategoryGridSelector';
import FormInput from './FormInput';
import { getCategoryDisplayName } from '../utils/categoryUtils';
import { parseCardMasks, cardMaskLast4 } from '../utils/cardMask';
import { withAlpha } from '../utils/colorUtils';
import { appDisplayName } from '../services/notifications/appLabels';
import {
  BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, HORIZONTAL_PADDING, SPACING,
} from '../styles/designTokens';
import {
  getAllMerchantRules,
  clearMerchantRuleCategory,
  clearMerchantRuleLabel,
  clearMerchantRuleSkipCategory,
  deleteMerchantRule,
  upsertMerchantRule,
  upsertMerchantLabel,
  upsertMerchantSkipCategory,
} from '../services/NotificationRulesDB';
import * as AccountsDB from '../services/AccountsDB';
import {
  resolveAtmTargetAccount,
  setAtmTargetAccount,
  clearAtmTargetAccount,
} from '../services/notifications/processBankNotifications';
import {
  BUTTON_PILL, BUTTON_TEXT, CHIP, CHIP_TEXT, LIST_GROUP, LIST_ROW, LIST_ROW_SUBTITLE,
  LIST_ROW_TITLE, SECTION_LABEL,
} from '../styles/componentStyles';
import EmptyState from './EmptyState';

// The square behind a row's icon, and the indent that lines an unfolded
// editor up with the row's text.
const ICON_TILE = 36;
const EDITOR_INDENT = SPACING.lg + ICON_TILE + SPACING.md;
const HIT_SLOP = { top: 8, bottom: 8, left: 8, right: 8 };

// A card chip names the card the way the feed does ("•• 4242"); a mask with no
// four digits to show is shown as stored.
const cardChipLabel = (mask) => {
  const last4 = cardMaskLast4(mask);
  return last4 ? `•• ${last4}` : mask;
};

/**
 * "Bindings" page of the notification-processing panel (its second tab).
 *
 * Surfaces the associations Penny learns while processing bank notifications so
 * the user can review and edit them in one place, as two grouped lists:
 *
 *   1. Cards by account: one row per account, its bound cards as chips, and a
 *      last row for the cash account ATM withdrawals are booked into. Tapping a
 *      chip unfolds that card's editor under the row (move it to another account,
 *      or remove it); "+ Card" binds one by hand.
 *   2. Merchants: one row per merchant rule, its custom name over the shop's raw
 *      name and its category as a pill. Tapping a row unfolds its editor: the
 *      category (the shared tile grid, with "don't bind to category" on top), the
 *      name, and removing the binding.
 *
 * Card bindings live on the account rows (AccountsDB); the ATM target is a
 * preference; category and name bindings share the notification_merchant_rules
 * table (one row may carry both). Merchant rules are ordered most-recently-matched
 * first, so a binding re-hit by a new notification floats to the top. Removal is
 * two-tap (Remove, then Delete). A search box filters both lists.
 */
export default function NotificationBindingsContentPanel({ active = true, bottomInset = 0 }) {
  const { colors } = useThemeColors();
  const { t } = useLocalization();
  const { accounts } = useAccountsData();
  const { reloadAccounts } = useAccountsActions();
  const { categories } = useCategories();

  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [rules, setRules] = useState([]);
  const [atmAccount, setAtmAccount] = useState(null);
  // Editable draft text for each name binding, keyed by rule id. Kept separate
  // from `rules` so typing doesn't fight the reload cycle.
  const [labelDrafts, setLabelDrafts] = useState({});
  // Free-text search applied across every section (empty = show all + editing
  // affordances; non-empty = filter-only, hide the add/assign controls).
  const [query, setQuery] = useState('');
  // The row currently awaiting delete confirmation (a stable per-row key), or
  // null. A destructive tap arms it; a second tap on the same row commits.
  const [pendingDelete, setPendingDelete] = useState(null);
  // Inline "add card by hand" editor state.
  const [addingCard, setAddingCard] = useState(false);
  const [newCardAccountId, setNewCardAccountId] = useState(null);
  const [newCardMask, setNewCardMask] = useState('');
  // The unfolded editor in each list, one at a time so the lists stay
  // scannable: a card (`${accountId}|${mask}`, or 'atm') and a merchant rule id.
  const [openCard, setOpenCard] = useState(null);
  const [openMerchantId, setOpenMerchantId] = useState(null);
  // The merchant whose category grid is unfolded inside its editor.
  const [expandedCategoryRuleId, setExpandedCategoryRuleId] = useState(null);

  // Guards async setters from firing after the panel unmounts (it is remounted
  // when the notification panel closes or the template editor takes over).
  const mountedRef = useRef(true);
  useEffect(() => () => { mountedRef.current = false; }, []);

  const accountItems = useMemo(
    () => accounts.map((a) => ({ label: a.name, subLabel: a.currency, value: a.id })),
    [accounts],
  );

  const categoriesById = useMemo(
    () => new Map(categories.map((c) => [c.id, c])),
    [categories],
  );

  const reload = useCallback(async () => {
    const [ruleList, atm] = await Promise.all([
      getAllMerchantRules().catch(() => []),
      resolveAtmTargetAccount().catch(() => null),
    ]);
    if (!mountedRef.current) return;
    const safeRules = Array.isArray(ruleList) ? ruleList : [];
    setRules(safeRules);
    setAtmAccount(atm || null);
    // Seed a draft for any name binding we don't already hold one for, without
    // clobbering text the user is mid-edit on.
    setLabelDrafts((prev) => {
      const next = { ...prev };
      safeRules.forEach((r) => {
        if (r.labelOverride && !(r.id in next)) next[r.id] = r.labelOverride;
      });
      return next;
    });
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

  // Bindings are learned on the feed tab, one page away — so coming back to
  // this one has to re-read them. The page stays mounted behind the pager (a
  // swipe reveals it drawn), which is exactly why the reload has to be explicit.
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

  // ── Card bindings ──
  // One row per bound card: an account can hold several, stored as a list.
  const cardBindings = useMemo(
    () => accounts.flatMap((a) => parseCardMasks(a.cardMask).map((mask) => ({ account: a, mask }))),
    [accounts],
  );

  const handleReassignCard = useCallback(async (account, mask, newAccountId) => {
    if (newAccountId == null || newAccountId === account.id) return;
    // addAccountCardMask moves just this card: it strips it from the old owner and
    // adds it to the new one in one transaction, leaving both accounts' other
    // cards untouched. Reload refreshes both rows.
    await AccountsDB.addAccountCardMask(newAccountId, mask);
    await reloadAccounts();
  }, [reloadAccounts]);

  const handleRemoveCard = useCallback(async (account, mask) => {
    // Drop only this card; the account keeps its other bindings.
    await AccountsDB.removeAccountCardMask(account.id, mask);
    await reloadAccounts();
  }, [reloadAccounts]);

  const handleChangeAtm = useCallback(async (newAccountId) => {
    if (newAccountId == null) return;
    await setAtmTargetAccount(newAccountId);
    await reload();
  }, [reload]);

  const handleRemoveAtm = useCallback(async () => {
    await clearAtmTargetAccount();
    await reload();
  }, [reload]);

  // Add a card binding by hand: bind the typed mask (matched by its last 4
  // digits) to the chosen account. Reuses addAccountCardMask so a mask already
  // held elsewhere moves rather than duplicating.
  const handleAddCard = useCallback(async () => {
    const accountId = newCardAccountId ?? (accounts[0] ? accounts[0].id : null);
    if (accountId == null || !cardMaskLast4(newCardMask)) return;
    await AccountsDB.addAccountCardMask(accountId, newCardMask.trim());
    await reloadAccounts();
    if (!mountedRef.current) return;
    setAddingCard(false);
    setNewCardMask('');
    setNewCardAccountId(null);
  }, [newCardAccountId, newCardMask, accounts, reloadAccounts]);

  const startAddCard = useCallback(() => {
    setNewCardAccountId(accounts[0] ? accounts[0].id : null);
    setNewCardMask('');
    setAddingCard(true);
  }, [accounts]);

  // ── Category bindings ──
  const skipCategoryLabel = t('bank_notifications_skip_category_binding') || 'Don’t bind to category';

  const handleChangeCategory = useCallback(async (rule, categoryId) => {
    setExpandedCategoryRuleId(null);
    if (!categoryId || categoryId === rule.categoryId) return;
    // An edit made here is deliberate, so it also replaces a "don't bind" mark.
    await upsertMerchantRule(rule.merchant, categoryId, rule.packageName, { overrideSkip: true });
    await reload();
  }, [reload]);

  // Swap a learned category for the "don't bind" mark. Removing the binding
  // instead would only let the merchant learn a category again on the next save.
  const handleSkipCategory = useCallback(async (rule) => {
    setExpandedCategoryRuleId(null);
    if (rule.skipCategory) return;
    await upsertMerchantSkipCategory(rule.merchant, rule.packageName);
    await reload();
  }, [reload]);

  // Drop just the category (or the "don't bind" mark, so the merchant learns
  // one again), keeping the name. A rule left with nothing goes entirely.
  const handleClearCategory = useCallback(async (rule) => {
    setExpandedCategoryRuleId(null);
    if (rule.skipCategory) await clearMerchantRuleSkipCategory(rule.id);
    else await clearMerchantRuleCategory(rule.id);
    await reload();
  }, [reload]);

  // ── Merchant bindings ──
  // One row per merchant rule, whatever it carries: a category, a "don't bind"
  // mark, a custom name, or a name and a category at once.
  const merchantBindings = useMemo(
    () => rules.filter((r) => r.categoryId || r.skipCategory || r.labelOverride),
    [rules],
  );

  const handleSaveLabel = useCallback(async (rule) => {
    const text = (labelDrafts[rule.id] ?? '').trim();
    // A cleared field removes the binding rather than storing an empty override.
    if (!text) {
      await clearMerchantRuleLabel(rule.id);
      setLabelDrafts((prev) => {
        const next = { ...prev };
        delete next[rule.id];
        return next;
      });
    } else {
      await upsertMerchantLabel(rule.merchant, text, rule.packageName);
    }
    await reload();
  }, [labelDrafts, reload]);

  // Removing a merchant's binding drops the whole rule: its category (or its
  // "don't bind" mark, so it can learn one again) and its name alike. A name
  // alone goes by clearing the name field.
  const handleRemoveMerchant = useCallback(async (rule) => {
    setOpenMerchantId(null);
    await deleteMerchantRule(rule.id);
    setLabelDrafts((prev) => {
      const next = { ...prev };
      delete next[rule.id];
      return next;
    });
    await reload();
  }, [reload]);

  const setLabelDraft = useCallback((id, value) => {
    setLabelDrafts((prev) => ({ ...prev, [id]: value }));
  }, []);

  // ── Search ──
  const isSearching = query.trim().length > 0;
  const matches = useCallback(
    (...fields) => {
      const q = query.trim().toLowerCase();
      if (!q) return true;
      return fields.some((f) => (f || '').toString().toLowerCase().includes(q));
    },
    [query],
  );

  const accountName = useCallback(
    (id) => {
      const a = accounts.find((acc) => acc.id === id);
      return a ? a.name : '';
    },
    [accounts],
  );

  // The filters short-circuit to the full list when not searching — evaluating a
  // match key (notably getCategoryDisplayName) for every row on every render is
  // wasted work when there is no query to test it against.
  const visibleCards = useMemo(
    () => (isSearching
      ? cardBindings.filter(({ account, mask }) => matches(mask, account.name))
      : cardBindings),
    [cardBindings, matches, isSearching],
  );
  const categoryText = useCallback(
    (rule) => {
      if (rule.skipCategory) return skipCategoryLabel;
      return rule.categoryId ? getCategoryDisplayName(rule.categoryId, categories, t) : '';
    },
    [categories, t, skipCategoryLabel],
  );
  const visibleMerchants = useMemo(
    () => (isSearching
      ? merchantBindings.filter((r) => matches(r.merchant, r.labelOverride, categoryText(r)))
      : merchantBindings),
    [merchantBindings, matches, isSearching, categoryText],
  );
  // The cards grouped under their accounts, in the accounts' own order: an
  // account is one row however many cards it holds.
  const cardGroups = useMemo(() => {
    const groups = [];
    const byAccount = new Map();
    visibleCards.forEach(({ account, mask }) => {
      let group = byAccount.get(account.id);
      if (!group) {
        group = { account, masks: [] };
        byAccount.set(account.id, group);
        groups.push(group);
      }
      group.masks.push(mask);
    });
    return groups;
  }, [visibleCards]);
  const atmVisible = atmAccount
    && matches(t('notification_bindings_atm'), accountName(atmAccount.id));

  const hasAnyBinding = cardBindings.length > 0 || !!atmAccount || merchantBindings.length > 0;
  const noSearchResults = isSearching
    && visibleCards.length === 0 && !atmVisible && visibleMerchants.length === 0;


  if (loading) {
    return (
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  const removeLabel = t('notification_bindings_remove') || 'Remove binding';

  // Two-tap delete control: "Remove" arms the row; once armed it becomes
  // Cancel + a filled Delete, so a stray tap never silently drops a binding.
  const renderRemoveControl = (rowKey, onConfirm) => {
    if (pendingDelete === rowKey) {
      return (
        <View style={styles.confirmRow}>
          <TouchableOpacity
            onPress={() => setPendingDelete(null)}
            style={styles.pillButton}
            accessibilityRole="button"
            accessibilityLabel={t('cancel') || 'Cancel'}
            hitSlop={HIT_SLOP}
          >
            <Text style={[styles.pillButtonText, { color: colors.primaryStrong }]}>{t('cancel') || 'Cancel'}</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => { setPendingDelete(null); onConfirm(); }}
            style={[styles.pillButton, { backgroundColor: colors.destructive }]}
            accessibilityRole="button"
            accessibilityLabel={t('delete') || 'Delete'}
            hitSlop={HIT_SLOP}
          >
            <Text style={[styles.pillButtonText, { color: colors.onDestructive || '#ffffff' }]}>
              {t('delete') || 'Delete'}
            </Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <TouchableOpacity
        onPress={() => setPendingDelete(rowKey)}
        style={styles.pillButton}
        accessibilityRole="button"
        accessibilityLabel={removeLabel}
        hitSlop={HIT_SLOP}
      >
        <Ionicons name="trash-outline" size={16} color={colors.destructive} />
        <Text style={[styles.pillButtonText, { color: colors.destructive }]}>{removeLabel}</Text>
      </TouchableOpacity>
    );
  };

  const renderSectionHeader = (title, count, action = null) => (
    <View style={styles.sectionHeaderRow}>
      <Text style={[styles.sectionTitle, { color: colors.mutedText }]}>
        {`${title.toUpperCase()} · ${count}`}
      </Text>
      {action}
    </View>
  );

  const divider = (first) => (first ? null : {
    borderTopColor: colors.border,
    borderTopWidth: StyleSheet.hairlineWidth,
  });

  const renderIconTile = (icon, hue) => (
    <View style={[styles.iconTile, { backgroundColor: withAlpha(hue, 0.18) }]}>
      <Ionicons name={icon} size={20} color={hue} />
    </View>
  );

  // A chip that unfolds an editor under its row: a card, or the ATM account.
  const renderChip = ({ key, label, open, onPress, testID, tone = colors.primaryStrong, a11yLabel }) => (
    <TouchableOpacity
      key={key}
      onPress={onPress}
      style={[
        styles.chip,
        open
          ? { backgroundColor: withAlpha(tone, 0.18), borderColor: tone }
          : { backgroundColor: colors.background, borderColor: colors.border },
      ]}
      accessibilityRole="button"
      accessibilityState={{ expanded: open }}
      accessibilityLabel={a11yLabel || label}
      hitSlop={{ top: 6, bottom: 6 }}
      testID={testID}
    >
      <Text style={[styles.chipText, { color: open ? tone : colors.text }]} numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );

  // The account picker every card editor (and the ATM's) opens with.
  const renderAccountPicker = (value, onValueChange, leftText) => (
    <View style={[styles.pickerWrap, { borderColor: colors.border, backgroundColor: colors.background }]}>
      <SimplePicker
        value={value}
        onValueChange={onValueChange}
        items={accountItems}
        colors={colors}
        leftIcon={leftText ? undefined : 'wallet-outline'}
        leftText={leftText}
        closeLabel={t('close') || 'Close'}
      />
    </View>
  );

  const renderCardGroupRow = ({ account, masks }, index) => {
    const openHere = masks.find((mask) => openCard === `${account.id}|${mask}`);
    return (
      <View key={`account-${account.id}`} style={divider(index === 0)}>
        <View style={styles.row}>
          {renderIconTile('card-outline', colors.primary)}
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>{account.name}</Text>
            {!!account.currency && (
              <Text style={[styles.rowSubtitle, { color: colors.mutedText }]}>{account.currency}</Text>
            )}
          </View>
          <View style={styles.chips}>
            {masks.map((mask) => {
              const key = `${account.id}|${mask}`;
              return renderChip({
                key,
                label: cardChipLabel(mask),
                a11yLabel: mask,
                open: openCard === key,
                onPress: () => {
                  setPendingDelete(null);
                  setOpenCard(openCard === key ? null : key);
                },
                testID: `binding-card-${account.id}-${mask}`,
              });
            })}
          </View>
        </View>
        {openHere != null && (
          <View style={styles.editor} testID={`binding-card-editor-${account.id}`}>
            <View style={styles.editorHeader}>
              <Text style={[styles.editorTitle, { color: colors.text }]} numberOfLines={1}>{openHere}</Text>
              {renderRemoveControl(`card-${account.id}-${openHere}`, () => {
                setOpenCard(null);
                handleRemoveCard(account, openHere);
              })}
            </View>
            {renderAccountPicker(account.id, (v) => {
              setOpenCard(null);
              handleReassignCard(account, openHere, v);
            })}
          </View>
        )}
      </View>
    );
  };

  const renderAtmRow = (first) => {
    const open = openCard === 'atm';
    const atmName = atmAccount ? (accountName(atmAccount.id) || atmAccount.name) : null;
    return (
      <View key="atm" style={divider(first)}>
        <View style={styles.row}>
          {renderIconTile('cash-outline', colors.success || colors.primary)}
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
              {t('notification_bindings_atm') || 'ATM cash account'}
            </Text>
            <Text style={[styles.rowSubtitle, { color: colors.mutedText }]} numberOfLines={1}>
              {t('notification_bindings_atm_hint') || 'Cash withdrawals are booked here'}
            </Text>
          </View>
          {renderChip({
            key: 'atm',
            label: atmName || t('notification_bindings_atm_assign') || 'Assign account',
            open,
            tone: colors.success || colors.primary,
            onPress: () => {
              setPendingDelete(null);
              setOpenCard(open ? null : 'atm');
            },
            testID: 'binding-atm',
          })}
        </View>
        {open && (
          <View style={styles.editor}>
            {!!atmAccount && (
              <View style={styles.editorHeaderEnd}>
                {renderRemoveControl('atm-target', () => {
                  setOpenCard(null);
                  handleRemoveAtm();
                })}
              </View>
            )}
            {renderAccountPicker(
              atmAccount ? atmAccount.id : null,
              (v) => {
                setOpenCard(null);
                handleChangeAtm(v);
              },
              atmAccount ? undefined : (t('notification_bindings_atm_assign') || 'Assign account'),
            )}
          </View>
        )}
      </View>
    );
  };

  const renderAddCardEditor = () => (
    <View style={[styles.addCard, { backgroundColor: colors.surface }]}>
      <View style={[styles.pickerWrap, styles.addFirstField, { borderColor: colors.border, backgroundColor: colors.background }]}>
        <SimplePicker
          value={newCardAccountId}
          onValueChange={setNewCardAccountId}
          items={accountItems}
          colors={colors}
          leftIcon="wallet-outline"
          closeLabel={t('close') || 'Close'}
        />
      </View>
      <FormInput
        value={newCardMask}
        onChangeText={setNewCardMask}
        placeholder={t('notification_bindings_card_last4') || 'Last 4 digits'}
        keyboardType="number-pad"
      />
      <View style={styles.editorActions}>
        <TouchableOpacity
          onPress={() => setAddingCard(false)}
          style={styles.pillButton}
          accessibilityRole="button"
          accessibilityLabel={t('cancel') || 'Cancel'}
        >
          <Text style={[styles.pillButtonText, { color: colors.primaryStrong }]}>{t('cancel') || 'Cancel'}</Text>
        </TouchableOpacity>
        <TouchableOpacity
          onPress={handleAddCard}
          disabled={!cardMaskLast4(newCardMask)}
          style={[
            styles.pillButton,
            {
              backgroundColor: cardMaskLast4(newCardMask)
                ? (colors.primaryFill || colors.primary)
                : colors.border,
            },
          ]}
          accessibilityRole="button"
          accessibilityLabel={t('save') || 'Save'}
          accessibilityState={{ disabled: !cardMaskLast4(newCardMask) }}
        >
          <Text style={[styles.pillButtonText, { color: colors.onPrimaryFill || '#ffffff' }]}>
            {t('save') || 'Save'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );

  // A merchant row: the name the shop's operations get over its raw name (or
  // the bank app, when it keeps its own), and its category as a pill.
  const renderMerchantRow = (rule, index) => {
    const open = openMerchantId === rule.id;
    const category = categoryText(rule);
    const subtitle = rule.labelOverride
      ? rule.merchant
      : (rule.packageName ? appDisplayName(rule.packageName) : null);
    return (
      <View key={`merchant-${rule.id}`} style={divider(index === 0)}>
        <TouchableOpacity
          onPress={() => {
            setPendingDelete(null);
            setExpandedCategoryRuleId(null);
            setOpenMerchantId(open ? null : rule.id);
          }}
          style={[styles.row, styles.merchantRow]}
          accessibilityRole="button"
          accessibilityState={{ expanded: open }}
          accessibilityLabel={[rule.labelOverride || rule.merchant, subtitle, category].filter(Boolean).join(', ')}
          testID={`binding-merchant-${rule.id}`}
        >
          <View style={styles.rowText}>
            <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>
              {rule.labelOverride || rule.merchant}
            </Text>
            {!!subtitle && (
              <Text style={[styles.rowSubtitle, { color: colors.mutedText }]} numberOfLines={1}>
                {subtitle}
              </Text>
            )}
          </View>
          {!!category && (
            <View
              style={[
                styles.categoryPill,
                {
                  backgroundColor: rule.skipCategory
                    ? withAlpha(colors.mutedText, 0.16)
                    : withAlpha(colors.primary, 0.16),
                },
              ]}
            >
              <Text
                style={[styles.categoryPillText, { color: rule.skipCategory ? colors.mutedText : colors.primaryStrong }]}
                numberOfLines={1}
              >
                {category}
              </Text>
            </View>
          )}
        </TouchableOpacity>
        {open && renderMerchantEditor(rule)}
      </View>
    );
  };

  // A merchant's unfolded editor: its category (categories are a tree, so the
  // shared tile grid with folder drill-down, unfolded under the field), its
  // name, and removing the binding.
  const renderMerchantEditor = (rule) => {
    const categoryOpen = expandedCategoryRuleId === rule.id;
    const categoryType = categoriesById.get(rule.categoryId)?.categoryType === 'income' ? 'income' : 'expense';
    const category = categoryText(rule);
    const draft = labelDrafts[rule.id] ?? rule.labelOverride ?? '';
    const dirty = draft.trim() !== (rule.labelOverride ?? '');
    return (
      <View style={[styles.editor, styles.merchantEditor]}>
        <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>{t('category') || 'Category'}</Text>
        <View style={styles.categoryFieldRow}>
          <TouchableOpacity
            onPress={() => setExpandedCategoryRuleId(categoryOpen ? null : rule.id)}
            style={[styles.pickerWrap, styles.categoryField, { borderColor: colors.border, backgroundColor: colors.background }]}
            accessibilityRole="button"
            accessibilityState={{ expanded: categoryOpen }}
            accessibilityLabel={t('category') || 'Category'}
            testID={`binding-category-field-${rule.id}`}
          >
            <Ionicons
              name={rule.skipCategory ? 'remove-circle-outline' : 'pricetag-outline'}
              size={16}
              color={colors.mutedText}
            />
            <Text
              style={[styles.categoryFieldText, { color: rule.categoryId ? colors.text : colors.mutedText }]}
              numberOfLines={1}
            >
              {category || t('select_category') || 'Select Category'}
            </Text>
            <Ionicons name={categoryOpen ? 'chevron-up' : 'chevron-down'} size={16} color={colors.mutedText} />
          </TouchableOpacity>
          {(rule.categoryId || rule.skipCategory) ? (
            <TouchableOpacity
              onPress={() => handleClearCategory(rule)}
              style={styles.clearButton}
              accessibilityRole="button"
              accessibilityLabel={t('notification_bindings_clear_category') || 'Clear category'}
              hitSlop={HIT_SLOP}
              testID={`binding-category-clear-${rule.id}`}
            >
              <Ionicons name="close-circle" size={22} color={colors.mutedText} />
            </TouchableOpacity>
          ) : null}
        </View>
        {categoryOpen && (
          <View style={styles.categoryGrid}>
            {!rule.skipCategory && (
              <TouchableOpacity
                onPress={() => handleSkipCategory(rule)}
                style={[styles.skipChip, { borderColor: colors.border }]}
                accessibilityRole="button"
                accessibilityLabel={skipCategoryLabel}
                testID={`binding-category-skip-${rule.id}`}
              >
                <Ionicons name="remove-circle-outline" size={16} color={colors.mutedText} />
                <Text style={[styles.skipChipText, { color: colors.text }]} numberOfLines={1}>
                  {skipCategoryLabel}
                </Text>
              </TouchableOpacity>
            )}
            <CategoryGridSelector
              categories={categories}
              categoryType={categoryType}
              selectedCategoryId={rule.categoryId}
              onSelect={(categoryId) => handleChangeCategory(rule, categoryId)}
              colors={colors}
              t={t}
              testIDPrefix={`binding-category-option-${rule.id}`}
            />
          </View>
        )}

        <Text style={[styles.fieldLabel, { color: colors.mutedText }]}>
          {t('bank_notifications_custom_label') || 'Custom name'}
        </Text>
        <View style={styles.labelEditRow}>
          <View style={styles.labelInput}>
            <FormInput
              value={draft}
              onChangeText={(v) => setLabelDraft(rule.id, v)}
              placeholder={rule.merchant}
              testID={`binding-label-input-${rule.id}`}
            />
          </View>
          <TouchableOpacity
            onPress={() => handleSaveLabel(rule)}
            disabled={!dirty}
            style={[
              styles.pillButton,
              { backgroundColor: dirty ? (colors.primaryFill || colors.primary) : colors.border },
            ]}
            accessibilityRole="button"
            accessibilityLabel={t('save') || 'Save'}
            accessibilityState={{ disabled: !dirty }}
          >
            <Text style={[styles.pillButtonText, { color: colors.onPrimaryFill || '#ffffff' }]}>
              {t('save') || 'Save'}
            </Text>
          </TouchableOpacity>
        </View>

        <View style={styles.editorHeaderEnd}>
          {renderRemoveControl(`merchant-${rule.id}`, () => handleRemoveMerchant(rule))}
        </View>
      </View>
    );
  };

  const showCards = !isSearching ? accounts.length > 0 : (visibleCards.length > 0 || atmVisible);
  const showAtm = isSearching ? !!atmVisible : accounts.length > 0;
  const showMerchants = visibleMerchants.length > 0;

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={{ paddingBottom: bottomInset, paddingHorizontal: HORIZONTAL_PADDING }}
      keyboardShouldPersistTaps="handled"
      refreshControl={<RefreshControl refreshing={refreshing} onRefresh={handleRefresh} />}
    >
      {hasAnyBinding && (
        <View style={styles.searchWrap}>
          <FormInput
            value={query}
            onChangeText={setQuery}
            placeholder={t('search') || 'Search'}
            leftIcon="magnify"
          />
        </View>
      )}

      {!hasAnyBinding && !addingCard && (
        <EmptyState
          icon="link-outline"
          iconSet="ionicons"
          iconSize={40}
          fill={false}
          style={styles.emptyState}
          message={t('notification_bindings_empty')
            || 'No bindings yet. Penny learns them as you review notifications.'}
        />
      )}

      {noSearchResults && (
        <EmptyState
          fill={false}
          style={styles.emptyState}
          message={t('notification_bindings_no_results') || 'Nothing matches your search.'}
        />
      )}

      {/* ── Cards by account ── */}
      {showCards && (
        <>
          {renderSectionHeader(
            t('notification_bindings_cards') || 'Card bindings',
            cardBindings.length + (atmAccount ? 1 : 0),
            !isSearching && accounts.length > 0 && !addingCard ? (
              <TouchableOpacity
                onPress={startAddCard}
                style={[styles.addButton, { backgroundColor: withAlpha(colors.primary, 0.16) }]}
                accessibilityRole="button"
                accessibilityLabel={t('notification_bindings_add_card') || 'Add card'}
                hitSlop={HIT_SLOP}
              >
                <Ionicons name="add" size={16} color={colors.primaryStrong} />
                <Text style={[styles.addButtonText, { color: colors.primaryStrong }]}>
                  {t('notification_bindings_add_card') || 'Add card'}
                </Text>
              </TouchableOpacity>
            ) : null,
          )}
          {!isSearching && cardBindings.length === 0 && !atmAccount && !addingCard && (
            <Text style={[styles.sectionHint, { color: colors.mutedText }]}>
              {t('notification_bindings_cards_hint')
                || 'Which account each card, and ATM cash, maps to'}
            </Text>
          )}
          {addingCard && renderAddCardEditor()}
          {(cardGroups.length > 0 || showAtm) && (
            <View style={[styles.group, { backgroundColor: colors.surface }]}>
              {cardGroups.map(renderCardGroupRow)}
              {showAtm && renderAtmRow(cardGroups.length === 0)}
            </View>
          )}
        </>
      )}

      {/* ── Merchants ── */}
      {showMerchants && (
        <>
          {renderSectionHeader(t('notification_bindings_merchants') || 'Merchants', merchantBindings.length)}
          <View style={[styles.group, { backgroundColor: colors.surface }]}>
            {visibleMerchants.map(renderMerchantRow)}
          </View>
        </>
      )}
    </ScrollView>
  );
}

NotificationBindingsContentPanel.propTypes = {
  // Whether this is the panel's showing tab. False keeps the page mounted (so a
  // swipe reveals it fully drawn) but tells it its data may have gone stale.
  active: PropTypes.bool,
  bottomInset: PropTypes.number,
};

const styles = StyleSheet.create({
  addButton: {
    ...BUTTON_PILL,
    minHeight: HEIGHTS.badge * 2,
    paddingHorizontal: SPACING.md,
  },
  addButtonText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.semibold,
  },
  addCard: {
    borderRadius: BORDER_RADIUS.lg,
    marginBottom: SPACING.sm,
    padding: SPACING.lg,
  },
  addFirstField: {
    marginBottom: SPACING.sm,
    marginTop: 0,
  },
  categoryField: {
    alignItems: 'center',
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    minHeight: HEIGHTS.buttonCompact,
    paddingHorizontal: SPACING.md,
  },
  categoryFieldRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  categoryFieldText: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.medium,
  },
  categoryGrid: {
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  categoryPill: {
    borderRadius: BORDER_RADIUS.pill,
    maxWidth: '45%',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.xs,
  },
  categoryPillText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.medium,
  },
  centered: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    paddingVertical: SPACING.xl,
  },
  chip: {
    ...CHIP,
    borderRadius: BORDER_RADIUS.md,
    minHeight: HEIGHTS.badge * 2,
    paddingHorizontal: SPACING.sm,
  },
  chipText: CHIP_TEXT,
  chips: {
    flexDirection: 'row',
    flexShrink: 1,
    flexWrap: 'wrap',
    gap: SPACING.xs,
    justifyContent: 'flex-end',
    maxWidth: '55%',
  },
  clearButton: {
    padding: SPACING.xs,
  },
  confirmRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  editor: {
    gap: SPACING.sm,
    paddingBottom: SPACING.md,
    paddingLeft: EDITOR_INDENT,
    paddingRight: SPACING.lg,
  },
  editorActions: {
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'flex-end',
    marginTop: SPACING.sm,
  },
  editorHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  editorHeaderEnd: {
    alignItems: 'flex-end',
  },
  editorTitle: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: FONT_WEIGHT.semibold,
  },
  emptyState: {
    alignItems: 'center',
    gap: SPACING.md,
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: SPACING.xl,
  },
  fieldLabel: {
    fontSize: FONT_SIZE.sm,
    marginTop: SPACING.xs,
  },
  group: LIST_GROUP,
  iconTile: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    height: ICON_TILE,
    justifyContent: 'center',
    width: ICON_TILE,
  },
  labelEditRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  labelInput: {
    flex: 1,
  },
  merchantEditor: {
    paddingLeft: SPACING.lg,
  },
  merchantRow: {
    gap: SPACING.sm,
  },
  pickerWrap: {
    borderRadius: BORDER_RADIUS.md,
    borderWidth: StyleSheet.hairlineWidth,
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
  searchWrap: {
    marginTop: SPACING.md,
  },
  sectionHeaderRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
    marginTop: SPACING.xl,
    minHeight: HEIGHTS.badge * 2,
  },
  sectionHint: {
    fontSize: FONT_SIZE.sm,
    lineHeight: 17,
    marginBottom: SPACING.sm,
  },
  sectionTitle: SECTION_LABEL,
  skipChip: {
    ...CHIP,
    alignSelf: 'flex-start',
  },
  skipChipText: CHIP_TEXT,
});
