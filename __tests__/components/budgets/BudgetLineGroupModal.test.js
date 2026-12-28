/**
 * The editor of a group of budget lines: what stops a save, and where it says so.
 */
import React from 'react';
import { render, fireEvent, within } from '@testing-library/react-native';
import BudgetLineGroupModal from '../../../app/components/budgets/BudgetLineGroupModal';

jest.mock('../../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({ colors: { text: '#000', destructive: '#ff0000', delete: '#ff0000' } }),
}));
jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (k) => k, language: 'en' }),
}));
jest.mock('../../../app/contexts/DialogContext', () => ({
  useDialog: () => ({ showDialog: jest.fn() }),
}));
jest.mock('../../../app/components/ModalBlurOverlay', () => () => null);

const OWN_BUDGET = { id: 'g1', label: 'Home', amount: '500', currency: 'USD', isDerived: false };
const SUM_OF_LINES = { id: 'g1', label: 'Home', isDerived: true };

const setup = async (props = {}) => {
  const onSave = jest.fn();
  const utils = await render(<BudgetLineGroupModal visible currency="USD" onSave={onSave} {...props} />);
  const save = () => fireEvent.press(utils.getByTestId('plan-group-save'));
  return { ...utils, onSave, save };
};

describe('BudgetLineGroupModal', () => {
  // Regression: the error was the last thing in the scrolling form, where a long one hid it.
  it('says that a name is missing where the form cannot scroll it away', async () => {
    const { save, onSave, getByTestId } = await setup();
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(getByTestId('plan-group-error').props.children).toBe('group_name_required');
    expect(within(getByTestId('modal-shell-scroll')).queryByTestId('plan-group-error')).toBeNull();
  });

  it.each([
    ['1,234,56', 'valid_amount_required'],
    ['0', 'amount_must_be_greater_than_zero'],
  ])('refuses a budget of %s until it is typed again', async (amount, error) => {
    const { save, onSave, getByTestId, queryByTestId } = await setup({ group: OWN_BUDGET });
    await fireEvent.changeText(getByTestId('plan-group-amount'), amount);
    await save();
    expect(onSave).not.toHaveBeenCalled();
    expect(getByTestId('plan-group-error').props.children).toBe(error);

    await fireEvent.changeText(getByTestId('plan-group-amount'), '250,50');
    expect(queryByTestId('plan-group-error')).toBeNull();
    await save();
    expect(onSave).toHaveBeenCalledWith({ label: 'Home', amount: '250.50', currency: 'USD' });
  });

  it('keeps no figure for a group that adds up its lines', async () => {
    const { save, onSave } = await setup({ group: SUM_OF_LINES });
    await save();
    expect(onSave).toHaveBeenCalledWith({ label: 'Home', amount: null, currency: null });
  });
});
