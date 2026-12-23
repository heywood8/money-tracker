import React from 'react';
import { render, fireEvent, waitFor } from '@testing-library/react-native';
import CurrencyPickerModal from '../../../app/components/operations/CurrencyPickerModal';
import ru from '../../../assets/i18n/ru.json';

jest.mock('../../../app/components/ModalBlurOverlay', () => () => null);
jest.mock('../../../app/services/OperationsDB', () => ({
  getTopSourceCurrencies: jest.fn(() => Promise.resolve([])),
}));

const colors = {
  text: '#000', mutedText: '#888', border: '#ddd', primary: '#6200ee', primaryStrong: '#6200ee',
  card: '#fff', inputBackground: '#eee',
};
const t = (key) => ru[key] || key;

const setup = async () => {
  const utils = await render(
    <CurrencyPickerModal visible onClose={jest.fn()} onSelect={jest.fn()} colors={colors} t={t} />,
  );
  await waitFor(() => expect(utils.getByText('AUD')).toBeTruthy());
  return utils;
};

describe('CurrencyPickerModal', () => {
  it('lists currencies by their name in the app language, in its alphabet', async () => {
    const { getAllByText } = await setup();

    const names = getAllByText(/ (доллар|драм|реал)$/).map((node) => node.props.children);
    expect(names.slice(0, 3)).toEqual(['Австралийский доллар', 'Армянский драм', 'Бразильский реал']);
  });

  it.each([
    ['the translated name', 'армян'],
    ['the English name', 'dram'],
    ['the code', 'amd'],
  ])('finds a currency by %s', async (_, query) => {
    const { getByPlaceholderText, getByText, queryByText } = await setup();
    await fireEvent.changeText(getByPlaceholderText(ru.search), query);

    await waitFor(() => expect(queryByText('USD')).toBeNull());
    expect(getByText('Армянский драм')).toBeTruthy();
  });
});
