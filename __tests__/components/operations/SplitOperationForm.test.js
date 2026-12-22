/**
 * The split form: its amount and category, what it refuses, and the category
 * grid that takes its place. The host owns the "picking a category" step, so
 * these tests render it inside a small stand-in for OperationModal.
 */

import React, { useState } from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import SplitOperationForm from '../../../app/components/operations/SplitOperationForm';

jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key) => key, language: 'en' }),
}));

const colors = {
  card: '#FFFFFF',
  border: '#E0E0E0',
  text: '#000000',
  mutedText: '#666666',
  primary: '#6200EE',
  inputBackground: '#F5F5F5',
  inputBorder: '#CCCCCC',
  selected: '#E0E0FF',
};

const translations = {
  split_amount: 'Split Amount',
  split_amount_error: 'Amount must be less than the original',
  select_category: 'Select Category',
  category: 'Category',
  split: 'Split',
  no_categories: 'No categories',
  amount: 'Amount',
  valid_amount_required: 'Valid amount required',
  category_required: 'Category required',
  food_key: 'Translated Food',
};
const t = (key) => translations[key] || key;

const categories = [
  { id: 'cat-1', name: 'Food', icon: 'food', categoryType: 'expense', type: 'entry' },
  { id: 'cat-2', name: 'Transport', icon: 'car', categoryType: 'expense', type: 'entry' },
  { id: 'cat-3', name: 'Salary', icon: 'cash', categoryType: 'income', type: 'entry' },
  { id: 'cat-4', name: 'Shopping', icon: 'cart', categoryType: 'expense', type: 'folder' },
  { id: 'cat-5', name: 'Clothes', icon: 'tshirt-crew', categoryType: 'expense', type: 'entry', parentId: 'cat-4' },
];

function Host(props) {
  const [picking, setPicking] = useState(false);
  return (
    <SplitOperationForm
      onConfirm={jest.fn()}
      originalAmount="100.00"
      operationType="expense"
      categories={categories}
      colors={colors}
      t={t}
      {...props}
      pickingCategory={picking}
      onPickingCategoryChange={setPicking}
    />
  );
}

const fill = async ({ getByTestId, getByText }, amount) => {
  await fireEvent.changeText(getByTestId('split-amount-input'), amount);
  await fireEvent.press(getByTestId('category-picker-button'));
  await fireEvent.press(getByText('Food'));
};

describe('SplitOperationForm', () => {
  it('shows the original amount, the amount field and the category row', async () => {
    const { getByText, getByTestId } = await render(<Host />);
    expect(getByText('Amount: 100.00')).toBeTruthy();
    expect(getByTestId('split-amount-input')).toBeTruthy();
    expect(getByTestId('category-picker-button')).toBeTruthy();
  });

  it('prints the original amount as money when the currency is known', async () => {
    const { getByText } = await render(<Host originalAmount="12500.50" currency="USD" language="en" />);
    expect(getByText('Amount: $12,500.50')).toBeTruthy();
  });

  describe('category step', () => {
    it('swaps the form for the grid and keeps the typed amount', async () => {
      const view = await render(<Host />);
      await fireEvent.changeText(view.getByTestId('split-amount-input'), '30');
      await fireEvent.press(view.getByTestId('category-picker-button'));
      expect(view.queryByTestId('split-form')).toBeNull();

      await fireEvent.press(view.getByText('Food'));
      expect(view.getByTestId('split-amount-input').props.value).toBe('30');
      expect(view.getByText('Food')).toBeTruthy();
    });

    it('offers only the categories of the operation type, folders closed', async () => {
      const { getByTestId, getByText, queryByText } = await render(<Host />);
      await fireEvent.press(getByTestId('category-picker-button'));
      expect(getByText('Food')).toBeTruthy();
      expect(getByText('Shopping')).toBeTruthy();
      expect(queryByText('Salary')).toBeNull();
      expect(queryByText('Clothes')).toBeNull();
    });

    it('offers income categories for an income', async () => {
      const { getByTestId, getByText, queryByText } = await render(<Host operationType="income" />);
      await fireEvent.press(getByTestId('category-picker-button'));
      expect(getByText('Salary')).toBeTruthy();
      expect(queryByText('Food')).toBeNull();
    });

    it('drills into a folder and back', async () => {
      const { getByTestId, getByText, queryByText } = await render(<Host />);
      await fireEvent.press(getByTestId('category-picker-button'));
      await fireEvent.press(getByTestId('category-option-cat-4'));
      await waitFor(() => expect(getByText('Clothes')).toBeTruthy());
      expect(queryByText('Food')).toBeNull();

      await fireEvent.press(getByTestId('category-option-back'));
      await waitFor(() => expect(getByText('Food')).toBeTruthy());
    });

    it('says so when there are no categories', async () => {
      const { getByTestId, getByText } = await render(<Host categories={[]} />);
      await fireEvent.press(getByTestId('category-picker-button'));
      expect(getByText('No categories')).toBeTruthy();
    });

    it('translates a built-in category name', async () => {
      const { getByTestId, getByText } = await render(
        <Host categories={[{ ...categories[0], nameKey: 'food_key' }]} />,
      );
      await fireEvent.press(getByTestId('category-picker-button'));
      await fireEvent.press(getByText('Translated Food'));
      expect(getByText('Translated Food')).toBeTruthy();
    });
  });

  describe('validation', () => {
    it.each([
      ['empty', ''],
      ['zero', '0'],
      ['equal to the original', '100.00'],
      ['above the original', '150.00'],
      ['an unfinished sum', '5-'],
    ])('refuses an amount that is %s', async (_, amount) => {
      const onConfirm = jest.fn();
      const view = await render(<Host onConfirm={onConfirm} />);
      await fill(view, amount);
      await fireEvent.press(view.getByTestId('confirm-button'));
      expect(view.getByTestId('error-message')).toBeTruthy();
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it('requires a category', async () => {
      const onConfirm = jest.fn();
      const { getByTestId } = await render(<Host onConfirm={onConfirm} />);
      await fireEvent.changeText(getByTestId('split-amount-input'), '50.00');
      await fireEvent.press(getByTestId('confirm-button'));
      expect(getByTestId('error-message').props.children).toBe('Category required');
      expect(onConfirm).not.toHaveBeenCalled();
    });

    it('clears the error once the amount changes', async () => {
      const { getByTestId, queryByTestId } = await render(<Host />);
      await fireEvent.press(getByTestId('confirm-button'));
      expect(getByTestId('error-message')).toBeTruthy();
      await fireEvent.changeText(getByTestId('split-amount-input'), '50.00');
      expect(queryByTestId('error-message')).toBeNull();
    });
  });

  describe('confirming', () => {
    it('hands over the amount and the category', async () => {
      const onConfirm = jest.fn();
      const view = await render(<Host onConfirm={onConfirm} />);
      await fill(view, '30.00');
      await fireEvent.press(view.getByTestId('confirm-button'));
      expect(onConfirm).toHaveBeenCalledWith('30.00', 'cat-1');
    });

    // decimal-pad emits "," in many locales; parseFloat("99,99") would read 99.
    it('normalizes a decimal comma', async () => {
      const onConfirm = jest.fn();
      const view = await render(<Host onConfirm={onConfirm} />);
      await fill(view, '99,99');
      await fireEvent.press(view.getByTestId('confirm-button'));
      expect(onConfirm).toHaveBeenCalledWith('99.99', 'cat-1');
    });

    // A refused split (e.g. a remainder that rounds to nothing) used to reach
    // only console.error, leaving the form open with no explanation.
    it('shows the reason when the split is refused', async () => {
      const onConfirm = jest.fn(async () => ({ success: false, error: 'Refused' }));
      const view = await render(<Host onConfirm={onConfirm} />);
      await fill(view, '30.00');
      await fireEvent.press(view.getByTestId('confirm-button'));
      await waitFor(() => expect(view.getByTestId('error-message').props.children).toBe('Refused'));
    });
  });
});
