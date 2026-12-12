const { withMainActivity } = require('@expo/config-plugins');

/**
 * Expo Config Plugin: stop MainActivity from sending the saved view hierarchy
 * to the system when the app goes to the background.
 *
 * React Native gives every native view an id (its react tag), and Android's
 * default View#onSaveInstanceState stores an entry for every view that has an
 * id. Penny keeps every tab mounted (SimpleTabs) and the notification-processing
 * panel keeps all four of its pages mounted, so the tree runs to thousands of
 * views. Their entries alone reached ~620 KB under "android:viewHierarchyState",
 * past the ~1 MB binder buffer the stop transaction shares, and the app crashed
 * with TransactionTooLargeException in ActivityClient.activityStopped
 * (Sentry PENNY-1A).
 *
 * The state is never read back: MainActivity calls super.onCreate(null) (the
 * Expo template does this for react-native-screens), and React Native rebuilds
 * its views from JS rather than restoring them. So the bundle is dropped after
 * the framework fills it. Other entries (androidx saved-state registry) stay.
 */

const MARKER = '// penny: drop-view-hierarchy-state';
const VIEW_HIERARCHY_KEY = 'android:viewHierarchyState';

const OVERRIDE = `
  ${MARKER}
  // React Native views all carry ids, so Android saves an entry for each of
  // them on stop. With every tab mounted that bundle can pass the binder limit
  // and crash with TransactionTooLargeException. onCreate passes null to super,
  // so the saved view state is never restored anyway: drop it before it is sent.
  override fun onSaveInstanceState(outState: Bundle) {
    super.onSaveInstanceState(outState)
    outState.remove("${VIEW_HIERARCHY_KEY}")
  }
`;

const CLASS_RE = /class\s+MainActivity\s*:\s*ReactActivity\(\)\s*\{\n/;

function addDroppedViewState(contents) {
  if (contents.includes(MARKER)) return contents;
  if (/override\s+fun\s+onSaveInstanceState\s*\(/.test(contents)) {
    throw new Error(
      'withDroppedViewState: MainActivity already overrides onSaveInstanceState; merge the view-state drop into it by hand.',
    );
  }
  if (!CLASS_RE.test(contents)) {
    throw new Error('withDroppedViewState: could not find `class MainActivity : ReactActivity() {`.');
  }

  let out = contents.replace(CLASS_RE, (match) => `${match}${OVERRIDE}\n`);
  if (!/^import\s+android\.os\.Bundle\s*$/m.test(out)) {
    out = out.replace(/^(package\s+[^\n]+\n)/m, '$1\nimport android.os.Bundle\n');
  }
  return out;
}

const withDroppedViewState = (config) =>
  withMainActivity(config, (cfg) => {
    if (cfg.modResults.language !== 'kt') {
      throw new Error('withDroppedViewState: only a Kotlin MainActivity is supported.');
    }
    cfg.modResults.contents = addDroppedViewState(cfg.modResults.contents);
    return cfg;
  });

module.exports = withDroppedViewState;
module.exports.addDroppedViewState = addDroppedViewState;
module.exports.VIEW_HIERARCHY_KEY = VIEW_HIERARCHY_KEY;
