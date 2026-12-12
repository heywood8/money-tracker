let mainActivityCb;

jest.mock('@expo/config-plugins', () => ({
  withMainActivity: (config, cb) => {
    mainActivityCb = cb;
    return config;
  },
}));

const withDroppedViewState = require('../../plugins/withDroppedViewState');

const { addDroppedViewState } = withDroppedViewState;

// The Expo SDK 56 bare template's MainActivity, trimmed to what the plugin reads.
const TEMPLATE = [
  'package com.heywood8.monkeep',
  '',
  'import android.os.Build',
  'import android.os.Bundle',
  '',
  'import com.facebook.react.ReactActivity',
  '',
  'class MainActivity : ReactActivity() {',
  '  override fun onCreate(savedInstanceState: Bundle?) {',
  '    setTheme(R.style.AppTheme);',
  '    super.onCreate(null)',
  '  }',
  '',
  '  override fun getMainComponentName(): String = "main"',
  '}',
  '',
].join('\n');

describe('withDroppedViewState', () => {
  beforeEach(() => {
    mainActivityCb = undefined;
  });

  it('drops the view hierarchy state after the framework saves it', () => {
    const out = addDroppedViewState(TEMPLATE);
    expect(out).toContain('override fun onSaveInstanceState(outState: Bundle) {');
    const body = out.slice(out.indexOf('override fun onSaveInstanceState'));
    // super first, so the key exists by the time it is removed.
    expect(body.indexOf('super.onSaveInstanceState(outState)'))
      .toBeLessThan(body.indexOf('outState.remove("android:viewHierarchyState")'));
    // Inside the class, and the rest of the class is untouched.
    expect(out.indexOf('override fun onSaveInstanceState'))
      .toBeGreaterThan(out.indexOf('class MainActivity : ReactActivity() {'));
    expect(out).toContain('super.onCreate(null)');
    expect(out).toContain('override fun getMainComponentName(): String = "main"');
  });

  it('is idempotent across repeated prebuilds', () => {
    const once = addDroppedViewState(TEMPLATE);
    expect(addDroppedViewState(once)).toBe(once);
    expect(once.match(/override fun onSaveInstanceState/g)).toHaveLength(1);
  });

  it('adds the Bundle import when the template lacks it', () => {
    const noImport = TEMPLATE.replace('import android.os.Bundle\n', '');
    const out = addDroppedViewState(noImport);
    expect(out.match(/^import android\.os\.Bundle$/gm)).toHaveLength(1);
  });

  it('refuses to add a second onSaveInstanceState override', () => {
    const existing = TEMPLATE.replace(
      'class MainActivity : ReactActivity() {\n',
      'class MainActivity : ReactActivity() {\n  override fun onSaveInstanceState(outState: Bundle) {}\n',
    );
    expect(() => addDroppedViewState(existing)).toThrow(/already overrides/);
  });

  it('throws when MainActivity is not where the template puts it', () => {
    expect(() => addDroppedViewState('package x\n')).toThrow(/MainActivity/);
  });

  it('rewrites a Kotlin MainActivity through withMainActivity', () => {
    withDroppedViewState({});
    const out = mainActivityCb({ modResults: { language: 'kt', contents: TEMPLATE } });
    expect(out.modResults.contents).toContain('outState.remove("android:viewHierarchyState")');
  });

  it('rejects a Java MainActivity instead of writing Kotlin into it', () => {
    withDroppedViewState({});
    expect(() => mainActivityCb({ modResults: { language: 'java', contents: '' } }))
      .toThrow(/Kotlin/);
  });
});
