import { buildYearReview } from '../../../app/utils/yearReview';

export const CATEGORIES = [
  { id: 'expense-food', name: 'Food', icon: 'silverware' },
  { id: 'home', name: 'Home', icon: 'home' },
];

/** A review of a full, finished year with something for every card. */
export const reviewOf = (year, { spent = '600', previousSpent = null, unconverted = [] } = {}) => ({
  ...buildYearReview({
    year,
    today: `${year + 1}-02-01`,
    categories: CATEGORIES,
    rows: [
      { day: `${year}-01-05`, type: 'income', categoryId: null, hidden: false, count: 1, total: '1000' },
      { day: `${year}-01-06`, type: 'expense', categoryId: 'expense-food', hidden: false, count: 2, total: spent },
      { day: `${year}-02-06`, type: 'expense', categoryId: 'home', hidden: false, count: 1, total: '100' },
    ],
    labelRows: ['01', '02', '03'].map((day) => ({ day: `${year}-01-${day}`, description: 'coffee', amount: '4' })),
    previousRows: previousSpent === null ? [] : [
      { day: `${year - 1}-01-05`, type: 'income', categoryId: null, hidden: false, count: 1, total: '1000' },
      { day: `${year - 1}-01-06`, type: 'expense', categoryId: 'home', hidden: false, count: 1, total: previousSpent },
    ],
  }),
  unconverted,
});
