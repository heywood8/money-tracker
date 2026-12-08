import { getParserForPackage } from './bankParsers';

/**
 * Human names for the apps notifications come from.
 *
 * The listener only knows an app by its Android package name, and a list of
 * `com.idamob.tinkoff.android`-style strings is what made the feed and the
 * filters read like a log. Penny has no access to the launcher's labels (that
 * needs a query-all-packages permission Play restricts), so the name is
 * derived:
 *
 *   1. A package a built-in parser handles takes the parser's display name, so
 *      the banks Penny reads by name are named the way the Templates tab names
 *      them.
 *   2. Anything else drops the reverse-domain prefix and the boilerplate words
 *      vendors append (`android`, `mobile`, `release`…) and capitalises what is
 *      left: `org.telegram.messenger` → "Telegram", `am.ggtaxi.main` → "Ggtaxi".
 *
 * It is a label, never a key: filters and bindings stay keyed by the package.
 */

// Segments that name the platform or a build flavour rather than the app.
const GENERIC_SEGMENTS = new Set([
  'android', 'app', 'apps', 'client', 'main', 'mobile', 'mobileapp', 'prod',
  'production', 'release', 'beta', 'debug', 'lite',
]);

const capitalize = (word) => (word ? word.charAt(0).toUpperCase() + word.slice(1) : word);

/**
 * @param {string|null|undefined} packageName
 * @returns {string} a display name, or '' when there is no package to name
 */
export const appDisplayName = (packageName) => {
  if (!packageName) return '';
  const parser = getParserForPackage(packageName);
  if (parser && parser.displayName) return parser.displayName;
  const segments = String(packageName).split('.').filter(Boolean);
  // The first segment is the reverse-domain TLD (com, org, ru, am…) whenever
  // there is anything after it.
  const body = segments.length > 1 ? segments.slice(1) : segments;
  const meaningful = body.filter((segment) => !GENERIC_SEGMENTS.has(segment.toLowerCase()));
  // Every segment generic (`com.android.app`): fall back to the last one rather
  // than to nothing.
  const pick = meaningful[0] || body[body.length - 1] || packageName;
  return capitalize(pick);
};

/**
 * Whether Penny can read this app's notifications as transactions: a built-in
 * parser handles it, or one of the user's templates is scoped to it.
 *
 * @param {string|null|undefined} packageName
 * @param {Array<{ packageName?: string|null }>} [templates] - the user's templates
 * @returns {boolean}
 */
export const isBankApp = (packageName, templates = []) => {
  if (!packageName) return false;
  if (getParserForPackage(packageName)) return true;
  return templates.some((template) => template && template.packageName === packageName);
};

/**
 * The first letter of an app's display name, for its avatar tile.
 * @param {string|null|undefined} packageName
 * @returns {string}
 */
export const appInitial = (packageName) => {
  const name = appDisplayName(packageName);
  return name ? name.charAt(0).toUpperCase() : '?';
};
