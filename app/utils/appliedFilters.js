import { displayLabel } from './labelUtils';

/**
 * What a search says about itself in words: the typed text and the value of every
 * facet that holds one. The collapsed search pill lists these joined by " · ", and
 * the filter chips (and later the facet strip) show them one by one, so the
 * wording is decided here once.
 */

export const formatDateLabel = (dateRange, language) => {
  const { startDate, endDate } = dateRange;
  // Parse "YYYY-MM-DD" as local time so the displayed day doesn't shift in
  // timezones west of UTC (where new Date("YYYY-MM-DD") yields the previous day).
  const fmt = (d) => {
    if (!d) return '';
    const [y, m, day] = d.split('-').map(Number);
    if (!y || !m || !day) return '';
    // The APP's language, not the device's — see OperationsList.formatDate.
    return new Date(y, m - 1, day).toLocaleDateString(language || undefined, { month: 'short', day: 'numeric' });
  };
  if (startDate && endDate) return `${fmt(startDate)} – ${fmt(endDate)}`;
  if (startDate) return `${fmt(startDate)} –`;
  if (endDate) return `– ${fmt(endDate)}`;
  return null;
};

export const formatAmountLabel = (amountRange) => {
  const { min, max } = amountRange;
  if (min !== null && max !== null) return `${min} – ${max}`;
  if (min !== null) return `> ${min}`;
  if (max !== null) return `< ${max}`;
  return null;
};

/**
 * The applied parts of a search state, in the order the facets are laid out:
 * text, period, category, type, account, amount, label.
 *
 * @param {Object} searchState
 * @param {Object} options
 * @param {(key: string) => string} options.t
 * @param {string} [options.language] - The app's language, for dates.
 * @param {(id: string) => ?string} [options.getCategoryName] - Names a single
 *   category; without it a category filter reads as a count.
 * @param {(id: string) => ?string} [options.getAccountName] - Names a single
 *   account; without it an account filter reads as a count.
 * @returns {Array<{key: string, label: string}>} `key` is the searchState field
 *   the part comes from (`text`, `dateRange`, `categoryIds`, `types`,
 *   `accountIds`, `amountRange`, `labels`). The text part is the trimmed text,
 *   unquoted and untruncated.
 */
export const getAppliedFilterParts = (searchState, { t, language, getCategoryName, getAccountName }) => {
  const parts = [];
  if (!searchState) return parts;

  const text = searchState.text ? searchState.text.trim() : '';
  if (text.length > 0) {
    parts.push({ key: 'text', label: text });
  }

  const dateRange = searchState.dateRange;
  if (dateRange && (dateRange.startDate || dateRange.endDate)) {
    parts.push({ key: 'dateRange', label: formatDateLabel(dateRange, language) });
  }

  const categoryIds = searchState.categoryIds;
  if (categoryIds && categoryIds.length > 0) {
    const name = categoryIds.length === 1 && getCategoryName ? getCategoryName(categoryIds[0]) : null;
    parts.push({ key: 'categoryIds', label: name || `${t('categories')}: ${categoryIds.length}` });
  }

  const types = searchState.types;
  if (types && types.length > 0) {
    parts.push({
      key: 'types',
      label: types.length === 1 ? t(types[0]) : `${t('operation_type')}: ${types.length}`,
    });
  }

  const accountIds = searchState.accountIds;
  if (accountIds && accountIds.length > 0) {
    const name = accountIds.length === 1 && getAccountName ? getAccountName(accountIds[0]) : null;
    parts.push({ key: 'accountIds', label: name || `${t('accounts')}: ${accountIds.length}` });
  }

  const amountRange = searchState.amountRange;
  if (amountRange && (amountRange.min != null || amountRange.max != null)) {
    parts.push({
      key: 'amountRange',
      label: formatAmountLabel({ min: amountRange.min ?? null, max: amountRange.max ?? null }),
    });
  }

  const labels = searchState.labels;
  if (labels && labels.length > 0) {
    parts.push({
      key: 'labels',
      label: labels.length === 1 ? displayLabel(labels[0]) : `${t('labels')}: ${labels.length}`,
    });
  }

  return parts;
};

/** The parts joined for the collapsed pill, or '' when nothing is applied. */
export const buildAppliedFilterLabel = (searchState, options) =>
  getAppliedFilterParts(searchState, options).map(part => part.label).join(' · ');
