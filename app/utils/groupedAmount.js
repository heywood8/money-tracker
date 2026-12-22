// Thousands separators for amounts that are still being edited. `formatMoney`
// prints a finished figure; these work on what the user typed, which may be
// half a number ("1500.") or a sum ("1500+300"), so nothing is parsed, rounded
// or padded.

const ENGLISH = { group: ',', decimal: '.', minGrouped: 4 };
const separatorCache = {};

const separatorsFor = (language) => {
  const key = language || '';
  if (!separatorCache[key]) {
    separatorCache[key] = ENGLISH;
    try {
      const tag = language || undefined;
      const marks = (1234567.5).toLocaleString(tag).replace(/\d/g, '');
      // Spanish, Portuguese and others write 1234 plain and group from 10 000.
      const groupsFour = /\D/.test((1234).toLocaleString(tag));
      if (marks.length >= 2) {
        separatorCache[key] = {
          group: marks[0],
          decimal: marks[marks.length - 1],
          minGrouped: groupsFour ? 4 : 5,
        };
      }
    } catch {
      // No Intl for this language: the English marks are at least readable.
    }
  }
  return separatorCache[key];
};

/**
 * Group the digits of every number in `text`, with the language's own marks:
 * "300000" → "300 000", "1500.5+20000" → "1 500,5+20 000" in Russian.
 *
 * @param {string|number|null} text - Raw amount, "." as its decimal point
 * @param {string} [language] - App language code
 * @returns {string}
 */
export const groupAmountText = (text, language) => {
  if (text === null || text === undefined) return '';
  const { group, decimal, minGrouped } = separatorsFor(language);
  return String(text).replace(/(\d+)(\.?)(\d*)/g, (_, whole, point, fraction) => {
    const grouped = whole.length >= minGrouped
      ? whole.replace(/\B(?=(\d{3})+$)/g, group)
      : whole;
    return `${grouped}${point ? decimal : ''}${fraction}`;
  });
};

/**
 * Read an edit made to a grouped text back as an edit of the raw amount. Only
 * the untouched ends of the text are ungrouped; what the user typed between them
 * is passed on as typed, because a "," in it may be their decimal key.
 *
 * @param {string} edited - The text after the edit
 * @param {string} shown - The grouped text it was made to
 * @param {string} [language]
 * @returns {string}
 */
export const ungroupEdit = (edited, shown, language) => {
  const { group, decimal } = separatorsFor(language);
  const ungroup = (part) => part.split(group).join('').split(decimal).join('.');

  const shortest = Math.min(edited.length, shown.length);
  let start = 0;
  while (start < shortest && edited[start] === shown[start]) start += 1;
  let end = 0;
  while (end < shortest - start && edited[edited.length - 1 - end] === shown[shown.length - 1 - end]) end += 1;

  const tail = edited.length - end;
  return ungroup(edited.slice(0, start)) + edited.slice(start, tail) + ungroup(edited.slice(tail));
};
