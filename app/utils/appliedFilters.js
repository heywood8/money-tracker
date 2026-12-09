import { displayLabel } from './labelUtils';
import { matchPeriodPreset } from './periodPresets';

/**
 * What a search says about itself in words: the typed text and the value of every
 * facet that holds one. The collapsed search pill lists these joined by " · ", and
 * the facet strip shows them one by one, so the wording is decided here once.
 */

const yearOf = (dateString) => (dateString ? Number(dateString.split('-')[0]) : null);

/**
 * A date range in the app's language. The year is left out while the whole range
 * sits in the current year ("Nov 1 – Nov 30") and shown as soon as any end falls
 * outside it ("Nov 1, 2025 – Nov 30, 2025"): without it the same label would
 * name a different period next January.
 */
export const formatDateLabel = (dateRange, language, today = new Date()) => {
  const { startDate, endDate } = dateRange;
  const currentYear = today.getFullYear();
  const showYear = [startDate, endDate].some((d) => d && yearOf(d) !== currentYear);
  // Parse "YYYY-MM-DD" as local time so the displayed day doesn't shift in
  // timezones west of UTC (where new Date("YYYY-MM-DD") yields the previous day).
  const fmt = (d) => {
    if (!d) return '';
    const [y, m, day] = d.split('-').map(Number);
    if (!y || !m || !day) return '';
    // The APP's language, not the device's — see OperationsList.formatDate.
    return new Date(y, m - 1, day).toLocaleDateString(
      language || undefined,
      showYear ? { year: 'numeric', month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric' },
    );
  };
  if (startDate && endDate) return `${fmt(startDate)} – ${fmt(endDate)}`;
  if (startDate) return `${fmt(startDate)} –`;
  if (endDate) return `– ${fmt(endDate)}`;
  return null;
};

/**
 * The period facet's value: the preset's name when the range is exactly that
 * preset for `today`, otherwise the formatted range. Only dates are stored, so a
 * "This month" applied in November reads as a November range in December.
 */
export const formatPeriodLabel = (dateRange, { t, language, today = new Date() }) => {
  const preset = matchPeriodPreset(dateRange, today);
  if (preset) return t(`period_${preset}`);
  return formatDateLabel(dateRange, language, today);
};

export const formatAmountLabel = (amountRange) => {
  const { min, max } = amountRange;
  if (min !== null && max !== null) return `${min} – ${max}`;
  if (min !== null) return `> ${min}`;
  if (max !== null) return `< ${max}`;
  return null;
};

/**
 * A part for a facet that holds ids (categories, accounts): the first name the
 * host can resolve, followed by "+N" for the others ("Food +2"). Without a name to
 * show, the count, worded by `countLabel`. A part with others also carries `name`
 * and `more`, so the facet chip can keep "+N" visible when the name has to be cut.
 */
const namedPart = (key, ids, getName, countLabel) => {
  const name = getName ? ids.map(id => getName(id)).find(Boolean) : null;
  if (!name) return { key, label: countLabel };
  const more = ids.length - 1;
  if (more === 0) return { key, label: name };
  return { key, label: `${name} +${more}`, name, more };
};

/**
 * The applied parts of a search state, in the order the facets are laid out:
 * text, period, category, type, account, amount, label.
 *
 * @param {Object} searchState
 * @param {Object} options
 * @param {(key: string) => string} options.t
 * @param {string} [options.language] - The app's language, for dates.
 * @param {(id: string) => ?string} [options.getCategoryName] - Names a category;
 *   several read as the first name and "+N". Without it a category filter reads as
 *   a count.
 * @param {(id: string) => ?string} [options.getAccountName] - Names an account,
 *   worded like categories. Without it an account filter reads as a count.
 * @param {Date} [options.today] - The day the period is read against; defaults to
 *   now. A range equal to a preset for that day reads as the preset's name.
 * @returns {Array<{key: string, label: string, name?: string, more?: number}>}
 *   `key` is the searchState field the part comes from (`text`, `dateRange`,
 *   `categoryIds`, `types`, `accountIds`, `amountRange`, `labels`). The text part
 *   is the trimmed text, unquoted and untruncated. `name` and `more` are set on a
 *   category or account part that lists several ("Food +2" is name "Food", more 2).
 */
export const getAppliedFilterParts = (searchState, { t, language, getCategoryName, getAccountName, today }) => {
  const parts = [];
  if (!searchState) return parts;

  const text = searchState.text ? searchState.text.trim() : '';
  if (text.length > 0) {
    parts.push({ key: 'text', label: text });
  }

  const dateRange = searchState.dateRange;
  if (dateRange && (dateRange.startDate || dateRange.endDate)) {
    parts.push({ key: 'dateRange', label: formatPeriodLabel(dateRange, { t, language, today }) });
  }

  const categoryIds = searchState.categoryIds;
  if (categoryIds && categoryIds.length > 0) {
    parts.push(namedPart('categoryIds', categoryIds, getCategoryName, `${t('categories')}: ${categoryIds.length}`));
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
    parts.push(namedPart('accountIds', accountIds, getAccountName, `${t('accounts')}: ${accountIds.length}`));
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
