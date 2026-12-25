import React, { memo, useMemo, useState, useRef, useEffect, useCallback } from 'react';
import PropTypes from 'prop-types';
import { View, Text, StyleSheet } from 'react-native';
import Reanimated, {
  FadeInRight,
  FadeInLeft,
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  Easing,
} from 'react-native-reanimated';
import { useDisplaySettings } from '../../contexts/DisplaySettingsContext';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import Calculator from '../Calculator';
import Tappable from '../Tappable';
import MultiCurrencyFields from '../modals/MultiCurrencyFields';
import CurrencyPickerModal from './CurrencyPickerModal';
import QuickAddDateChip from './QuickAddDateChip';
import * as Currency from '../../services/currency';
import { selectionTint, withAlpha } from '../../utils/colorUtils';
import currencies from '../../../assets/currencies.json';

const getCurrencySymbol = (code) => currencies[code]?.symbol || code;

import { hasOperation as checkHasOperation, evaluateExpression } from '../../utils/calculatorUtils';
import { BORDER_RADIUS, FONT_SIZE, SPACING } from '../../styles/designTokens';

/**
 * One button of the type selector (expense / income / transfer).
 *
 * Extracted and memoised because the parent re-renders on every character typed
 * into the amount — the value it displays lives in `values` — while these three
 * buttons depend on nothing that a keystroke changes.
 */
const TypeButton = memo(({ type, isSelected, disabled, tight, colors, buttonStyle, onPress }) => {
  const textColor = isSelected ? colors.text : (disabled ? colors.mutedText : colors.text);
  return (
    <Tappable
      style={[
        styles.typeButton,
        // The date chip shares this row, so the three buttons give up the padding
        // it costs rather than the label: at 360 dp the German "Überweisung"
        // already fills what is left.
        tight && styles.typeButtonTight,
        {
          backgroundColor: isSelected ? colors.selected : colors.inputBackground,
          borderColor: colors.border,
        },
        buttonStyle,
      ]}
      onPress={() => !disabled && onPress(type.key)}
      disabled={disabled}
    >
      <Icon name={type.icon} size={18} color={textColor} />
      {/* One line always: a wrapped label would grow the row's height, and this
          row sits above a form whose height the screen measures. Sharing the row
          with the date chip, the label steps down one size before it ellipsizes —
          "Überweisung" at FONT_SIZE.sm still reads; "Übe…" does not.

          The step is an explicit fontSize, NOT `adjustsFontSizeToFit`. Android
          under the New Architecture ignores `minimumFontScale` and autosizes a
          flex-shrinking Text down to its own floor, which rendered these three
          labels as a few-pixel superscript pinned to the top of the button. An
          explicit size measures the same on both platforms and in tests. */}
      <Text
        style={[styles.typeButtonText, tight && styles.typeButtonTextTight, { color: textColor }]}
        numberOfLines={1}
        ellipsizeMode="tail"
      >
        {type.label}
      </Text>
    </Tappable>
  );
});
TypeButton.displayName = 'TypeButton';
TypeButton.propTypes = {
  type: PropTypes.object.isRequired,
  isSelected: PropTypes.bool,
  disabled: PropTypes.bool,
  tight: PropTypes.bool,
  colors: PropTypes.object.isRequired,
  buttonStyle: PropTypes.any,
  onPress: PropTypes.func.isRequired,
};

/**
 * One category chip in the suggestions grid or the inline browser. Memoised for
 * the same reason as TypeButton: up to nine of these were rebuilt per keystroke.
 */
const CategoryChip = memo(({
  item,
  // Name and icon as primitives rather than the `info` object they come from:
  // getCategoryInfo builds a fresh object on every call, which would defeat this
  // memo on every keystroke however stable the handlers are.
  name,
  icon,
  isSelected,
  isFolder,
  childCount,
  accessibilityHint,
  disabled,
  compact,
  colors,
  chipBackground,
  chipBorderColor,
  chipStyle,
  testID,
  numberOfLines,
  onPress,
}) => {
  const textColor = isSelected ? colors.primaryStrong : (disabled ? colors.mutedText : colors.text);
  return (
    <Tappable
      testID={testID}
      style={[
        styles.categoryShortcutButton,
        compact && styles.categoryShortcutButtonCompact,
        {
          backgroundColor: isSelected ? chipBackground : colors.inputBackground,
          borderColor: isSelected ? colors.primary : chipBorderColor,
        },
        chipStyle,
      ]}
      onPress={() => onPress(item)}
      disabled={disabled}
      accessibilityLabel={name}
      accessibilityHint={accessibilityHint}
    >
      <Icon name={icon || (isFolder ? 'folder' : 'help-circle')} size={18} color={textColor} />
      <Text
        style={[styles.categoryShortcutText, { color: textColor }]}
        numberOfLines={numberOfLines}
        ellipsizeMode="tail"
      >
        {name}
      </Text>
      {isFolder && childCount > 0 && (
        <Text testID={testID ? `${testID}-count` : undefined} style={[styles.browseFolderCount, { color: colors.mutedText }]}>
          {childCount}
        </Text>
      )}
    </Tappable>
  );
});
CategoryChip.displayName = 'CategoryChip';
CategoryChip.propTypes = {
  item: PropTypes.object.isRequired,
  name: PropTypes.string,
  icon: PropTypes.string,
  isSelected: PropTypes.bool,
  isFolder: PropTypes.bool,
  childCount: PropTypes.number,
  accessibilityHint: PropTypes.string,
  disabled: PropTypes.bool,
  compact: PropTypes.bool,
  colors: PropTypes.object.isRequired,
  chipBackground: PropTypes.string,
  chipBorderColor: PropTypes.string,
  chipStyle: PropTypes.any,
  testID: PropTypes.string,
  numberOfLines: PropTypes.number,
  onPress: PropTypes.func.isRequired,
};

/**
 * One transfer-target account chip. Same reasoning again — eight of them.
 */
const TransferAccountChip = memo(({
  account,
  isSelected,
  disabled,
  compact,
  colors,
  balanceText,
  hideBalance,
  redactionColor,
  chipBackground,
  chipBorderColor,
  chipStyle,
  onPress,
}) => {
  const textColor = isSelected ? colors.primaryStrong : (disabled ? colors.mutedText : colors.text);
  return (
    <Tappable
      style={[
        styles.accountShortcutButton,
        compact && styles.accountShortcutButtonCompact,
        {
          backgroundColor: isSelected ? chipBackground : colors.inputBackground,
          borderColor: isSelected ? colors.primary : chipBorderColor,
        },
        chipStyle,
      ]}
      onPress={() => onPress(account.id)}
      disabled={disabled}
    >
      {balanceText !== null && (
        hideBalance ? (
          <View style={[styles.hiddenBalanceSmall, { backgroundColor: redactionColor }]} />
        ) : (
          <Text style={[styles.accountShortcutBalance, { color: colors.mutedText }]} numberOfLines={1}>
            {balanceText}
          </Text>
        )
      )}
      <Text
        style={[styles.accountShortcutName, { color: textColor }]}
        numberOfLines={1}
        ellipsizeMode="tail"
      >
        {account.name}
      </Text>
    </Tappable>
  );
});
TransferAccountChip.displayName = 'TransferAccountChip';
TransferAccountChip.propTypes = {
  account: PropTypes.object.isRequired,
  isSelected: PropTypes.bool,
  disabled: PropTypes.bool,
  compact: PropTypes.bool,
  colors: PropTypes.object.isRequired,
  balanceText: PropTypes.string,
  hideBalance: PropTypes.bool,
  redactionColor: PropTypes.string,
  chipBackground: PropTypes.string,
  chipBorderColor: PropTypes.string,
  chipStyle: PropTypes.any,
  onPress: PropTypes.func.isRequired,
};

/**
 * OperationFormFields Component
 *
 * Reusable form fields for operation entry (expense, income, transfer)
 *
 * DEPENDENCIES:
 * - QuickAddForm (app/components/operations/QuickAddForm.js)
 * - OperationModal (app/modals/OperationModal.js)
 *
 * IMPORTANT: When modifying this component, ensure you test ALL dependent components:
 * 1. QuickAddForm - Verify type selector, account pickers (with icons/balance), calculator, category picker
 * 2. OperationModal - Verify account pickers (no icons), calculator, category picker (type picker is separate)
 *
 * Test both:
 * - UI/Layout (side-by-side vs stacked, account balance display, disabled state)
 * - Functionality (picker callbacks, amount changes, type switching, transfer logic)
 *
 * @param {Object} props
 * @param {Object} props.colors - Theme colors
 * @param {Function} props.t - Translation function
 * @param {Object} props.values - Form values {type, accountId, toAccountId, amount, categoryId}
 * @param {Function} props.setValues - Function to update form values
 * @param {Array} props.accounts - Available accounts
 * @param {Array} props.categories - Available categories
 * @param {Function} props.getAccountName - Function to get account name by ID
 * @param {Function} props.getAccountBalance - Function to get formatted account balance by ID (optional)
 * @param {Function} props.getCategoryName - Function to get category name by ID
 * @param {Function} props.openPicker - Function to open picker modal
 * @param {Function} props.onAmountChange - Callback when amount changes
 * @param {Function} props.onAdd - Callback for add action (QuickAdd only)
 * @param {boolean} props.addDisabled - Disables the add button while a save is in flight (QuickAdd only)
 * @param {Array} props.TYPES - Operation types [{key, label, icon}]
 * @param {boolean} props.showTypeSelector - Whether to show inline type selector buttons
 * @param {boolean} props.showAccountBalance - Whether to show account balance in picker
 * @param {boolean} props.showFieldIcons - Whether to show icons in account/category pickers
 * @param {string} props.transferLayout - 'sideBySide' or 'stacked' layout for transfer accounts
 * @param {boolean} props.disabled - Whether form is disabled
 * @param {string} props.containerBackground - Background color for calculator container
 * @param {Function} props.onExchangeRateChange - Callback for exchange rate change (multi-currency transfers)
 * @param {Function} props.onDestinationAmountChange - Callback for destination amount change (multi-currency transfers)
 * @param {string} props.amountPlaceholder - Muted text shown in the amount's place while it is empty (QuickAdd: '0')
 */
const OperationFormFields = memo(({
  colors,
  t,
  values,
  setValues,
  accounts,
  allAccounts,
  categories,
  topCategoriesForType,
  getCategoryInfo,
  getAccountName,
  getAccountBalance,
  getCategoryName,
  openPicker,
  onAmountChange,
  onAdd,
  TYPES,
  showTypeSelector = true,
  showAccountBalance = false,
  showFieldIcons = true,
  hideCategoryPicker = false,
  hideTransferTargetPicker = false,
  transferLayout = 'stacked',
  disabled = false,
  containerBackground,
  onExchangeRateChange,
  onDestinationAmountChange,
  onAutoAddWithCategory,
  topTransferAccounts,
  onAutoAddWithAccount,
  rateSource,
  compact = false,
  onOperationCurrencyChange,
  foreignRateSource,
  foreignExchangeRate,
  foreignCurrencyEditable = false,
  flashError = null,
  addDisabled = false,
  showDateChip = false,
  amountPlaceholder,
}) => {
  const { hideBalances } = useDisplaySettings();

  // Mirrors the latest values so tap-time-only reads (the amount, consulted by
  // the auto-add shortcuts) do not have to be dependencies of the handlers that
  // consult them. Updated on every commit, so it is always current at tap time.
  const valuesRef = useRef(values);
  useEffect(() => { valuesRef.current = values; });

  // Local state for currency picker visibility
  const [showCurrencyPicker, setShowCurrencyPicker] = useState(false);

  // Field error flash: briefly outline the offending field in red when the user
  // tries to add with a one-field omission (missing category / source account /
  // target account / zero amount). Driven by state (not an animated value) so
  // each chip stays a single Tappable — wrapping a chip in an extra view to
  // host an animated border collapses its height and hides the label.
  // `flashError` carries { field, token }; the token changes on every failed
  // attempt so repeating the same omission re-triggers the flash. The field 'start'
  // is not an error: it is the amount in the accent colour, for whoever was sent here
  // to record something and has to see where.
  const [flashingField, setFlashingField] = useState(null);

  useEffect(() => {
    if (!flashError || !flashError.field) return undefined;
    setFlashingField(flashError.field);
    const timer = setTimeout(() => setFlashingField(null), 1500);
    return () => clearTimeout(timer);
  }, [flashError?.field, flashError?.token]);

  // A selected chip is a tint of the accent carrying `colors.primaryStrong`
  // text, not white on a solid accent: white measures ~4.0:1 on the light accent
  // and ~2.6:1 on the dark one, under WCAG AA for text this size. Matches the
  // category and account grids; the floors are pinned by
  // __tests__/styles/contrast.test.js.
  const selectedChipBackground = selectionTint(colors.primary, colors.inputBackground);

  // The bar that stands in for a hidden balance. A tint of the TEXT colour, so
  // it stays visible whatever it is laid on: `colors.secondary` is the same
  // #333333 as `inputBackground` in the dark theme, which made the bar vanish
  // into the chip it was redacting.
  const redactionColor = withAlpha(colors.text, 0.25, colors.mutedText);

  // Red outline flashed on the field that failed validation on a QuickAdd attempt.
  const chipBorderColor = flashingField === 'category' ? colors.destructive : colors.border;
  const toAccountChipBorderColor = flashingField === 'toAccount' ? colors.destructive : colors.border;

  // Inline "All categories" browser state — replaces the bottom-sheet picker in
  // QuickAdd. We render the category hierarchy in-place using chips that look
  // identical to the suggested-category shortcuts, so the suggested → all
  // transition reads as a single morphing list rather than a modal swap.
  // The current folder is derived from the breadcrumb (last entry) rather than
  // stored separately, so the two can never disagree.
  const [categoryBrowse, setCategoryBrowse] = useState({
    active: false,
    breadcrumb: [], // [{ id, name }] of folders drilled into
  });
  const browseFolderId = categoryBrowse.breadcrumb.length
    ? categoryBrowse.breadcrumb[categoryBrowse.breadcrumb.length - 1].id
    : null;

  // Direction of the last level change, used to pick the enter animation.
  // 'none' on the initial render so the grid doesn't animate on mount.
  const browseDirRef = useRef('none');

  // Animated height for the category grid so the operations list below glides
  // up/down when the row count changes (e.g. 1 vs 2 rows), instead of jumping —
  // same feel as the search open/close animation. The inner content is measured
  // via onLayout (normal flow, clipped by the wrapper's overflow:hidden); the
  // first measurement is applied instantly, later changes are tweened.
  const categoryHeightSV = useSharedValue(0);
  const categoryHeightInitialized = useRef(false);

  const handleCategoryContentLayout = useCallback((e) => {
    const h = e.nativeEvent.layout.height;
    if (h <= 0) return;
    if (!categoryHeightInitialized.current) {
      categoryHeightSV.value = h;
      categoryHeightInitialized.current = true;
    } else {
      categoryHeightSV.value = withTiming(h, { duration: 300, easing: Easing.out(Easing.cubic) });
    }
  }, [categoryHeightSV]);

  const categoryHeightStyle = useAnimatedStyle(() => ({
    // undefined (auto) until the first measurement so the grid is never a
    // 0-height flash on mount.
    height: categoryHeightSV.value === 0 ? undefined : categoryHeightSV.value,
  }));

  // Categories at the current browser level (root = no parent). Memoized so the
  // O(n) scan only re-runs when the data or level changes, not on every render.
  const browseItems = useMemo(
    () => categories.filter(c => (browseFolderId == null ? !c.parentId : c.parentId === browseFolderId)),
    [categories, browseFolderId],
  );

  // Direct children per folder: the count in a folder chip's corner, which is
  // what tells a folder from an entry in the inline browser.
  const browseChildCounts = useMemo(() => {
    const counts = new Map();
    categories.forEach((c) => {
      if (c.parentId) counts.set(c.parentId, (counts.get(c.parentId) || 0) + 1);
    });
    return counts;
  }, [categories]);

  // Whether enough leaf categories exist to warrant the "All categories" entry.
  const leafCategoryCount = useMemo(
    () => categories.filter(c => c.type !== 'folder').length,
    [categories],
  );
  const showAllCategoriesButton = leafCategoryCount > 8;

  // Reset the browser whenever the operation type changes — a leftover folder
  // from a previous type would otherwise filter to nothing. Skipped on the first
  // run: the browser starts closed, so resetting it on mount only bought a
  // second render of the whole form before anything had happened.
  const prevTypeRef = useRef(values.type);
  useEffect(() => {
    if (prevTypeRef.current === values.type) return;
    prevTypeRef.current = values.type;
    browseDirRef.current = 'none';
    setCategoryBrowse({ active: false, breadcrumb: [] });
  }, [values.type]);

  // Change browser level. `dir` ('forward' | 'back' | 'none') selects the enter
  // animation for the next level; the content is keyed per level so Reanimated
  // plays a single UI-thread slide/fade as it mounts (no cross-system juggling
  // or setValue/setState ordering, which is what caused stutter before). The
  // wrapper's height change is tweened separately (see categoryHeightStyle).
  const changeBrowseLevel = useCallback((dir, updater) => {
    browseDirRef.current = dir;
    setCategoryBrowse(updater);
  }, []);

  // Open the inline browser at the root level. No-op until categories exist, so
  // tapping during the initial load window doesn't open an empty browser.
  const enterCategoryBrowse = useCallback(() => {
    if (disabled || categories.length === 0) return;
    changeBrowseLevel('forward', { active: true, breadcrumb: [] });
  }, [disabled, categories.length, changeBrowseLevel]);

  // Drill into a folder.
  const handleBrowseIntoFolder = useCallback((folder) => {
    if (disabled) return;
    const name = folder.nameKey ? t(folder.nameKey) : folder.name;
    changeBrowseLevel('forward', prev => ({
      active: true,
      breadcrumb: [...prev.breadcrumb, { id: folder.id, name }],
    }));
  }, [disabled, t, changeBrowseLevel]);

  // Back chip: pop one folder level, or exit the browser when at root.
  const handleBrowseBack = useCallback(() => {
    if (disabled) return;
    changeBrowseLevel('back', prev => (
      prev.breadcrumb.length === 0
        ? { active: false, breadcrumb: [] }
        : { active: true, breadcrumb: prev.breadcrumb.slice(0, -1) }
    ));
  }, [disabled, changeBrowseLevel]);

  // Select a leaf category: auto-add when an amount is present, otherwise just
  // set the value. Shared by the suggestion chips and the inline browser; when
  // `fromBrowse` is set, the browser collapses back to the suggestions grid.
  const selectLeafCategory = useCallback((categoryId, { fromBrowse = false } = {}) => {
    if (disabled) return;
    // Read through the ref: the amount changes on every keystroke, and depending
    // on it here would hand every category chip a new onPress per character,
    // defeating their memo. Nothing displays it — it is only consulted at tap
    // time, to decide between selecting and completing the operation outright.
    const currentAmount = valuesRef.current.amount;
    const hasValidAmount = currentAmount && currentAmount.trim() !== '';
    if (hasValidAmount && onAutoAddWithCategory) {
      onAutoAddWithCategory(categoryId);
      // Form is reset by the parent; collapse without an enter animation.
      if (fromBrowse) changeBrowseLevel('none', { active: false, breadcrumb: [] });
    } else {
      setValues(v => ({ ...v, categoryId }));
      if (fromBrowse) changeBrowseLevel('back', { active: false, breadcrumb: [] });
    }
  }, [disabled, onAutoAddWithCategory, setValues, changeBrowseLevel]);

  // Stable per-grid handlers, so a chip's onPress identity survives a keystroke.
  const handleSuggestionChipPress = useCallback(
    (category) => selectLeafCategory(category.id),
    [selectLeafCategory],
  );

  // Same ref-read as selectLeafCategory: the amount decides between selecting a
  // target and completing the transfer, but only at tap time.
  const handleTargetPress = useCallback((accountId) => {
    if (disabled) return;
    const currentAmount = valuesRef.current.amount;
    const hasValidAmount = currentAmount && currentAmount.trim() !== '';
    if (hasValidAmount && onAutoAddWithAccount) {
      onAutoAddWithAccount(accountId);
    } else {
      setValues(v => ({ ...v, toAccountId: accountId }));
    }
  }, [disabled, onAutoAddWithAccount, setValues]);

  const handleBrowseChipPress = useCallback((item) => (
    item.type === 'folder'
      ? handleBrowseIntoFolder(item)
      : selectLeafCategory(item.id, { fromBrowse: true })
  ), [handleBrowseIntoFolder, selectLeafCategory]);

  // CurrencyPickerModal is itself memo; inline arrows here defeated it on every
  // keystroke.
  const closeCurrencyPicker = useCallback(() => setShowCurrencyPicker(false), []);
  const handleCurrencySelect = useCallback((code) => {
    setShowCurrencyPicker(false);
    if (onOperationCurrencyChange) onOperationCurrencyChange(code);
  }, [onOperationCurrencyChange]);
  const openCurrencyPicker = useCallback(() => setShowCurrencyPicker(true), []);

  // Memoize input styles
  const inputStyle = useMemo(() => ({
    backgroundColor: colors.inputBackground,
    borderColor: colors.inputBorder,
  }), [colors]);

  const groupBorderStyle = useMemo(() => ({
    borderColor: colors.border,
  }), [colors]);

  // Per-field border overrides — flash red when that field is the one that
  // failed validation, otherwise fall back to the normal group border.
  const accountBorderStyle = flashingField === 'account'
    ? { borderColor: colors.destructive }
    : groupBorderStyle;
  const toAccountBorderStyle = flashingField === 'toAccount'
    ? { borderColor: colors.destructive }
    : groupBorderStyle;

  const disabledStyle = useMemo(() =>
    disabled ? styles.disabledInput : null
  , [disabled]);

  // Get source and destination accounts for multi-currency detection. Looked up
  // among every account (an archived one is still on its operations); the
  // pickers keep offering `accounts`.
  const lookupAccounts = allAccounts || accounts;
  const sourceAccount = useMemo(() => {
    return lookupAccounts.find(acc => acc.id === values.accountId);
  }, [lookupAccounts, values.accountId]);

  const destinationAccount = useMemo(() => {
    return lookupAccounts.find(acc => acc.id === values.toAccountId);
  }, [lookupAccounts, values.toAccountId]);

  // MultiCurrencyFields received two object literals built inline on every
  // render, so it could never bail out. Declared AFTER sourceAccount on purpose:
  // `const` is transpiled to `var` here, so reading it earlier would not throw —
  // it would silently freeze the memo on `{ currency: undefined }` and print the
  // currency pair as "$ → " with nothing after the arrow.
  const foreignSourceAccount = useMemo(
    () => ({ currency: values.operationCurrency }),
    [values.operationCurrency],
  );
  const foreignDestinationAccount = useMemo(
    () => ({ currency: sourceAccount?.currency }),
    [sourceAccount?.currency],
  );

  // Check if this is a multi-currency transfer
  const isMultiCurrencyTransfer = useMemo(() => {
    if (values.type !== 'transfer') return false;
    if (!sourceAccount || !destinationAccount) return false;
    return sourceAccount.currency !== destinationAccount.currency;
  }, [values.type, sourceAccount, destinationAccount]);

  // Detect foreign currency expense/income
  const isForeignCurrencyOp = useMemo(() => {
    if (values.type === 'transfer') return false;
    if (!values.operationCurrency || !sourceAccount) return false;
    return values.operationCurrency !== sourceAccount.currency;
  }, [values.type, values.operationCurrency, sourceAccount]);

  // Compute live preview of home-currency amount for foreign currency ops
  const foreignPreviewAmount = useMemo(() => {
    if (!isForeignCurrencyOp || !foreignExchangeRate || !sourceAccount) return null;
    let numericAmount = values.amount;
    if (!numericAmount) return null;
    if (checkHasOperation(numericAmount)) {
      const ev = evaluateExpression(numericAmount, Currency.getDecimalPlaces(values.operationCurrency));
      if (ev !== null) numericAmount = String(ev);
      else return null;
    }
    const converted = Currency.convertAmount(
      numericAmount,
      values.operationCurrency,
      sourceAccount.currency,
      foreignExchangeRate,
    );
    if (!converted) return null;
    return converted;
  }, [isForeignCurrencyOp, foreignExchangeRate, values.amount, values.operationCurrency, sourceAccount]);

  // Render type selector buttons
  const handleTypePress = useCallback((typeKey) => {
    setValues(v => {
      const switchingBetweenExpenseIncome =
        (v.type === 'expense' && typeKey === 'income') ||
        (v.type === 'income' && typeKey === 'expense');
      const shouldClearCategory = typeKey === 'transfer' || switchingBetweenExpenseIncome;
      const next = {
        ...v,
        type: typeKey,
        categoryId: shouldClearCategory ? '' : v.categoryId,
        toAccountId: '',
      };
      // A transfer moves money in its accounts' own currencies and has no
      // currency chip, so a foreign currency picked for an expense must not ride
      // along into it (a stale one turned a same-currency transfer into a
      // conversion at save time).
      if (typeKey === 'transfer' && sourceAccount?.currency && v.operationCurrency
        && v.operationCurrency !== sourceAccount.currency) {
        next.operationCurrency = sourceAccount.currency;
      }
      return next;
    });
  }, [setValues, sourceAccount]);

  // `null` means "today, resolved when the operation is saved" — see
  // QuickAddDateChip.
  const handleDateChange = useCallback((date) => {
    setValues(v => (v.date === date ? v : { ...v, date }));
  }, [setValues]);

  const renderTypeSelector = () => (
    <View style={[styles.typeSelector, compact && styles.typeSelectorCompact, showDateChip && styles.typeSelectorWithChip]}>
      {TYPES.map(type => (
        <TypeButton
          key={type.key}
          type={type}
          isSelected={values.type === type.key}
          disabled={disabled}
          tight={showDateChip}
          colors={colors}
          buttonStyle={disabledStyle}
          onPress={handleTypePress}
        />
      ))}
      {/* Quick-add only: the full OperationModal has its own date field, and a
          second one here would be two places to read the same value from. */}
      {showDateChip && (
        <QuickAddDateChip
          date={values.date || null}
          onChange={handleDateChange}
          colors={colors}
          t={t}
          disabled={disabled}
        />
      )}
    </View>
  );

  // Render account picker with optional balance and icon
  const renderAccountPicker = (
    accountId,
    onPress,
    label,
    iconName = 'wallet',
    style = styles.formInput,
    testID,
    borderStyle = groupBorderStyle,
    caption = null,
  ) => (
    <Tappable
      style={[style, compact && styles.formInputCompact, inputStyle, borderStyle, disabledStyle]}
      onPress={onPress}
      disabled={disabled}
      testID={testID}
    >
      {showFieldIcons && (
        <Icon name={iconName} size={18} color={disabled ? colors.mutedText : colors.mutedText} />
      )}
      {caption && (
        <Text style={[styles.transferCaption, { color: colors.mutedText }]} numberOfLines={1}>
          {caption}
        </Text>
      )}
      <Text
        style={[styles.formInputText, showAccountBalance && styles.flex1, { color: disabled ? colors.mutedText : colors.text }]}
        numberOfLines={1}
      >
        {accountId ? getAccountName(accountId) : label}
      </Text>
      {showAccountBalance && accountId && (
        hideBalances ? (
          <View style={[styles.hiddenBalance, { backgroundColor: redactionColor }]} />
        ) : (
          <Text style={[styles.accountBalanceText, { color: colors.mutedText }]} numberOfLines={1}>
            {getAccountBalance(accountId)}
          </Text>
        )
      )}
    </Tappable>
  );

  // Render account pickers based on transfer layout
  const renderAccountPickers = () => {
    if (values.type === 'transfer' && transferLayout === 'sideBySide') {
      // Only the source account on top; the target is below the calculator (or,
      // in the full form, in a field of its own). Two account names with nothing
      // saying which one pays are easy to read backwards, so this one is captioned.
      // The target grid is not: a line over it would make the panel taller than the
      // expense and income ones, and the list below would jump on every switch.
      return renderAccountPicker(
        values.accountId,
        () => !disabled && openPicker('account', accounts),
        t('select_account'),
        'wallet',
        styles.formInput,
        undefined,
        accountBorderStyle,
        t('bank_notifications_transfer_from'),
      );
    } else if (values.type === 'transfer' && transferLayout === 'stacked') {
      // Stacked layout for OperationModal
      return (
        <>
          {renderAccountPicker(
            values.accountId,
            () => !disabled && openPicker('account', accounts),
            t('select_account'),
            'wallet',
            styles.formInput,
            undefined,
            accountBorderStyle,
          )}
          {renderAccountPicker(
            values.toAccountId,
            () => !disabled && openPicker('toAccount', accounts.filter(acc => acc.id !== values.accountId)),
            `${t('to_account')}: ${values.toAccountId ? getAccountName(values.toAccountId) : t('select_account')}`,
            'wallet',
            styles.formInput,
            'to-account-picker',
            toAccountBorderStyle,
          )}
        </>
      );
    } else {
      // Single account picker for non-transfer
      return renderAccountPicker(
        values.accountId,
        () => !disabled && openPicker('account', accounts),
        t('select_account'),
        'wallet',
        styles.formInput,
        undefined,
        accountBorderStyle,
      );
    }
  };

  // Whether the inline "All categories" browser is available (QuickAdd context).
  const categoryBrowseEnabled = !!onAutoAddWithCategory;

  // Open-the-browser button (shared by the loaded shortcuts grid and the loading
  // placeholder). Falls back to the legacy bottom-sheet picker only in the
  // unlikely case the browser is unavailable.
  const handleAllCategoriesPress = () => {
    if (disabled) return;
    if (categoryBrowseEnabled) {
      enterCategoryBrowse();
    } else {
      openPicker('category', categories);
    }
  };

  // Shared category chip — used by both the suggestion shortcuts and the inline
  // browser so styling, selection colours, name resolution and the error-flash
  // border stay in one place. Rendered as a single Tappable so the layout
  // matches the original chips (a nested wrapper collapses the height).
  // `onPress` is called with the chip's own item, so each caller passes one
  // handler for the whole grid rather than a fresh arrow per chip — that arrow
  // is what used to defeat CategoryChip's memo on every keystroke.
  const renderCategoryChip = (item, { testID, numberOfLines = 1, onPress, isFolder = false }) => {
    const info = getCategoryInfo
      ? getCategoryInfo(item.id)
      : { name: item.nameKey ? t(item.nameKey) : item.name, icon: item.icon };

    return (
      <CategoryChip
        key={item.id}
        item={item}
        name={info.name}
        icon={info.icon}
        isSelected={!isFolder && values.categoryId === item.id}
        isFolder={isFolder}
        childCount={isFolder ? (browseChildCounts.get(item.id) || 0) : 0}
        accessibilityHint={isFolder ? t('category_folder_hint') : undefined}
        disabled={disabled}
        compact={compact}
        colors={colors}
        chipBackground={selectedChipBackground}
        chipBorderColor={chipBorderColor}
        chipStyle={disabledStyle}
        testID={testID}
        numberOfLines={numberOfLines}
        onPress={onPress}
      />
    );
  };

  // The "All categories" entry button (first slot of the suggestions grid).
  const renderAllCategoriesButton = () => (
    <Tappable
      testID="all-categories-button"
      style={[styles.categoryPickerButton, inputStyle, { borderColor: chipBorderColor }, disabledStyle]}
      onPress={handleAllCategoriesPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={t('all_categories')}
    >
      <Icon name="menu" size={16} color={disabled ? colors.mutedText : colors.text} />
      <Text style={[styles.categoryPickerText, { color: disabled ? colors.mutedText : colors.text }]} numberOfLines={2}>
        {t('all_categories')}
      </Text>
    </Tappable>
  );

  // Placeholder rows shown during initial load in QuickAdd before categories are ready
  const renderCategoryPlaceholderRows = () => {
    const renderPlaceholderChip = (key) => (
      <View
        key={key}
        style={[
          styles.categoryShortcutButton,
          compact && styles.categoryShortcutButtonCompact,
          styles.placeholderChip,
          {
            backgroundColor: colors.inputBackground,
            borderColor: colors.border,
          },
        ]}
      >
        <View style={[styles.placeholderDot, { backgroundColor: colors.mutedText }]} />
        <View style={[styles.placeholderBar, { backgroundColor: colors.mutedText }]} />
      </View>
    );

    return (
      <>
        <View style={styles.categoryButtonsContainer}>
          <Tappable
            testID="all-categories-button"
            style={[styles.categoryPickerButton, inputStyle, groupBorderStyle]}
            onPress={handleAllCategoriesPress}
            disabled={disabled}
          >
            <Icon name="menu" size={16} color={disabled ? colors.mutedText : colors.text} />
            <Text style={[styles.categoryPickerText, { color: disabled ? colors.mutedText : colors.text }]} numberOfLines={2}>
              {t('all_categories')}
            </Text>
          </Tappable>
          {renderPlaceholderChip('ph-0')}
          {renderPlaceholderChip('ph-1')}
          {renderPlaceholderChip('ph-2')}
        </View>
        <View style={styles.categoryButtonsContainer}>
          {renderPlaceholderChip('ph-3')}
          {renderPlaceholderChip('ph-4')}
          {renderPlaceholderChip('ph-5')}
          {renderPlaceholderChip('ph-6')}
        </View>
      </>
    );
  };

  // Suggested-category shortcut rows (the default QuickAdd view)
  const renderCategorySuggestionRows = () => {
    // Seven shortcuts fit next to the entry button, eight without it — the slices
    // stop there so the row render never has to drop a chip on the floor.
    const firstRowCats = showAllCategoriesButton ? topCategoriesForType.slice(0, 3) : topCategoriesForType.slice(0, 4);
    const secondRowCats = showAllCategoriesButton ? topCategoriesForType.slice(3, 7) : topCategoriesForType.slice(4, 8);

    return (
      <>
        {/* Row 1: "All categories" button (if > 8 total) + first 3 or 4 shortcuts */}
        <View style={styles.categoryButtonsContainer}>
          {showAllCategoriesButton && renderAllCategoriesButton()}
          {firstRowCats.map((category, index) => renderCategoryChip(category, {
            testID: `category-shortcut-${index}`,
            numberOfLines: 2,
            onPress: handleSuggestionChipPress,
          }))}
        </View>

        {/* Row 2: always 4 flex-1 slots to match row 1 widths; invisible spacers for empty slots */}
        <View style={[styles.categoryButtonsContainer, secondRowCats.length === 0 && styles.invisible]}>
          {Array.from({ length: 4 }, (_, i) => {
            const category = secondRowCats[i];
            if (!category) {
              return (
                <View
                  key={`cat-spacer-${i}`}
                  style={[
                    styles.categoryShortcutButton,
                    compact && styles.categoryShortcutButtonCompact,
                    styles.invisible,
                  ]}
                />
              );
            }
            return renderCategoryChip(category, {
              testID: `category-shortcut-r2-${i}`,
              numberOfLines: 1,
              onPress: handleSuggestionChipPress,
            });
          })}
        </View>
      </>
    );
  };

  // Inline "All categories" hierarchy rows. The first slot is a back chip (pops
  // a level / exits), followed by the categories at the current level. Folders
  // drill in; leaf entries select. Chips reuse the shortcut styling so the
  // suggested → all transition feels like one continuous list.
  const renderCategoryBrowseRows = () => {
    // Inside a folder the back chip carries its name. In the chip, not on a line
    // over the grid: that would push the chips down on the way in.
    const { breadcrumb } = categoryBrowse;
    const folderName = breadcrumb.length > 0 ? breadcrumb[breadcrumb.length - 1].name : null;
    const renderBackChip = () => (
      <Tappable
        key="category-browse-back"
        testID="category-browse-back"
        style={[styles.categoryPickerButton, inputStyle, groupBorderStyle, disabledStyle]}
        onPress={handleBrowseBack}
        disabled={disabled}
        accessibilityRole="button"
        accessibilityLabel={folderName ? `${t('back')}, ${folderName}` : t('back')}
      >
        <Icon name="arrow-left" size={16} color={disabled ? colors.mutedText : colors.text} />
        <Text
          style={[styles.categoryPickerText, { color: disabled ? colors.mutedText : colors.text }]}
          numberOfLines={folderName ? 1 : 2}
        >
          {folderName || t('back')}
        </Text>
      </Tappable>
    );

    // Back chip occupies the first slot (where "All categories" was); the rest
    // are the current level's categories, chunked into rows of four.
    const slots = [{ kind: 'back' }, ...browseItems.map(item => ({ kind: 'item', item }))];
    const rows = [];
    for (let i = 0; i < slots.length; i += 4) rows.push(slots.slice(i, i + 4));

    return rows.map((row, ri) => {
      const padded = [...row];
      while (padded.length < 4) padded.push({ kind: 'spacer', id: `sp-${ri}-${padded.length}` });
      return (
        <View key={`category-browse-row-${ri}`} style={styles.categoryButtonsContainer}>
          {padded.map((slot) => {
            if (slot.kind === 'back') return renderBackChip();
            if (slot.kind === 'spacer') {
              return (
                <View
                  key={slot.id}
                  style={[
                    styles.categoryShortcutButton,
                    compact && styles.categoryShortcutButtonCompact,
                    styles.invisible,
                  ]}
                />
              );
            }
            const isFolder = slot.item.type === 'folder';
            return renderCategoryChip(slot.item, {
              testID: `category-browse-${slot.item.id}`,
              numberOfLines: 1,
              isFolder,
              onPress: handleBrowseChipPress,
            });
          })}
        </View>
      );
    });
  };

  // Render category picker with shortcuts / inline browser
  const renderCategoryPicker = () => {
    if (hideCategoryPicker) return null;
    if (values.type === 'transfer') return null;

    const hasSuggestions = topCategoriesForType && topCategoriesForType.length > 0;
    // QuickAdd only shows the blurred placeholder while categories are genuinely
    // still loading (none present yet).
    const stillLoading = categoryBrowseEnabled && categories.length === 0;

    // Single full-width picker fallback: the OperationModal / non-shortcut
    // context, or QuickAdd where categories are loaded but yield no leaf chips
    // (so neither suggestions nor a useful inline grid exist). Not used while
    // browsing or while still loading.
    if (!hasSuggestions && !categoryBrowse.active && !stillLoading) {
      return (
        <Tappable
          style={[styles.formInput, inputStyle, disabledStyle]}
          onPress={() => !disabled && openPicker('category', categories)}
          disabled={disabled}
        >
          {showFieldIcons && (
            <Icon name="tag" size={18} color={disabled ? colors.mutedText : colors.mutedText} />
          )}
          <Text style={[styles.formInputText, { color: disabled ? colors.mutedText : colors.text }]}>
            {getCategoryName(values.categoryId)}
          </Text>
        </Tappable>
      );
    }

    let content;
    let levelKey;
    if (categoryBrowse.active) {
      content = renderCategoryBrowseRows();
      levelKey = `browse:${browseFolderId ?? 'root'}`;
    } else if (hasSuggestions) {
      content = renderCategorySuggestionRows();
      levelKey = 'suggestions';
    } else {
      // QuickAdd: categories not yet loaded — show the blurred placeholder grid
      content = renderCategoryPlaceholderRows();
      levelKey = 'placeholder';
    }

    const dir = browseDirRef.current;
    const entering = dir === 'none'
      ? undefined
      : (dir === 'back' ? FadeInLeft : FadeInRight).duration(220);

    // The wrapper's height is animated (driven by the measured content height)
    // so the operations list below glides when the row count changes. The keyed
    // inner view slides/fades in on each level change; keying per level remounts
    // it so `entering` fires, and `dir === 'none'` suppresses it on first render.
    return (
      <Reanimated.View
        style={[styles.categoryRowsWrapper, compact && styles.categoryRowsWrapperCompact, categoryHeightStyle]}
      >
        <Reanimated.View
          key={levelKey}
          entering={entering}
          style={styles.categoryRows}
          onLayout={handleCategoryContentLayout}
        >
          {content}
        </Reanimated.View>
      </Reanimated.View>
    );
  };

  // Render transfer target account picker with shortcuts (below calculator)
  const renderTransferTargetPicker = () => {
    if (values.type !== 'transfer' || transferLayout !== 'sideBySide') return null;

    if (topTransferAccounts && topTransferAccounts.length > 0) {
      // The "all accounts" entry appears whenever the eight shortcut slots can't
      // reach every pickable target — more than eight of them, or shortcuts that
      // point at accounts this picker doesn't offer. Keying it off the raw account
      // count alone left a pickable account with no route to it at all.
      const availableAccounts = accounts.filter(acc => acc.id !== values.accountId);
      const availableIds = new Set(availableAccounts.map(acc => acc.id));
      const reachableWithoutButton = new Set(
        topTransferAccounts.slice(0, 8).map(acc => acc.id).filter(id => availableIds.has(id)),
      ).size;
      const showAllAccountsButton = availableAccounts.length > reachableWithoutButton;
      // The entry button takes the first slot, so only seven shortcuts fit; slicing
      // to seven keeps the eighth from being silently dropped by the row below.
      const firstRowAccounts = showAllAccountsButton ? topTransferAccounts.slice(0, 3) : topTransferAccounts.slice(0, 4);
      const secondRowAccounts = showAllAccountsButton ? topTransferAccounts.slice(3, 7) : topTransferAccounts.slice(4, 8);

      const renderAccountChip = (account) => (
        <TransferAccountChip
          key={account.id}
          account={account}
          isSelected={values.toAccountId === account.id}
          disabled={disabled}
          compact={compact}
          colors={colors}
          balanceText={getAccountBalance ? getAccountBalance(account.id) : null}
          hideBalance={hideBalances}
          redactionColor={redactionColor}
          chipBackground={selectedChipBackground}
          chipBorderColor={toAccountChipBorderColor}
          chipStyle={disabledStyle}
          onPress={handleTargetPress}
        />
      );

      return (
        <View style={[styles.categoryRowsWrapper, styles.accountRows, compact && styles.categoryRowsWrapperCompact]}>
          {/* Row 1: "All accounts" button (if > 8 total) + first 3 or 4 shortcuts */}
          <View style={styles.categoryButtonsContainer}>
            {showAllAccountsButton && (
              <Tappable
                testID="all-accounts-button"
                style={[styles.categoryPickerButton, inputStyle, toAccountBorderStyle, disabledStyle]}
                onPress={() => !disabled && openPicker('toAccount', accounts.filter(acc => acc.id !== values.accountId))}
                disabled={disabled}
              >
                <Icon name="menu" size={16} color={disabled ? colors.mutedText : colors.text} />
                <Text
                  style={[styles.categoryPickerText, { color: disabled ? colors.mutedText : colors.text }]}
                  numberOfLines={2}
                >
                  {t('all_accounts')}
                </Text>
              </Tappable>
            )}
            {firstRowAccounts.map((account) => renderAccountChip(account))}
          </View>

          {/* Row 2: always 4 flex-1 slots to match row 1 widths; invisible spacers for empty slots */}
          <View style={[styles.categoryButtonsContainer, secondRowAccounts.length === 0 && styles.invisible]}>
            {Array.from({ length: 4 }, (_, i) => {
              const account = secondRowAccounts[i];
              if (!account) {
                return (
                  <View
                    key={`acc-spacer-${i}`}
                    style={[
                      styles.accountShortcutButton,
                      compact && styles.accountShortcutButtonCompact,
                      styles.invisible,
                    ]}
                  />
                );
              }
              return renderAccountChip(account);
            })}
          </View>
        </View>
      );
    }

    // Fallback: single full-width picker
    return renderAccountPicker(
      values.toAccountId,
      () => !disabled && openPicker('toAccount', accounts.filter(acc => acc.id !== values.accountId)),
      t('select_account'),
      'swap-horizontal',
      styles.formInput,
      'to-account-picker',
      toAccountBorderStyle,
      t('to_account'),
    );
  };

  return (
    <>
      {showTypeSelector && renderTypeSelector()}
      {renderAccountPickers()}
      <View style={disabledStyle}>
        <Calculator
          t={t}
          value={values.amount}
          onValueChange={onAmountChange}
          colors={colors}
          placeholder={amountPlaceholder}
          onAdd={onAdd}
          containerBackground={containerBackground}
          compact={compact}
          currencyCode={values.operationCurrency || sourceAccount?.currency}
          currencyLabel={getCurrencySymbol(values.operationCurrency || sourceAccount?.currency)}
          onCurrencyPress={compact && values.type !== 'transfer' && onOperationCurrencyChange ? openCurrencyPicker : undefined}
          flashError={flashingField === 'amount'}
          flashHint={flashingField === 'start'}
          addDisabled={addDisabled}
        />
      </View>
      {isForeignCurrencyOp && sourceAccount && !foreignCurrencyEditable && (
        <View style={styles.ratePreviewRow}>
          <Text style={[styles.ratePreviewText, { color: colors.mutedText }]}>
            {foreignRateSource === 'loading'
              ? t('fetching_rate')
              : foreignPreviewAmount
                ? `≈ ${foreignPreviewAmount} ${sourceAccount.currency}${foreignRateSource === 'offline' ? ` (${t('offline_rate')})` : ''}`
                : t('rate_unavailable')}
          </Text>
        </View>
      )}
      {isForeignCurrencyOp && sourceAccount && foreignCurrencyEditable && onExchangeRateChange && onDestinationAmountChange && (
        <MultiCurrencyFields
          colors={colors}
          t={t}
          sourceAccount={foreignSourceAccount}
          destinationAccount={foreignDestinationAccount}
          exchangeRate={values.exchangeRate || ''}
          destinationAmount={values.destinationAmount || ''}
          isShadowOperation={disabled}
          onExchangeRateChange={onExchangeRateChange}
          onDestinationAmountChange={onDestinationAmountChange}
          rateSource={rateSource || 'offline'}
        />
      )}
      {isMultiCurrencyTransfer && sourceAccount && destinationAccount && onExchangeRateChange && onDestinationAmountChange && (
        <MultiCurrencyFields
          colors={colors}
          t={t}
          sourceAccount={sourceAccount}
          destinationAccount={destinationAccount}
          exchangeRate={values.exchangeRate || ''}
          destinationAmount={values.destinationAmount || ''}
          isShadowOperation={disabled}
          onExchangeRateChange={onExchangeRateChange}
          onDestinationAmountChange={onDestinationAmountChange}
          rateSource={rateSource}
        />
      )}
      {values.type === 'transfer' ? (hideTransferTargetPicker ? null : renderTransferTargetPicker()) : renderCategoryPicker()}
      <CurrencyPickerModal
        visible={showCurrencyPicker}
        onClose={closeCurrencyPicker}
        onSelect={handleCurrencySelect}
        selectedCurrency={values.operationCurrency || sourceAccount?.currency}
        colors={colors}
        t={t}
      />
    </>
  );
});

OperationFormFields.displayName = 'OperationFormFields';

OperationFormFields.propTypes = {
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  values: PropTypes.shape({
    type: PropTypes.string.isRequired,
    accountId: PropTypes.string,
    toAccountId: PropTypes.string,
    amount: PropTypes.string,
    categoryId: PropTypes.string,
    exchangeRate: PropTypes.string,
    destinationAmount: PropTypes.string,
    operationCurrency: PropTypes.string,
    /** Local `YYYY-MM-DD`; absent or null means today (quick-add only). */
    date: PropTypes.string,
  }).isRequired,
  setValues: PropTypes.func.isRequired,
  accounts: PropTypes.array.isRequired,
  // Every account, archived included, for looking up the operation's own
  // accounts; `accounts` is what the pickers offer. Defaults to `accounts`.
  allAccounts: PropTypes.array,
  categories: PropTypes.array.isRequired,
  topCategoriesForType: PropTypes.array,
  getCategoryInfo: PropTypes.func,
  getAccountName: PropTypes.func.isRequired,
  getAccountBalance: PropTypes.func,
  getCategoryName: PropTypes.func.isRequired,
  openPicker: PropTypes.func.isRequired,
  onAmountChange: PropTypes.func.isRequired,
  onAdd: PropTypes.func,
  TYPES: PropTypes.array.isRequired,
  showTypeSelector: PropTypes.bool,
  showAccountBalance: PropTypes.bool,
  showFieldIcons: PropTypes.bool,
  hideCategoryPicker: PropTypes.bool,
  hideTransferTargetPicker: PropTypes.bool,
  transferLayout: PropTypes.oneOf(['sideBySide', 'stacked']),
  disabled: PropTypes.bool,
  containerBackground: PropTypes.string,
  onExchangeRateChange: PropTypes.func,
  onDestinationAmountChange: PropTypes.func,
  onAutoAddWithCategory: PropTypes.func,
  topTransferAccounts: PropTypes.array,
  onAutoAddWithAccount: PropTypes.func,
  rateSource: PropTypes.oneOf(['loading', 'live', 'offline']),
  compact: PropTypes.bool,
  onOperationCurrencyChange: PropTypes.func,
  foreignRateSource: PropTypes.oneOf(['loading', 'live', 'offline']),
  foreignExchangeRate: PropTypes.string,
  foreignCurrencyEditable: PropTypes.bool,
  /** Quick-add only: render the date chip at the end of the type-selector row. */
  showDateChip: PropTypes.bool,
  /** Muted text in the amount's place while it is empty (quick-add: '0'). Display only. */
  amountPlaceholder: PropTypes.string,
  flashError: PropTypes.shape({
    field: PropTypes.oneOf(['category', 'account', 'toAccount', 'amount', 'start']),
    token: PropTypes.number,
  }),
  addDisabled: PropTypes.bool,
};

const styles = StyleSheet.create({
  accountBalanceText: {
    fontSize: FONT_SIZE.sm,
  },
  accountRows: {
    gap: SPACING.xs,
  },
  accountShortcutBalance: {
    fontSize: FONT_SIZE.xs,
    textAlign: 'center',
  },
  accountShortcutButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'column',
    gap: 2,
    justifyContent: 'center',
    minHeight: 56,
    paddingHorizontal: SPACING.xs,
    paddingVertical: SPACING.xs,
  },
  accountShortcutButtonCompact: {
    minHeight: 48,
  },
  accountShortcutName: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '500',
    textAlign: 'center',
  },
  browseFolderCount: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '500',
    position: 'absolute',
    right: 4,
    top: 3,
  },
  categoryButtonsContainer: {
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  categoryPickerButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'column',
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: SPACING.xs,
    paddingVertical: SPACING.xs,
  },
  categoryPickerText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '500',
    marginTop: 2,
    textAlign: 'center',
  },
  categoryRows: {
    gap: SPACING.xs,
  },
  categoryRowsWrapper: {
    marginBottom: SPACING.md,
    overflow: 'hidden',
  },
  categoryRowsWrapperCompact: {
    marginBottom: SPACING.xs,
  },
  categoryShortcutButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'column',
    justifyContent: 'center',
    minHeight: 56,
    paddingHorizontal: SPACING.xs,
    paddingVertical: SPACING.xs,
  },
  categoryShortcutButtonCompact: {
    minHeight: 48,
  },
  categoryShortcutText: {
    fontSize: FONT_SIZE.xs,
    fontWeight: '500',
    marginTop: 2,
    textAlign: 'center',
  },
  disabledInput: {
    opacity: 0.6,
  },
  flex1: {
    flex: 1,
  },
  formInput: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
    minHeight: 44,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.sm,
  },
  formInputCompact: {
    marginBottom: SPACING.xs,
  },
  formInputText: {
    fontSize: FONT_SIZE.md,
    fontWeight: '500',
  },
  // Colour comes from the host (a tint of colors.text): a fixed grey was the
  // same bar on both schemes, too dark on the light one and too light on the
  // dark.
  hiddenBalance: {
    borderRadius: BORDER_RADIUS.sm,
    height: 12,
    width: 64,
  },
  hiddenBalanceSmall: {
    borderRadius: BORDER_RADIUS.sm,
    height: 8,
    width: 40,
  },
  invisible: {
    opacity: 0,
  },
  placeholderBar: {
    borderRadius: 3,
    height: 7,
    marginTop: 3,
    width: '55%',
  },
  placeholderChip: {
    opacity: 0.35,
  },
  placeholderDot: {
    borderRadius: BORDER_RADIUS.pill,
    height: 18,
    width: 18,
  },
  ratePreviewRow: {
    alignItems: 'center',
    marginBottom: SPACING.xs,
    marginTop: -SPACING.xs,
    paddingHorizontal: SPACING.sm,
  },
  ratePreviewText: {
    fontSize: FONT_SIZE.sm,
    textAlign: 'center',
  },
  transferCaption: {
    fontSize: FONT_SIZE.sm,
  },
  typeButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'center',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  typeButtonText: {
    flexShrink: 1,
    fontSize: FONT_SIZE.md,
    fontWeight: '500',
  },
  typeButtonTextTight: {
    fontSize: FONT_SIZE.sm,
  },
  typeButtonTight: {
    gap: SPACING.xs,
    paddingHorizontal: SPACING.sm,
  },
  typeSelector: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.md,
  },
  typeSelectorCompact: {
    marginBottom: SPACING.sm,
  },
  typeSelectorWithChip: {
    gap: SPACING.xs,
  },
});

export default OperationFormFields;
