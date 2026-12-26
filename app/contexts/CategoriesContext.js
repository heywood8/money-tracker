import React, { createContext, useContext, useState, useEffect, useCallback, useMemo } from 'react';
import PropTypes from 'prop-types';
import uuid from 'react-native-uuid';
import defaultCategories from '../defaults/defaultCategories.json';
import * as CategoriesDB from '../services/CategoriesDB';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { useLocalization } from './LocalizationContext';
import { useDialog } from './DialogContext';

const CategoriesContext = createContext();

/**
 * Bring a category into the shape the DB layer loads (`mapCategoryFields`):
 * camelCase `categoryType` / `parentId`, no snake_case twins.
 *
 * The Categories screen edits a form that carries `category_type`, while every
 * picker filters on `categoryType`. Put into state as-is, a new category had no
 * `categoryType` and never showed up in an operation picker until a reload, and
 * an edited one kept its old `categoryType` next to the new `category_type`.
 * When both are present the snake_case one is the edit (it wins in the DB too).
 *
 * @param {Object} category
 * @returns {Object}
 */
const toStateCategory = (category) => {
  const { category_type: snakeType, parent_id: snakeParentId, ...rest } = category;
  return {
    ...rest,
    categoryType: snakeType || rest.categoryType || 'expense',
    parentId: rest.parentId !== undefined ? rest.parentId : (snakeParentId ?? null),
  };
};

export const useCategories = () => {
  const context = useContext(CategoriesContext);
  if (!context) {
    throw new Error('useCategories must be used within a CategoriesProvider');
  }
  return context;
};

export const CategoriesProvider = ({ children }) => {
  const { showDialog } = useDialog();
  const { isFirstLaunch, language, t } = useLocalization();
  const [categories, setCategories] = useState([]);
  const [expandedIds, setExpandedIds] = useState(new Set());
  const [loading, setLoading] = useState(true);
  const [dataLoaded, setDataLoaded] = useState(false);
  const [saveError, setSaveError] = useState(null);

  // Reload categories from database.
  //
  // `initializeIfEmpty` must be false during the first launch. Default category
  // names are baked in at insert time (there is no nameKey column on the row), so
  // seeding an empty table while the user can still change the language would
  // permanently write names that a later change cannot translate.
  // `services/firstRun.js` creates them once the language is settled.
  const reloadCategories = useCallback(async (language = 'en', { initializeIfEmpty = true } = {}) => {
    try {
      setLoading(true);
      // Load all categories including shadow categories for display purposes
      // Shadow categories will be filtered out in UI components that allow category selection
      const categoriesData = await CategoriesDB.getAllCategories(true);

      if (categoriesData.length === 0 && !initializeIfEmpty) {
        // The mount effect re-runs with the chosen language as soon as
        // isFirstLaunch flips to false, and would seed the defaults then.
        console.log('Skipping default category initialization - first launch in progress');
        setCategories([]);
        return;
      }

      if (categoriesData.length === 0) {
        // Initialize with default categories in the specified language
        console.log(`Initializing default categories in ${language}...`);
        await CategoriesDB.initializeDefaultCategories(language);

        // Reload to get the newly created categories (including shadow ones)
        const newCategories = await CategoriesDB.getAllCategories(true);
        setCategories(newCategories);
      } else {
        setCategories(categoriesData);
      }
      setDataLoaded(true);
    } catch (error) {
      console.error('Failed to reload categories:', error);
      setCategories(defaultCategories);
    } finally {
      setLoading(false);
    }
  }, []);

  // Load categories from SQLite on mount
  // But skip if it's first launch - they are created when it is done
  useEffect(() => {
    if (!isFirstLaunch) {
      console.debug('Loading categories on mount with language:', language);
      reloadCategories(language);
    } else {
      console.log('Skipping initial category load - first launch detected');
      setLoading(false);
    }
  }, [isFirstLaunch, language, reloadCategories]);

  // Listen for reload events
  useEffect(() => {
    const unsubscribe = appEvents.on(EVENTS.RELOAD_ALL, () => {
      console.debug('Reloading categories due to RELOAD_ALL event with language:', language);
      // RELOAD_ALL also comes at the end of a database reset, by when the first
      // launch is on screen again. Load only in that window - never initialize.
      reloadCategories(language, { initializeIfEmpty: !isFirstLaunch });
    });

    return unsubscribe;
  }, [isFirstLaunch, language, reloadCategories]);

  // Listen for DATABASE_RESET event to clear categories
  useEffect(() => {
    const unsubscribe = appEvents.on(EVENTS.DATABASE_RESET, () => {
      console.log('CategoriesContext: Database reset detected, clearing categories');
      // Clear categories so they can be re-initialized with the selected language
      setCategories([]);
      setDataLoaded(false);
    });

    return unsubscribe;
  }, []);

  const addCategory = useCallback(async (category) => {
    try {
      const newCategory = {
        ...category,
        id: uuid.v4(),
      };

      await CategoriesDB.createCategory(newCategory);
      const stored = toStateCategory({
        createdAt: new Date().toISOString(),
        isShadow: false,
        ...newCategory,
      });
      setCategories(cats => [...cats, stored]);
      setSaveError(null);
      return stored;
    } catch (error) {
      console.error('Failed to add category:', error);
      setSaveError(error.message);
      showDialog(
        t('error'),
        t('failed_to_create_category'),
        [{ text: t('ok') }],
      );
      throw error;
    }
  }, [showDialog, t]);

  const updateCategory = useCallback(async (id, updates) => {
    try {
      await CategoriesDB.updateCategory(id, updates);
      setCategories(cats =>
        cats.map(cat => (cat.id === id ? toStateCategory({ ...cat, ...updates }) : cat)),
      );
      setSaveError(null);
    } catch (error) {
      console.error('Failed to update category:', error);
      setSaveError(error.message);
      showDialog(
        t('error'),
        t('failed_to_update_category'),
        [{ text: t('ok') }],
      );
      throw error;
    }
  }, [showDialog, t]);

  const deleteCategory = useCallback(async (id) => {
    try {
      // SQLite will handle cascade deletion of children via foreign keys
      await CategoriesDB.deleteCategory(id);

      // Update local state to remove deleted category and its children
      setCategories(cats => {
        const toDelete = new Set([id]);

        // Find all descendants recursively
        const findDescendants = (parentId) => {
          cats.forEach(cat => {
            if (cat.parentId === parentId) {
              toDelete.add(cat.id);
              findDescendants(cat.id);
            }
          });
        };

        findDescendants(id);

        return cats.filter(cat => !toDelete.has(cat.id));
      });
      setSaveError(null);
    } catch (error) {
      console.error('Failed to delete category:', error);
      setSaveError(error.message);

      // Surface the specific, actionable reason from the DB layer instead of a
      // generic "failed to delete" (QoL-4). t() has no interpolation, so the
      // count is substituted into a {count} placeholder here.
      let message;
      if (error.code === 'CATEGORY_HAS_CHILDREN') {
        message = t('delete_category_error_has_children').replace('{count}', String(error.count));
      } else if (error.code === 'CATEGORY_HAS_OPERATIONS') {
        message = t('delete_category_error_has_operations').replace('{count}', String(error.count));
      } else {
        message = t('delete_category_error_generic');
      }

      showDialog(t('error'), message, [{ text: t('ok') }]);
      throw error;
    }
  }, [showDialog, t]);

  const toggleExpanded = useCallback((id) => {
    setExpandedIds(prev => {
      const newSet = new Set(prev);
      if (newSet.has(id)) {
        newSet.delete(id);
      } else {
        newSet.add(id);
      }
      return newSet;
    });
  }, []);

  const getChildren = useCallback((parentId) => {
    return categories.filter(cat => cat.parentId === parentId);
  }, [categories]);

  const getCategoryPath = useCallback((categoryId) => {
    const path = [];
    let current = categories.find(cat => cat.id === categoryId);

    while (current) {
      path.unshift(current);
      current = categories.find(cat => cat.id === current.parentId);
    }

    return path;
  }, [categories]);

  const validateCategory = useCallback((category, t = (key) => key) => {
    if (!category.name || category.name.trim() === '') {
      return t('category_name_required') || 'Category name is required';
    }
    if (!category.category_type && !category.categoryType) {
      return t('category_type_required') || 'Category type (expense/income) is required';
    }
    if (!category.icon) {
      return t('icon_required') || 'Icon is required';
    }
    return null;
  }, []);

  const value = useMemo(() => ({
    categories,
    loading,
    expandedIds,
    addCategory,
    updateCategory,
    deleteCategory,
    toggleExpanded,
    getChildren,
    getCategoryPath,
    validateCategory,
    reloadCategories,
    saveError,
  }), [
    categories,
    loading,
    expandedIds,
    addCategory,
    updateCategory,
    deleteCategory,
    toggleExpanded,
    getChildren,
    getCategoryPath,
    validateCategory,
    reloadCategories,
    saveError,
  ]);

  return (
    <CategoriesContext.Provider value={value}>
      {children}
    </CategoriesContext.Provider>
  );
};

CategoriesProvider.propTypes = {
  children: PropTypes.node,
};
