import { pluralForm } from '../../app/utils/pluralUtils';

describe('pluralForm', () => {
  it.each([
    [1, 'one'], [2, 'few'], [4, 'few'], [5, 'many'], [0, 'many'],
    [11, 'many'], [12, 'many'], [14, 'many'],
    [21, 'one'], [22, 'few'], [25, 'many'],
    [111, 'many'], [112, 'many'], [101, 'one'],
  ])('Russian: %i takes "%s"', (count, form) => {
    expect(pluralForm('ru', count)).toBe(form);
  });

  it.each(['en', 'de', 'ja', undefined])('%s: singular for one, plural for the rest', (language) => {
    expect(pluralForm(language, 1)).toBe('one');
    expect(pluralForm(language, 2)).toBe('many');
    expect(pluralForm(language, 21)).toBe('many');
  });

  it.each([['fr', 'one'], ['pt', 'one'], ['en', 'many'], ['de', 'many']])('%s: zero takes "%s"', (language, form) => {
    expect(pluralForm(language, 0)).toBe(form);
  });
});
