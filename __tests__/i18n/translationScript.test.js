import hy from '../../assets/i18n/hy.json';
import ja from '../../assets/i18n/ja.json';
import ko from '../../assets/i18n/ko.json';
import ru from '../../assets/i18n/ru.json';
import zh from '../../assets/i18n/zh.json';

/**
 * A language with a script of its own must be written in it. The Armenian file
 * once held some thirty strings transliterated into Latin and Cyrillic letters
 * ("Girqumner", "Крκнорinàk") or left in English, and key parity saw nothing
 * wrong with them.
 */

// Names and terms that stay in Latin letters in every language.
const LATIN_TERMS = new Set([
  'ACBA', 'APK', 'ATM', 'Android', 'Backups', 'CSV', 'Drive', 'Frankfurter', 'GitHub', 'Google',
  'JSON', 'Netflix', 'OK', 'Penny', 'Play', 'Protect', 'SQLite', 'Sheets',
  'v', // "v{currentVersion}"
]);

const LATIN_WORD = /\p{Script=Latin}+/gu;
const PLACEHOLDER = /\{\w+\}/g;

const foreignWords = (translations, otherScripts) => Object.entries(translations)
  .map(([key, value]) => {
    const text = value.replace(PLACEHOLDER, ' ');
    const latin = (text.match(LATIN_WORD) ?? []).filter((word) => !LATIN_TERMS.has(word));
    const other = text.match(otherScripts) ?? [];
    return [key, [...latin, ...other]];
  })
  .filter(([, words]) => words.length > 0);

describe('translations are written in their own script', () => {
  it.each([
    ['hy', hy, /[\p{Script=Cyrillic}\p{Script=Greek}]+/gu],
    ['ru', ru, /[\p{Script=Armenian}\p{Script=Greek}]+/gu],
    ['zh', zh, /[\p{Script=Cyrillic}\p{Script=Greek}]+/gu],
    ['ja', ja, /[\p{Script=Cyrillic}\p{Script=Greek}]+/gu],
    ['ko', ko, /[\p{Script=Cyrillic}\p{Script=Greek}]+/gu],
  ])('%s', (_, translations, otherScripts) => {
    expect(foreignWords(translations, otherScripts)).toEqual([]);
  });
});
