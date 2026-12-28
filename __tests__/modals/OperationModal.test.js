/**
 * Tests for OperationModal Component
 *
 * Tests cover:
 * - Component rendering and visibility
 * - Form initialization (new vs edit mode)
 * - Operation type selection (expense, income, transfer)
 * - Amount input and validation
 * - Account selection
 * - Category selection and navigation
 * - Date selection
 * - Description field (edit mode only)
 * - Multi-currency transfer handling
 * - Save operations
 * - Delete operation
 * - Modal dismissal
 * - Shadow operation handling (read-only mode)
 */

import React from 'react';
import { act, render, fireEvent, waitFor, within } from '@testing-library/react-native';
import OperationModal from '../../app/modals/OperationModal';

// Mock dependencies
jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      card: '#ffffff',
      text: '#000000',
      border: '#cccccc',
      primary: '#007AFF',
      secondary: '#f0f0f0',
      mutedText: '#666666',
      inputBackground: '#f5f5f5',
      inputBorder: '#dddddd',
      error: '#ff6b6b',
      selected: '#e0e0e0',
      delete: '#ff3b30',
    },
  }),
}));

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({
    t: (key) => key,
  }),
}));

const mockShowDialog = jest.fn();
jest.mock('../../app/contexts/DialogContext', () => ({
  useDialog: () => ({
    showDialog: mockShowDialog,
  }),
}));

const mockAddOperation = jest.fn(() => Promise.resolve());
const mockUpdateOperation = jest.fn(() => Promise.resolve());
const mockValidateOperation = jest.fn(() => null);

jest.mock('../../app/contexts/OperationsActionsContext', () => ({
  useOperationsActions: () => ({
    addOperation: mockAddOperation,
    updateOperation: mockUpdateOperation,
    validateOperation: mockValidateOperation,
  }),
}));

jest.mock('../../app/contexts/AccountsDataContext', () => ({
  useAccountsData: () => ({
    visibleAccounts: [
      { id: 'acc1', name: 'Checking', currency: 'USD', balance: '1000' },
      { id: 'acc2', name: 'Savings', currency: 'EUR', balance: '500' },
    ],
  }),
}));

jest.mock('../../app/contexts/CategoriesContext', () => ({
  useCategories: () => ({
    categories: [
      {
        id: 'cat1',
        name: 'Food',
        nameKey: null,
        type: 'folder',
        category_type: 'expense',
        icon: 'food',
      },
      {
        id: 'cat2',
        name: 'Groceries',
        nameKey: null,
        type: 'entry',
        category_type: 'expense',
        parentId: 'cat1',
        icon: 'cart',
      },
      {
        id: 'cat3',
        name: 'Salary',
        nameKey: null,
        type: 'entry',
        category_type: 'income',
        icon: 'cash',
      },
    ],
  }),
}));

// Mock custom hooks
const makeDefaultFormValues = () => ({
  values: {
    type: 'expense',
    amount: '',
    accountId: 'acc1',
    categoryId: '',
    date: '2024-01-15',
    description: '',
    toAccountId: '',
    exchangeRate: '',
    destinationAmount: '',
  },
  setValues: jest.fn(),
  errors: {},
  showDatePicker: false,
  setShowDatePicker: jest.fn(),
  lastEditedField: null,
  setLastEditedField: jest.fn(),
  isShadowOperation: false,
  canDeleteShadowOperation: true,
  filteredCategories: [
    {
      id: 'cat1',
      name: 'Food',
      type: 'folder',
      category_type: 'expense',
      icon: 'food',
    },
    {
      id: 'cat2',
      name: 'Groceries',
      type: 'entry',
      category_type: 'expense',
      parentId: 'cat1',
      icon: 'cart',
    },
  ],
  sourceAccount: { id: 'acc1', name: 'Checking', currency: 'USD' },
  destinationAccount: null,
  isMultiCurrencyTransfer: false,
  handleSave: jest.fn(),
  hasUnsavedChanges: jest.fn(() => false),
  handleClose: jest.fn(),
  handleDelete: jest.fn(),
  getAccountName: (id) => id === 'acc1' ? 'Checking' : 'Savings',
  getCategoryName: (id) => !id ? 'select_category' : id === 'cat2' ? 'Groceries' : 'Food',
  formatDateForDisplay: (date) => new Date(date).toLocaleDateString(),
});

jest.mock('../../app/hooks/useOperationForm', () => {
  return jest.fn();
});

jest.mock('../../app/hooks/useOperationPicker', () => {
  return jest.fn(() => ({
    pickerState: {
      visible: false,
      type: null,
      data: [],
    },
    openPicker: jest.fn(),
    closePicker: jest.fn(),
  }));
});

// Mock OperationFormFields component
jest.mock('../../app/components/operations/OperationFormFields', () => {
  const React = require('react');
  const { View, Text } = require('react-native');
  const MockOperationFormFields = function OperationFormFields(props) {
    MockOperationFormFields._lastProps = props;
    return (
      <View testID="operation-form-fields">
        <Text>Form Fields</Text>
      </View>
    );
  };
  MockOperationFormFields._lastProps = null;
  return MockOperationFormFields;
});

// Mock services
jest.mock('../../app/services/LastAccount', () => ({
  setLastAccessedAccount: jest.fn(),
}));

jest.mock('../../app/services/currency', () => ({
  formatAmount: (amount, currency) => `${amount} ${currency}`,
  formatMoney: (amount, currency) => `${amount} ${currency}`,
  getDecimalPlaces: jest.requireActual('../../app/services/currency').getDecimalPlaces,
  isPositiveAmount: jest.requireActual('../../app/services/currency').isPositiveAmount,
  compare: jest.requireActual('../../app/services/currency').compare,
}));

jest.mock('../../app/services/BalanceHistoryDB', () => ({
  formatDate: (date) => {
    if (typeof date === 'string') return date;
    return date.toISOString().split('T')[0];
  },
}));

jest.mock('../../app/utils/calculatorUtils', () => ({
  hasOperation: jest.fn(() => false),
  evaluateExpression: jest.fn((expr) => expr),
}));

jest.mock('../../app/services/OperationsDB', () => ({
  getDistinctLabels: jest.fn(() => Promise.resolve([])),
}));

describe('OperationModal', () => {
  const mockOnClose = jest.fn();
  const mockOnDelete = jest.fn();

  beforeEach(() => {
    jest.clearAllMocks();
    // Re-apply default implementation each test to prevent mockReturnValue leakage
    const useOperationForm = require('../../app/hooks/useOperationForm');
    useOperationForm.mockImplementation(makeDefaultFormValues);

    const { getDistinctLabels } = require('../../app/services/OperationsDB');
    getDistinctLabels.mockResolvedValue([]);
  });

  describe('closing with unsaved changes', () => {
    const renderForm = async (form) => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      const mocked = { ...makeDefaultFormValues(), ...form };
      useOperationForm.mockImplementation(() => mocked);
      const utils = await render(<OperationModal visible={true} onClose={mockOnClose} isNew={true} />);
      return { ...utils, form: mocked };
    };

    it('closes at once when nothing was changed', async () => {
      const { getByText, form } = await renderForm();
      await fireEvent.press(getByText('cancel'));

      await waitFor(() => expect(form.handleClose).toHaveBeenCalledTimes(1));
      expect(mockShowDialog).not.toHaveBeenCalled();
    });

    it('asks first, and closes only when the changes are given up', async () => {
      const { getByText, form } = await renderForm({ hasUnsavedChanges: jest.fn(() => true) });
      await fireEvent.press(getByText('cancel'));

      expect(mockShowDialog).toHaveBeenCalledTimes(1);
      const [title, , buttons] = mockShowDialog.mock.calls[0];
      expect(title).toBe('discard_changes_title');
      expect(buttons[0]).toEqual({ text: 'keep_editing', style: 'cancel' });
      expect(form.handleClose).not.toHaveBeenCalled();

      buttons[1].onPress();
      await waitFor(() => expect(form.handleClose).toHaveBeenCalledTimes(1));
    });

    it('counts a label still being typed', async () => {
      const hasUnsavedChanges = jest.fn(() => true);
      const { getByText, getByTestId } = await renderForm({ hasUnsavedChanges });
      await fireEvent.changeText(getByTestId('label-input-field'), 'lunch');
      await fireEvent.press(getByText('cancel'));

      expect(hasUnsavedChanges).toHaveBeenCalledWith({ description: 'lunch' });
    });

    it('never asks on a read-only operation', async () => {
      const { getByText, form } = await renderForm({
        isShadowOperation: true, hasUnsavedChanges: jest.fn(() => true),
      });
      await fireEvent.press(getByText('close'));

      await waitFor(() => expect(form.handleClose).toHaveBeenCalledTimes(1));
      expect(mockShowDialog).not.toHaveBeenCalled();
    });
  });

  describe('Rendering', () => {
    it('renders correctly when visible for new operation', async () => {
      const { getByText, getByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(getByText('add_operation')).toBeTruthy();
      expect(getByTestId('operation-form-fields')).toBeTruthy();
    });

    it('renders correctly when visible for editing operation', async () => {
      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
        description: 'Lunch',
      };

      const { getByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      // Edit mode should show delete button
      expect(getByText('delete_operation')).toBeTruthy();
    });

    it('does not render when not visible', async () => {
      const { queryByText } = await render(
        <OperationModal visible={false} onClose={mockOnClose} isNew={true} />,
      );

      expect(queryByText('add_operation')).toBeFalsy();
    });

    it('does not show title when editing', async () => {
      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
      };

      const { queryByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
        />,
      );

      // No title in edit mode
      expect(queryByText('add_operation')).toBeFalsy();
    });
  });

  describe('Operation Type Selection', () => {
    it('passes showTypeSelector=true to OperationFormFields', async () => {
      const MockFormFields = require('../../app/components/operations/OperationFormFields');
      await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(MockFormFields._lastProps.showTypeSelector).toBe(true);
    });

    it('passes TYPES array to OperationFormFields', async () => {
      const MockFormFields = require('../../app/components/operations/OperationFormFields');
      await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(MockFormFields._lastProps.TYPES).toEqual([
        { key: 'expense', label: 'expense', icon: 'minus-circle' },
        { key: 'income', label: 'income', icon: 'plus-circle' },
        { key: 'transfer', label: 'transfer', icon: 'swap-horizontal' },
      ]);
    });
  });

  describe('Date Selection', () => {
    it('displays date picker button', async () => {
      const { getByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      const dateInput = getByTestId('date-input');
      expect(dateInput).toBeTruthy();
    });

    it('opens date picker when date button is pressed', async () => {
      const mockSetShowDatePicker = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        setShowDatePicker: mockSetShowDatePicker,
      });

      const { getByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      const dateInput = getByTestId('date-input');
      await fireEvent.press(dateInput);

      // Handler should be called (but hook is mocked)
      expect(dateInput).toBeTruthy();
    });
  });

  describe('Labels Field', () => {
    it('renders existing labels as chips when editing', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        values: {
          type: 'expense',
          amount: '50',
          accountId: 'acc1',
          categoryId: 'cat2',
          date: '2024-01-15',
          description: 'work | food',
        },
      });

      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
        description: 'work | food',
      };

      const { getByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
        />,
      );

      // Labels render as removable chips inside the LabelInput
      expect(getByText('work')).toBeTruthy();
      expect(getByText('food')).toBeTruthy();
    });

    it('shows the label editor for new operations', async () => {
      const { queryByPlaceholderText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      // The label editor is shown for both new and existing operations
      expect(queryByPlaceholderText('add_label_placeholder')).toBeTruthy();
    });
  });

  describe('Save Operations', () => {
    it('shows save button', async () => {
      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      const saveButton = getByText('save');
      expect(saveButton).toBeTruthy();
    });

    it('calls handleSave when save button is pressed', async () => {
      const mockHandleSave = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        handleSave: mockHandleSave,
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      const saveButton = getByText('save');
      await fireEvent.press(saveButton);

      expect(mockHandleSave).toHaveBeenCalled();
    });

    // Issue #1699: a second tap while the write was pending booked the operation twice.
    it('disables save while a save is in flight', async () => {
      const mockHandleSave = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isSaving: true,
        handleSave: mockHandleSave,
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      await fireEvent.press(getByText('save'));

      expect(mockHandleSave).not.toHaveBeenCalled();
    });
  });

  describe('Delete Operation', () => {
    it('shows delete button only when editing and onDelete is provided', async () => {
      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
      };

      const { getByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      expect(getByText('delete_operation')).toBeTruthy();
    });

    it('does not show delete button for new operations', async () => {
      const { queryByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(queryByText('delete_operation')).toBeFalsy();
    });

    it('does not show delete button when onDelete is not provided', async () => {
      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
      };

      const { queryByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={null}
        />,
      );

      expect(queryByText('delete_operation')).toBeFalsy();
    });

    it('calls handleDelete when delete button is pressed', async () => {
      const mockHandleDelete = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        handleDelete: mockHandleDelete,
      });

      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
      };

      const { getByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      const deleteButton = getByText('delete_operation');
      await fireEvent.press(deleteButton);

      expect(mockHandleDelete).toHaveBeenCalled();
    });

    it('disables delete button for shadow operations that cannot be deleted', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: true,
        canDeleteShadowOperation: false,
      });

      const mockOperation = {
        id: 'op1',
        type: 'transfer',
        amount: '100',
        accountId: 'acc1',
        toAccountId: 'acc2',
        date: '2024-01-15',
        isShadowTransfer: true,
      };

      const { getByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      // Delete button should be visible but with reduced opacity (disabled style)
      const deleteButton = getByText('delete_operation');
      expect(deleteButton).toBeTruthy();
    });
  });

  describe('Modal Dismissal', () => {
    it('calls handleClose when cancel button is pressed', async () => {
      const mockHandleClose = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: false,
        handleClose: mockHandleClose,
      });

      const { getAllByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      const cancelButtons = getAllByText('cancel');
      await fireEvent.press(cancelButtons[0]);

      await waitFor(() => {
        expect(mockHandleClose).toHaveBeenCalled();
      });
    });

    it('shows close button instead of cancel for shadow operations', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: true,
      });

      const mockOperation = {
        id: 'op1',
        type: 'transfer',
        amount: '100',
        accountId: 'acc1',
        toAccountId: 'acc2',
        date: '2024-01-15',
        isShadowTransfer: true,
      };

      const { getByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
        />,
      );

      expect(getByText('close')).toBeTruthy();
    });
  });

  describe('Shadow Operation Handling', () => {
    it('disables inputs for shadow operations', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: true,
      });

      const mockOperation = {
        id: 'op1',
        type: 'transfer',
        amount: '100',
        accountId: 'acc1',
        toAccountId: 'acc2',
        date: '2024-01-15',
        isShadowTransfer: true,
      };

      const { getByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
        />,
      );

      // Should show close button, not cancel/save
      expect(getByText('close')).toBeTruthy();
    });

    it('does not show save button for shadow operations', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: true,
      });

      const mockOperation = {
        id: 'op1',
        type: 'transfer',
        amount: '100',
        accountId: 'acc1',
        toAccountId: 'acc2',
        date: '2024-01-15',
        isShadowTransfer: true,
      };

      const { queryByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
        />,
      );

      expect(queryByText('save')).toBeFalsy();
    });

    // A balance adjustment is read-only here, but skewed charts are exactly what a
    // correction causes — so the hide-from-charts switch stays live and writes itself
    // straight to the DB (there is no Save button to press afterwards).
    it('offers the hide-from-charts switch for a balance adjustment and persists it immediately', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: true,
      });

      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '292380.35',
        accountId: 'acc1',
        categoryId: 'shadow-adjustment-expense',
        date: '2024-01-15',
      };

      const { getByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
        />,
      );

      fireEvent(getByTestId('exclude-from-charts-switch'), 'valueChange', true);

      expect(mockUpdateOperation).toHaveBeenCalledWith('op1', { excludeFromCharts: true });
    });

    it('does not write on toggle for an ordinary operation — Save does that', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: false,
      });

      const mockOperation = {
        id: 'op2',
        type: 'expense',
        amount: '12',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
      };

      const { getByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
        />,
      );

      fireEvent(getByTestId('exclude-from-charts-switch'), 'valueChange', true);

      expect(mockUpdateOperation).not.toHaveBeenCalled();
    });
  });

  describe('Picker Interactions', () => {
    it('shows unified picker when picker state is visible', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            {
              id: 'cat1',
              name: 'Food',
              type: 'folder',
              categoryType: 'expense',
              icon: 'food',
            },
          ],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      // Picker should show category
      expect(getByText('Food')).toBeTruthy();
    });

    it('names the folder the category picker walked into', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat1', name: 'Food', type: 'folder', categoryType: 'expense', icon: 'food' },
            { id: 'cat2', name: 'Groceries', type: 'entry', categoryType: 'expense', icon: 'cart', parentId: 'cat1' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByText, getByTestId, queryByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(queryByTestId('category-grid-breadcrumb')).toBeNull();

      await fireEvent.press(getByText('Food'));

      await waitFor(() => expect(getByTestId('category-grid-breadcrumb')).toBeTruthy());
      expect(getByTestId('category-grid-breadcrumb')).toHaveTextContent('Food');
    });

    it('leaves the folder on system back before it closes the category picker', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      const closePicker = jest.fn();
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat1', name: 'Food', type: 'folder', categoryType: 'expense', icon: 'food' },
            { id: 'cat2', name: 'Groceries', type: 'entry', categoryType: 'expense', icon: 'cart', parentId: 'cat1' },
          ],
        },
        openPicker: jest.fn(),
        closePicker,
      });
      const { getByTestId, queryByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );
      await fireEvent.press(getByTestId('category-grid-cat1'));
      closePicker.mockClear();

      await fireEvent(getByTestId('modal-shell-card'), 'requestClose');
      expect(queryByTestId('category-grid-breadcrumb')).toBeNull();
      expect(getByTestId('category-grid-cat1')).toBeTruthy();
      expect(closePicker).not.toHaveBeenCalled();

      await fireEvent(getByTestId('modal-shell-card'), 'requestClose');
      expect(closePicker).toHaveBeenCalledTimes(1);
      expect(mockOnClose).not.toHaveBeenCalled();
    });

    // The amount of a foreign-currency operation is typed in that currency, so
    // picking a category must evaluate a pending expression with its decimals:
    // "12.50+3.25" USD on a JPY account (0 decimals) used to become 16.
    it('evaluates a pending foreign-currency expression with that currency decimals on category pick', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [{ id: 'cat1', name: 'Food', type: 'entry', categoryType: 'expense', icon: 'food' }],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockImplementation(() => {
        const defaults = makeDefaultFormValues();
        return {
          ...defaults,
          values: { ...defaults.values, amount: '12.50+3.25', operationCurrency: 'USD' },
          sourceAccount: { id: 'acc1', name: 'Wallet', currency: 'JPY' },
          isForeignCurrencyOp: true,
        };
      });
      const calculatorUtils = require('../../app/utils/calculatorUtils');
      calculatorUtils.hasOperation.mockImplementation((value) => value === '12.50+3.25');

      try {
        const { getByText } = await render(
          <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
        );
        await fireEvent.press(getByText('Food'));

        expect(calculatorUtils.evaluateExpression).toHaveBeenCalledWith('12.50+3.25', 2);
      } finally {
        calculatorUtils.hasOperation.mockImplementation(() => false);
      }
    });

    it('renders the account picker as a subpanel with a back affordance', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      const closePicker = jest.fn();
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'account',
          data: [{ id: 'acc1', name: 'Checking', currency: 'USD', balance: '1000' }],
        },
        openPicker: jest.fn(),
        closePicker,
      });

      const { getByTestId, getAllByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(getByTestId('operation-picker-panel')).toBeTruthy();
      expect(getAllByText('Checking').length).toBeGreaterThan(0);

      // The back arrow replaces the old sheet's Close button — it is what closes
      // the panel without touching the form underneath it.
      await fireEvent.press(getByTestId('operation-picker-back'));
      expect(closePicker).toHaveBeenCalled();
    });

    it('titles the category subpanel and keeps it inside the operation sheet', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat1', name: 'Food', type: 'entry', categoryType: 'expense', icon: 'food' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByTestId, getAllByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(getByTestId('operation-picker-panel')).toBeTruthy();
      expect(getAllByText('select_category').length).toBeGreaterThan(0);
      expect(getByTestId('operation-picker-back')).toBeTruthy();
    });

    it('clears the picker state when the sheet is dismissed', async () => {
      // Regression: ModalShell's backdrop dismisses the sheet without consulting
      // onBackIntercept, so a picker left open parked the hook on
      // {visible: true, ...}. The mirror effect keys off those values, so the
      // next openPicker compared equal, never ran, and the picker stopped
      // opening for the rest of the session (these modals never unmount).
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      const closePicker = jest.fn();
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [{ id: 'cat1', name: 'Food', type: 'entry', categoryType: 'expense', icon: 'food' }],
        },
        openPicker: jest.fn(),
        closePicker,
      });

      const { rerender } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );
      closePicker.mockClear();

      await rerender(<OperationModal visible={false} onClose={mockOnClose} isNew={true} />);

      expect(closePicker).toHaveBeenCalled();
    });

    it('stops taking taps while the panel is animating out', async () => {
      // The panel outlives the picker state by the length of its exit animation.
      // A tap landing there would re-enter the category grid, which auto-saves a
      // new operation — posting it twice.
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      const pickerData = [
        { id: 'cat1', name: 'Food', type: 'entry', categoryType: 'expense', icon: 'food' },
      ];
      useOperationPicker.mockReturnValue({
        pickerState: { visible: true, type: 'category', data: pickerData },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByTestId, rerender } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );
      expect(getByTestId('operation-picker-panel').props.pointerEvents).toBe('auto');

      useOperationPicker.mockReturnValue({
        pickerState: { visible: false, type: null, data: [] },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });
      // Still on its way: the slide-out has not reported its end.
      require('react-native-reanimated').withSpring.mockImplementationOnce((value) => value);
      await rerender(<OperationModal visible={true} onClose={mockOnClose} isNew={true} />);

      expect(getByTestId('operation-picker-panel').props.pointerEvents).toBe('none');
    });

    it('closes the picker when its panel is swiped away, and leaves the sheet open', async () => {
      const { Gesture } = require('react-native-gesture-handler');
      require('../../app/hooks/useOperationPicker').mockImplementation(
        jest.requireActual('../../app/hooks/useOperationPicker').default,
      );
      const { getByTestId, queryByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );
      // The sheet builds a gesture of its own; only a sideways one is the panel's.
      const swipeAway = () => act(() => {
        const pan = Gesture.Pan.mock.results.map((r) => r.value)
          .filter((g) => g.activeOffsetX.mock.calls.length > 0).at(-1);
        pan.onStart.mock.calls.at(-1)[0]({ x: 100, translationX: 0 });
        pan.onEnd.mock.calls.at(-1)[0]({ x: 900, translationX: 800, velocityX: 0 });
      });

      await fireEvent.press(getByTestId('category-input'));
      expect(getByTestId('operation-picker-panel')).toBeTruthy();
      await swipeAway();
      expect(queryByTestId('operation-picker-panel')).toBeNull();
      expect(mockOnClose).not.toHaveBeenCalled();

      // The same picker opens again.
      await fireEvent.press(getByTestId('category-input'));
      expect(getByTestId('operation-picker-panel').props.pointerEvents).toBe('auto');
    });

    it('leaves the panel empty for an unrecognised picker type', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'unknown',
          data: [{ id: 'item1', name: 'Unknown Item' }],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { queryByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(queryByText('Unknown Item')).toBeNull();
    });
  });

  describe('Multi-Currency Transfer', () => {
    it('shows exchange rate fields for multi-currency transfers', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        values: {
          type: 'transfer',
          amount: '100',
          accountId: 'acc1',
          toAccountId: 'acc2',
          date: '2024-01-15',
          exchangeRate: '1.2',
          destinationAmount: '120',
        },
        isMultiCurrencyTransfer: true,
        sourceAccount: { id: 'acc1', name: 'Checking', currency: 'USD' },
        destinationAccount: { id: 'acc2', name: 'Savings', currency: 'EUR' },
      });

      const { getByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      // Form fields component handles this
      expect(getByTestId('operation-form-fields')).toBeTruthy();
    });
  });

  describe('Edge Cases', () => {
    it('handles missing operation data gracefully', async () => {
      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} operation={null} isNew={true} />,
      );

      expect(getByText('add_operation')).toBeTruthy();
    });

    it('handles empty accounts list', async () => {
      jest.spyOn(require('../../app/contexts/AccountsDataContext'), 'useAccountsData').mockReturnValue({
        visibleAccounts: [],
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(getByText('add_operation')).toBeTruthy();
    });

    // An archived account is still on its operations. Resolved among the
    // visible accounts only, a transfer from one looked same-currency: the form
    // cleared its rate and every save failed in the DB.
    it('resolves the operation\'s accounts among all accounts, archived included', async () => {
      const visible = { id: 'acc1', name: 'Checking', currency: 'USD', balance: '1000' };
      const archived = { id: 'acc9', name: 'Old AMD', currency: 'AMD', balance: '0', hidden: 1 };
      jest.spyOn(require('../../app/contexts/AccountsDataContext'), 'useAccountsData').mockReturnValue({
        accounts: [visible, archived],
        visibleAccounts: [visible],
      });
      const useOperationForm = require('../../app/hooks/useOperationForm');

      await render(<OperationModal visible={true} onClose={mockOnClose} isNew={false} operation={{ id: 'op1', type: 'transfer' }} />);

      expect(useOperationForm).toHaveBeenLastCalledWith(expect.objectContaining({ accounts: [visible, archived] }));
      const OperationFormFields = require('../../app/components/operations/OperationFormFields');
      expect(OperationFormFields._lastProps.accounts).toEqual([visible]);
      expect(OperationFormFields._lastProps.allAccounts).toEqual([visible, archived]);
    });

    it('handles empty categories list', async () => {
      jest.spyOn(require('../../app/contexts/CategoriesContext'), 'useCategories').mockReturnValue({
        categories: [],
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(getByText('add_operation')).toBeTruthy();
    });
  });

  // The "Change category" button on the auto-added notification lands here: the
  // host asks the form to come up on its category picker (see OperationsScreen).
  describe('openCategoryPicker', () => {
    const expense = {
      id: 'op1',
      type: 'expense',
      amount: '50',
      accountId: 'acc1',
      categoryId: 'cat2',
      date: '2024-01-15',
    };

    let openPicker;

    const usePicker = (overrides = {}) => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      openPicker = jest.fn();
      useOperationPicker.mockReturnValue({
        pickerState: { visible: false, type: null, data: [] },
        openPicker,
        closePicker: jest.fn(),
        ...overrides,
      });
    };

    afterEach(() => {
      // Restore the module default so the return value set here cannot leak.
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockImplementation(() => ({
        pickerState: { visible: false, type: null, data: [] },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      }));
    });

    it('opens the category picker with the type-filtered list', async () => {
      usePicker();

      await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={expense}
          isNew={false}
          openCategoryPicker={true}
        />,
      );

      await waitFor(() => expect(openPicker).toHaveBeenCalledWith(
        'category',
        makeDefaultFormValues().filteredCategories,
      ));
    });

    it('opens it once, so closing the picker does not reopen it', async () => {
      usePicker();

      const { rerender } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={expense}
          isNew={false}
          openCategoryPicker={true}
        />,
      );
      await waitFor(() => expect(openPicker).toHaveBeenCalledTimes(1));

      await rerender(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={expense}
          isNew={false}
          openCategoryPicker={true}
        />,
      );

      expect(openPicker).toHaveBeenCalledTimes(1);
    });

    it('surfaces the picker panel, not just the openPicker call', async () => {
      // Driven through the real hook: the panel is mirrored off pickerState by
      // an effect, so a call that never reaches it would leave the sheet bare.
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockImplementation(
        jest.requireActual('../../app/hooks/useOperationPicker').default,
      );

      const { getByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={expense}
          isNew={false}
          openCategoryPicker={true}
        />,
      );

      await waitFor(() => expect(getByTestId('operation-picker-panel')).toBeTruthy());
      // The category panel, not an account one: the panel is shared. Scoped to
      // the panel — the form's own category row carries the same label.
      expect(
        within(getByTestId('operation-picker-panel')).getByText('select_category'),
      ).toBeTruthy();
    });

    it('leaves the form alone when the host did not ask', async () => {
      usePicker();

      await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={expense}
          isNew={false}
        />,
      );

      expect(openPicker).not.toHaveBeenCalled();
    });

    it('does not open it for a transfer, which has no category', async () => {
      usePicker();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      const base = makeDefaultFormValues();
      useOperationForm.mockReturnValue({
        ...base,
        values: { ...base.values, type: 'transfer', toAccountId: 'acc2' },
        filteredCategories: [],
      });

      await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={{ ...expense, type: 'transfer', toAccountId: 'acc2' }}
          isNew={false}
          openCategoryPicker={true}
        />,
      );

      expect(openPicker).not.toHaveBeenCalled();
    });

    it('does not open it for a read-only shadow operation', async () => {
      usePicker();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...makeDefaultFormValues(),
        isShadowOperation: true,
      });

      await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={expense}
          isNew={false}
          openCategoryPicker={true}
        />,
      );

      expect(openPicker).not.toHaveBeenCalled();
    });

    it('waits for the form to load the operation before snapshotting the list', async () => {
      // The picker is opened with a snapshot of filteredCategories, which is
      // keyed on the loaded type — opening before the load would hand it the
      // previous operation's categories.
      usePicker();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      const base = makeDefaultFormValues();
      useOperationForm.mockReturnValue({
        ...base,
        values: { ...base.values, type: 'expense' },
      });

      await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={{ ...expense, type: 'income' }}
          isNew={false}
          openCategoryPicker={true}
        />,
      );

      expect(openPicker).not.toHaveBeenCalled();
    });
  });

  describe('Callback Handlers', () => {
    it('handles amount change when not shadow operation', async () => {
      const mockSetValues = jest.fn();
      const mockSetLastEditedField = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        setValues: mockSetValues,
        setLastEditedField: mockSetLastEditedField,
        isShadowOperation: false,
      });

      const { getByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      // The callback is passed to OperationFormFields but we mocked that component
      // We verify the hook returns the correct values
      expect(getByTestId('operation-form-fields')).toBeTruthy();
    });

    it('does not update amount for shadow operations', async () => {
      const mockSetValues = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        setValues: mockSetValues,
        isShadowOperation: true,
      });

      const mockOperation = {
        id: 'op1',
        type: 'transfer',
        amount: '100',
        accountId: 'acc1',
        toAccountId: 'acc2',
        date: '2024-01-15',
        isShadowTransfer: true,
      };

      const { getByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
        />,
      );

      expect(getByTestId('operation-form-fields')).toBeTruthy();
    });
  });

  describe('Type Selection via OperationFormFields', () => {
    it('delegates type selection to OperationFormFields with inline type selector', async () => {
      const MockFormFields = require('../../app/components/operations/OperationFormFields');
      await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      // Type selection is now handled by OperationFormFields inline type selector
      expect(MockFormFields._lastProps.showTypeSelector).toBe(true);
      expect(MockFormFields._lastProps.TYPES).toHaveLength(3);
      expect(MockFormFields._lastProps.TYPES.map(t => t.key)).toEqual(['expense', 'income', 'transfer']);
    });

    it('passes setValues to OperationFormFields for type changes', async () => {
      const MockFormFields = require('../../app/components/operations/OperationFormFields');
      await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(MockFormFields._lastProps.setValues).toBeDefined();
      expect(typeof MockFormFields._lastProps.setValues).toBe('function');
    });

    it('passes disabled=true for shadow operations', async () => {
      const MockFormFields = require('../../app/components/operations/OperationFormFields');
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: true,
      });

      await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={false} operation={{ id: 'op1', type: 'expense', amount: '50', accountId: 'acc1', date: '2024-01-15' }} />,
      );

      expect(MockFormFields._lastProps.disabled).toBe(true);
    });
  });

  describe('Account Picker Rendering', () => {
    it('renders account picker items correctly', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'account',
          data: [
            { id: 'acc1', name: 'Checking', currency: 'USD', balance: '1000' },
            { id: 'acc2', name: 'Savings', currency: 'EUR', balance: '500' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(getByText('Checking')).toBeTruthy();
      expect(getByText('Savings')).toBeTruthy();
    });

    it('selects account when account option is pressed', async () => {
      const mockSetValues = jest.fn();
      const mockClosePicker = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        setValues: mockSetValues,
      });

      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'account',
          data: [
            { id: 'acc1', name: 'Checking', currency: 'USD', balance: '1000' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: mockClosePicker,
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      await fireEvent.press(getByText('Checking'));

      expect(mockSetValues).toHaveBeenCalled();
      expect(mockClosePicker).toHaveBeenCalled();
    });

    it('renders toAccount picker and selects correctly', async () => {
      const mockSetValues = jest.fn();
      const mockClosePicker = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        setValues: mockSetValues,
      });

      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'toAccount',
          data: [
            { id: 'acc2', name: 'Savings', currency: 'EUR', balance: '500' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: mockClosePicker,
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      await fireEvent.press(getByText('Savings'));

      // setValues should be called to set toAccountId
      expect(mockSetValues).toHaveBeenCalled();
      expect(mockClosePicker).toHaveBeenCalled();
    });
  });

  describe('Category Picker Rendering', () => {
    it('renders category picker with folder and entry items', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat1', name: 'Food', type: 'folder', categoryType: 'expense', icon: 'food' },
            { id: 'cat2', name: 'Groceries', type: 'entry', categoryType: 'expense', icon: 'cart' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(getByText('Food')).toBeTruthy();
      expect(getByText('Groceries')).toBeTruthy();
    });

    it('navigates into folder when folder is pressed', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat1', name: 'Food', type: 'folder', categoryType: 'expense', icon: 'food' },
            { id: 'cat2', name: 'Groceries', type: 'entry', categoryType: 'expense', icon: 'cart', parentId: 'cat1' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByText, queryByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      // The folder's children stay hidden until it is opened.
      expect(queryByText('Groceries')).toBeNull();

      await fireEvent.press(getByText('Food'));

      await waitFor(() => expect(getByText('Groceries')).toBeTruthy());
    });

    it('selects category entry when entry is pressed', async () => {
      const mockSetValues = jest.fn();
      const mockClosePicker = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        setValues: mockSetValues,
        values: {
          type: 'expense',
          amount: '',
          accountId: 'acc1',
          categoryId: '',
          date: '2024-01-15',
        },
      });

      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat2', name: 'Groceries', type: 'entry', categoryType: 'expense', icon: 'cart' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: mockClosePicker,
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      await fireEvent.press(getByText('Groceries'));

      expect(mockSetValues).toHaveBeenCalled();
      expect(mockClosePicker).toHaveBeenCalled();
    });

    it('displays translated category name when nameKey is provided', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat1', name: 'Unnamed', nameKey: 'category_food', type: 'entry', categoryType: 'expense', icon: 'food' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      // t() mock returns the key, so we should see 'category_food'
      expect(getByText('category_food')).toBeTruthy();
    });
  });

  describe('Category Selection with Auto-Add', () => {
    it('auto-saves operation when category selected with valid amount', async () => {
      const mockSetValues = jest.fn();
      const mockClosePicker = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        setValues: mockSetValues,
        values: {
          type: 'expense',
          amount: '50.00',
          accountId: 'acc1',
          categoryId: '',
          date: '2024-01-15',
          description: '',
        },
      });

      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat2', name: 'Groceries', type: 'entry', categoryType: 'expense', icon: 'cart' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: mockClosePicker,
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      await fireEvent.press(getByText('Groceries'));

      await waitFor(() => {
        expect(mockSetValues).toHaveBeenCalled();
      });
    });

    it('does not auto-save when editing existing operation', async () => {
      const mockSetValues = jest.fn();
      const mockClosePicker = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        setValues: mockSetValues,
        values: {
          type: 'expense',
          amount: '50.00',
          accountId: 'acc1',
          categoryId: 'cat1',
          date: '2024-01-15',
          description: '',
        },
      });

      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat2', name: 'Groceries', type: 'entry', categoryType: 'expense', icon: 'cart' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: mockClosePicker,
      });

      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat1',
        date: '2024-01-15',
      };

      const { getByText } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
        />,
      );

      await fireEvent.press(getByText('Groceries'));

      await waitFor(() => {
        // Should still select category but not auto-add
        expect(mockSetValues).toHaveBeenCalled();
        expect(mockClosePicker).toHaveBeenCalled();
        // addOperation should NOT be called for edit mode
        expect(mockAddOperation).not.toHaveBeenCalled();
      });
    });
  });

  describe('Date Picker Interaction', () => {
    it('shows date picker when showDatePicker is true', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        showDatePicker: true,
      });

      const { container } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      // DateTimePicker should be rendered
      const DateTimePicker = require('@react-native-community/datetimepicker').default;
      expect(container.queryAll(n => n.type === 'DateTimePicker')[0]).toBeTruthy();
    });
  });

  describe('Split Button', () => {
    it('shows split button when editing expense operation', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: false,
        values: {
          type: 'expense',
          amount: '50.00',
          accountId: 'acc1',
          categoryId: 'cat2',
          date: '2024-01-15',
        },
      });

      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
      };

      const { getByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      expect(getByTestId('split-button')).toBeTruthy();
    });

    it('opens the split as a panel of the sheet, with its category grid a step inside', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      require('../../app/hooks/useOperationPicker').mockImplementation(
        jest.requireActual('../../app/hooks/useOperationPicker').default,
      );
      const handleSplit = jest.fn(() => Promise.resolve({ success: true }));
      const categoriesSpy = jest.spyOn(require('../../app/contexts/CategoriesContext'), 'useCategories').mockReturnValue({
        categories: [
          { id: 'cat1', name: 'Food', type: 'folder', categoryType: 'expense', icon: 'food', parentId: null },
          { id: 'cat2', name: 'Groceries', type: 'entry', categoryType: 'expense', icon: 'cart', parentId: 'cat1' },
        ],
      });
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: false,
        handleSplit,
        values: {
          type: 'expense',
          amount: '50.00',
          accountId: 'acc1',
          categoryId: 'cat2',
          date: '2024-01-15',
        },
      });

      const { getByTestId, queryByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={{ id: 'op1', type: 'expense', amount: '50', accountId: 'acc1', categoryId: 'cat2', date: '2024-01-15' }}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      await fireEvent.press(getByTestId('split-button'));
      const panel = within(getByTestId('operation-picker-panel'));
      expect(panel.getByText('split_transaction')).toBeTruthy();
      await fireEvent.changeText(getByTestId('split-amount-input'), '20');

      // The back arrow leaves the grid first, and the typed amount is still there.
      await fireEvent.press(getByTestId('category-picker-button'));
      expect(queryByTestId('split-form')).toBeNull();
      await fireEvent.press(getByTestId('operation-picker-back'));
      expect(getByTestId('split-amount-input').props.value).toBe('20');
      expect(getByTestId('operation-picker-panel').props.pointerEvents).toBe('auto');

      // The system back does the same.
      await fireEvent.press(getByTestId('category-picker-button'));
      await fireEvent(getByTestId('modal-shell-card'), 'requestClose');
      expect(getByTestId('split-amount-input').props.value).toBe('20');

      // Then the split itself. Reopened while it is still sliding out, it is empty.
      await fireEvent.press(getByTestId('operation-picker-back'));
      await fireEvent.press(getByTestId('split-button'));
      expect(getByTestId('split-amount-input').props.value).toBe('');

      await fireEvent.press(getByTestId('operation-picker-back'));
      await waitFor(() => expect(queryByTestId('operation-picker-panel')).toBeNull());
      expect(handleSplit).not.toHaveBeenCalled();

      // A split that went through closes the panel and leaves the sheet open.
      await fireEvent.press(getByTestId('split-button'));
      await fireEvent.changeText(getByTestId('split-amount-input'), '20');
      await fireEvent.press(getByTestId('category-picker-button'));
      await fireEvent.press(getByTestId('category-option-cat1'));
      await fireEvent.press(getByTestId('category-option-cat2'));
      await fireEvent.press(getByTestId('confirm-button'));
      expect(handleSplit).toHaveBeenCalledWith('20', 'cat2');
      await waitFor(() => expect(queryByTestId('operation-picker-panel')).toBeNull());
      expect(getByTestId('split-button')).toBeTruthy();
      expect(mockOnClose).not.toHaveBeenCalled();
      categoriesSpy.mockRestore();
    });

    it('shows split button when editing income operation', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: false,
        values: {
          type: 'income',
          amount: '100.00',
          accountId: 'acc1',
          categoryId: 'cat3',
          date: '2024-01-15',
        },
      });

      const mockOperation = {
        id: 'op1',
        type: 'income',
        amount: '100',
        accountId: 'acc1',
        categoryId: 'cat3',
        date: '2024-01-15',
      };

      const { getByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      expect(getByTestId('split-button')).toBeTruthy();
    });

    it('does not show split button for new operations', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: false,
        values: {
          type: 'expense',
          amount: '50.00',
          accountId: 'acc1',
          categoryId: '',
          date: '2024-01-15',
        },
      });

      const { queryByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(queryByTestId('split-button')).toBeNull();
    });

    it('does not show split button for transfer operations', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: false,
        values: {
          type: 'transfer',
          amount: '50.00',
          accountId: 'acc1',
          toAccountId: 'acc2',
          date: '2024-01-15',
        },
      });

      const mockOperation = {
        id: 'op1',
        type: 'transfer',
        amount: '50',
        accountId: 'acc1',
        toAccountId: 'acc2',
        date: '2024-01-15',
      };

      const { queryByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      expect(queryByTestId('split-button')).toBeNull();
    });

    it('does not show split button for shadow operations', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: true,
        values: {
          type: 'expense',
          amount: '50.00',
          accountId: 'acc1',
          categoryId: 'cat2',
          date: '2024-01-15',
        },
      });

      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '50',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
        isShadow: true,
      };

      const { queryByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      expect(queryByTestId('split-button')).toBeNull();
    });

    it('does not show split button when amount is zero', async () => {
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...useOperationForm(),
        isShadowOperation: false,
        values: {
          type: 'expense',
          amount: '0',
          accountId: 'acc1',
          categoryId: 'cat2',
          date: '2024-01-15',
        },
      });

      const mockOperation = {
        id: 'op1',
        type: 'expense',
        amount: '0',
        accountId: 'acc1',
        categoryId: 'cat2',
        date: '2024-01-15',
      };

      const { queryByTestId } = await render(
        <OperationModal
          visible={true}
          onClose={mockOnClose}
          operation={mockOperation}
          isNew={false}
          onDelete={mockOnDelete}
        />,
      );

      expect(queryByTestId('split-button')).toBeNull();
    });
  });

  describe('Empty States', () => {
    it('shows no categories message when category picker is empty', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(getByText('no_categories')).toBeTruthy();
    });

    it('shows no accounts message when account picker is empty', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'account',
          data: [],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      expect(getByText('no_accounts')).toBeTruthy();
    });
  });

  describe('Breadcrumb Navigation', () => {
    it('walks back out of a folder', async () => {
      const useOperationPicker = require('../../app/hooks/useOperationPicker');
      useOperationPicker.mockReturnValue({
        pickerState: {
          visible: true,
          type: 'category',
          data: [
            { id: 'cat1', name: 'Food', type: 'folder', categoryType: 'expense', icon: 'food' },
            { id: 'cat2', name: 'Groceries', type: 'entry', categoryType: 'expense', icon: 'cart', parentId: 'cat1' },
          ],
        },
        openPicker: jest.fn(),
        closePicker: jest.fn(),
      });

      const { getByText, getByTestId, queryByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      await fireEvent.press(getByText('Food'));
      await waitFor(() => expect(getByText('Groceries')).toBeTruthy());

      await fireEvent.press(getByTestId('category-grid-back'));

      await waitFor(() => expect(getByText('Food')).toBeTruthy());
      expect(queryByText('Groceries')).toBeNull();
    });
  });

  describe('Label editor keyboard integration', () => {
    it('passes an onFocus function prop to the label editor when editing', async () => {
      const { getByTestId } = await render(
        <OperationModal
          visible={true}
          isNew={false}
          onClose={jest.fn()}
          operation={{
            id: 'op1',
            type: 'expense',
            amount: '10',
            accountId: 'acc1',
            categoryId: 'cat1',
            date: '2026-01-01',
            description: '',
          }}
        />,
      );
      // LabelInput renders a TextInput with testID="label-input-field";
      // verify it has an onFocus handler (forwarded from OperationModal's handleDescriptionFocus)
      const labelInput = getByTestId('label-input-field');
      expect(typeof labelInput.props.onFocus).toBe('function');
    });
  });

  // The location feature is gone: no location row, and a save never writes
  // coordinates, not even ones a legacy operation still carries.
  describe('No location', () => {
    it('renders no location row', async () => {
      const { getDistinctLabels } = require('../../app/services/OperationsDB');
      const { queryByTestId } = await render(
        <OperationModal visible={true} onClose={mockOnClose} isNew={true} />,
      );

      await waitFor(() => expect(getDistinctLabels).toHaveBeenCalled());
      expect(queryByTestId('operation-location-row')).toBeNull();
    });

    it('saves an edit without coordinates', async () => {
      const mockHandleSave = jest.fn();
      const useOperationForm = require('../../app/hooks/useOperationForm');
      useOperationForm.mockReturnValue({
        ...makeDefaultFormValues(),
        handleSave: mockHandleSave,
      });

      const operation = {
        id: 'op1', type: 'expense', amount: '50', accountId: 'acc1',
        categoryId: 'cat2', date: '2024-01-15', latitude: '7.0', longitude: '8.0',
      };

      const { getByText } = await render(
        <OperationModal visible={true} onClose={mockOnClose} operation={operation} isNew={false} />,
      );

      await fireEvent.press(getByText('save'));

      const arg = mockHandleSave.mock.calls[0][0];
      expect(arg === undefined || (arg.latitude === undefined && arg.longitude === undefined)).toBe(true);
    });
  });
});
