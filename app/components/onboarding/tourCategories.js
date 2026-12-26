import defaultCategories from '../../defaults/defaultCategories.json';

const byId = new Map(defaultCategories.map((category) => [category.id, category]));

const entry = (id, icon) => {
  const { nameKey, icon: ownIcon } = byId.get(id);
  return { id, nameKey, icon: icon ?? ownIcon };
};

/**
 * The categories the tour offers for the first purchase, the likeliest first. They are
 * the app's own, so the record made here is an ordinary one. All of them have a name of
 * one word, which is what a chip has room for.
 *
 * A handful of chips on purpose, not `CategoryGridSelector`: there is no tree yet to
 * browse, the categories are only created when the first launch is done, and one tap is
 * what the page is there to show. The last one takes whatever the others do not.
 */
export const TOUR_CATEGORIES = [
  entry('expense-food-coffee-cafe'),
  entry('expense-food-groceries'),
  entry('expense-food-restaurants'),
  entry('expense-shopping-clothing'),
  entry('expense-health-medicine'),
  entry('expense-transportation-taxi'),
  entry('expense-transportation-fuel'),
  // Its own icon is a cart, and there is one already.
  entry('expense-shopping-other', 'dots-horizontal'),
];

export const COFFEE = TOUR_CATEGORIES[0];
export const GROCERIES = TOUR_CATEGORIES[1];
export const RESTAURANTS = TOUR_CATEGORIES[2];
export const TAXI = TOUR_CATEGORIES[5];

/** The first ones and the catch-all, where there is room for one row. */
export const tourCategories = (count) => [...TOUR_CATEGORIES.slice(0, count - 1), TOUR_CATEGORIES[TOUR_CATEGORIES.length - 1]];
