import { useMemo } from 'react';
import { useCategories } from '../contexts/CategoriesContext';
import { useDisplaySettings } from '../contexts/DisplaySettingsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { formatMoney } from '../services/currency';
import { pluralForm } from '../utils/pluralUtils';
import { parseLocalDay } from '../utils/dateUtils';

const HIDDEN_SUM = '••••';

// The words that agree with a number, spelled out so that every key is findable.
const COUNTED = {
  records: { one: 'year_review_records_one', few: 'year_review_records_few', many: 'year_review_records_many' },
  streak: { one: 'year_review_streak_one', few: 'year_review_streak_few', many: 'year_review_streak_many' },
  times: { one: 'year_review_times_one', few: 'year_review_times_few', many: 'year_review_times_many' },
  zeroDays: { one: 'year_review_zero_days_one', few: 'year_review_zero_days_few', many: 'year_review_zero_days_many' },
  months: { one: 'year_review_months_one', few: 'year_review_months_few', many: 'year_review_months_many' },
};

const CHARACTERS = {
  saver: 'year_review_character_saver',
  traveller: 'year_review_character_traveller',
  taster: 'year_review_character_taster',
  newcomer: 'year_review_character_newcomer',
  keeper: 'year_review_character_keeper',
};

/**
 * How the Year in Review puts its figures into words: one place for the language,
 * the currency and "Hide balances", so that no card can forget one of them.
 *
 * @param {string} currency - the currency the review is counted in
 */
export default function useReviewText(currency) {
  const { t, language } = useLocalization();
  const { categories } = useCategories();
  const { hideBalances } = useDisplaySettings();

  return useMemo(() => {
    const fill = (key, values = {}) => Object.entries(values)
      .reduce((text, [name, value]) => text.split(`{${name}}`).join(String(value)), t(key));
    const number = (value, options) => {
      try {
        return Number(value).toLocaleString(language, options);
      } catch {
        return String(value);
      }
    };
    const counted = (what, count) => t(COUNTED[what][pluralForm(language, count)]);
    const percent = (value) => `${value < 0 ? '−' : ''}${number(Math.abs(value))}%`;
    const categoryOf = (id) => categories.find((category) => category.id === id);
    const categoryName = (id) => {
      const category = categoryOf(id);
      if (!category) return '';
      return category.nameKey ? t(category.nameKey) : category.name;
    };

    return {
      t,
      language,
      hideBalances,
      fill,
      number,
      percent,
      /** The word that goes with `count`, without the number itself. */
      counted,
      money: (amount) => (hideBalances ? HIDDEN_SUM : formatMoney(amount, currency, { language })),
      day: (day) => parseLocalDay(day).toLocaleDateString(language, { day: 'numeric', month: 'long' }),
      categoryName,
      categoryIcon: (id) => categoryOf(id)?.icon || 'shape-outline',
      character: (review) => t(CHARACTERS[review.character.key]),
      /** The three figures that earned the character, each with its words. */
      evidence: (review) => review.character.evidence.map((kind) => {
        switch (kind) {
        case 'left':
          return { kind, figure: percent(review.left.percent), text: t('year_review_evidence_left') };
        case 'topShare': {
          const [top] = review.topCategories;
          return {
            kind,
            figure: percent(top.percent),
            text: fill('year_review_evidence_top', { name: categoryName(top.id) }),
          };
        }
        case 'zeroDays': {
          const days = review.calendar.zeroDays;
          return { kind, figure: number(days), text: counted('zeroDays', days) };
        }
        case 'streak':
          return { kind, figure: number(review.streak.days), text: counted('streak', review.streak.days) };
        case 'months':
          return { kind, figure: number(review.monthCount), text: counted('months', review.monthCount) };
        default:
          return { kind, figure: number(review.records), text: counted('records', review.records) };
        }
      }),
    };
  }, [t, language, categories, hideBalances, currency]);
}
