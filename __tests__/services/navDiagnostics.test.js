import * as Sentry from '@sentry/react-native';
import Constants from 'expo-constants';
import {
  recordNav, getNavTrail, reportNavAnomaly, resetNavDiagnostics,
} from '../../app/services/navDiagnostics';

describe('navDiagnostics', () => {
  let now;
  let savedExtra;

  beforeEach(() => {
    jest.clearAllMocks();
    resetNavDiagnostics();
    now = 1_000_000;
    jest.spyOn(Date, 'now').mockImplementation(() => now);
    jest.spyOn(console, 'log').mockImplementation(() => {});
    jest.spyOn(console, 'warn').mockImplementation(() => {});
    // A DSN, so the Sentry wrappers forward instead of being no-ops.
    Constants.expoConfig = Constants.expoConfig || {};
    savedExtra = Constants.expoConfig.extra;
    Constants.expoConfig.extra = { ...(savedExtra || {}), sentry: { dsn: 'https://key@example.invalid/1' } };
  });

  afterEach(() => {
    Constants.expoConfig.extra = savedExtra;
    jest.restoreAllMocks();
  });

  describe('recordNav', () => {
    it('keeps the event in the trail, logs it and leaves a breadcrumb', () => {
      recordNav('tab-tap', { to: 'Graphs' });

      expect(getNavTrail()).toEqual([{ ago: 0, event: 'tab-tap', to: 'Graphs' }]);
      expect(console.log).toHaveBeenCalledWith('[nav] tab-tap', { to: 'Graphs' });
      expect(Sentry.addBreadcrumb).toHaveBeenCalledWith(expect.objectContaining({
        category: 'navigation', message: 'tab-tap', data: { to: 'Graphs' },
      }));
    });

    it('keeps a quiet event in the trail only', () => {
      recordNav('touch', { page: 1 }, { log: false });

      expect(getNavTrail()).toHaveLength(1);
      expect(console.log).not.toHaveBeenCalled();
      expect(Sentry.addBreadcrumb).not.toHaveBeenCalled();
    });

    it('keeps only the most recent 100 events, with their age', () => {
      for (let i = 0; i < 110; i += 1) {
        recordNav('touch', { i }, { log: false });
        now += 10;
      }
      const trail = getNavTrail();
      expect(trail).toHaveLength(100);
      expect(trail[0]).toEqual({ ago: 1000, event: 'touch', i: 10 });
      expect(trail[99]).toEqual({ ago: 10, event: 'touch', i: 109 });
    });
  });

  describe('reportNavAnomaly', () => {
    it('sends the snapshot and the trail to Sentry', () => {
      recordNav('tab-tap', { to: 'Graphs' });
      now += 50;

      expect(reportNavAnomaly('active-vs-strip-index', { active: 'Operations' })).toBe(true);
      expect(Sentry.captureMessage).toHaveBeenCalledWith('Navigation anomaly: active-vs-strip-index', {
        level: 'warning',
        tags: { nav_anomaly: 'active-vs-strip-index' },
        extra: {
          snapshot: { active: 'Operations' },
          trail: [{ ago: 50, event: 'tab-tap', to: 'Graphs' }],
        },
      });
      expect(console.warn).toHaveBeenCalledWith('[nav] anomaly: active-vs-strip-index', { active: 'Operations' });
    });

    it('sends one event per reason a minute, but warns every time', () => {
      reportNavAnomaly('strip-off-page');
      now += 30 * 1000;
      expect(reportNavAnomaly('strip-off-page')).toBe(false);
      expect(reportNavAnomaly('page-left-hidden')).toBe(true);
      now += 31 * 1000;
      expect(reportNavAnomaly('strip-off-page')).toBe(true);

      expect(Sentry.captureMessage).toHaveBeenCalledTimes(3);
      expect(console.warn).toHaveBeenCalledTimes(4);
    });

    it('throttles by the given key rather than the reason', () => {
      reportNavAnomaly('active-vs-strip-index', {}, { throttleKey: 'active-vs-strip-index' });
      expect(reportNavAnomaly('active-vs-strip-index+pill-off-tab', {}, { throttleKey: 'active-vs-strip-index' }))
        .toBe(false);
    });

    it('sends a forced report at most every 5 seconds', () => {
      expect(reportNavAnomaly('user-flagged', {}, { force: true })).toBe(true);
      now += 1000;
      expect(reportNavAnomaly('user-flagged', {}, { force: true })).toBe(false);
      now += 5000;
      expect(reportNavAnomaly('user-flagged', {}, { force: true })).toBe(true);
      expect(Sentry.captureMessage).toHaveBeenLastCalledWith(
        'Navigation anomaly: user-flagged',
        expect.objectContaining({ level: 'info' }),
      );
    });

    it('sends nothing to Sentry without a DSN', () => {
      Constants.expoConfig.extra = { sentry: {} };
      reportNavAnomaly('strip-off-page');
      expect(Sentry.captureMessage).not.toHaveBeenCalled();
    });
  });
});
