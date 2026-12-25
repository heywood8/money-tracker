import fs from 'fs';
import path from 'path';
import {
  COFFEE, GROCERIES, RESTAURANTS, TAXI, TOUR_CATEGORIES, tourCategories,
} from '../../../app/components/onboarding/tourCategories';
import defaultCategories from '../../../app/defaults/defaultCategories.json';

const I18N = path.join(__dirname, '..', '..', '..', 'assets', 'i18n');
const languages = fs.readdirSync(I18N).filter((file) => file.endsWith('.json')).map((file) => [
  path.basename(file, '.json'), JSON.parse(fs.readFileSync(path.join(I18N, file), 'utf8')),
]);

describe('the categories of the tour', () => {
  it('are expense categories the app creates, and none of them a folder', () => {
    const byId = new Map(defaultCategories.map((category) => [category.id, category]));

    TOUR_CATEGORIES.forEach(({ id, nameKey }) => {
      const category = byId.get(id);
      expect(category).toBeDefined();
      expect(category.nameKey).toBe(nameKey);
      expect(category.categoryType ?? category.category_type).toBe('expense');
      expect(category.type).toBe('entry');
    });
  });

  it('are told apart by their icons', () => {
    expect(new Set(TOUR_CATEGORIES.map(({ icon }) => icon)).size).toBe(TOUR_CATEGORIES.length);
  });

  it.each(languages)('fit into a chip by name: one word each (%s)', (language, texts) => {
    TOUR_CATEGORIES.forEach(({ nameKey }) => expect(texts[nameKey]).toMatch(/^\S+$/));
  });

  it('keep the catch-all when there is room for one row only', () => {
    const row = tourCategories(4);

    expect(row).toHaveLength(4);
    expect(row.slice(0, 3)).toEqual([COFFEE, GROCERIES, RESTAURANTS]);
    expect(row[3]).toBe(TOUR_CATEGORIES[TOUR_CATEGORIES.length - 1]);
    expect(tourCategories(TOUR_CATEGORIES.length)).toEqual(TOUR_CATEGORIES);
  });

  it('are what the scenes take them for', () => {
    expect([COFFEE, GROCERIES, RESTAURANTS, TAXI].map(({ id }) => id)).toEqual([
      'expense-food-coffee-cafe', 'expense-food-groceries', 'expense-food-restaurants', 'expense-transportation-taxi',
    ]);
  });
});
