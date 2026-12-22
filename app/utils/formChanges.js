// A form fills the gaps of what it loads ('' for null, 0 or false for a flag never
// set), so every empty value counts as the same one. '0' is a typed value.
const comparable = (value) => (value ? String(value) : '');

/**
 * Whether any of the named fields differs from what the form opened with.
 *
 * @param {Object} initial the values the form opened with
 * @param {Object} current its values now
 * @param {string[]} fields the fields the user can edit
 * @returns {boolean}
 */
export const hasFieldChanges = (initial, current, fields) => (
  fields.some((field) => comparable(initial?.[field]) !== comparable(current?.[field]))
);
