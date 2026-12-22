import React, { useState } from 'react';
import { render, fireEvent } from '@testing-library/react-native';
import AmountInput from '../../app/components/AmountInput';
import { groupAmountText, ungroupEdit } from '../../app/utils/groupedAmount';

let mockLanguage = 'en';
jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ language: mockLanguage }),
}));

// Intl separates with no-break spaces; the exact one depends on the ICU build.
const plain = (text) => text.replace(/\s/g, ' ');

describe('groupAmountText', () => {
  it('groups with the marks of the language', () => {
    expect(groupAmountText('1234567.5', 'en')).toBe('1,234,567.5');
    expect(plain(groupAmountText('1234567.5', 'ru'))).toBe('1 234 567,5');
    expect(groupAmountText('1234567.5', 'de')).toBe('1.234.567,5');
  });

  it('follows a language that leaves four digits alone', () => {
    expect(groupAmountText('1234', 'es')).toBe('1234');
    expect(groupAmountText('12345', 'es')).toBe('12.345');
  });

  it('keeps an unfinished amount as typed', () => {
    expect(groupAmountText('1500.', 'en')).toBe('1,500.');
    expect(groupAmountText('-1500.10', 'en')).toBe('-1,500.10');
    expect(groupAmountText('.5', 'en')).toBe('.5');
    expect(groupAmountText('', 'en')).toBe('');
    expect(groupAmountText(null, 'en')).toBe('');
  });

  it('groups each number of a sum, but never a fraction', () => {
    expect(groupAmountText('1500+20000×3', 'en')).toBe('1,500+20,000×3');
    expect(groupAmountText('0.12345', 'en')).toBe('0.12345');
  });
});

describe('ungroupEdit', () => {
  it.each([
    ['a digit added at the end', '300,0005', '300,000', 'en', '3000005'],
    ['a digit deleted', '300,00', '300,000', 'en', '30000'],
    ['a digit added in the middle', '3500,000', '300,000', 'en', '3500000'],
    ['a decimal comma typed', '1,234,', '1,234', 'en', '1234,'],
    ['the whole text replaced', '99,5', '1,234', 'en', '99,5'],
    ['German marks', '1.234,56', '1.234,5', 'de', '1234.56'],
  ])('reads back %s', (_, edited, shown, language, raw) => {
    expect(ungroupEdit(edited, shown, language)).toBe(raw);
  });
});

describe('AmountInput', () => {
  // eslint-disable-next-line react/prop-types
  function Host({ onRaw = () => {} }) {
    const [value, setValue] = useState('300000');
    return (
      <AmountInput
        testID="field"
        value={value}
        onChangeText={(text) => { onRaw(text); setValue(text); }}
      />
    );
  }

  beforeEach(() => { mockLanguage = 'en'; });

  it('is grouped at rest and plain while focused', async () => {
    const { getByTestId } = await render(<Host />);
    expect(getByTestId('field').props.value).toBe('300,000');
    await fireEvent(getByTestId('field'), 'focus');
    expect(getByTestId('field').props.value).toBe('300000');
    await fireEvent.changeText(getByTestId('field'), '3000005');
    await fireEvent(getByTestId('field'), 'blur');
    expect(getByTestId('field').props.value).toBe('3,000,005');
  });

  it('hands the host raw text even for an edit of the grouped one', async () => {
    const onRaw = jest.fn();
    const { getByTestId } = await render(<Host onRaw={onRaw} />);
    await fireEvent.changeText(getByTestId('field'), '300,0005');
    expect(onRaw).toHaveBeenCalledWith('3000005');
  });
});
