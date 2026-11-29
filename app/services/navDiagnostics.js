import { addBreadcrumb, captureMessage } from './sentry';

/**
 * Diagnostics for the tab navigator (SimpleTabs).
 *
 * Reported symptom: a tap on one page sometimes shows a different page, and the
 * only way out is to switch to another tab and back. Nobody knows the steps,
 * so this keeps a trail of what the navigator did (taps, swipes, snaps, deep
 * links, touches on the pages) and sends it to Sentry when:
 *
 * - the navigator's three notions of "where we are" disagree once motion has
 *   settled (React's `active` tab, the strip's `activeIndex`, and where the
 *   strip actually sits), or a page is left moved/hidden after a transition;
 * - a touch lands on a page other than the active one while nothing moves;
 * - the user long-presses a tab button (a manual "it just happened" marker).
 *
 * Only tab keys, indices, outcomes and rounded numbers go in here: never
 * amounts, names or any user text. Breadcrumbs and messages are not redacted.
 */

const TRAIL_MAX = 100;
// One Sentry event per reason per this window, so a stuck state that keeps
// failing the check does not send one per tap.
const REPORT_THROTTLE_MS = 60 * 1000;
// A report the user asked for (a long press) goes through, but not one per
// impatient repeat.
const FORCED_THROTTLE_MS = 5 * 1000;

let trail = [];
const lastReportAt = new Map();

/**
 * Record one navigator event. `log: false` keeps it in the trail only (for
 * high-frequency events such as touches), with no log line and no breadcrumb.
 */
export function recordNav(event, data = {}, { log = true } = {}) {
  trail.push({ at: Date.now(), event, ...data });
  if (trail.length > TRAIL_MAX) trail = trail.slice(-TRAIL_MAX);
  if (!log) return;
  addBreadcrumb({ category: 'navigation', message: event, data, level: 'info' });
  console.log(`[nav] ${event}`, data);
}

/** The trail, oldest first, each entry's time given as ms before `now`. */
export function getNavTrail(now = Date.now()) {
  return trail.map(({ at, ...rest }) => ({ ago: now - at, ...rest }));
}

/**
 * Report a navigator anomaly: a warning in the app's log (and Sentry's logs)
 * every time, a Sentry event with the snapshot and trail at most once a minute
 * per `throttleKey` (the reason by default). `force` is a report the user
 * asked for: throttled to one per 5 seconds instead. Returns whether a Sentry
 * event was sent.
 */
export function reportNavAnomaly(reason, snapshot = {}, { force = false, throttleKey = reason } = {}) {
  console.warn(`[nav] anomaly: ${reason}`, snapshot);
  const now = Date.now();
  const key = force ? `forced:${throttleKey}` : throttleKey;
  const last = lastReportAt.get(key);
  const window = force ? FORCED_THROTTLE_MS : REPORT_THROTTLE_MS;
  if (last !== undefined && now - last < window) return false;
  lastReportAt.set(key, now);
  captureMessage(`Navigation anomaly: ${reason}`, {
    level: force ? 'info' : 'warning',
    tags: { nav_anomaly: reason },
    extra: { snapshot, trail: getNavTrail(now) },
  });
  return true;
}

/** Tests only. */
export function resetNavDiagnostics() {
  trail = [];
  lastReportAt.clear();
}
