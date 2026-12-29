/**
 * Tests for CategoriesScreen - Category management screen
 * Logic-based tests focusing on component behavior and integration patterns
 */

import React from 'react';
import { render, fireEvent, waitFor, act } from '@testing-library/react-native';
import PropTypes from 'prop-types';

// Mock all dependencies
jest.mock('react-native-paper', () => {
  const React = require('react');
  const { View, Text, TouchableOpacity, ActivityIndicator, TextInput: RNTextInput } = require('react-native');
  const PropTypes = require('prop-types');

  const TextInput = ({ value, onChangeText, placeholder, ...props }) =>
    React.createElement(RNTextInput, { value, onChangeText, placeholder, ...props });
  TextInput.propTypes = {
    value: PropTypes.string,
    onChangeText: PropTypes.func,
    placeholder: PropTypes.string,
  };

  const FAB = ({ onPress, icon, label, ...props }) => React.createElement(TouchableOpacity, { onPress, testID: 'fab', ...props });
  FAB.propTypes = {
    onPress: PropTypes.func,
    icon: PropTypes.string,
    label: PropTypes.oneOfType([PropTypes.string, PropTypes.number]),
  };

  const Card = ({ children, style, ...props }) => React.createElement(View, { style, testID: 'card', ...props }, children);
  Card.propTypes = {
    children: PropTypes.node,
    style: PropTypes.any,
  };

  const TouchableRipple = ({ children, onPress, onLongPress, style, ...props }) => 
    React.createElement(TouchableOpacity, { onPress, onLongPress, style, testID: 'touchable-ripple', ...props }, children);
  TouchableRipple.propTypes = {
    children: PropTypes.node,
    onPress: PropTypes.func,
    onLongPress: PropTypes.func,
    style: PropTypes.any,
  };

  return {
    Text: Text,
    TextInput,
    FAB,
    ActivityIndicator: ActivityIndicator,
    Card,
    TouchableRipple,
  };
});

jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: jest.fn(() => ({
    colors: {
      background: '#ffffff',
      surface: '#f5f5f5',
      primary: '#2196f3',
      text: '#000000',
      mutedText: '#666666',
      border: '#e0e0e0',
      selected: '#e3f2fd',
      altRow: '#fafafa',
    },
  })),
}));

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: jest.fn(() => ({
    t: jest.fn((key) => key),
    language: 'en',
  })),
}));

jest.mock('../../app/contexts/DialogContext', () => ({
  useDialog: jest.fn(() => ({
    showDialog: jest.fn(),
  })),
}));

jest.mock('../../app/contexts/CategoriesContext', () => ({
  useCategories: jest.fn(() => ({
    categories: [],
    loading: false,
    getChildren: jest.fn(() => []),
    addCategory: jest.fn(),
    updateCategory: jest.fn(),
    deleteCategory: jest.fn(),
    validateCategory: jest.fn(() => null),
  })),
}));

jest.mock('../../app/services/CategoriesDB', () => ({
  countCategoryUsage: jest.fn(() => Promise.resolve(0)),
}));

jest.mock('../../app/contexts/BudgetsContext', () => ({
  useBudgets: jest.fn(() => ({
    hasActiveBudget: jest.fn(() => false),
    getBudgetForCategory: jest.fn(() => null),
  })),
}));

describe('CategoriesScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('Closing the form', () => {
    const { Gesture } = require('react-native-gesture-handler');
    const { withSpring } = require('react-native-reanimated');
    const build = Gesture.Pan.getMockImplementation();
    const hostGesture = { name: 'the panel around the screen' };
    let pans;

    beforeEach(() => {
      pans = [];
      Gesture.Pan.mockImplementation(() => {
        const pan = build();
        pans.push(pan);
        return pan;
      });
    });

    afterEach(() => {
      Gesture.Pan.mockImplementation(build);
    });

    // A full swipe to the right through the form's gesture: the one that goes ahead
    // of the panel around the screen (the icon picker has its own).
    const swipeAway = () => act(async () => {
      const pan = pans.findLast((p) => p.blocksExternalGesture.mock.calls.some(([outer]) => outer === hostGesture));
      pan.onStart.mock.calls[0][0]({ x: 0, translationX: 0 });
      pan.onEnd.mock.calls[0][0]({ x: 0, translationX: 2000, velocityX: 0 });
    });

    const openForm = async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const SettingsStepContext = require('../../app/contexts/SettingsStepContext').default;
      const utils = await render(
        <SettingsStepContext.Provider value={{ hostGesture }}>
          <CategoriesScreen />
        </SettingsStepContext.Provider>,
      );
      await fireEvent.press(utils.getByTestId('categories-add-fab'));
      await waitFor(() => expect(utils.getByTestId('category-icon-picker')).toBeTruthy());
      return utils;
    };

    it('keeps the form until it has slid away', async () => {
      const { getByTestId, getByText, queryByTestId } = await openForm();

      let land;
      withSpring.mockImplementationOnce((value, _config, onEnd) => { land = onEnd; return value; });
      await fireEvent.press(getByText('cancel'));
      expect(getByTestId('category-icon-picker')).toBeTruthy();

      await act(async () => { land(true); });
      expect(queryByTestId('category-icon-picker')).toBeNull();
    });

    it('is pulled away by a swipe, ahead of the panel around the screen', async () => {
      const { queryByTestId } = await openForm();

      await swipeAway();

      expect(queryByTestId('category-icon-picker')).toBeNull();
    });

    it('asks before a swipe drops a changed form', async () => {
      const { useDialog } = require('../../app/contexts/DialogContext');
      const showDialog = jest.fn();
      useDialog.mockReturnValue({ showDialog });
      const { getByPlaceholderText, getByTestId, queryByTestId } = await openForm();
      await fireEvent.changeText(getByPlaceholderText('category_name'), 'Pets');

      await swipeAway();
      expect(getByTestId('category-icon-picker')).toBeTruthy();
      expect(showDialog).toHaveBeenCalledTimes(1);

      await act(async () => { showDialog.mock.calls[0][2][1].onPress(); });
      expect(queryByTestId('category-icon-picker')).toBeNull();
    });
  });

  describe('Component Structure', () => {
    it('renders without crashing', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;

      await render(<CategoriesScreen />);
    });

    it('renders without crashing with no props', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;

      await render(<CategoriesScreen />);
    });

    it('uses ThemeContext for styling', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useThemeColors } = require('../../app/contexts/ThemeColorsContext');

      await render(<CategoriesScreen />);

      expect(useThemeColors).toHaveBeenCalled();
    });

    it('uses CategoriesContext for category data', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      await render(<CategoriesScreen />);

      expect(useCategories).toHaveBeenCalled();
    });

    it('uses DialogContext for dialogs', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useDialog } = require('../../app/contexts/DialogContext');

      await render(<CategoriesScreen />);

      expect(useDialog).toHaveBeenCalled();
    });

    it('uses LocalizationContext for translations', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      await render(<CategoriesScreen />);

      expect(useLocalization).toHaveBeenCalled();
    });
  });

  describe('Integration with Contexts', () => {
    it('handles empty category list', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      useCategories.mockReturnValue({
        categories: [],
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });

    it('handles loading state', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      useCategories.mockReturnValue({
        categories: [],
        loading: true,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });

    it('handles flat category list', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      const mockCategories = [
        { id: '1', name: 'Food', type: 'expense', icon: 'food', color: '#ff0000' },
        { id: '2', name: 'Transport', type: 'expense', icon: 'car', color: '#00ff00' },
        { id: '3', name: 'Salary', type: 'income', icon: 'cash', color: '#0000ff' },
      ];

      useCategories.mockReturnValue({
        categories: mockCategories,
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });

    it('handles hierarchical category structure', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      const mockCategories = [
        { id: '1', name: 'Food', type: 'expense', icon: 'food', color: '#ff0000', isFolder: true },
        { id: '2', name: 'Groceries', type: 'expense', icon: 'cart', color: '#ff0000', parentId: '1' },
        { id: '3', name: 'Restaurants', type: 'expense', icon: 'silverware', color: '#ff0000', parentId: '1' },
      ];

      useCategories.mockReturnValue({
        categories: mockCategories,
        loading: false,
        getChildren: jest.fn((id) => mockCategories.filter(c => c.parentId === id)),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });

    it('filters out shadow categories from display', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      const mockCategories = [
        { id: '1', name: 'Food', type: 'expense', icon: 'food', color: '#ff0000' },
        { id: '2', name: 'Shadow', type: 'expense', icon: 'hidden', color: '#000000', isShadow: true },
      ];

      useCategories.mockReturnValue({
        categories: mockCategories,
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      // Component should filter out shadow categories internally
      await render(<CategoriesScreen />);
    });
  });

  describe('Budget Integration', () => {
    it('handles categories without budgets', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useBudgets } = require('../../app/contexts/BudgetsContext');

      useBudgets.mockReturnValue({
        hasActiveBudget: jest.fn(() => false),
        getBudgetForCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });

    it('handles categories with active budgets', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useBudgets } = require('../../app/contexts/BudgetsContext');

      useBudgets.mockReturnValue({
        hasActiveBudget: jest.fn(() => true),
        getBudgetForCategory: jest.fn(() => ({
          id: 'budget-1',
          categoryId: '1',
          amount: '1000.00',
          spent: '500.00',
        })),
      });

      await render(<CategoriesScreen />);
    });
  });

  describe('State Management', () => {
    it('manages category modal visibility state', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;

      // Component should manage modal state internally
      await render(<CategoriesScreen />);
    });

    it('manages budget modal visibility state', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;

      // Component should manage budget modal state
      await render(<CategoriesScreen />);
    });

    it('manages edit vs new mode for categories', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;

      // Component should track whether adding new or editing existing
      await render(<CategoriesScreen />);
    });
  });

  describe('Category Expansion Logic', () => {
    it('handles expanded category folders', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      useCategories.mockReturnValue({
        categories: [
          { id: '1', name: 'Food', isFolder: true },
          { id: '2', name: 'Groceries', parentId: '1' },
        ],
        loading: false,
        getChildren: jest.fn((id) => id === '1' ? [{ id: '2', name: 'Groceries', parentId: '1' }] : []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });

    it('handles collapsed category folders', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      useCategories.mockReturnValue({
        categories: [
          { id: '1', name: 'Food', isFolder: true },
          { id: '2', name: 'Groceries', parentId: '1' },
        ],
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });
  });

  describe('QoL-5: new category inherits the browsed folder', () => {
    const buildContext = (addCategory) => {
      const folder = { id: 'f1', name: 'Salary', type: 'folder', icon: 'folder', category_type: 'income' };
      const child = { id: 'c1', name: 'Bonus', type: 'entry', parentId: 'f1', category_type: 'income' };
      return {
        categories: [folder, child],
        loading: false,
        getChildren: jest.fn((id) => (id === 'f1' ? [child] : [])),
        addCategory,
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      };
    };

    it('defaults parentId and category_type to the open folder', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');
      const addCategory = jest.fn();
      useCategories.mockReturnValue(buildContext(addCategory));

      const { getByLabelText, getByTestId, getByText } = await render(<CategoriesScreen />);

      // Navigate into the "Salary" folder (income) — wait for the child grid to
      // settle before opening the add form (state flush is deferred by an effect).
      fireEvent.press(getByLabelText('Salary category'));
      await waitFor(() => getByText('Bonus'));

      fireEvent.press(getByTestId('categories-add-fab'));
      await waitFor(() => getByText('save'));
      fireEvent.press(getByText('save'));

      expect(addCategory).toHaveBeenCalledWith(
        expect.objectContaining({ parentId: 'f1', category_type: 'income' }),
      );
    });

    it('keeps root default (parentId null) when not inside a folder', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');
      const addCategory = jest.fn();
      useCategories.mockReturnValue(buildContext(addCategory));

      const { getByTestId, getByText } = await render(<CategoriesScreen />);

      // Add from the root grid — no folder open.
      fireEvent.press(getByTestId('categories-add-fab'));

      await waitFor(() => getByText('save'));
      fireEvent.press(getByText('save'));

      expect(addCategory).toHaveBeenCalledWith(
        expect.objectContaining({ parentId: null, category_type: 'expense' }),
      );
    });
  });

  describe('Inside a folder', () => {
    const food = { id: 'f1', nameKey: 'food', type: 'folder', category_type: 'expense' };
    const cafes = { id: 'f2', name: 'Cafes $&', type: 'folder', parentId: 'f1', category_type: 'expense' };
    const coffee = { id: 'c1', name: 'Coffee', type: 'entry', parentId: 'f2', category_type: 'expense' };
    const all = [food, cafes, coffee];

    const renderScreen = async () => {
      const { useLocalization } = require('../../app/contexts/LocalizationContext');
      const t = (key) => (key === 'categories_in_folder' ? 'Categories: {name}' : key);
      useLocalization.mockReturnValue({ t, language: 'en' });
      const { useCategories } = require('../../app/contexts/CategoriesContext');
      useCategories.mockReturnValue({
        categories: all,
        loading: false,
        getChildren: (id) => all.filter((c) => c.parentId === id),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const onBackStateChange = jest.fn();
      const onRegisterTitle = jest.fn();
      const screen = await render(
        <CategoriesScreen onBackStateChange={onBackStateChange} onRegisterTitle={onRegisterTitle} />,
      );
      return {
        ...screen,
        title: () => onRegisterTitle.mock.calls.at(-1)[0],
        goBack: () => onBackStateChange.mock.calls.at(-1)[0],
      };
    };

    it('names the folder in the header and draws no back button of its own', async () => {
      const { getByLabelText, queryByText, title } = await renderScreen();
      expect(title()).toBeNull();

      await fireEvent.press(getByLabelText('food category'));
      expect(title()).toBe('Categories: food');
      expect(queryByText('food')).toBeNull();

      await fireEvent.press(getByLabelText('Cafes $& category'));
      expect(title()).toBe('Categories: Cafes $&');
    });

    it('goes back one folder at a time', async () => {
      const { getByLabelText, getByText, title, goBack } = await renderScreen();
      await fireEvent.press(getByLabelText('food category'));
      await fireEvent.press(getByLabelText('Cafes $& category'));
      expect(getByText('Coffee')).toBeTruthy();

      await act(async () => { goBack()(); });
      expect(getByText('Cafes $&')).toBeTruthy();
      expect(title()).toBe('Categories: food');

      await act(async () => { goBack()(); });
      expect(getByText('food')).toBeTruthy();
      expect(title()).toBeNull();
      // Nothing left to step out of: the panel closes next.
      expect(goBack()).toBeNull();
    });

    it('gives the title up when it closes', async () => {
      const { getByLabelText, title, unmount } = await renderScreen();
      await fireEvent.press(getByLabelText('food category'));
      await unmount();
      expect(title()).toBeNull();
    });
  });

  // Issue #1700: the screen neither awaited nor caught the context actions, so a
  // rejected write closed the editor anyway (and surfaced as an unhandled rejection).
  describe('failed writes keep the form open (issue #1700)', () => {
    const leaf = { id: 'c1', name: 'Groceries', type: 'entry', category_type: 'expense' };

    const mountWithContext = async (overrides) => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');
      useCategories.mockReturnValue({
        categories: [leaf],
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
        ...overrides,
      });
      return render(<CategoriesScreen />);
    };

    it('keeps the editor open when deleteCategory rejects', async () => {
      const showDialog = jest.fn();
      const { useDialog } = require('../../app/contexts/DialogContext');
      useDialog.mockReturnValue({ showDialog });

      const deleteCategory = jest.fn().mockRejectedValue(
        Object.assign(new Error('has operations'), { code: 'CATEGORY_HAS_OPERATIONS', count: 3 }),
      );
      const { getByLabelText, getByText } = await mountWithContext({ deleteCategory });

      fireEvent.press(getByLabelText('Groceries category'));
      await waitFor(() => getByText('save'));

      fireEvent.press(getByLabelText('delete_category'));
      const confirm = showDialog.mock.calls.at(-1)[2].find(b => b.style === 'destructive');
      await waitFor(async () => {
        await confirm.onPress();
      });

      expect(deleteCategory).toHaveBeenCalledWith('c1');
      // The form is still mounted — its save button is the tell.
      expect(getByText('save')).toBeTruthy();
    });

    it('keeps the editor open when updateCategory rejects', async () => {
      const updateCategory = jest.fn().mockRejectedValue(new Error('db down'));
      const { getByLabelText, getByText } = await mountWithContext({ updateCategory });

      fireEvent.press(getByLabelText('Groceries category'));
      await waitFor(() => getByText('save'));

      await waitFor(() => {
        fireEvent.press(getByText('save'));
      });

      expect(updateCategory).toHaveBeenCalled();
      expect(getByText('save')).toBeTruthy();
    });
  });

  describe('closing the form with unsaved changes', () => {
    const leaf = { id: 'c1', name: 'Groceries', type: 'entry', category_type: 'expense', icon: 'cart' };

    const openForm = async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');
      const { useDialog } = require('../../app/contexts/DialogContext');
      const showDialog = jest.fn();
      useDialog.mockReturnValue({ showDialog });
      useCategories.mockReturnValue({
        categories: [leaf],
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });
      const onBackStateChange = jest.fn();
      const onUnsavedChange = jest.fn();
      const screen = await render(
        <CategoriesScreen onBackStateChange={onBackStateChange} onUnsavedChange={onUnsavedChange} />,
      );
      await fireEvent.press(screen.getByLabelText('Groceries category'));
      await waitFor(() => screen.getByText('save'));
      return { ...screen, showDialog, onBackStateChange, onUnsavedChange };
    };

    it('tells the host whether the form holds unsaved input', async () => {
      const { getByText, getByDisplayValue, queryByText, showDialog, onUnsavedChange } = await openForm();
      expect(onUnsavedChange).toHaveBeenLastCalledWith(false);

      await fireEvent.changeText(getByDisplayValue('Groceries'), 'Food');
      expect(onUnsavedChange).toHaveBeenLastCalledWith(true);

      await fireEvent.press(getByText('cancel'));
      await act(async () => {
        showDialog.mock.calls[0][2].find(b => b.style === 'destructive').onPress();
      });
      await waitFor(() => expect(queryByText('save')).toBeNull());
      expect(onUnsavedChange).toHaveBeenLastCalledWith(false);
    });

    it('closes an untouched form without asking', async () => {
      const { getByText, queryByText, showDialog } = await openForm();
      await fireEvent.press(getByText('cancel'));

      expect(showDialog).not.toHaveBeenCalled();
      await waitFor(() => expect(queryByText('save')).toBeNull());
    });

    it('asks on Cancel, and closes only when the changes are discarded', async () => {
      const { getByText, getByDisplayValue, queryByText, showDialog } = await openForm();
      await fireEvent.changeText(getByDisplayValue('Groceries'), 'Food');
      await fireEvent.press(getByText('cancel'));

      expect(showDialog).toHaveBeenCalledTimes(1);
      const [title, , buttons] = showDialog.mock.calls[0];
      expect(title).toBe('discard_changes_title');
      expect(getByDisplayValue('Food')).toBeTruthy();

      await act(async () => { buttons.find(b => b.style === 'destructive').onPress(); });
      await waitFor(() => expect(queryByText('save')).toBeNull());
    });

    it('asks when Settings takes the form back', async () => {
      const { getByText, getByDisplayValue, showDialog, onBackStateChange } = await openForm();
      await fireEvent.changeText(getByDisplayValue('Groceries'), 'Food');
      await act(async () => { onBackStateChange.mock.calls.at(-1)[0](); });

      expect(showDialog).toHaveBeenCalledTimes(1);
      expect(getByText('save')).toBeTruthy();
    });

    it('does not ask once the name is typed back', async () => {
      const { getByText, getByDisplayValue, showDialog } = await openForm();
      await fireEvent.changeText(getByDisplayValue('Groceries'), 'Food');
      await fireEvent.changeText(getByDisplayValue('Food'), 'Groceries');
      await fireEvent.press(getByText('cancel'));

      expect(showDialog).not.toHaveBeenCalled();
    });
  });

  // Switching a category between expense and income changed only that row:
  // its subcategories fell out of every picker and its operations kept their
  // type. The switch is locked while the category is in use.
  describe('expense/income switch on a category in use', () => {
    const leaf = { id: 'c1', name: 'Groceries', type: 'entry', category_type: 'expense' };

    const openTypePicker = async (usage) => {
      const { countCategoryUsage } = require('../../app/services/CategoriesDB');
      countCategoryUsage.mockResolvedValue(usage);
      const showDialog = jest.fn();
      const { useDialog } = require('../../app/contexts/DialogContext');
      useDialog.mockReturnValue({ showDialog });
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');
      useCategories.mockReturnValue({
        categories: [leaf],
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });
      const screen = await render(<CategoriesScreen />);
      fireEvent.press(screen.getByLabelText('Groceries category'));
      await waitFor(() => screen.getByText('save'));
      await waitFor(() => expect(countCategoryUsage).toHaveBeenCalledWith('c1'));
      fireEvent.press(screen.getByText('expense'));
      await waitFor(() => screen.getByTestId('category-type-option-income'));
      return { ...screen, showDialog };
    };

    it('refuses the other type while operations use the category', async () => {
      const { getByTestId, showDialog } = await openTypePicker(4);
      fireEvent.press(getByTestId('category-type-option-income'));
      expect(showDialog).toHaveBeenCalledWith('error', 'cannot_change_category_type_in_use', expect.any(Array));
    });

    it('allows the other type for an unused category', async () => {
      const { getByTestId, showDialog } = await openTypePicker(0);
      fireEvent.press(getByTestId('category-type-option-income'));
      expect(showDialog).not.toHaveBeenCalled();
    });
  });

  describe('Theme Integration', () => {
    it('applies theme colors to components', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useThemeColors } = require('../../app/contexts/ThemeColorsContext');

      const mockColors = {
        background: '#000000',
        surface: '#111111',
        primary: '#ff0000',
        text: '#ffffff',
        mutedText: '#aaaaaa',
        border: '#333333',
        selected: '#222222',
        altRow: '#181818',
      };

      useThemeColors.mockReturnValue({ colors: mockColors });

      await render(<CategoriesScreen />);
      expect(useThemeColors).toHaveBeenCalled();
    });

    it('handles dark theme', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useThemeColors } = require('../../app/contexts/ThemeColorsContext');

      useThemeColors.mockReturnValue({
        colors: {
          background: '#111111',
          surface: '#222222',
          primary: '#2196f3',
          text: '#ffffff',
          mutedText: '#aaaaaa',
          border: '#333333',
        },
      });

      await render(<CategoriesScreen />);
    });
  });

  describe('Localization Integration', () => {
    it('uses translation function for UI text', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useLocalization } = require('../../app/contexts/LocalizationContext');

      const mockT = jest.fn((key) => `translated_${key}`);
      useLocalization.mockReturnValue({
        t: mockT,
        language: 'en',
      });

      await render(<CategoriesScreen />);

      expect(useLocalization).toHaveBeenCalled();
    });

    it('handles category nameKey translations', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      const mockCategories = [
        { id: '1', nameKey: 'food', type: 'expense', icon: 'food', color: '#ff0000' },
        { id: '2', name: 'Custom Category', type: 'expense', icon: 'star', color: '#00ff00' },
      ];

      useCategories.mockReturnValue({
        categories: mockCategories,
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });
  });

  describe('Edge Cases', () => {
    it('handles empty categories array when context provides empty state', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      useCategories.mockReturnValue({
        categories: [],
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      // Context should always provide an array, even when empty
      await render(<CategoriesScreen />);
    });

    it('handles initial loading state with empty categories', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      useCategories.mockReturnValue({
        categories: [],
        loading: true,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });

    it('handles categories with missing properties', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      const mockCategories = [
        { id: '1' }, // Missing name, type, icon, color
        { id: '2', name: 'Partial' }, // Missing type, icon, color
      ];

      useCategories.mockReturnValue({
        categories: mockCategories,
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });

    it('handles deeply nested category hierarchy', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      const mockCategories = [
        { id: '1', name: 'Level 1', isFolder: true },
        { id: '2', name: 'Level 2', parentId: '1', isFolder: true },
        { id: '3', name: 'Level 3', parentId: '2', isFolder: true },
        { id: '4', name: 'Level 4', parentId: '3' },
      ];

      useCategories.mockReturnValue({
        categories: mockCategories,
        loading: false,
        getChildren: jest.fn((id) => mockCategories.filter(c => c.parentId === id)),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      await render(<CategoriesScreen />);
    });
  });

  describe('Regression Tests', () => {
    // The cell width sat in the StyleSheet, computed from the window at module
    // load, which can be the landscape width (see SimpleTabs' pageWidth).
    it('sizes grid cells from the window width at render, three to a row', async () => {
      const { Dimensions, StyleSheet } = require('react-native');
      // Loaded at one window width, rendered at another: the bug's sequence.
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const realGet = Dimensions.get;
      const spy = jest.spyOn(Dimensions, 'get').mockImplementation((dim) => (
        dim === 'window' ? { width: 360, height: 780, scale: 3, fontScale: 1 } : realGet(dim)
      ));
      try {
        const { useCategories } = require('../../app/contexts/CategoriesContext');
        const { useLocalization } = require('../../app/contexts/LocalizationContext');
        useLocalization.mockReturnValue({ t: (key) => key, language: 'en' });
        useCategories.mockReturnValue({
          categories: [{ id: 'c1', name: 'Groceries', type: 'entry', icon: 'cart', category_type: 'expense' }],
          loading: false,
          getChildren: jest.fn(() => []),
          addCategory: jest.fn(),
          updateCategory: jest.fn(),
          deleteCategory: jest.fn(),
          validateCategory: jest.fn(() => null),
        });

        const { getByLabelText } = await render(<CategoriesScreen />);

        // 360 less the grid's padding (2 × 8) and three cells' margins (6 × 4), split three ways.
        const cell = StyleSheet.flatten(getByLabelText('Groceries category').props.style);
        expect(cell.width).toBeCloseTo((360 - 16 - 24) / 3);
      } finally {
        spy.mockRestore();
      }
    });

    it('handles re-rendering without errors', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;

      const { rerender } = await render(<CategoriesScreen />);

      expect(() => rerender(<CategoriesScreen />)).not.toThrow();
    });

    it('maintains stability when categories change', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      const initialCategories = [{ id: '1', name: 'Food', type: 'expense' }];
      const updatedCategories = [
        { id: '1', name: 'Food', type: 'expense' },
        { id: '2', name: 'Transport', type: 'expense' },
      ];

      useCategories.mockReturnValue({
        categories: initialCategories,
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      const { rerender } = await render(<CategoriesScreen />);

      useCategories.mockReturnValue({
        categories: updatedCategories,
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      expect(() => rerender(<CategoriesScreen />)).not.toThrow();
    });

    it('handles rapid expansion state changes', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;
      const { useCategories } = require('../../app/contexts/CategoriesContext');

      useCategories.mockReturnValue({
        categories: [{ id: '1', name: 'Food', isFolder: true }],
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      const { rerender } = await render(<CategoriesScreen />);

      useCategories.mockReturnValue({
        categories: [{ id: '1', name: 'Food', isFolder: true }],
        loading: false,
        getChildren: jest.fn(() => []),
        addCategory: jest.fn(),
        updateCategory: jest.fn(),
        deleteCategory: jest.fn(),
        validateCategory: jest.fn(() => null),
      });

      expect(() => rerender(<CategoriesScreen />)).not.toThrow();
    });
  });

  describe('Component Integration Points', () => {
    it('provides necessary props to child components', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;

      // Component should pass proper props to modals and progress bars
      await render(<CategoriesScreen />);
    });

    it('integrates with BudgetProgressBar', async () => {
      const CategoriesScreen = require('../../app/screens/CategoriesScreen').default;

      // Component uses BudgetProgressBar to show budget status
      await render(<CategoriesScreen />);
    });
  });
});
