/**
 * Which category hints and default-category offers a list row actually shows
 * (see services/notifications/categoryHints.js and defaultCategoryOffers.js).
 *
 * Shared by the row, which draws the strip, and the list, which has to know the
 * strip's height before the row is laid out (getItemLayout). Both must agree, so
 * the decision lives here once.
 */

import { normalizeMerchantLabel } from './labelUtils';

/**
 * The names a shop's history is matched by: the ones given, plus each one's
 * tidied form ("YANDEX EDA" -> "Yandex eda"), which is what an operation entered
 * by hand usually carries. Blanks dropped, duplicates kept out.
 *
 * @param {Array<string|null|undefined>} payees
 * @returns {string[]}
 */
export const withTidiedPayees = (payees) => {
  const names = [];
  for (const name of Array.isArray(payees) ? payees : []) {
    if (!name) continue;
    if (!names.includes(name)) names.push(name);
    const tidied = normalizeMerchantLabel(name);
    if (tidied && !names.includes(tidied)) names.push(tidied);
  }
  return names;
};

/**
 * Ids of the categories a row may offer: hidden (shadow) categories excluded,
 * since nothing is booked under one by choice.
 *
 * @param {Array<{ id: string|number, isShadow?: boolean }>} categories
 * @returns {Set<string>}
 */
export const offerableCategoryIds = (categories) => new Set(
  (Array.isArray(categories) ? categories : [])
    .filter((category) => category && category.id != null && !category.isShadow)
    .map((category) => String(category.id)),
);

/**
 * The alternatives a row offers, or null for no strip.
 *
 * A hint is offered only while the operation still sits in the category it was
 * booked under: once the user has moved it (from the hint, the form or anywhere
 * else) the question is answered. Alternatives that no longer exist (a deleted
 * category) are dropped, and so is the category the row is already in.
 *
 * @param {{ type?: string, categoryId?: string|number|null }} operation
 * @param {{ categoryId: string, alternatives: string[] }|null|undefined} hint
 * @param {Set<string>} [offerable] - see offerableCategoryIds; omitted, every id passes
 * @returns {string[]|null}
 */
export const visibleHintAlternatives = (operation, hint, offerable) => {
  if (!operation || !hint || operation.type === 'transfer') return null;
  if (operation.categoryId == null || String(operation.categoryId) !== String(hint.categoryId)) return null;
  const alternatives = (Array.isArray(hint.alternatives) ? hint.alternatives : [])
    .filter((id) => id != null)
    .map(String)
    .filter((id) => id !== String(operation.categoryId) && (!offerable || offerable.has(id)));
  return alternatives.length > 0 ? alternatives : null;
};

/**
 * The category a row offers to make its shop's default, or null for no offer.
 *
 * Offered only while the operation still sits in the category the user moved it
 * to (moving it again answers the question), and only while that category exists.
 *
 * @param {{ type?: string, categoryId?: string|number|null }} operation
 * @param {{ toCategoryId: string }|null|undefined} offer
 * @param {Set<string>} [offerable] - see offerableCategoryIds; omitted, every id passes
 * @returns {string|null}
 */
export const visibleDefaultOffer = (operation, offer, offerable) => {
  if (!operation || !offer || offer.toCategoryId == null || operation.type === 'transfer') return null;
  const to = String(offer.toCategoryId);
  if (operation.categoryId == null || String(operation.categoryId) !== to) return null;
  return !offerable || offerable.has(to) ? to : null;
};
