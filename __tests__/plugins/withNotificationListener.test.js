let manifestCb;
let dangerousCb;
let mainAppCb;

jest.mock('@expo/config-plugins', () => ({
  withAndroidManifest: (config, cb) => {
    manifestCb = cb;
    return config;
  },
  withDangerousMod: (config, [, cb]) => {
    dangerousCb = cb;
    return config;
  },
  withMainApplication: (config, cb) => {
    mainAppCb = cb;
    return config;
  },
}));

// Capture the native sources the dangerous mod writes without touching disk.
jest.mock('fs', () => ({
  mkdirSync: jest.fn(),
  writeFileSync: jest.fn(),
}));

const withNotificationListener = require('../../plugins/withNotificationListener');

describe('withNotificationListener', () => {
  beforeEach(() => {
    manifestCb = undefined;
    dangerousCb = undefined;
    mainAppCb = undefined;
  });

  it('adds a notification listener service to the manifest', () => {
    withNotificationListener({});
    const config = { modResults: { manifest: { application: [{ $: {} }] } } };
    const out = manifestCb(config);
    const services = out.modResults.manifest.application[0].service;

    expect(services).toHaveLength(1);
    expect(services[0].$).toMatchObject({
      'android:name': '.PennyNotificationListenerService',
      'android:exported': 'true',
      'android:permission':
        'android.permission.BIND_NOTIFICATION_LISTENER_SERVICE',
    });
    expect(services[0]['intent-filter'][0].action[0].$['android:name']).toBe(
      'android.service.notification.NotificationListenerService',
    );
  });

  it('is idempotent (does not duplicate the service)', () => {
    withNotificationListener({});
    const config = { modResults: { manifest: { application: [{ $: {} }] } } };
    manifestCb(config);
    manifestCb(config);
    expect(config.modResults.manifest.application[0].service).toHaveLength(1);
  });

  it('throws if there is no <application>', () => {
    withNotificationListener({});
    const config = { modResults: { manifest: {} } };
    expect(() => manifestCb(config)).toThrow(/application/);
  });

  it('registers the native package in a modern apply-block MainApplication', () => {
    withNotificationListener({});
    const config = {
      modResults: {
        language: 'kt',
        contents: [
          'override fun getPackages(): List<ReactPackage> =',
          '    PackageList(this).packages.apply {',
          '      // add(MyReactNativePackage())',
          '    }',
        ].join('\n'),
      },
    };
    const out = mainAppCb(config);
    expect(out.modResults.contents).toContain('add(PennyNotificationsPackage())');
  });

  it('registers the native package in an older val-based MainApplication', () => {
    withNotificationListener({});
    const config = {
      modResults: {
        language: 'kt',
        contents: [
          'override fun getPackages(): List<ReactPackage> {',
          '    val packages = PackageList(this).packages',
          '    return packages',
          '}',
        ].join('\n'),
      },
    };
    const out = mainAppCb(config);
    expect(out.modResults.contents).toContain(
      'packages.add(PennyNotificationsPackage())',
    );
  });

  it('does not register the native package twice', () => {
    withNotificationListener({});
    const config = {
      modResults: {
        language: 'kt',
        contents: [
          '    val packages = PackageList(this).packages',
          '    packages.add(PennyNotificationsPackage())',
          '    return packages',
        ].join('\n'),
      },
    };
    const out = mainAppCb(config);
    const occurrences = out.modResults.contents.split(
      'packages.add(PennyNotificationsPackage())',
    ).length - 1;
    expect(occurrences).toBe(1);
  });

  it('throws if the package list anchor is missing in MainApplication', () => {
    withNotificationListener({});
    const config = { modResults: { language: 'kt', contents: 'class MainApplication' } };
    expect(() => mainAppCb(config)).toThrow(/package list/);
  });

  const writtenService = async () => {
    const fs = require('fs');
    fs.writeFileSync.mockClear();
    withNotificationListener({});
    await dangerousCb({ modRequest: { projectRoot: '/proj' } });

    const serviceWrite = fs.writeFileSync.mock.calls.find(
      ([filePath]) =>
        typeof filePath === 'string' && filePath.endsWith('PennyNotificationListenerService.kt'),
    );
    expect(serviceWrite).toBeTruthy();
    return serviceWrite[1];
  };

  // The window doubles as the ingestion buffer between background passes, so it
  // is sized for a bursty stretch rather than for what the viewer shows.
  it('records the latest 50 notifications in the listener service', async () => {
    expect(await writtenService()).toContain('const val MAX_STORED = 50');
  });

  // The service ends with Penny's process, and Android takes a moment to bind it
  // again. A payment announced meanwhile is still in the shade. What is on record
  // already must not come in again: it could be booked a second time.
  it('takes what was posted while the service was not bound, and nothing twice', async () => {
    const service = await writtenService();
    const catchUp = service.match(/override fun onListenerConnected\(\) \{[\s\S]*?\n {4}\}\n/)?.[0];
    expect(catchUp).toContain('val latest = latestPostTime(applicationContext)');
    expect(catchUp).toContain('if (latest == 0L) return');
    expect(catchUp).toContain('val since = maxOf(latest, System.currentTimeMillis() - CATCH_UP_MS)');
    expect(catchUp).toMatch(/activeNotifications\.filter \{ it\.postTime > since \}/);
    // One that cannot be read stays in the shade: without the guard Penny would close over it at
    // every start.
    expect(catchUp).toContain('.forEach { runCatching { onNotificationPosted(it) } }');
  });
});
