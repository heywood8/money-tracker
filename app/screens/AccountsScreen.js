import React, { useState, useCallback, useMemo, memo, useRef, useEffect } from 'react';
import PropTypes from 'prop-types';
import { View, StyleSheet, Keyboard, FlatList, Animated, Dimensions, ScrollView, Easing, BackHandler } from 'react-native';
import { makeModalStyles, modalSharedStyles } from '../styles/modalStyles';
import { Text, TextInput as PaperTextInput, Button, Portal, Modal, TouchableRipple } from 'react-native-paper';
import AddFAB from '../components/AddFAB';
import TabBarFade from '../components/TabBarFade';
import AmountInput from '../components/AmountInput';
import AccountGridSelector from '../components/AccountGridSelector';
import AccountRow from '../components/accounts/AccountRow';
import NetWorthCard from '../components/accounts/NetWorthCard';
import LoadingView from '../components/LoadingView';
import EmptyState from '../components/EmptyState';
import IconButton from '../components/IconButton';
import Tappable from '../components/Tappable';
import { SwitchCard, SwitchCardRow } from '../components/SwitchCard';
import SegmentedControl from '../components/SegmentedControl';
import FormScrollView from '../components/FormScrollView';
import KeyboardAvoider from '../components/KeyboardAvoider';
import DraggableFlatList from 'react-native-draggable-flatlist';
import { GestureDetector } from 'react-native-gesture-handler';
import Reanimated from 'react-native-reanimated';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';

import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useThemeConfig } from '../contexts/ThemeConfigContext';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useDisplaySettings } from '../contexts/DisplaySettingsContext';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, HEIGHTS, HORIZONTAL_PADDING, SPACING, TOP_CONTENT_SPACING, Z_INDEX, scrollClearanceWithFab } from '../styles/designTokens';
import { useAccountsData } from '../contexts/AccountsDataContext';
import { useAccountsActions } from '../contexts/AccountsActionsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { getDefaultAccountId, setDefaultAccountId } from '../services/PreferencesDB';
import { DURATION_ENTER, DURATION_EXIT } from '../utils/motion';
import { motionDuration } from '../utils/reducedMotion';
import { add as addMoney, compare, formatMoney } from '../services/currency';
import { flattenGroups, groupAccountsByCurrency, moveAccount, sameAccountOrder } from '../utils/accountGroups';
import { computeNetWorthShares } from '../utils/netWorthShares';
import { relativeDayLabel } from '../utils/dateUtils';
import { useTabFocused } from '../contexts/TabFocusContext';
import { useHideTabBar } from '../contexts/TabBarContext';
import { useSettingsStepHost } from '../contexts/SettingsStepContext';
import { parseCardMasks, serializeCardMasks, cardMaskLast4 } from '../utils/cardMask';
import { normalizeDecimalComma } from '../utils/amountInput';
import { hasFieldChanges } from '../utils/formChanges';
import { getCurrencyName } from '../utils/currencyName';
import useNetWorthSummary from '../hooks/useNetWorthSummary';
import useDiscardDialog from '../hooks/useDiscardDialog';
import useAfterCommit from '../hooks/useAfterCommit';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import currencies from '../../assets/currencies.json';
import { AMOUNT_TEXT, CARD_SURFACE } from '../styles/componentStyles';
import { authenticateWithBiometrics, BiometricResult } from '../services/BiometricService';

// What Save writes from the account form. The default-account switch is not here:
// it is stored as soon as it is flipped.
const ACCOUNT_FORM_FIELDS = [
  'name', 'balance', 'currency', 'cardMask', 'autoTxnRounding', 'autoTxnRoundingMode', 'hidden',
];

// Rounding steps offered for operations auto-created from bank notifications.
// `null` means no rounding (the default). Labels are static; the "Off" option is
// localized at render time.
const ROUNDING_OPTIONS = [
  { label: 'Off', value: null },
  { label: '10', value: 10 },
  { label: '100', value: 100 },
  { label: '1000', value: 1000 },
];

// How the rounding step above is applied. 'nearest' is the historical default
// (round to the nearest multiple, ties up); 'up'/'down' always round the amount
// up/down to a multiple. Labels are localized at render time. Only shown when a
// rounding step is selected.
const ROUNDING_MODE_OPTIONS = [
  { value: 'nearest', labelKey: 'rounding_mode_nearest', fallback: 'Nearest' },
  { value: 'up', labelKey: 'rounding_mode_up', fallback: 'Up' },
  { value: 'down', labelKey: 'rounding_mode_down', fallback: 'Down' },
];

// Static currency list is a module-level JSON import that never changes, so its
// Object.entries() can be computed once and shared as a stable FlatList `data`.
const CURRENCY_ENTRIES = Object.entries(currencies);

// Memoized transfer account picker modal component
const TransferAccountPickerModal = memo(({ visible = false, onClose = () => {}, accounts = [], accountToDelete = null, accountCurrency = null, operationCount = 0, colors = {}, t = (k) => k, onSelect = () => {} }) => {
  const availableAccounts = useMemo(() => {
    return accounts.filter(a => a.id !== accountToDelete && a.currency === accountCurrency);
  }, [accounts, accountToDelete, accountCurrency]);

  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onClose}
        contentContainerStyle={[styles.pickerModalContent, { backgroundColor: colors.card }]}
      >
        <Text variant="titleLarge" style={styles.centeredTitleLarge}>
          {t('transfer_operations') || 'Transfer Operations'}
        </Text>
        <Text variant="bodyMedium" style={[styles.centeredBodyMedium, { color: colors.mutedText }]}>
          {`${t('transfer_operations_message') || 'This account has transactions. Select an account to transfer them to:'}`}
        </Text>
        <Text variant="bodySmall" style={[styles.centeredBodySmall, { color: colors.mutedText }]}>
          {t('operations_count').replace('{count}', String(operationCount))}
        </Text>
        {/* Same shared account grid as every other account picker. The candidates
            are already narrowed to the deleted account's currency, so its currency
            headers stay out of the way here. */}
        <ScrollView style={styles.pickerList}>
          <AccountGridSelector
            accounts={availableAccounts}
            onSelect={onSelect}
            colors={colors}
            t={t}
            testIDPrefix="transfer-account-option"
          />
        </ScrollView>
        <Button mode="text" onPress={onClose} style={styles.pickerCloseButton}>
          {t('cancel') || 'Cancel'}
        </Button>
      </Modal>
    </Portal>
  );
});

TransferAccountPickerModal.displayName = 'TransferAccountPickerModal';

TransferAccountPickerModal.propTypes = {
  visible: PropTypes.bool,
  onClose: PropTypes.func,
  accounts: PropTypes.array,
  accountToDelete: PropTypes.string,
  accountCurrency: PropTypes.string,
  operationCount: PropTypes.number,
  colors: PropTypes.object,
  t: PropTypes.func,
  onSelect: PropTypes.func,
};

// Memoized confirmation dialog component
const ConfirmationDialog = memo(({ visible = false, onClose = () => {}, title = '', message = '', cancelText = null, confirmText = 'OK', onConfirm = () => {}, colors = {}, confirmColor = null }) => {
  return (
    <Portal>
      <Modal
        visible={visible}
        onDismiss={onClose}
        contentContainerStyle={[styles.confirmationModalContent, { backgroundColor: colors.card }]}
      >
        <Text variant="titleLarge" style={[styles.confirmationTitle, { color: colors.text }]}>
          {title}
        </Text>
        <Text variant="bodyMedium" style={[styles.confirmationMessage, { color: colors.text }]}>
          {message}
        </Text>
        <View style={styles.confirmationButtons}>
          {cancelText && (
            <Button
              mode="outlined"
              onPress={onClose}
              style={styles.confirmationButton}
              textColor={colors.text}
            >
              {cancelText}
            </Button>
          )}
          <Button
            mode="contained"
            onPress={onConfirm}
            style={styles.confirmationButton}
            buttonColor={confirmColor || colors.primary}
          >
            {confirmText}
          </Button>
        </View>
      </Modal>
    </Portal>
  );
});

ConfirmationDialog.displayName = 'ConfirmationDialog';

ConfirmationDialog.propTypes = {
  visible: PropTypes.bool,
  onClose: PropTypes.func,
  title: PropTypes.string,
  message: PropTypes.string,
  cancelText: PropTypes.string,
  confirmText: PropTypes.string,
  onConfirm: PropTypes.func,
  colors: PropTypes.object,
  confirmColor: PropTypes.string,
};

// A currency's name over its accounts. The total only where there is something to
// add up: over a single account it would repeat the figure right below it.
const CurrencyHeader = memo(({ currency, accounts, colors, t, language }) => {
  const { hideBalances } = useDisplaySettings();
  const total = !hideBalances && accounts.length > 1
    ? accounts.reduce((sum, { balance }) => addMoney(sum, String(balance || '0')), '0')
    : null;

  return (
    <View style={styles.currencyHeader} accessible accessibilityRole="header" testID={`account-group-${currency}`}>
      <Text style={[styles.currencyHeaderText, { color: colors.mutedText }]} numberOfLines={1}>
        {getCurrencyName(t, currency) || currency}
      </Text>
      {total !== null && (
        <Text style={[styles.currencyHeaderTotal, { color: colors.mutedText }]}>
          {formatMoney(total, currency, { language })}
        </Text>
      )}
    </View>
  );
});

CurrencyHeader.displayName = 'CurrencyHeader';

CurrencyHeader.propTypes = {
  currency: PropTypes.string.isRequired,
  accounts: PropTypes.array.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  language: PropTypes.string,
};

/**
 * The add/edit form's panel: an outer layer that slides in and out on a tap, and
 * an inner one that follows a finger pulling the form away.
 */
function FormPanel({ slideStyle, swipeGesture, swipeStyle, backgroundColor, children }) {
  return (
    <Animated.View style={[styles.formPanel, slideStyle]}>
      <GestureDetector gesture={swipeGesture}>
        <Reanimated.View testID="account-form-panel" style={[styles.formPanelSurface, { backgroundColor }, swipeStyle]}>
          <KeyboardAvoider hasFooter>{children}</KeyboardAvoider>
        </Reanimated.View>
      </GestureDetector>
    </Animated.View>
  );
}

FormPanel.propTypes = {
  slideStyle: PropTypes.object.isRequired,
  swipeGesture: PropTypes.object.isRequired,
  swipeStyle: PropTypes.object,
  backgroundColor: PropTypes.string,
  children: PropTypes.node,
};

export default function AccountsScreen({ onBackStateChange, onUnsavedChange, tabKey = 'Accounts' }) {

  const [editingId, setEditingId] = useState(null);
  const [editValues, setEditValues] = useState({});
  // Draft text for the "add a card" input; the committed masks live on
  // editValues.cardMask as a delimiter-joined list.
  const [newCardMask, setNewCardMask] = useState('');
  const [errors, setErrors] = useState({});
  // True while an account save is in flight — guards against a double submit and
  // keeps the form panel open until the write actually succeeds.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  // Whether the user typed in the balance field since the form opened. Saving
  // sends a balance only then — see saveEdit.
  const balanceTypedRef = useRef(false);
  // What the form opened with, to tell whether closing it would lose anything.
  const initialValuesRef = useRef(null);
  // Pinned default account for QuickAdd. A single stored id (or null = "latest
  // used"), so making one account the default inherently clears any previous one.
  const [defaultAccountId, setDefaultAccountIdState] = useState(null);
  const [createAdjustmentOperation, setCreateAdjustmentOperation] = useState(true);
  const [currencyPanelVisible, setCurrencyPanelVisible] = useState(false);
  const currencySlideAnim = useRef(new Animated.Value(Dimensions.get('window').width)).current;
  const formPanelAnim = useRef(new Animated.Value(0)).current;
  const [transferModalVisible, setTransferModalVisible] = useState(false);
  const [accountToDelete, setAccountToDelete] = useState(null);
  const [accountToDeleteCurrency, setAccountToDeleteCurrency] = useState(null);
  const [operationCount, setOperationCount] = useState(0);

  // Confirmation dialogs
  const [deleteConfirmVisible, setDeleteConfirmVisible] = useState(false);
  const [deleteConfirmAccountId, setDeleteConfirmAccountId] = useState(null);
  const [transferConfirmVisible, setTransferConfirmVisible] = useState(false);
  const [transferConfirmDestinationId, setTransferConfirmDestinationId] = useState(null);
  const [noCurrencyMatchVisible, setNoCurrencyMatchVisible] = useState(false);
  const [noCurrencyMatchMessage, setNoCurrencyMatchMessage] = useState('');

  const insets = useSafeAreaInsets();
  const { colorScheme } = useThemeConfig();
  const { colors } = useThemeColors();
  const { paperInputTheme } = makeModalStyles(colors);
  const { accounts, displayedAccounts, hiddenAccounts, showHiddenAccounts, loading, error } = useAccountsData();
  const { toggleShowHiddenAccounts, addAccount, updateAccount, deleteAccount, reorderAccounts, validateAccount, getOperationCount } = useAccountsActions();
  const { t, language } = useLocalization();
  const { hideBalances } = useDisplaySettings();

  const askToDiscard = useDiscardDialog();
  const balanceInputRef = useRef(null);

  // With "Hide balances" on, the list masks every balance and turning the mask
  // off asks for biometrics — but a plain tap on a row opened the edit form with
  // the exact balance in its text field. The field stays masked until the same
  // authentication the Privacy panel uses passes, per form opening.
  const [balanceRevealed, setBalanceRevealed] = useState(false);
  const balanceMasked = hideBalances && editingId !== null && editingId !== 'new' && !balanceRevealed;
  const revealBalance = useCallback(async () => {
    const result = await authenticateWithBiometrics(t('biometric_prompt') || 'Authenticate to show balances');
    // Same policy as the Privacy toggle: no biometrics on the device means the
    // mask is a convenience, not a lock.
    if (result === BiometricResult.SUCCESS
      || result === BiometricResult.NOT_AVAILABLE
      || result === BiometricResult.NOT_ENROLLED) {
      setBalanceRevealed(true);
    }
  }, [t]);

  const SCREEN_WIDTH = Dimensions.get('window').width;

  // Form panel interpolations
  const formPanelTranslateX = formPanelAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [SCREEN_WIDTH, 0],
  });
  const formPanelOpacity = formPanelAnim.interpolate({
    inputRange: [0, 1],
    outputRange: [0, 1],
  });

  const resetForm = useCallback(() => {
    setEditingId(null);
    setEditValues({});
    setErrors({});
    setCurrencyPanelVisible(false);
    setBalanceRevealed(false);
  }, []);

  // Whether closing the form would lose anything. A card number typed but not
  // added yet counts.
  const formDirty = editingId !== null && (
    newCardMask.trim() !== '' || hasFieldChanges(initialValuesRef.current, editValues, ACCOUNT_FORM_FIELDS)
  );

  // Pulling the form away to the right. It is a layer of its own inside the
  // panel, so the panel's own slide (a tap on a row, Cancel, back) stays as it
  // is. In Settings the sub-panel around this screen has the same gesture, which
  // waits for this one.
  const { hostGesture } = useSettingsStepHost();
  const handleFormSwipedAway = useCallback(() => {
    Keyboard.dismiss();
    // The panel is parked off screen first, or the next opening would have no
    // slide left to play.
    formPanelAnim.setValue(0);
    resetForm();
  }, [formPanelAnim, resetForm]);
  // Both are defined further down; the gesture reads them when it ends.
  const requestCloseFormRef = useRef(null);
  const closePickerRef = useRef(null);
  const { gesture: formSwipeGesture, animatedStyle: formSwipeStyle, reset: resetFormSwipe } = useSwipeDismiss({
    onDismiss: handleFormSwipedAway,
    held: formDirty,
    onHeld: useCallback(() => requestCloseFormRef.current?.(), []),
    // With the currency list open, the swipe closes the list, as back does.
    canStepBack: currencyPanelVisible,
    onStepBack: useCallback(() => closePickerRef.current?.(), []),
    enabled: !saving,
    overGesture: hostGesture,
  });

  const slideFormIn = useAfterCommit(() => {
    Animated.timing(formPanelAnim, {
      toValue: 1,
      duration: motionDuration(DURATION_ENTER),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  });

  const openFormPanel = useCallback((id, values) => {
    resetFormSwipe();
    // A form still leaving would end while this one mounts, and wipe its values.
    formPanelAnim.stopAnimation();
    setCurrencyPanelVisible(false);
    currencySlideAnim.setValue(Dimensions.get('window').width);
    setBalanceRevealed(false);
    setEditingId(id);
    initialValuesRef.current = values;
    setEditValues(values);
    setNewCardMask('');
    slideFormIn();
  }, [formPanelAnim, currencySlideAnim, resetFormSwipe, slideFormIn]);

  const closeFormPanel = useCallback(() => {
    Animated.timing(formPanelAnim, {
      toValue: 0,
      duration: motionDuration(DURATION_EXIT),
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => {
      // Interrupted: a form opened meanwhile, and its values must not be wiped.
      if (finished) resetForm();
    });
  }, [formPanelAnim, resetForm]);

  const startEdit = useCallback((id) => {
    const acc = accounts.find(a => a.id === id);
    const decimals = currencies[acc.currency]?.decimal_digits ?? 2;
    let balance = String(acc.balance ?? '');
    if (decimals === 0) {
      balance = balance.replace(/\..*/g, '');
    } else {
      const dotIndex = balance.indexOf('.');
      if (dotIndex !== -1) {
        balance = balance.substring(0, dotIndex + 1) + balance.substring(dotIndex + 1).substring(0, decimals);
      }
    }
    setErrors({});
    setCreateAdjustmentOperation(true);
    balanceTypedRef.current = false;
    openFormPanel(id, { ...acc, balance });
  }, [accounts, openFormPanel]);

  // addAccount/updateAccount show their own error dialog and then rethrow. Awaiting
  // inside try/catch keeps the panel — and everything the user typed — in place when
  // the write fails, and stops the rejection escaping as an unhandled promise. The
  // in-flight flag doubles as the double-submit guard.
  const saveEdit = useCallback(async () => {
    // A trailing separator ("1500." on a whole-unit account, "12." mid-typing)
    // is not part of the number.
    const values = { ...editValues, balance: String(editValues.balance ?? '').replace(/\.$/, '') };
    const validation = validateAccount(values, t);
    if (Object.keys(validation).length) {
      setErrors(validation);
      return;
    }
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (editingId === 'new') {
        await addAccount(values);
      } else {
        // The form holds the balance as it was when it opened. Sent back on a
        // plain rename, it undid whatever was booked meanwhile (a bank
        // notification, an edit elsewhere): the context saw 1000 against a live
        // 950 and booked a +50 adjustment. The form also shows a whole-unit
        // balance truncated (1500.50 RUB as 1500), which turned a rename into a
        // -0.50 adjustment. A balance the user did not type in is left out.
        const { balance: _untyped, ...otherValues } = values;
        await updateAccount(editingId, balanceTypedRef.current ? values : otherValues, createAdjustmentOperation);
      }
      closeFormPanel();
    } catch {
      // The dialog raised by the actions context is the user-facing feedback.
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [validateAccount, editValues, editingId, addAccount, updateAccount, createAdjustmentOperation, t, closeFormPanel]);

  const addAccountHandler = useCallback(() => {
    setErrors({});
    setCreateAdjustmentOperation(true);
    openFormPanel('new', { name: '', balance: '', currency: Object.keys(currencies)[0], hidden: 0 });
  }, [openFormPanel]);

  const deleteAccountHandler = useCallback(async (id) => {
    try {
      // Check if account has operations
      const count = await getOperationCount(id);

      if (count > 0) {
        // Account has operations, need to transfer them first
        const accountToDeleteData = accounts.find(a => a.id === id);
        if (!accountToDeleteData) {
          throw new Error('Account not found');
        }

        // Filter for accounts with same currency (excluding the account being deleted)
        const sameCurrencyAccounts = accounts.filter(
          a => a.id !== id && a.currency === accountToDeleteData.currency,
        );

        if (sameCurrencyAccounts.length === 0) {
          // No same-currency accounts to transfer to
          // `t()` falls back to the KEY, never to a falsy value, so the English
          // sentence that used to sit behind `||` was unreachable in every
          // language — including English. The translated string carries the
          // whole message; the count and currency are in the row above it.
          setNoCurrencyMatchMessage(t('no_same_currency_account'));
          setNoCurrencyMatchVisible(true);
          return;
        }

        // Show transfer modal
        setAccountToDelete(id);
        setAccountToDeleteCurrency(accountToDeleteData.currency);
        setOperationCount(count);
        setTransferModalVisible(true);
      } else {
        // No operations, safe to delete directly
        setDeleteConfirmAccountId(id);
        setDeleteConfirmVisible(true);
      }
    } catch (err) {
      console.error('Failed to check operation count:', err);
      setNoCurrencyMatchMessage(t('failed_to_check_operations') || 'Failed to check operations. Please try again.');
      setNoCurrencyMatchVisible(true);
    }
  }, [t, getOperationCount, accounts]);

  // Every way out of the form but Save and Delete: asks first when the user has
  // changed something.
  const requestCloseForm = useCallback(() => {
    Keyboard.dismiss();
    if (formDirty) {
      askToDiscard(closeFormPanel);
      return;
    }
    closeFormPanel();
  }, [formDirty, askToDiscard, closeFormPanel]);
  requestCloseFormRef.current = requestCloseForm;

  const handleCloseModal = useCallback(() => {
    // Dismissing mid-save would let the resolving write close whatever panel is open
    // by then — possibly a different account the user has since opened.
    if (savingRef.current) return;
    requestCloseForm();
  }, [requestCloseForm]);

  const slidePickerIn = useAfterCommit(() => {
    Animated.timing(currencySlideAnim, {
      toValue: 0,
      duration: motionDuration(DURATION_ENTER),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  });
  const handleOpenPicker = useCallback(() => {
    // A new account opens with the name field focused; left up, the keyboard
    // covers half of the currency list.
    Keyboard.dismiss();
    currencySlideAnim.setValue(Dimensions.get('window').width);
    setCurrencyPanelVisible(true);
    slidePickerIn();
  }, [currencySlideAnim, slidePickerIn]);

  const handleClosePicker = useCallback(() => {
    // Accelerating and shorter than the entry, like closeFormPanel above it and
    // every other subpanel in the app. Left without an `easing` this inherited
    // React Native's symmetric `inOut(ease)` default, so the currency picker was
    // the one panel that took as long to leave as it did to arrive.
    Animated.timing(currencySlideAnim, {
      toValue: Dimensions.get('window').width,
      duration: motionDuration(DURATION_EXIT),
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => { if (finished) setCurrencyPanelVisible(false); });
  }, [currencySlideAnim]);
  closePickerRef.current = handleClosePicker;

  const handleNameChange = useCallback((text) => {
    setEditValues(v => ({ ...v, name: text }));
  }, []);

  const handleCardMaskChange = useCallback((text) => {
    setNewCardMask(text);
  }, []);

  // Commit the draft mask to the account's card list (skip blanks and duplicates).
  const handleAddCardMask = useCallback(() => {
    const mask = newCardMask.trim();
    if (!mask) return;
    setEditValues(v => {
      const list = parseCardMasks(v.cardMask);
      const last4 = cardMaskLast4(mask);
      const exists = list.some(m => (last4 ? cardMaskLast4(m) === last4 : m === mask));
      if (exists) return v;
      return { ...v, cardMask: serializeCardMasks([...list, mask]) };
    });
    setNewCardMask('');
  }, [newCardMask]);

  const handleRemoveCardMask = useCallback((mask) => {
    setEditValues(v => {
      const last4 = cardMaskLast4(mask);
      const kept = parseCardMasks(v.cardMask).filter(
        m => (last4 ? cardMaskLast4(m) !== last4 : m !== mask),
      );
      return { ...v, cardMask: serializeCardMasks(kept) };
    });
  }, []);

  const handleRoundingSelect = useCallback((value) => {
    setEditValues(v => ({ ...v, autoTxnRounding: value }));
  }, []);

  const handleRoundingModeSelect = useCallback((value) => {
    setEditValues(v => ({ ...v, autoTxnRoundingMode: value }));
  }, []);

  const handleBalanceChange = useCallback((text) => {
    balanceTypedRef.current = true;
    setEditValues(v => {
      const decimals = currencies[v.currency]?.decimal_digits ?? 2;

      // A decimal-pad keyboard types "," as the decimal key in most locales.
      // Stripped with the rest, "1234,56" was saved as 123456: a balance 100
      // times too large, and an adjustment operation booked to reach it.
      // Strip anything that isn't a digit, minus, or decimal point
      let filtered = normalizeDecimalComma(text).replace(/[^0-9.-]/g, '');

      // Only allow a leading minus
      const isNegative = filtered.startsWith('-');
      filtered = filtered.replace(/-/g, '');
      if (isNegative) filtered = '-' + filtered;

      if (decimals === 0) {
        // No fractional part allowed. The separator is kept so the digits typed
        // after it are dropped instead of appended to the units ("1500,50"
        // became 150050); saveEdit trims it.
        const dotIndex = filtered.indexOf('.');
        if (dotIndex !== -1) filtered = filtered.substring(0, dotIndex + 1);
      } else {
        // Keep only the first decimal point, cap fractional digits
        const dotIndex = filtered.indexOf('.');
        if (dotIndex !== -1) {
          const intPart = filtered.substring(0, dotIndex + 1);
          const fracPart = filtered.substring(dotIndex + 1).replace(/\./g, '').substring(0, decimals);
          filtered = intPart + fracPart;
        }
      }

      return { ...v, balance: filtered };
    });
  }, []);

  const handleCurrencySelect = useCallback((code) => {
    setEditValues(v => {
      const decimals = currencies[code]?.decimal_digits ?? 2;
      let balance = v.balance;

      if (decimals === 0) {
        // Strip any fractional part
        balance = balance.replace(/\..*/g, '');
      } else {
        // Trim fractional part to the new currency's allowed digits
        const dotIndex = balance.indexOf('.');
        if (dotIndex !== -1) {
          const fracPart = balance.substring(dotIndex + 1).substring(0, decimals);
          balance = balance.substring(0, dotIndex + 1) + fracPart;
        }
      }

      return { ...v, currency: code, balance };
    });
    handleClosePicker();
  }, [handleClosePicker]);

  const handleToggleAdjustmentSwitch = useCallback(() => {
    setCreateAdjustmentOperation(prev => !prev);
  }, []);

  const handleToggleHiddenSwitch = useCallback((value) => {
    setEditValues(prev => ({ ...prev, hidden: value ? 1 : 0 }));
  }, []);

  // Toggling the default on the account being edited persists immediately. Because
  // the preference holds a single id, turning it on here automatically supersedes
  // whichever account was the default before, untoggling it everywhere.
  const handleToggleDefaultSwitch = useCallback(async (value) => {
    const newId = value ? editingId : null;
    setDefaultAccountIdState(newId);
    await setDefaultAccountId(newId);
  }, [editingId]);

  const handleDeleteEditingAccount = useCallback(() => {
    deleteAccountHandler(editingId);
  }, [deleteAccountHandler, editingId]);

  const handleCloseDeleteConfirm = useCallback(() => {
    setDeleteConfirmVisible(false);
  }, []);

  const handleCloseTransferConfirm = useCallback(() => {
    setTransferConfirmVisible(false);
    setAccountToDelete(null);
    setAccountToDeleteCurrency(null);
    setOperationCount(0);
    setTransferConfirmDestinationId(null);
  }, []);

  const handleCloseNoCurrencyMatch = useCallback(() => {
    setNoCurrencyMatchVisible(false);
  }, []);

  const handleCloseTransferModal = useCallback(() => {
    setTransferModalVisible(false);
    setAccountToDelete(null);
    setAccountToDeleteCurrency(null);
    setOperationCount(0);
  }, []);

  const handleTransferAndDelete = useCallback((transferToAccountId) => {
    // Close the transfer modal first
    setTransferModalVisible(false);

    // Store the destination ID and show confirmation dialog
    setTransferConfirmDestinationId(transferToAccountId);
    setTransferConfirmVisible(true);
  }, []);

  // Handle simple delete confirmation
  const handleConfirmDelete = useCallback(async () => {
    setDeleteConfirmVisible(false);
    try {
      await deleteAccount(deleteConfirmAccountId);
      if (editingId === deleteConfirmAccountId) {
        closeFormPanel();
      }
    } catch (err) {
      console.error('Failed to delete account:', err);
      setNoCurrencyMatchMessage(t('failed_to_delete_account') || 'Failed to delete account. Please try again.');
      setNoCurrencyMatchVisible(true);
    }
    setDeleteConfirmAccountId(null);
  }, [deleteConfirmAccountId, deleteAccount, editingId, t, closeFormPanel]);

  // Handle transfer and delete confirmation
  const handleConfirmTransferAndDelete = useCallback(async () => {
    setTransferConfirmVisible(false);
    try {
      await deleteAccount(accountToDelete, transferConfirmDestinationId);

      // Clear edit state if we were editing the deleted account
      if (editingId === accountToDelete) {
        closeFormPanel();
      }

      // Reset transfer modal state
      setAccountToDelete(null);
      setAccountToDeleteCurrency(null);
      setOperationCount(0);
      setTransferConfirmDestinationId(null);
    } catch (err) {
      console.error('Failed to transfer and delete account:', err);
      setNoCurrencyMatchMessage(t('failed_to_delete_account') || 'Failed to delete account. Please try again.');
      setNoCurrencyMatchVisible(true);
    }
  }, [accountToDelete, transferConfirmDestinationId, deleteAccount, editingId, t, closeFormPanel]);

  // Memoize transfer confirmation message
  const transferConfirmMessage = useMemo(() => {
    if (!accountToDelete || !transferConfirmDestinationId) return '';
    const sourceAccount = accounts.find(a => a.id === accountToDelete);
    const destAccount = accounts.find(a => a.id === transferConfirmDestinationId);
    if (!sourceAccount || !destAccount) return '';
    // See the note on no_same_currency_account: the `||` fallback was dead code.
    return t('confirm_delete_and_transfer_message');
  }, [accountToDelete, transferConfirmDestinationId, accounts, operationCount, t]);

  // One group per currency, under a header naming it once there is more than one.
  const groups = useMemo(() => groupAccountsByCurrency(displayedAccounts), [displayedAccounts]);
  const showHeaders = groups.length > 1;

  // Bumped when a drop is not taken as it was made (see handleDragEnd). It is part
  // of every key, so the rows mount afresh.
  const [listRevision, setListRevision] = useState(0);

  // What the list renders. The card a group sits in is drawn by its rows — surface
  // and side borders on every slice, rounded caps on the ends — because the list IS
  // the screen's scroll view (see the render block) and there is no wrapper View to
  // carry the card.
  const listItems = useMemo(() => groups.flatMap((group, groupIndex) => [
    ...(showHeaders ? [{
      key: `currency-${group.currency}#${listRevision}`, currency: group.currency, accounts: group.accounts,
    }] : []),
    ...group.accounts.map((account, index) => ({
      key: `${account.id}#${listRevision}`,
      account,
      isFirst: index === 0,
      isLast: index === group.accounts.length - 1,
      canMoveUp: index > 0 || groupIndex > 0,
      canMoveDown: index < group.accounts.length - 1 || groupIndex < groups.length - 1,
    })),
  ]), [groups, showHeaders, listRevision]);

  const netWorth = useNetWorthSummary(accounts, tabKey);
  const { byAccount, displayCurrency, since } = netWorth;

  // Names the day the change is measured from, because "the same day last month"
  // is not self-evident from a bare figure — and on the 29th to 31st it is not
  // even the same day number (see sameDayPreviousMonth).
  //
  // An unresolved key makes `t` hand back the key itself, which carries no
  // placeholder and would swallow the date with it — so a template that does not
  // name {date} is replaced by the English one rather than rendered as-is.
  const sinceLabel = useMemo(() => {
    if (!since) return null;
    const template = t('net_worth_since');
    return (template?.includes('{date}') ? template : 'since {date}').replace(
      '{date}',
      relativeDayLabel(since, { t, language, withWeekday: false, markOtherYears: true }),
    );
  }, [since, t, language]);

  const { segments, shares } = useMemo(
    () => computeNetWorthShares(byAccount, flattenGroups(groups), colors),
    [byAccount, groups, colors],
  );
  // Until the summary lands, whether there will be shares is read off the balances.
  const showShares = byAccount
    ? segments.length > 0
    : accounts.filter(({ balance }) => parseFloat(balance) > 0).length > 1;
  const firstShareId = shares.keys().next().value;

  const handleMove = useCallback((id, step) => {
    const next = moveAccount(groups, id, step);
    if (next) reorderAccounts(next);
  }, [groups, reorderAccounts]);

  const renderItem = useCallback(({ item, drag, isActive }) => {
    if (!item.account) {
      return (
        <CurrencyHeader currency={item.currency} accounts={item.accounts} colors={colors} t={t} language={language} />
      );
    }
    const { account, isFirst, isLast } = item;
    const id = String(account.id);
    const { value = null, movement = null } = byAccount?.[id] || {};
    // In the net worth's currency too, unless it is already, or there is nothing to convert.
    const showConverted = value !== null && compare(value, '0') !== 0
      && !!account.currency && account.currency !== displayCurrency;
    return (
      <View
        style={[
          styles.cardSlice,
          { backgroundColor: colors.surface, borderColor: colors.border },
          isFirst && styles.cardSliceFirst,
          isFirst && !showHeaders && styles.cardSliceBelowCard,
          isLast && styles.cardSliceLast,
        ]}
      >
        <AccountRow
          item={account}
          colors={colors}
          onPress={startEdit}
          t={t}
          language={language}
          drag={drag}
          onMove={handleMove}
          isActive={isActive}
          isDefault={account.id === defaultAccountId}
          canMoveUp={item.canMoveUp}
          canMoveDown={item.canMoveDown}
          underCurrencyHeader={showHeaders}
          showDot={showShares}
          share={shares.get(id)}
          isFirstShare={id === firstShareId}
          convertedText={showConverted ? formatMoney(value, displayCurrency, { language }) : null}
          movement={movement}
          sinceLabel={sinceLabel}
        />
        {!isLast && <View style={[styles.divider, { backgroundColor: colors.border }]} />}
      </View>
    );
  }, [
    colors, startEdit, t, language, handleMove, defaultAccountId, showHeaders,
    byAccount, displayCurrency, sinceLabel, showShares, shares, firstShareId,
  ]);

  const handleDragEnd = useCallback(({ data, from, to }) => {
    // A long press that never moved still ends a drag, and the row body is a
    // long-press target now, so this fires on strays. Writing that "reorder"
    // back is not a no-op: reorderAccounts persists display_order for the rows
    // it is handed and appends everything else — with archived accounts hidden
    // that silently shuffles them to the end of the list.
    if (typeof from === 'number' && from === to) return;
    const dropped = data.filter((item) => item.account).map((item) => item.account);
    // An account stays with its currency: dropped among another one's, it goes
    // back to its own group, and dropped above another group's first account it
    // brings its group up there.
    const nextGroups = groupAccountsByCurrency(dropped);
    const next = flattenGroups(nextGroups);
    // The list keeps its cells where the drag left them until their layout
    // changes, which it does not for the ones that end up where they were. So
    // unless every cell stays exactly as dropped, headers included, they are
    // mounted afresh.
    const droppedKeys = data.map((item) => (item.account ? item.account.id : item.currency));
    const nextKeys = nextGroups.flatMap((group) => [
      ...(nextGroups.length > 1 ? [group.currency] : []),
      ...group.accounts.map((account) => account.id),
    ]);
    if (nextKeys.some((key, index) => key !== droppedKeys[index])) setListRevision((n) => n + 1);
    if (!sameAccountOrder(next, flattenGroups(groups))) reorderAccounts(next);
  }, [groups, reorderAccounts]);

  const keyExtractor = useCallback((item) => item.key, []);

  const listHeader = useMemo(() => (
    <NetWorthCard
      netWorth={netWorth}
      segments={segments}
      showBar={showShares}
      sinceLabel={sinceLabel}
      colors={colors}
      t={t}
      language={language}
    />
  ), [netWorth, segments, showShares, sinceLabel, colors, t, language]);

  const listFooter = useMemo(() => (
    hiddenAccounts.length > 0 ? (
      <Tappable
        onPress={toggleShowHiddenAccounts}
        accessibilityRole="button"
        style={[styles.showHiddenButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
      >
        <View style={styles.showHiddenContent}>
          {/* Constant concept glyph: `archive-off` reads as "unarchive",
              which this button does not do. The label carries the direction. */}
          <Icon
            name="archive-outline"
            size={20}
            color={colors.selected}
          />
          <Text style={[styles.showHiddenText, { color: colors.text }]}>
            {showHiddenAccounts
              ? (t('hide_archived_accounts') || 'Hide archived accounts')
              : (t('show_archived_accounts') || 'Show archived accounts')}
          </Text>
        </View>
      </Tappable>
    ) : null
  ), [hiddenAccounts.length, showHiddenAccounts, toggleShowHiddenAccounts, colors, t]);

  const listEmpty = useMemo(() => (
    <View style={[styles.accountsCard, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <EmptyState icon="bank-outline" message={t('no_accounts') || 'No accounts yet.'} />
    </View>
  ), [colors, t]);

  // Clearance below the list's end: enough for it to scroll clear of both the
  // floating tab bar and the <AddFAB />. Padding to the bar alone left the
  // "Show archived accounts" button, the list's last element, under the FAB.
  const listContentStyle = useMemo(
    () => ({ paddingBottom: scrollClearanceWithFab(insets.bottom) }),
    [insets.bottom],
  );

  // Report internal back capability to an embedding parent (the Settings subpanel)
  // so a swipe / hardware-back pops one level here (currency picker → edit form)
  // before the parent closes the whole panel.
  const internalCanGoBack = currencyPanelVisible || editingId !== null;

  const internalGoBack = useCallback(() => {
    if (currencyPanelVisible) { handleClosePicker(); return; }
    // Same reason as handleCloseModal: the panel stays put until the write lands.
    if (savingRef.current) return;
    if (editingId !== null) { requestCloseForm(); return; }
  }, [currencyPanelVisible, editingId, handleClosePicker, requestCloseForm]);

  // Load the pinned default account once so the list star and the edit-form
  // toggle reflect the stored preference.
  useEffect(() => {
    getDefaultAccountId().then(id => setDefaultAccountIdState(id));
  }, []);

  useEffect(() => {
    onBackStateChange?.(internalCanGoBack ? internalGoBack : null);
  }, [internalCanGoBack, internalGoBack, onBackStateChange]);

  useEffect(() => () => onBackStateChange?.(null), [onBackStateChange]);

  useEffect(() => { onUnsavedChange?.(formDirty); }, [formDirty, onUnsavedChange]);

  // The add/edit form fills the screen and has its own Cancel / Save, so the
  // bottom tab bar steps aside while it is open (whichever tab hosts it).
  useHideTabBar(editingId !== null);

  // As its own tab nobody embeds this screen to take the back press, and with
  // the bar gone back should close the form (or its currency picker), not leave
  // the tab. Only while the tab is on screen: a deep link can switch tabs with
  // the form left open, and back there belongs to the navigator.
  const tabFocused = useTabFocused(tabKey);
  useEffect(() => {
    if (onBackStateChange || !internalCanGoBack || !tabFocused) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      internalGoBack();
      return true;
    });
    return () => subscription.remove();
  }, [onBackStateChange, internalCanGoBack, internalGoBack, tabFocused]);

  if (loading) {
    return <LoadingView message={t('loading_accounts') || 'Loading accounts...'} />;
  }

  if (error) {
    return (
      <View style={[styles.container, styles.errorContainer, { backgroundColor: colors.background }]}>
        <Text variant="bodyLarge" style={[styles.centeredErrorText, { color: colors.delete }]}>
          {t('error_loading_accounts') || 'Failed to load accounts'}
        </Text>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* One scrollable, not two.
          This used to be a NestableScrollContainer wrapping a
          NestableDraggableFlatList, which put the list's drag Pan BELOW the
          scroll view in the view tree. `activationDistance` compiles to
          `activeOffsetY([-20, 20])` on a Pan that is live at all times — it does
          not wait for a cell to be picked up — and in gesture-handler a
          descendant handler beats an ancestor. So every vertical swipe starting
          over the accounts card raced the scroll view and usually killed it: the
          list read as frozen until a swipe happened to start on the net-worth
          card or the footer, which is where the "works after a few tries"
          came from. Flattening to a single DraggableFlatList puts the Pan back
          ABOVE its own scroll view, the arrangement the library is built for,
          where scrolling wins and the Pan only matters once a long-press on a
          row has actually started a reorder. */}
      <DraggableFlatList
        data={listItems}
        renderItem={renderItem}
        keyExtractor={keyExtractor}
        onDragEnd={handleDragEnd}
        activationDistance={20}
        containerStyle={styles.listContainer}
        contentContainerStyle={listContentStyle}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        style={{ backgroundColor: colors.background }}
        ListHeaderComponent={listHeader}
        ListFooterComponent={listFooter}
        ListEmptyComponent={listEmpty}
      />

      <TabBarFade />

      {/* Goes with the tab bar while the form is open: the form covers it, but
          TalkBack would still reach an add button behind the form. */}
      {editingId === null && (
        <AddFAB
          testID="accounts-add-fab"
          onPress={addAccountHandler}
          accessibilityLabel={t('add_account') || 'Add Account'}
          accessibilityHint={t('add_account_hint') || 'Opens form to create a new account'}
        />
      )}

      {/* Inline form panel — slides in from the right */}
      {editingId && (
        <FormPanel
          slideStyle={{ transform: [{ translateX: formPanelTranslateX }], opacity: formPanelOpacity }}
          swipeGesture={formSwipeGesture}
          swipeStyle={formSwipeStyle}
          backgroundColor={colors.background}
        >
          {/* Header */}
          <View style={[styles.formPanelHeader, { borderBottomColor: colors.border }]}>
            <IconButton name="arrow-left" label={t('back')} color={colors.text} onPress={handleCloseModal} />
            <Text accessibilityRole="header" style={[styles.formPanelTitle, { color: colors.text }]}>
              {editingId === 'new' ? (t('add_account') || 'New Account') : (t('edit_account') || 'Edit Account')}
            </Text>
            {editingId !== 'new' ? (
              <IconButton
                name="trash-can-outline"
                label={t('delete_account')}
                color={colors.delete}
                onPress={handleDeleteEditingAccount}
              />
            ) : (
              <View style={styles.formPanelSpacer} />
            )}
          </View>

          {/* Form content */}
          <FormScrollView style={styles.formPanelScroll} contentContainerStyle={styles.formPanelScrollContent}>
            {/* Account name */}
            <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
              {t('account_name') || 'Account name'}
            </Text>
            <PaperTextInput
              testID="account-name-input"
              accessibilityLabel={t('account_name') || 'Account name'}
              mode="outlined"
              theme={paperInputTheme}
              value={editValues.name}
              onChangeText={handleNameChange}
              error={!!errors.name}
              autoFocus={editingId === 'new'}
              returnKeyType="next"
              onSubmitEditing={() => balanceInputRef.current?.focus()}
              blurOnSubmit={false}
              style={modalSharedStyles.textInput}
            />
            <View accessibilityLiveRegion="polite">
              {errors.name && <Text variant="bodySmall" style={[styles.error, { color: colors.destructive }]}>{errors.name}</Text>}
            </View>

            {/* Balance */}
            <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
              {t('balance') || 'Balance'}
            </Text>
            {balanceMasked ? (
              <TouchableRipple
                testID="account-balance-masked"
                onPress={revealBalance}
                accessibilityRole="button"
                accessibilityLabel={t('biometric_prompt') || 'Authenticate to show balances'}
                style={[modalSharedStyles.pickerRow, { backgroundColor: colors.surface, borderColor: colors.border }]}
              >
                <View style={modalSharedStyles.pickerRowInner}>
                  <Text style={[modalSharedStyles.pickerRowValue, { color: colors.text }]}>••••••</Text>
                  <View style={styles.revealHint}>
                    <Text variant="bodySmall" style={{ color: colors.mutedText }}>
                      {t('tap_to_show_balance') || 'Tap to show balance'}
                    </Text>
                    <Icon name="eye-outline" size={20} color={colors.mutedText} />
                  </View>
                </View>
              </TouchableRipple>
            ) : (
              <AmountInput
                component={PaperTextInput}
                ref={balanceInputRef}
                testID="account-balance-input"
                accessibilityLabel={t('balance') || 'Balance'}
                mode="outlined"
                theme={paperInputTheme}
                value={editValues.balance}
                onChangeText={handleBalanceChange}
                error={!!errors.balance}
                keyboardType="numeric"
                returnKeyType="done"
                placeholder={(() => {
                  const dec = currencies[editValues.currency]?.decimal_digits ?? 2;
                  return dec === 0 ? '0' : `0.${'0'.repeat(dec)}`;
                })()}
                onSubmitEditing={Keyboard.dismiss}
                style={modalSharedStyles.textInput}
              />
            )}
            <View accessibilityLiveRegion="polite">
              {errors.balance && <Text variant="bodySmall" style={[styles.error, { color: colors.destructive }]}>{errors.balance}</Text>}
            </View>

            {/* Currency selector */}
            <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
              {t('currency') || 'Currency'}
            </Text>
            <TouchableRipple onPress={handleOpenPicker} style={[modalSharedStyles.pickerRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <View style={modalSharedStyles.pickerRowInner}>
                <Text style={[modalSharedStyles.pickerRowValue, { color: colors.text }]}>
                  {editValues.currency
                    ? `${getCurrencyName(t, editValues.currency)} · ${currencies[editValues.currency]?.symbol}`
                    : (t('select_currency') || 'Select currency')}
                </Text>
                <Icon name="chevron-right" size={22} color={colors.mutedText} />
              </View>
            </TouchableRipple>
            {errors.currency && <Text variant="bodySmall" style={[styles.error, { color: colors.destructive }]}>{errors.currency}</Text>}

            {/* Card masks (for bank-notification matching) — an account can hold
                several cards, so they are managed as a list. */}
            <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
              {t('card_mask') || 'Card number'}
            </Text>
            {parseCardMasks(editValues.cardMask).map((mask) => (
              <View
                key={mask}
                style={[styles.cardMaskRow, { borderColor: colors.border, backgroundColor: colors.surface }]}
              >
                <Icon name="card-outline" size={16} color={colors.mutedText} />
                <Text style={[styles.cardMaskValue, { color: colors.text }]} numberOfLines={1}>
                  {mask}
                </Text>
                <TouchableRipple
                  onPress={() => handleRemoveCardMask(mask)}
                  accessibilityRole="button"
                  accessibilityLabel={`${t('delete') || 'Delete'} ${mask}`}
                  style={styles.cardMaskRemove}
                >
                  <Icon name="close" size={18} color={colors.mutedText} />
                </TouchableRipple>
              </View>
            ))}
            <View style={styles.cardMaskAddRow}>
              <PaperTextInput
                mode="outlined"
                theme={paperInputTheme}
                value={newCardMask}
                onChangeText={handleCardMaskChange}
                onSubmitEditing={handleAddCardMask}
                // Digits, and unlike the number pads the asterisk of a mask too.
                keyboardType="phone-pad"
                placeholder="4000***4242"
                accessibilityLabel={t('card_mask') || 'Card number'}
                style={[modalSharedStyles.textInput, styles.cardMaskInput]}
              />
              <Button
                mode="contained-tonal"
                onPress={handleAddCardMask}
                disabled={!newCardMask.trim()}
                style={styles.cardMaskAddBtn}
              >
                {t('add') || 'Add'}
              </Button>
            </View>
            <Text style={[styles.cardMaskHint, { color: colors.mutedText }]}>
              {t('card_mask_hint') || 'Used to match bank notifications to this account'}
            </Text>

            {/* Automatic-transaction rounding (for bank-notification operations) */}
            <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
              {t('auto_txn_rounding') || 'Round automatic transactions'}
            </Text>
            <SegmentedControl
              colors={colors}
              style={styles.roundingSegments}
              value={String(editValues.autoTxnRounding || null)}
              onChange={(key) => handleRoundingSelect(ROUNDING_OPTIONS.find((opt) => String(opt.value) === key).value)}
              options={ROUNDING_OPTIONS.map((opt) => ({
                key: String(opt.value),
                label: opt.value === null ? (t('rounding_off') || 'Off') : opt.label,
              }))}
            />
            <Text style={[styles.cardMaskHint, { color: colors.mutedText }]}>
              {t('auto_txn_rounding_hint') || 'Round amounts from bank notifications to 10/100/1000'}
            </Text>

            {/* Rounding direction — only relevant once a step is chosen */}
            {editValues.autoTxnRounding ? (
              <>
                <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
                  {t('auto_txn_rounding_mode') || 'Rounding method'}
                </Text>
                <SegmentedControl
                  colors={colors}
                  style={styles.roundingSegments}
                  value={editValues.autoTxnRoundingMode || 'nearest'}
                  onChange={handleRoundingModeSelect}
                  options={ROUNDING_MODE_OPTIONS.map((opt) => ({
                    key: opt.value,
                    label: t(opt.labelKey) || opt.fallback,
                  }))}
                />
              </>
            ) : null}

            {/* Settings group */}
            <SwitchCard>
              {editingId !== 'new' && (
                <SwitchCardRow
                  testID="account-default-switch"
                  title={t('default_account') || 'Default account'}
                  hint={t('default_account_hint') || 'Pre-select this account when adding operations'}
                  value={defaultAccountId === editingId}
                  onValueChange={handleToggleDefaultSwitch}
                />
              )}
              {editingId !== 'new' && (
                <SwitchCardRow
                  title={t('create_adjustment_operation') || 'Log adjustment'}
                  hint={t('create_adjustment_operation_hint') || 'Record balance change as a transaction'}
                  value={createAdjustmentOperation}
                  onValueChange={handleToggleAdjustmentSwitch}
                />
              )}
              <SwitchCardRow
                title={t('archived_account') || 'Archived account'}
                hint={t('archived_account_hint') || 'Keep this account out of the main list and operations'}
                value={!!editValues.hidden}
                onValueChange={handleToggleHiddenSwitch}
              />
            </SwitchCard>
          </FormScrollView>

          {/* Footer with Save/Cancel buttons. The tab bar is hidden while the
              form is open (useHideTabBar), so only the safe-area inset is kept
              clear below them. */}
          <View style={[styles.formPanelFooter, { borderTopColor: colors.border, paddingBottom: insets.bottom + SPACING.md }]}>
            <Tappable
              onPress={saving ? undefined : handleCloseModal}
              disabled={saving}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving }}
              style={[styles.formFooterBtn, { borderColor: colors.border }, saving && styles.formFooterBtnDisabled]}
            >
              <Text style={{ color: colors.text }}>{t('cancel') || 'Cancel'}</Text>
            </Tappable>
            <Tappable
              onPress={saving ? undefined : saveEdit}
              disabled={saving}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving, busy: saving }}
              style={[styles.formFooterBtn, styles.formFooterBtnPrimary, { backgroundColor: colors.primaryFill }, saving && styles.formFooterBtnDisabled]}
            >
              <Text style={{ color: colors.onPrimaryFill }}>{t('save') || 'Save'}</Text>
            </Tappable>
          </View>

          {/* In-panel currency picker — absolute overlay, slides in from the right */}
          {currencyPanelVisible && (
            <Animated.View
              style={[styles.currencyPanel, { backgroundColor: colors.card, transform: [{ translateX: currencySlideAnim }] }]}
            >
              <View style={[styles.currencyPanelHeader, { borderBottomColor: colors.border }]}>
                <IconButton name="arrow-left" label={t('back')} color={colors.text} box={32} onPress={handleClosePicker} />
                <Text accessibilityRole="header" style={[styles.currencyPanelTitle, { color: colors.text }]}>
                  {t('select_currency') || 'Currency'}
                </Text>
              </View>
              <FlatList
                testID="account-currency-list"
                data={CURRENCY_ENTRIES}
                keyExtractor={([code]) => code}
                keyboardShouldPersistTaps="handled"
                renderItem={({ item: [code, cur] }) => (
                  <TouchableRipple
                    onPress={() => handleCurrencySelect(code)}
                    style={styles.currencyPanelItem}
                    rippleColor="rgba(0,0,0,0.08)"
                  >
                    <Text style={[styles.currencyPanelItemText, { color: colors.text }]}>
                      {getCurrencyName(t, code)} ({cur.symbol})
                    </Text>
                  </TouchableRipple>
                )}
                ItemSeparatorComponent={() => <View style={[styles.divider, { backgroundColor: colors.border }]} />}
              />
            </Animated.View>
          )}
        </FormPanel>
      )}

      <TransferAccountPickerModal
        visible={transferModalVisible}
        onClose={handleCloseTransferModal}
        accounts={accounts}
        accountToDelete={accountToDelete}
        accountCurrency={accountToDeleteCurrency}
        operationCount={operationCount}
        colors={colors}
        t={t}
        onSelect={handleTransferAndDelete}
      />

      {/* Simple delete confirmation */}
      <ConfirmationDialog
        visible={deleteConfirmVisible}
        onClose={handleCloseDeleteConfirm}
        title={t('delete_account') || 'Delete Account'}
        message={t('delete_account_confirm') || 'Are you sure you want to delete this account?'}
        cancelText={t('cancel') || 'Cancel'}
        confirmText={t('delete') || 'Delete'}
        onConfirm={handleConfirmDelete}
        colors={colors}
        confirmColor={colors.delete}
      />

      {/* Transfer and delete confirmation */}
      <ConfirmationDialog
        visible={transferConfirmVisible}
        onClose={handleCloseTransferConfirm}
        title={t('confirm_delete_and_transfer') || 'Confirm Deletion'}
        message={transferConfirmMessage}
        cancelText={t('cancel') || 'Cancel'}
        confirmText={t('delete') || 'Delete'}
        onConfirm={handleConfirmTransferAndDelete}
        colors={colors}
        confirmColor={colors.delete}
      />

      {/* Error/info dialog */}
      <ConfirmationDialog
        visible={noCurrencyMatchVisible}
        onClose={handleCloseNoCurrencyMatch}
        title={t('cannot_delete_account') || 'Cannot Delete Account'}
        message={noCurrencyMatchMessage}
        cancelText=""
        confirmText={t('ok') || 'OK'}
        onConfirm={handleCloseNoCurrencyMatch}
        colors={colors}
      />
    </View>
  );
}

AccountsScreen.propTypes = {
  onBackStateChange: PropTypes.func,
  // Told whether the open form holds unsaved input.
  onUnsavedChange: PropTypes.func,
  // Which tab this instance lives on, so its refreshes can be deferred while
  // that tab is hidden. The screen is mounted twice: as the Accounts tab, and
  // as a Settings subpanel.
  tabKey: PropTypes.string,
};

const styles = StyleSheet.create({
  accountsCard: {
    ...CARD_SURFACE,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    overflow: 'hidden',
  },
  cardMaskAddBtn: {
    alignSelf: 'center',
  },
  cardMaskAddRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  cardMaskHint: {
    fontSize: FONT_SIZE.sm,
    marginTop: 4,
  },
  cardMaskInput: {
    flex: 1,
  },
  cardMaskRemove: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.sm,
    justifyContent: 'center',
    minHeight: 32,
    minWidth: 32,
  },
  cardMaskRow: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.sm,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: SPACING.sm,
    marginBottom: SPACING.xs,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  cardMaskValue: {
    flex: 1,
    fontSize: FONT_SIZE.md,
  },
  // The accounts card is assembled per row (see renderItem): every slice paints
  // the surface and the two side borders, and the end slices add the cap border
  // plus the corner radii. Matches what `accountsCard` drew as one wrapper
  // before the list became the screen's own scroll view.
  //
  // The caps are 0 here, not left out, because a drag turns an end slice into
  // another one. Android reads a border width that goes away as NaN, and with it
  // the rounded clip of an end slice cuts off all of its content: the first
  // account dragged to the bottom was left blank.
  cardSlice: {
    borderBottomWidth: 0,
    borderLeftWidth: CARD_SURFACE.borderWidth,
    borderRightWidth: CARD_SURFACE.borderWidth,
    borderTopWidth: 0,
    marginHorizontal: SPACING.lg,
  },
  // Straight under the net worth card, with no currency header between them.
  cardSliceBelowCard: {
    marginTop: SPACING.sm,
  },
  cardSliceFirst: {
    borderTopLeftRadius: CARD_SURFACE.borderRadius,
    borderTopRightRadius: CARD_SURFACE.borderRadius,
    borderTopWidth: CARD_SURFACE.borderWidth,
    overflow: 'hidden',
  },
  cardSliceLast: {
    borderBottomLeftRadius: CARD_SURFACE.borderRadius,
    borderBottomRightRadius: CARD_SURFACE.borderRadius,
    borderBottomWidth: CARD_SURFACE.borderWidth,
    overflow: 'hidden',
  },
  centeredBodyMedium: {
    marginBottom: SPACING.lg,
    textAlign: 'center',
  },
  centeredBodySmall: {
    fontWeight: '600',
    marginBottom: SPACING.lg,
    textAlign: 'center',
  },
  centeredErrorText: {
    textAlign: 'center',
  },
  centeredTitleLarge: {
    marginBottom: SPACING.sm,
    textAlign: 'center',
  },
  confirmationButton: {
    minWidth: 100,
  },
  confirmationButtons: {
    flexDirection: 'row',
    gap: SPACING.md,
    justifyContent: 'space-between',
  },
  confirmationMessage: {
    lineHeight: 22,
    marginBottom: SPACING.xxl,
    textAlign: 'center',
  },
  confirmationModalContent: {
    alignSelf: 'center',
    borderRadius: BORDER_RADIUS.lg,
    margin: SPACING.xl,
    maxWidth: 500,
    padding: SPACING.xxl,
    width: '90%',
  },
  confirmationTitle: {
    fontWeight: '600',
    marginBottom: SPACING.lg,
    textAlign: 'center',
  },
  container: {
    flex: 1,
    paddingTop: TOP_CONTENT_SPACING,
  },
  currencyHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.md,
    justifyContent: 'space-between',
    paddingBottom: SPACING.xs,
    paddingHorizontal: SPACING.lg + SPACING.xs,
    paddingTop: SPACING.lg,
  },
  currencyHeaderText: {
    flexShrink: 1,
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.medium,
  },
  currencyHeaderTotal: {
    ...AMOUNT_TEXT,
    fontSize: FONT_SIZE.sm,
    fontWeight: FONT_WEIGHT.medium,
  },
  currencyPanel: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: Z_INDEX.sticky,
  },
  currencyPanelHeader: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  currencyPanelItem: {
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  currencyPanelItemText: {
    fontSize: FONT_SIZE.base,
  },
  currencyPanelTitle: {
    fontSize: 17,
    fontWeight: '600',
  },
  divider: {
    height: 1,
    marginHorizontal: SPACING.lg,
  },
  // Colour comes from the host (colors.destructive, the app's one red). The
  // bare CSS keyword `red` was #f00, a colour neither palette contains.
  error: {
    marginBottom: SPACING.sm,
    marginLeft: SPACING.md,
  },
  errorContainer: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  formFooterBtn: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flex: 1,
    height: 44,
    justifyContent: 'center',
  },
  formFooterBtnDisabled: {
    opacity: 0.5,
  },
  formFooterBtnPrimary: {
    borderWidth: 0,
  },
  formPanel: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
    zIndex: Z_INDEX.dropdown,
  },
  formPanelFooter: {
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingHorizontal: 12,
    paddingTop: 12,
  },
  formPanelHeader: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    height: 56,
    paddingHorizontal: 8,
  },
  formPanelScroll: {
    flex: 1,
  },
  formPanelScrollContent: {
    padding: 16,
    paddingBottom: 32,
  },
  // Stands in for the delete button of a new account, so the title stays centred.
  formPanelSpacer: {
    width: HEIGHTS.input,
  },
  formPanelSurface: {
    flex: 1,
  },
  formPanelTitle: {
    flex: 1,
    fontSize: FONT_SIZE.lg,
    fontWeight: '600',
    textAlign: 'center',
  },
  // DraggableFlatList wraps its scroll view in a plain View, so the fill has to
  // be handed to that wrapper — `style` alone stops at the inner list.
  listContainer: {
    flex: 1,
  },
  pickerCloseButton: {
    marginTop: SPACING.sm,
  },
  pickerList: {
    maxHeight: 400,
  },
  pickerModalContent: {
    borderRadius: BORDER_RADIUS.lg,
    margin: SPACING.xl,
    padding: HORIZONTAL_PADDING,
  },
  revealHint: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.xs,
  },
  roundingSegments: {
    marginTop: SPACING.xs,
  },
  showHiddenButton: {
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1,
    marginHorizontal: SPACING.lg,
    marginTop: SPACING.sm,
    overflow: 'hidden',
  },
  showHiddenContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
    justifyContent: 'center',
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: SPACING.md,
  },
  showHiddenText: {
    fontSize: FONT_SIZE.md,
    fontWeight: '500',
  },
});
