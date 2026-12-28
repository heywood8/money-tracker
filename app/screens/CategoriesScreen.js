import React, { useState, useMemo, useCallback, useRef, useEffect } from 'react';
import PropTypes from 'prop-types';
import {
  View,
  StyleSheet,
  FlatList,
  Dimensions,
  Animated,
  Easing,
  useWindowDimensions,
  Keyboard,
} from 'react-native';
import { Text, TouchableRipple, TextInput as PaperTextInput } from 'react-native-paper';
import { GestureDetector } from 'react-native-gesture-handler';
import Reanimated from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { TOP_CONTENT_SPACING, SPACING, BORDER_RADIUS, FONT_SIZE, HEIGHTS, Z_INDEX } from '../styles/designTokens';
import { motionDuration } from '../utils/reducedMotion';
import AddFAB from '../components/AddFAB';
import TabBarFade from '../components/TabBarFade';
import EmptyState from '../components/EmptyState';
import FormScrollView from '../components/FormScrollView';
import KeyboardAvoider from '../components/KeyboardAvoider';
import IconButton from '../components/IconButton';
import Tappable from '../components/Tappable';
import LoadingView from '../components/LoadingView';
import { useLocalization } from '../contexts/LocalizationContext';
import { useHideTabBar } from '../contexts/TabBarContext';
import { useDialog } from '../contexts/DialogContext';
import { useCategories } from '../contexts/CategoriesContext';
import { countCategoryUsage } from '../services/CategoriesDB';
import IconPicker from '../components/IconPicker';
import { makeModalStyles, modalSharedStyles } from '../styles/modalStyles';
import { useSettingsStepHost } from '../contexts/SettingsStepContext';
import useDiscardDialog from '../hooks/useDiscardDialog';
import useAfterCommit from '../hooks/useAfterCommit';
import useSwipeDismiss from '../hooks/useSwipeDismiss';
import { hasFieldChanges } from '../utils/formChanges';

const DEFAULT_FORM_VALUES = {
  name: '',
  type: 'folder',
  parentId: null,
  icon: 'folder',
  category_type: 'expense',
};

// What the user can change in the form, for telling whether closing it loses anything.
const CATEGORY_FORM_FIELDS = ['name', 'type', 'parentId', 'icon', 'category_type'];

const dismissKeyboard = () => Keyboard.dismiss();

// The position is on a plain view: a stretched, transformed Reanimated view
// collapses (see the panel in SettingsScreen).
function FormPanel({ gesture, slideStyle, backgroundColor, children }) {
  return (
    <View style={styles.formPanel} pointerEvents="box-none">
      <GestureDetector gesture={gesture}>
        <Reanimated.View testID="category-form-panel" style={[styles.formPanelSurface, { backgroundColor }, slideStyle]}>
          <KeyboardAvoider hasFooter>{children}</KeyboardAvoider>
        </Reanimated.View>
      </GestureDetector>
    </View>
  );
}

FormPanel.propTypes = {
  gesture: PropTypes.object.isRequired,
  slideStyle: PropTypes.object.isRequired,
  backgroundColor: PropTypes.string,
  children: PropTypes.node,
};

const CategoriesScreen = ({ onBackStateChange, onUnsavedChange }) => {
  const { colors } = useThemeColors();
  const insets = useSafeAreaInsets();
  const { paperInputTheme } = makeModalStyles(colors);
  const themed = useMemo(() => ({
    pickerItemText: { color: colors.text, fontSize: FONT_SIZE.lg },
    parentText: { color: colors.text, fontSize: FONT_SIZE.lg, marginLeft: 12 },
    saveButtonText: { color: colors.onPrimaryFill },
    cancelButtonText: { color: colors.text },
  }), [colors]);
  const { t } = useLocalization();
  const { showDialog } = useDialog();
  const askToDiscard = useDiscardDialog();
  const { categories, loading, getChildren, addCategory, updateCategory, deleteCategory, validateCategory } = useCategories();

  // Grid navigation state
  const [gridParentId, setGridParentId] = useState(null);

  // Form panel state
  const [activePanel, setActivePanel] = useState(null); // null | 'form'
  const [formValues, setFormValues] = useState(DEFAULT_FORM_VALUES);
  // What the form opened with.
  const initialFormValuesRef = useRef(DEFAULT_FORM_VALUES);
  const [formErrors, setFormErrors] = useState({});
  // True while a category save is in flight — guards against a double submit and
  // keeps the form open until the write actually succeeds.
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [formIsNew, setFormIsNew] = useState(true);
  const [formEditingCategory, setFormEditingCategory] = useState(null);
  const [iconPickerVisible, setIconPickerVisible] = useState(false);
  const [activePicker, setActivePicker] = useState(null); // null | 'type' | 'categoryType' | 'parent'

  const pickerSlideAnim = useRef(new Animated.Value(Dimensions.get('window').width)).current;

  // Three cells to a grid row. Read per render, not in the StyleSheet: a width
  // taken at module load is whatever the window was when the bundle loaded,
  // which can be the landscape width (see SimpleTabs' pageWidth).
  const { width: windowWidth } = useWindowDimensions();
  const gridCellWidth = (windowWidth - SPACING.sm * 2 - SPACING.xs * 2 * 3) / 3;

  // Whether closing the form would lose anything.
  const formDirty = activePanel === 'form'
    && hasFieldChanges(initialFormValuesRef.current, formValues, CATEGORY_FORM_FIELDS);

  const handleClosePicker = useCallback(() => {
    Animated.timing(pickerSlideAnim, {
      toValue: Dimensions.get('window').width,
      duration: motionDuration(180),
      easing: Easing.in(Easing.quad),
      useNativeDriver: true,
    }).start(({ finished }) => { if (finished) setActivePicker(null); });
  }, [pickerSlideAnim]);

  // The form slides in over the list and is pulled away by the finger. The Settings
  // panel around this screen has the same gesture, which waits for this one.
  const { hostGesture } = useSettingsStepHost();
  const handleFormClosed = useCallback(() => {
    setActivePanel(null);
    setFormErrors({});
    setActivePicker(null);
  }, []);
  // Defined further down; the gesture reads it when it ends.
  const cancelFormRef = useRef(null);
  const {
    gesture: formGesture, animatedStyle: formSlideStyle, open: slideFormIn, dismiss: slideFormOut,
  } = useSwipeDismiss({
    onDismiss: handleFormClosed,
    onSwipedAway: dismissKeyboard,
    held: formDirty,
    onHeld: () => cancelFormRef.current(),
    // With a picker open, the swipe closes the picker, as back does.
    canStepBack: activePicker !== null,
    onStepBack: handleClosePicker,
    enabled: !saving,
    overGesture: hostGesture,
  });

  const openForm = useCallback((category) => {
    let initialValues;
    if (category) {
      initialValues = {
        ...category,
        category_type: category.category_type || category.categoryType || 'expense',
      };
      setFormIsNew(false);
      setFormEditingCategory(category);
    } else {
      // Creating a new category while browsing inside a folder: default the
      // parent to the open folder instead of the root, and inherit its
      // category_type so the parent picker (filtered by category_type) stays
      // consistent with the pre-filled parent.
      const parentFolder = gridParentId
        ? categories.find(c => c.id === gridParentId)
        : null;
      initialValues = {
        ...DEFAULT_FORM_VALUES,
        parentId: gridParentId,
        category_type: parentFolder
          ? (parentFolder.category_type || parentFolder.categoryType || DEFAULT_FORM_VALUES.category_type)
          : DEFAULT_FORM_VALUES.category_type,
      };
      setFormIsNew(true);
      setFormEditingCategory(null);
    }
    initialFormValuesRef.current = initialValues;
    setFormValues(initialValues);
    setFormErrors({});
    setActivePanel('form');
    slideFormIn();
  }, [slideFormIn, gridParentId, categories]);

  const closeForm = useCallback(() => {
    Keyboard.dismiss();
    slideFormOut();
  }, [slideFormOut]);

  // addCategory/updateCategory surface their own error dialog and rethrow. Awaiting
  // inside try/catch closes the form only once the write succeeded, so a failure no
  // longer discards what the user typed (nor escapes as an unhandled rejection). The
  // in-flight flag doubles as the double-submit guard.
  // Dismissing mid-save would let the resolving write close whatever panel is open by
  // then — possibly a different category the user has since opened. Every user-facing
  // cancel route goes through here; the save path calls closeForm directly.
  const handleCancelForm = useCallback(() => {
    if (savingRef.current) return;
    if (formDirty) {
      askToDiscard(closeForm);
      return;
    }
    closeForm();
  }, [closeForm, formDirty, askToDiscard]);
  cancelFormRef.current = handleCancelForm;

  const handleSave = useCallback(async () => {
    const error = validateCategory(formValues, t);
    if (error) {
      setFormErrors({ general: error });
      return;
    }

    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      if (formIsNew) {
        await addCategory(formValues);
      } else {
        await updateCategory(formEditingCategory.id, formValues);
      }
      closeForm();
    } catch {
      // The dialog raised by CategoriesContext is the user-facing feedback.
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  }, [validateCategory, formValues, formIsNew, addCategory, updateCategory, formEditingCategory, closeForm, t]);

  const handleDelete = useCallback(() => {
    showDialog(
      t('delete_category'),
      t('delete_category_confirm'),
      [
        { text: t('cancel'), style: 'cancel' },
        {
          text: t('delete'),
          style: 'destructive',
          onPress: async () => {
            // deleteCategory rejects with CATEGORY_HAS_CHILDREN / CATEGORY_HAS_OPERATIONS
            // on a routine user path, having already shown the specific reason. Keep the
            // editor open in that case instead of sliding it away behind the dialog.
            try {
              await deleteCategory(formEditingCategory.id);
              closeForm();
            } catch {
              // The dialog raised by CategoriesContext is the user-facing feedback.
            }
          },
        },
      ],
    );
  }, [formEditingCategory, deleteCategory, closeForm, t, showDialog]);

  const slidePickerIn = useAfterCommit(() => {
    Animated.timing(pickerSlideAnim, {
      toValue: 0,
      duration: motionDuration(220),
      easing: Easing.out(Easing.cubic),
      useNativeDriver: true,
    }).start();
  });
  const handleOpenPicker = useCallback((pickerKey) => {
    pickerSlideAnim.setValue(Dimensions.get('window').width);
    setActivePicker(pickerKey);
    slidePickerIn();
  }, [pickerSlideAnim, slidePickerIn]);

  const potentialParents = useMemo(() => {
    // Exclude the edited category AND all of its descendants — picking a
    // descendant as parent creates a cycle, which detaches the subtree from the
    // root grid and hangs every descendant walk (getAllDescendants, category paths).
    const excludedIds = new Set();
    if (formEditingCategory?.id) {
      excludedIds.add(formEditingCategory.id);
      const queue = [formEditingCategory.id];
      while (queue.length > 0) {
        const parentId = queue.shift();
        categories.forEach(c => {
          if (c.parentId === parentId && !excludedIds.has(c.id)) {
            excludedIds.add(c.id);
            queue.push(c.id);
          }
        });
      }
    }
    return categories.filter(c => {
      const catType = c.category_type || c.categoryType;
      return catType === formValues.category_type && !excludedIds.has(c.id) && !c.isShadow;
    });
  }, [categories, formValues.category_type, formEditingCategory]);

  const getParentName = useCallback((parentId) => {
    if (!parentId) return t('none');
    const parent = categories.find(c => c.id === parentId);
    return parent ? (parent.nameKey ? t(parent.nameKey) : parent.name) : t('none');
  }, [categories, t]);

  const hasChildren = useMemo(() => {
    if (!formEditingCategory?.id) return false;
    return categories.some(cat => cat.parentId === formEditingCategory.id);
  }, [formEditingCategory, categories]);

  // Operations booked to the category being edited. Its expense/income type is
  // locked while it has any (or any subcategory): switching only this row left
  // the children unreachable in every picker and the operations of the other
  // type. Unknown (null) until counted, and treated as in use meanwhile.
  const [editingUsageCount, setEditingUsageCount] = useState(null);
  useEffect(() => {
    const id = formEditingCategory?.id;
    if (!id) {
      setEditingUsageCount(null);
      return undefined;
    }
    let cancelled = false;
    setEditingUsageCount(null);
    countCategoryUsage(id)
      .then(count => { if (!cancelled) setEditingUsageCount(count); })
      .catch(() => { if (!cancelled) setEditingUsageCount(null); });
    return () => { cancelled = true; };
  }, [formEditingCategory]);
  const categoryTypeLocked = !formIsNew && (hasChildren || editingUsageCount !== 0);

  const CATEGORY_TYPES = useMemo(() => [
    { key: 'expense', label: t('expense') },
    { key: 'income', label: t('income') },
  ], [t]);

  const TYPE_OPTIONS = useMemo(() => [
    { key: 'folder', label: t('folder') },
    { key: 'entry', label: t('entry') },
  ], [t]);

  const pickerTitle = activePicker === 'type'
    ? t('select_type')
    : activePicker === 'categoryType'
      ? t('category_type')
      : t('parent_category');

  const gridCategories = useMemo(() => {
    const visible = categories.filter(c => !c.isShadow);
    return visible.filter(c => (gridParentId === null ? !c.parentId : c.parentId === gridParentId));
  }, [categories, gridParentId]);

  const gridParentCategory = useMemo(() => {
    if (gridParentId === null) return null;
    return categories.find(c => c.id === gridParentId) || null;
  }, [categories, gridParentId]);

  const handleEditCategory = useCallback((category) => {
    openForm(category);
  }, [openForm]);

  const handleCategoryLongPress = useCallback((category) => {
    const categoryName = category.nameKey ? t(category.nameKey) : category.name;

    showDialog(
      categoryName,
      t('select_action'),
      [
        {
          text: t('edit_category'),
          onPress: () => handleEditCategory(category),
        },
        {
          text: t('cancel'),
          style: 'cancel',
        },
      ],
    );
  }, [t, handleEditCategory, showDialog]);

  const handleGridCellPress = useCallback((category) => {
    const hasChildItems = getChildren(category.id).filter(c => !c.isShadow).length > 0;
    if (hasChildItems) {
      setGridParentId(category.id);
    } else {
      handleEditCategory(category);
    }
  }, [getChildren, handleEditCategory]);

  const renderGridCell = useCallback(({ item: category }) => {
    const categoryType = category.category_type || category.categoryType || 'expense';
    const iconColor = categoryType === 'income' ? colors.income : colors.expense;
    const name = category.nameKey ? t(category.nameKey) : category.name;
    const hasChildItems = getChildren(category.id).filter(c => !c.isShadow).length > 0;

    return (
      <Tappable
        style={[styles.gridCell, { width: gridCellWidth, backgroundColor: iconColor + '22', borderColor: colors.border }]}
        onPress={() => handleGridCellPress(category)}
        onLongPress={() => handleCategoryLongPress(category)}
        accessibilityRole="button"
        accessibilityLabel={`${name} ${t('category')}`}
      >
        <Icon name={category.icon} size={28} color={colors.text} accessible={false} />
        <Text style={[styles.gridCellName, { color: colors.text }]} numberOfLines={2}>
          {name}
        </Text>
        {hasChildItems && (
          <View style={styles.folderBadge}>
            <Icon name="folder-outline" size={12} color={colors.mutedText} accessible={false} />
          </View>
        )}
      </Tappable>
    );
  }, [colors, t, getChildren, handleGridCellPress, handleCategoryLongPress, gridCellWidth]);

  // Report internal back capability to an embedding parent (the Settings subpanel)
  // so a swipe / hardware-back pops one level here (picker → form → subcategory
  // grid) before the parent closes the whole panel.
  const internalCanGoBack =
    iconPickerVisible || activePicker !== null || activePanel === 'form' || gridParentId !== null;

  const internalGoBack = useCallback(() => {
    if (iconPickerVisible) { setIconPickerVisible(false); return; }
    if (activePicker !== null) { handleClosePicker(); return; }
    if (activePanel === 'form') { handleCancelForm(); return; }
    if (gridParentId !== null) { setGridParentId(null); return; }
  }, [iconPickerVisible, activePicker, activePanel, gridParentId, handleClosePicker, handleCancelForm]);

  useEffect(() => {
    onBackStateChange?.(internalCanGoBack ? internalGoBack : null);
  }, [internalCanGoBack, internalGoBack, onBackStateChange]);

  useEffect(() => () => onBackStateChange?.(null), [onBackStateChange]);

  useEffect(() => { onUnsavedChange?.(formDirty); }, [formDirty, onUnsavedChange]);

  // The form fills the screen and has its own Cancel / Save, so the bottom tab
  // bar steps aside while it is open.
  useHideTabBar(activePanel === 'form');

  if (loading) {
    return <LoadingView message={t('loading_categories') || 'Loading categories...'} />;
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {/* Layer 1: the category list, which lies still under the form */}
      <View
        style={styles.listLayer}
        pointerEvents={activePanel === 'form' ? 'none' : 'auto'}
        importantForAccessibility={activePanel === 'form' ? 'no-hide-descendants' : 'auto'}
      >
        {gridParentId !== null && (
          <View style={[styles.toggleBar, { borderBottomColor: colors.border }]}>
            <Tappable
              onPress={() => setGridParentId(null)}
              style={styles.backButton}
              hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
              accessibilityRole="button"
              accessibilityLabel={t('back_to_all_categories')}
            >
              <Icon name="chevron-left" size={18} color={colors.primaryStrong} />
              <Text style={[styles.backLabel, { color: colors.primaryStrong }]}>
                {gridParentCategory?.nameKey ? t(gridParentCategory.nameKey) : gridParentCategory?.name}
              </Text>
            </Tappable>
          </View>
        )}

        <FlatList
          data={gridCategories}
          renderItem={renderGridCell}
          keyExtractor={item => item.id}
          numColumns={3}
          columnWrapperStyle={styles.gridRow}
          ListEmptyComponent={
            <EmptyState icon="shape-outline" message={t('no_categories')} />
          }
          contentContainerStyle={gridCategories.length === 0 ? styles.emptyList : styles.gridContent}
          windowSize={10}
          removeClippedSubviews={true}
        />

        <TabBarFade />

        <AddFAB
          testID="categories-add-fab"
          onPress={() => openForm(null)}
          accessibilityLabel={t('add_category')}
          accessibilityHint={t('add_category_hint') || 'Opens form to create a new category'}
        />
      </View>

      {/* Layer 2: Form panel (slides in from right) */}
      {activePanel === 'form' && (
        <FormPanel gesture={formGesture} slideStyle={formSlideStyle} backgroundColor={colors.background}>
          {/* Form header */}
          <View style={[styles.formPanelHeader, { borderBottomColor: colors.border }]}>
            <IconButton name="arrow-left" label={t('back')} color={colors.text} onPress={handleCancelForm} />
            <Text accessibilityRole="header" style={[styles.formPanelTitle, { color: colors.text }]}>
              {formIsNew ? (t('add_category') || 'New Category') : (t('edit_category') || 'Edit Category')}
            </Text>
            {!formIsNew ? (
              <IconButton
                name="trash-can-outline"
                label={t('delete_category')}
                color={colors.destructive}
                onPress={handleDelete}
              />
            ) : (
              <View style={styles.formPanelSpacer} />
            )}
          </View>

          {/* Form body */}
          <FormScrollView style={styles.formPanelScroll} contentContainerStyle={styles.formPanelScrollContent}>
            {/* Name */}
            <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
              {t('category_name') || 'Name'}
            </Text>
            <PaperTextInput
              mode="outlined"
              value={formValues.name}
              onChangeText={text => setFormValues(v => ({ ...v, name: text }))}
              placeholder={t('category_name')}
              accessibilityLabel={t('category_name') || 'Name'}
              returnKeyType="done"
              onSubmitEditing={Keyboard.dismiss}
              theme={paperInputTheme}
              style={modalSharedStyles.textInput}
            />

            {/* Type (Folder / Entry) */}
            <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
              {t('select_type') || 'Type'}
            </Text>
            <TouchableRipple
              style={[modalSharedStyles.pickerRow, { borderColor: colors.border, backgroundColor: colors.card }]}
              onPress={() => handleOpenPicker('type')}
              rippleColor="rgba(0,0,0,0.05)"
              borderless={false}
            >
              <View style={modalSharedStyles.pickerRowInner}>
                <Text style={[modalSharedStyles.pickerRowValue, { color: colors.text }]}>
                  {TYPE_OPTIONS.find(to => to.key === formValues.type)?.label}
                </Text>
                <Icon name="chevron-right" size={22} color={colors.mutedText} />
              </View>
            </TouchableRipple>

            {/* Category Type (Income / Expense) */}
            <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
              {t('category_type') || 'Category Type'}
            </Text>
            <TouchableRipple
              style={[modalSharedStyles.pickerRow, { borderColor: colors.border, backgroundColor: colors.card }]}
              onPress={() => handleOpenPicker('categoryType')}
              rippleColor="rgba(0,0,0,0.05)"
              borderless={false}
            >
              <View style={modalSharedStyles.pickerRowInner}>
                <Text style={[modalSharedStyles.pickerRowValue, { color: colors.text }]}>
                  {CATEGORY_TYPES.find(ct => ct.key === formValues.category_type)?.label}
                </Text>
                <Icon name="chevron-right" size={22} color={colors.mutedText} />
              </View>
            </TouchableRipple>

            {/* Parent Category */}
            <Text style={[modalSharedStyles.fieldLabel, { color: colors.mutedText }]}>
              {t('parent_category') || 'Parent'}
            </Text>
            <TouchableRipple
              style={[modalSharedStyles.pickerRow, { borderColor: colors.border, backgroundColor: colors.card }]}
              onPress={() => handleOpenPicker('parent')}
              rippleColor="rgba(0,0,0,0.05)"
              borderless={false}
            >
              <View style={modalSharedStyles.pickerRowInner}>
                <Text style={[modalSharedStyles.pickerRowValue, { color: colors.text }]}>
                  {getParentName(formValues.parentId)}
                </Text>
                <Icon name="chevron-right" size={22} color={colors.mutedText} />
              </View>
            </TouchableRipple>

            {/* Icon picker button */}
            <Tappable
              testID="category-icon-picker"
              accessibilityRole="button"
              style={[styles.iconPickerButton, { backgroundColor: colors.inputBackground, borderColor: colors.inputBorder || colors.border }]}
              onPress={() => setIconPickerVisible(true)}
            >
              <Icon name={formValues.icon || 'folder'} size={32} color={colors.text} />
              <Text style={[styles.iconPickerText, { color: colors.mutedText }]}>
                {t('select_icon')}
              </Text>
            </Tappable>

            {formErrors.general && (
              <Text style={[styles.errorText, { color: colors.destructive }]}>{formErrors.general}</Text>
            )}
          </FormScrollView>

          {/* Form footer. The tab bar is hidden while the form is open
              (useHideTabBar), so only the safe-area inset is kept clear below. */}
          <View style={[styles.formPanelFooter, { borderTopColor: colors.border, paddingBottom: insets.bottom + SPACING.md }]}>
            <Tappable
              onPress={saving ? undefined : handleCancelForm}
              disabled={saving}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving }}
              style={[styles.formFooterBtn, { borderColor: colors.border }, saving && styles.formFooterBtnDisabled]}
            >
              <Text style={themed.cancelButtonText}>{t('cancel') || 'Cancel'}</Text>
            </Tappable>
            <Tappable
              onPress={saving ? undefined : handleSave}
              disabled={saving}
              accessibilityRole="button"
              accessibilityState={{ disabled: saving, busy: saving }}
              style={[styles.formFooterBtn, styles.formFooterBtnPrimary, { backgroundColor: colors.primaryFill }, saving && styles.formFooterBtnDisabled]}
            >
              <Text style={themed.saveButtonText}>{t('save') || 'Save'}</Text>
            </Tappable>
          </View>

          {/* Inline picker panel — slides in from right within the form */}
          {activePicker && (
            <Animated.View
              style={[
                styles.pickerPanel,
                { backgroundColor: colors.card, transform: [{ translateX: pickerSlideAnim }] },
              ]}
            >
              <View style={[styles.pickerPanelHeader, { borderBottomColor: colors.border }]}>
                <IconButton
                  testID="picker-back-button"
                  name="arrow-left"
                  label={t('back')}
                  color={colors.text}
                  box={32}
                  onPress={handleClosePicker}
                />
                <Text accessibilityRole="header" style={[styles.pickerPanelTitle, { color: colors.text }]}>
                  {pickerTitle}
                </Text>
              </View>

              {activePicker === 'type' && (
                <FlatList
                  data={TYPE_OPTIONS}
                  keyExtractor={item => item.key}
                  renderItem={({ item }) => {
                    const isDisabled = !formIsNew && hasChildren && item.key === 'entry';
                    return (
                      <Tappable
                        onPress={() => {
                          if (isDisabled) {
                            showDialog(
                              t('error'),
                              t('cannot_change_to_entry_with_children') || 'Cannot change to entry type while category has subcategories',
                              [{ text: t('ok') }],
                            );
                            return;
                          }
                          setFormValues(v => ({ ...v, type: item.key }));
                          handleClosePicker();
                        }}
                        accessibilityRole="button"
                        accessibilityHint={isDisabled ? t('cannot_change_to_entry_with_children') : undefined}
                        style={[
                          styles.pickerOption,
                          { borderColor: colors.border },
                          isDisabled && styles.disabledOption,
                        ]}
                      >
                        <Text style={[themed.pickerItemText, isDisabled && { color: colors.mutedText }]}>
                          {item.label}{isDisabled && ' ⚠️'}
                        </Text>
                      </Tappable>
                    );
                  }}
                />
              )}

              {activePicker === 'categoryType' && (
                <FlatList
                  data={CATEGORY_TYPES}
                  keyExtractor={item => item.key}
                  renderItem={({ item }) => {
                    const originalType = formEditingCategory
                      ? (formEditingCategory.category_type || formEditingCategory.categoryType)
                      : null;
                    const isDisabled = categoryTypeLocked && item.key !== originalType;
                    return (
                      <Tappable
                        testID={`category-type-option-${item.key}`}
                        onPress={() => {
                          if (isDisabled) {
                            showDialog(
                              t('error'),
                              t('cannot_change_category_type_in_use') || 'Cannot change the type of a category that has subcategories or operations',
                              [{ text: t('ok') }],
                            );
                            return;
                          }
                          setFormValues(v => ({ ...v, category_type: item.key, parentId: null }));
                          handleClosePicker();
                        }}
                        accessibilityRole="button"
                        accessibilityHint={isDisabled ? t('cannot_change_category_type_in_use') : undefined}
                        style={[
                          styles.pickerOption,
                          { borderColor: colors.border },
                          isDisabled && styles.disabledOption,
                        ]}
                      >
                        <Text style={[themed.pickerItemText, isDisabled && { color: colors.mutedText }]}>
                          {item.label}{isDisabled && ' ⚠️'}
                        </Text>
                      </Tappable>
                    );
                  }}
                />
              )}

              {activePicker === 'parent' && (
                <FlatList
                  data={[{ id: null, name: t('none'), icon: 'folder-outline' }, ...potentialParents]}
                  keyExtractor={item => item.id || 'none'}
                  renderItem={({ item }) => (
                    <Tappable
                      onPress={() => {
                        setFormValues(v => ({ ...v, parentId: item.id }));
                        handleClosePicker();
                      }}
                      accessibilityRole="button"
                      style={[styles.pickerOption, { borderColor: colors.border }]}
                    >
                      <View style={styles.parentOption}>
                        <Icon name={item.icon || 'folder'} size={24} color={colors.text} />
                        <Text style={themed.parentText}>
                          {item.nameKey ? t(item.nameKey) : item.name}
                        </Text>
                      </View>
                    </Tappable>
                  )}
                />
              )}
            </Animated.View>
          )}
        </FormPanel>
      )}

      {/* Icon Picker — rendered outside the form panel so it can cover everything */}
      <IconPicker
        visible={iconPickerVisible}
        onClose={() => setIconPickerVisible(false)}
        onSelect={(icon) => setFormValues(v => ({ ...v, icon }))}
        selectedIcon={formValues.icon}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  // Grid / list layer
  backButton: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 2,
  },
  backLabel: {
    fontSize: FONT_SIZE.md,
    fontWeight: '500',
  },
  container: {
    flex: 1,
    paddingTop: TOP_CONTENT_SPACING,
  },
  disabledOption: {
    opacity: 0.5,
  },
  emptyList: {
    flex: 1,
  },
  errorText: {
    fontSize: FONT_SIZE.sm,
    marginBottom: SPACING.sm,
  },
  folderBadge: {
    position: 'absolute',
    right: 4,
    top: 4,
  },
  // Form footer buttons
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
  // Form panel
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
  // Stands in for the delete button of a new category, so the title stays centred.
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
  gridCell: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1,
    gap: SPACING.sm,
    margin: SPACING.xs,
    padding: SPACING.md,
    position: 'relative',
  },
  gridCellName: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '500',
    textAlign: 'center',
  },
  gridContent: {
    padding: SPACING.sm,
    paddingBottom: 180,
  },
  gridRow: {
    justifyContent: 'flex-start',
  },
  iconPickerButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.sm,
    borderWidth: 1,
    flexDirection: 'row',
    marginBottom: SPACING.sm,
    marginTop: SPACING.sm,
    padding: SPACING.md,
  },
  iconPickerText: {
    marginLeft: SPACING.md,
  },
  listLayer: {
    flex: 1,
  },
  parentOption: {
    alignItems: 'center',
    flexDirection: 'row',
  },
  pickerOption: {
    borderBottomWidth: 1,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.md,
  },
  pickerPanel: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  pickerPanelHeader: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    gap: SPACING.md,
    paddingHorizontal: SPACING.lg,
    paddingVertical: SPACING.md,
  },
  pickerPanelTitle: {
    fontSize: 17,
    fontWeight: '600',
  },
  toggleBar: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
});

CategoriesScreen.propTypes = {
  onBackStateChange: PropTypes.func,
  // Told whether the open form holds unsaved input.
  onUnsavedChange: PropTypes.func,
};

export default CategoriesScreen;
