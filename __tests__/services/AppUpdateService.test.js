import {
  parseVersionFromRelease,
  compareVersions,
  extractApkAsset,
  apkAbiOf,
  preflightInstall,
  listDownloadedApks,
  extractChecksumAsset,
  checkForAppUpdate,
  cleanupOldApks,
  checkAlreadyDownloaded,
  verifyCachedApk,
  verifyApkStructure,
  deleteDownloadedApk,
  sanitizeFilename,
  fetchExpectedChecksum,
  computeFileMd5,
  downloadAndInstallApk,
  fetchBuildProgress,
  fetchBuildProgressByVersion,
  fetchActiveBuildRuns,
  fetchBuildStateByVersion,
  resetEtagCache,
  launchApkInstaller,
  installApk,
  UPDATE_ERROR,
} from '../../app/services/AppUpdateService';

import { describeUpdateError } from '../../app/utils/updateErrors';

jest.mock('expo-file-system/legacy', () => ({
  cacheDirectory: 'file:///cache/',
  readDirectoryAsync: jest.fn(),
  getInfoAsync: jest.fn(),
  deleteAsync: jest.fn(),
  createDownloadResumable: jest.fn(),
  getContentUriAsync: jest.fn(),
  readAsStringAsync: jest.fn(),
  EncodingType: { Base64: 'base64' },
}));

jest.mock('expo-intent-launcher', () => ({
  startActivityAsync: jest.fn(),
}));

// The session installer has its own tests (silentInstaller.test.js); here it is a switch. Off by
// default, which is every device the system installer handles: Android 11 and older, a build
// without the native module, a user who has not yet allowed Penny to install apps.
const mockCanInstallSilently = jest.fn(() => false);
const mockInstallSilently = jest.fn();
// null is "this build cannot say", which assumes an ARM phone; a test sets a list to be an x86 one.
const mockGetSupportedAbis = jest.fn(() => null);
const mockIsInstallBusy = jest.fn(() => false);
jest.mock('../../app/services/silentInstaller', () => ({
  canInstallSilently: (...args) => mockCanInstallSilently(...args),
  installSilently: (...args) => mockInstallSilently(...args),
  getSupportedAbis: (...args) => mockGetSupportedAbis(...args),
  isInstallBusy: (...args) => mockIsInstallBusy(...args),
}));

const FileSystem = require('expo-file-system/legacy');

describe('AppUpdateService', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanInstallSilently.mockReturnValue(false);
    mockGetSupportedAbis.mockReturnValue(null);
    mockIsInstallBusy.mockReturnValue(false);
    // The ETag cache lives at module scope; clear it so one test's cached listing
    // cannot answer another test's request with a 304.
    resetEtagCache();
  });

  describe('cleanupOldApks', () => {
    beforeEach(() => {
      jest.spyOn(console, 'log').mockImplementation(() => {});
    });

    afterEach(() => {
      console.log.mockRestore();
    });

    it('does nothing when apk count is at or below keep limit', async () => {
      FileSystem.readDirectoryAsync.mockResolvedValue(['penny-v1.apk', 'penny-v2.apk', 'penny-v3.apk']);
      FileSystem.getInfoAsync.mockResolvedValue({ modificationTime: 1000 });

      await cleanupOldApks('file:///cache/', 3);

      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
      expect(console.log).toHaveBeenCalledWith('[AppUpdate] apk cleanup: 3 apk(s) found, none deleted (limit: 3)');
    });

    it('deletes oldest apks keeping only the 3 newest', async () => {
      FileSystem.readDirectoryAsync.mockResolvedValue([
        'penny-v1.apk',
        'penny-v2.apk',
        'penny-v3.apk',
        'penny-v4.apk',
        'penny-v5.apk',
      ]);
      FileSystem.getInfoAsync.mockImplementation((uri) => {
        const times = {
          'file:///cache/penny-v1.apk': 1000,
          'file:///cache/penny-v2.apk': 2000,
          'file:///cache/penny-v3.apk': 3000,
          'file:///cache/penny-v4.apk': 4000,
          'file:///cache/penny-v5.apk': 5000,
        };
        return Promise.resolve({ modificationTime: times[uri] || 0 });
      });
      FileSystem.deleteAsync.mockResolvedValue();

      await cleanupOldApks('file:///cache/', 3);

      expect(FileSystem.deleteAsync).toHaveBeenCalledTimes(2);
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith('file:///cache/penny-v1.apk', { idempotent: true });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith('file:///cache/penny-v2.apk', { idempotent: true });
      expect(console.log).toHaveBeenCalledWith('[AppUpdate] apk cleanup: 5 apk(s) found, 2 deleted (limit: 3)');
    });

    it('ignores non-apk files', async () => {
      FileSystem.readDirectoryAsync.mockResolvedValue([
        'penny-v1.apk',
        'penny-v2.apk',
        'some-log.txt',
        'penny-v3.apk',
        'penny-v4.apk',
      ]);
      FileSystem.getInfoAsync.mockImplementation((uri) => {
        const times = {
          'file:///cache/penny-v1.apk': 1000,
          'file:///cache/penny-v2.apk': 2000,
          'file:///cache/penny-v3.apk': 3000,
          'file:///cache/penny-v4.apk': 4000,
        };
        return Promise.resolve({ modificationTime: times[uri] || 0 });
      });
      FileSystem.deleteAsync.mockResolvedValue();

      await cleanupOldApks('file:///cache/', 3);

      expect(FileSystem.deleteAsync).toHaveBeenCalledTimes(1);
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith('file:///cache/penny-v1.apk', { idempotent: true });
    });

    it('handles missing modificationTime gracefully', async () => {
      FileSystem.readDirectoryAsync.mockResolvedValue(['penny-v1.apk', 'penny-v2.apk', 'penny-v3.apk', 'penny-v4.apk']);
      FileSystem.getInfoAsync.mockResolvedValue({});
      FileSystem.deleteAsync.mockResolvedValue();

      await cleanupOldApks('file:///cache/', 3);

      expect(FileSystem.deleteAsync).toHaveBeenCalledTimes(1);
    });
  });

  describe('parseVersionFromRelease', () => {
    it('parses plain semver tag', async () => {
      expect(parseVersionFromRelease({ tag_name: 'v1.2.3' })).toBe('1.2.3');
    });

    it('parses prefixed tag name', async () => {
      expect(parseVersionFromRelease({ tag_name: 'penny-v0.50.4' })).toBe('0.50.4');
    });

    it('falls back to release name when tag is invalid', async () => {
      expect(parseVersionFromRelease({ tag_name: 'latest', name: 'Release 2.1.0' })).toBe('2.1.0');
    });
  });

  describe('compareVersions', () => {
    it('returns 1 when left version is newer', async () => {
      expect(compareVersions('1.3.0', '1.2.9')).toBe(1);
    });

    it('returns -1 when left version is older', async () => {
      expect(compareVersions('0.49.9', '0.50.0')).toBe(-1);
    });

    it('returns 0 for equivalent normalized versions', async () => {
      expect(compareVersions('v1.2.3', 'release-1.2.3')).toBe(0);
    });
  });

  describe('extractApkAsset', () => {
    it('returns first valid apk asset', async () => {
      const asset = extractApkAsset([
        { name: 'notes.txt', browser_download_url: 'https://example.com/notes.txt' },
        { name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/penny.apk' },
      ]);

      expect(asset.browser_download_url).toBe('https://example.com/penny.apk');
    });

    it('returns null when no apk assets exist', async () => {
      expect(extractApkAsset([{ name: 'archive.zip', browser_download_url: 'https://example.com/archive.zip' }])).toBeNull();
    });

    it('prefers the non-x86 apk when a release carries both ABIs', async () => {
      // Asset order is not guaranteed by the GitHub API, so the x86_64 build may
      // come first. Real devices are arm64 and must not be handed an x86_64 APK.
      const asset = extractApkAsset([
        { name: 'penny-v1.0.0_x86_64.apk', browser_download_url: 'https://example.com/penny-x86_64.apk' },
        { name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/penny.apk' },
      ]);

      expect(asset.browser_download_url).toBe('https://example.com/penny.apk');
    });

    it('prefers the _arm64-suffixed apk over other ABIs (future rename)', async () => {
      const asset = extractApkAsset([
        { name: 'penny-v1.0.0_x86_64.apk', browser_download_url: 'https://example.com/penny-x86_64.apk' },
        { name: 'penny-v1.0.0_arm64.apk', browser_download_url: 'https://example.com/penny-arm64.apk' },
      ]);

      expect(asset.browser_download_url).toBe('https://example.com/penny-arm64.apk');
    });

    // The field report: the x86_64 build is attached first and the arm64 one minutes later, and an
    // ARM phone that checked in between was handed the x86_64 APK (NO_MATCHING_ABIS).
    it('never falls back to an x86_64 apk on an ARM device, even when it is the only one', async () => {
      expect(extractApkAsset([
        { name: 'penny-v1.0.0_x86_64.apk', browser_download_url: 'https://example.com/penny-x86_64.apk' },
      ])).toBeNull();
    });

    it('ignores an x86 apk listed first and takes the arm64 one', async () => {
      const asset = extractApkAsset([
        { name: 'penny-v1.0.0_x86_64.apk', browser_download_url: 'https://example.com/penny-x86_64.apk' },
        { name: 'penny-v1.0.0_x86_64.apk.md5', browser_download_url: 'https://example.com/penny-x86_64.apk.md5' },
        { name: 'penny-v1.0.0_arm64.apk', browser_download_url: 'https://example.com/penny-arm64.apk' },
      ]);

      expect(asset.browser_download_url).toBe('https://example.com/penny-arm64.apk');
    });

    it('prefers arm64-v8a, then armeabi-v7a, then an apk that names no ABI', async () => {
      const assets = [
        { name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/universal.apk' },
        { name: 'penny-v1.0.0_armeabi-v7a.apk', browser_download_url: 'https://example.com/v7a.apk' },
        { name: 'penny-v1.0.0_arm64.apk', browser_download_url: 'https://example.com/arm64.apk' },
      ];
      const abis = ['arm64-v8a', 'armeabi-v7a', 'armeabi'];

      expect(extractApkAsset(assets, { abis }).browser_download_url).toBe('https://example.com/arm64.apk');
      expect(extractApkAsset(assets.filter((a) => !/arm64/.test(a.name)), { abis }).browser_download_url)
        .toBe('https://example.com/v7a.apk');
      expect(extractApkAsset(assets.filter((a) => /penny-v1.0.0.apk/.test(a.name)), { abis }).browser_download_url)
        .toBe('https://example.com/universal.apk');
    });

    it('takes the unsuffixed apk over nothing, but an ABI match over it', async () => {
      const asset = extractApkAsset([
        { name: 'penny-v1.0.0_x86_64.apk', browser_download_url: 'https://example.com/x86.apk' },
        { name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/universal.apk' },
      ]);

      expect(asset.browser_download_url).toBe('https://example.com/universal.apk');
    });

    it('reads the device ABIs from the installer when none are passed', async () => {
      mockGetSupportedAbis.mockReturnValue(['x86_64', 'x86']);
      const asset = extractApkAsset([
        { name: 'penny-v1.0.0_arm64.apk', browser_download_url: 'https://example.com/arm64.apk' },
        { name: 'penny-v1.0.0_x86_64.apk', browser_download_url: 'https://example.com/x86.apk' },
      ]);

      expect(asset.browser_download_url).toBe('https://example.com/x86.apk');
    });

    it('treats a release with only the x86_64 apk as not ready on an ARM device', async () => {
      const fetchImpl = jest.fn(async () => ({
        ok: true,
        status: 200,
        headers: { get: () => null },
        json: async () => [{
          tag_name: 'penny-v9.9.9',
          name: 'v9.9.9',
          body: 'notes',
          assets: [{ name: 'penny-v9.9.9_x86_64.apk', browser_download_url: 'https://example.com/penny-x86_64.apk' }],
        }],
      }));

      const result = await checkForAppUpdate({ currentVersion: '1.0.0', fetchImpl });

      expect(result.isUpdateAvailable).toBe(false);
      expect(result.errorCode).toBe('releases_without_apks');
    });
  });

  describe('apkAbiOf', () => {
    it('names the ABI a release apk is built for, and null when it names none', () => {
      expect(apkAbiOf('penny-v1.0.0_x86_64.apk')).toBe('x86_64');
      expect(apkAbiOf('penny-v1.0.0_x86.apk')).toBe('x86');
      expect(apkAbiOf('penny-v1.0.0_arm64.apk')).toBe('arm64-v8a');
      expect(apkAbiOf('penny-v1.0.0_armeabi-v7a.apk')).toBe('armeabi-v7a');
      expect(apkAbiOf('penny-v1.0.0.apk')).toBeNull();
      expect(apkAbiOf(undefined)).toBeNull();
    });
  });

  describe('an apk built for another CPU', () => {
    const X86_URL = 'https://github.com/heywood8/money-tracker/releases/download/v1.2.3/penny-v1.2.3_x86_64.apk';

    it('is refused before it is downloaded', async () => {
      await expect(downloadAndInstallApk(X86_URL, jest.fn())).rejects.toMatchObject({
        code: UPDATE_ERROR.INCOMPATIBLE_APK,
      });
      expect(FileSystem.createDownloadResumable).not.toHaveBeenCalled();
    });

    it('is refused before it is installed, when an earlier download left it in the cache', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 1000 });

      await expect(launchApkInstaller('file:///cache/penny-v1.2.3_x86_64.apk', { silent: true }))
        .rejects.toMatchObject({ code: UPDATE_ERROR.INCOMPATIBLE_APK });
      expect(mockInstallSilently).not.toHaveBeenCalled();
    });

    it('is left out of the downloaded builds the panel offers', async () => {
      FileSystem.readDirectoryAsync.mockResolvedValue([
        'penny-v1.2.3_x86_64.apk',
        'penny-v1.2.2_arm64.apk',
        'penny-v1.2.1.apk',
      ]);
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 1000, modificationTime: 1 });

      const list = await listDownloadedApks('file:///cache/');

      expect(list.map((entry) => entry.filename).sort()).toEqual(['penny-v1.2.1.apk', 'penny-v1.2.2_arm64.apk']);
    });

    it('is accepted on a device that runs it', async () => {
      mockGetSupportedAbis.mockReturnValue(['x86_64']);
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 1000 });

      await expect(preflightInstall('file:///cache/penny-v1.2.3_x86_64.apk')).resolves.toBeUndefined();
    });
  });

  describe('preflightInstall', () => {
    const APK = 'file:///cache/penny-v1.2.3_arm64.apk';

    it('passes when the apk is on disk and nothing is being staged', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 1000 });

      await expect(preflightInstall(APK, { silent: true })).resolves.toBeUndefined();
    });

    it('says an install is in progress while the native side is staging one', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 1000 });
      mockIsInstallBusy.mockReturnValue(true);

      await expect(preflightInstall(APK, { silent: true }))
        .rejects.toMatchObject({ code: UPDATE_ERROR.UPDATE_IN_PROGRESS });
    });

    it('refuses with the code whose dialog says the previous install has not finished', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 1000 });
      mockIsInstallBusy.mockReturnValue(true);

      const error = await preflightInstall(APK, { silent: true }).catch((e) => e);

      expect(describeUpdateError(error, (key) => key, 'fallback', 'fallback')).toBe('update_in_progress');
    });

    it('does not ask the session installer on the system-installer route', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 1000 });
      mockIsInstallBusy.mockReturnValue(true);

      await expect(preflightInstall(APK, { silent: false })).resolves.toBeUndefined();
      expect(mockIsInstallBusy).not.toHaveBeenCalled();
    });

    it('reports a missing apk as such', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: false, size: 0 });

      await expect(preflightInstall(APK, { silent: true }))
        .rejects.toMatchObject({ code: UPDATE_ERROR.FILE_MISSING });
    });
  });

  describe('checkAlreadyDownloaded', () => {
    it('returns local URI when APK file exists and has content', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 12345678 });

      const uri = await checkAlreadyDownloaded(
        'https://github.com/heywood8/money-tracker/releases/download/v1.2.3/penny-v1.2.3.apk',
        'file:///cache/',
      );

      expect(uri).toBe('file:///cache/penny-v1.2.3.apk');
      expect(FileSystem.getInfoAsync).toHaveBeenCalledWith('file:///cache/penny-v1.2.3.apk');
    });

    it('returns null when APK file does not exist', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: false, size: 0 });

      const uri = await checkAlreadyDownloaded(
        'https://github.com/heywood8/money-tracker/releases/download/v1.2.3/penny-v1.2.3.apk',
        'file:///cache/',
      );

      expect(uri).toBeNull();
    });

    it('returns null when file exists but has zero size (incomplete download)', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 0 });

      const uri = await checkAlreadyDownloaded(
        'https://github.com/heywood8/money-tracker/releases/download/v1.2.3/penny-v1.2.3.apk',
        'file:///cache/',
      );

      expect(uri).toBeNull();
    });

    it('returns null when download URL has no APK filename', async () => {
      const uri = await checkAlreadyDownloaded(
        'https://github.com/heywood8/money-tracker/releases/tag/v1.2.3',
        'file:///cache/',
      );

      expect(uri).toBeNull();
      expect(FileSystem.getInfoAsync).not.toHaveBeenCalled();
    });

    it('returns null when getInfoAsync throws', async () => {
      FileSystem.getInfoAsync.mockRejectedValue(new Error('filesystem error'));

      const uri = await checkAlreadyDownloaded(
        'https://github.com/heywood8/money-tracker/releases/download/v1.2.3/penny-v1.2.3.apk',
        'file:///cache/',
      );

      expect(uri).toBeNull();
    });

    it('strips query params from URL when building local path', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 5000000 });

      const uri = await checkAlreadyDownloaded(
        'https://example.com/penny-v1.2.3.apk?sig=abc123',
        'file:///cache/',
      );

      expect(FileSystem.getInfoAsync).toHaveBeenCalledWith('file:///cache/penny-v1.2.3.apk');
      expect(uri).toBe('file:///cache/penny-v1.2.3.apk');
    });
  });

  describe('checkForAppUpdate', () => {
    it('reports update availability when latest release is newer', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v0.50.4',
            assets: [{ name: 'penny-v0.50.4.apk', browser_download_url: 'https://example.com/penny-v0.50.4.apk' }],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.50.4',
            published_at: '2026-03-21T08:00:00Z',
          },
        ]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.3',
        fetchImpl,
      });

      expect(result.success).toBe(true);
      expect(result.isUpdateAvailable).toBe(true);
      expect(result.latestVersion).toBe('0.50.4');
      expect(result.downloadUrl).toContain('.apk');
    });

    it('returns no-update when versions match', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v0.50.3',
            assets: [{ name: 'penny-v0.50.3.apk', browser_download_url: 'https://example.com/penny-v0.50.3.apk' }],
          },
        ]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.3',
        fetchImpl,
      });

      expect(result.success).toBe(true);
      expect(result.isUpdateAvailable).toBe(false);
    });

    it('includes recentReleaseNotes with up to 10 APK releases when up to date', async () => {
      const apk = (v) => ({ name: `penny-v${v}.apk`, browser_download_url: `https://example.com/penny-v${v}.apk` });
      const releases = Array.from({ length: 12 }, (_, i) => ({
        tag_name: `v0.50.${i + 1}`,
        assets: [apk(`0.50.${i + 1}`)],
        body: `Release notes for 0.50.${i + 1}`,
      }));
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => releases,
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.12',
        fetchImpl,
      });

      expect(result.success).toBe(true);
      expect(result.isUpdateAvailable).toBe(false);
      expect(result.recentReleaseNotes).not.toBeNull();
      expect(result.recentReleaseNotes.length).toBe(10);
      expect(result.releasesUrl).toBe('https://github.com/heywood8/money-tracker/releases');
    });

    it('includes recentReleaseNotes in available result and excludes releases without notes', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v0.50.5',
            assets: [{ name: 'penny-v0.50.5.apk', browser_download_url: 'https://example.com/penny-v0.50.5.apk' }],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.50.5',
            body: 'New features in 0.50.5',
          },
          {
            tag_name: 'v0.50.4',
            assets: [{ name: 'penny-v0.50.4.apk', browser_download_url: 'https://example.com/penny-v0.50.4.apk' }],
            // no body — should be excluded from recentReleaseNotes
          },
          {
            tag_name: 'v0.50.3',
            assets: [{ name: 'penny-v0.50.3.apk', browser_download_url: 'https://example.com/penny-v0.50.3.apk' }],
            body: 'Fixes in 0.50.3',
          },
        ]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.3',
        fetchImpl,
      });

      expect(result.success).toBe(true);
      expect(result.isUpdateAvailable).toBe(true);
      expect(result.recentReleaseNotes).not.toBeNull();
      expect(result.recentReleaseNotes.length).toBe(2); // 0.50.5 and 0.50.3 have bodies; 0.50.4 does not
      expect(result.recentReleaseNotes[0].version).toBe('0.50.5');
      expect(result.recentReleaseNotes[1].version).toBe('0.50.3');
      expect(result.releasesUrl).toBe('https://github.com/heywood8/money-tracker/releases');
    });

    it('propagates the release published_at timestamp into changelog entries', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v0.50.5',
            assets: [{ name: 'penny-v0.50.5.apk', browser_download_url: 'https://example.com/penny-v0.50.5.apk' }],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.50.5',
            body: 'New features in 0.50.5',
            published_at: '2026-06-17T14:30:00Z',
          },
          {
            tag_name: 'v0.50.3',
            assets: [{ name: 'penny-v0.50.3.apk', browser_download_url: 'https://example.com/penny-v0.50.3.apk' }],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.50.3',
            body: 'Fixes in 0.50.3',
            published_at: '2026-06-10T09:15:00Z',
          },
        ]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.3',
        fetchImpl,
      });

      // The newer release surfaces its timestamp in both the update changelog and the recent list.
      expect(result.releaseNotes[0].publishedAt).toBe('2026-06-17T14:30:00Z');
      expect(result.recentReleaseNotes[0].publishedAt).toBe('2026-06-17T14:30:00Z');
      expect(result.recentReleaseNotes[1].publishedAt).toBe('2026-06-10T09:15:00Z');
      // The release page URL travels with the changelog entries so the version can deep-link to it.
      expect(result.releaseNotes[0].releaseUrl).toBe('https://github.com/heywood8/money-tracker/releases/tag/v0.50.5');
      expect(result.recentReleaseNotes[0].releaseUrl).toBe('https://github.com/heywood8/money-tracker/releases/tag/v0.50.5');
    });

    it("carries each release's own downloadUrl and checksumUrl so every release is individually installable", async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v0.50.5',
            assets: [
              { name: 'penny-v0.50.5.apk', browser_download_url: 'https://example.com/penny-v0.50.5.apk' },
              { name: 'penny-v0.50.5.apk.md5', browser_download_url: 'https://example.com/penny-v0.50.5.apk.md5' },
            ],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.50.5',
            body: 'New features in 0.50.5',
          },
          {
            tag_name: 'v0.50.3',
            assets: [{ name: 'penny-v0.50.3.apk', browser_download_url: 'https://example.com/penny-v0.50.3.apk' }],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.50.3',
            body: 'Fixes in 0.50.3',
          },
        ]),
      });

      const result = await checkForAppUpdate({ currentVersion: '0.50.3', fetchImpl });

      // The candidate exposes its APK + checksum so the panel offers a per-release download button.
      expect(result.releaseNotes[0].version).toBe('0.50.5');
      expect(result.releaseNotes[0].downloadUrl).toBe('https://example.com/penny-v0.50.5.apk');
      expect(result.releaseNotes[0].checksumUrl).toBe('https://example.com/penny-v0.50.5.apk.md5');

      // Older releases in the recent list carry their own URLs too (checksum null when not attached).
      const recent = Object.fromEntries(result.recentReleaseNotes.map((r) => [r.version, r]));
      expect(recent['0.50.5'].downloadUrl).toBe('https://example.com/penny-v0.50.5.apk');
      expect(recent['0.50.5'].checksumUrl).toBe('https://example.com/penny-v0.50.5.apk.md5');
      expect(recent['0.50.3'].downloadUrl).toBe('https://example.com/penny-v0.50.3.apk');
      expect(recent['0.50.3'].checksumUrl).toBeNull();
    });

    it('handles GitHub rate limiting response gracefully', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: false,
        status: 403,
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.3',
        fetchImpl,
      });

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe('rate_limited');
    });

    it('skips releases without APK and uses the next one that has an APK', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v0.50.5',
            assets: [],
          },
          {
            tag_name: 'v0.50.4',
            assets: [{ name: 'penny-v0.50.4.apk', browser_download_url: 'https://example.com/penny-v0.50.4.apk' }],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.50.4',
            published_at: '2026-03-20T08:00:00Z',
          },
        ]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.3',
        fetchImpl,
      });

      expect(result.success).toBe(true);
      expect(result.isUpdateAvailable).toBe(true);
      expect(result.latestVersion).toBe('0.50.4');
      expect(result.downloadUrl).toContain('penny-v0.50.4.apk');
    });

    it('returns releases_without_apks error when all releases lack APKs', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          { tag_name: 'v0.50.5', assets: [], body: 'Notes for 0.50.5' },
          { tag_name: 'v0.50.4', assets: [{ name: 'notes.txt', browser_download_url: 'https://example.com/notes.txt' }] },
          { tag_name: 'v0.50.3', assets: [] },
          // 0.50.0 = current version — has APK, should appear in recentReleaseNotes
          { tag_name: 'v0.50.0', assets: [{ name: 'penny-0.50.0.apk', browser_download_url: 'https://example.com/penny-0.50.0.apk' }], body: 'Notes for 0.50.0' },
          { tag_name: 'v0.49.9', assets: [{ name: 'penny-0.49.9.apk', browser_download_url: 'https://example.com/penny-0.49.9.apk' }], body: 'Notes for 0.49.9' },
        ]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.0',
        fetchImpl,
      });

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe('releases_without_apks');
      expect(result.recentReleaseNotes).not.toBeNull();
      expect(result.recentReleaseNotes.length).toBe(2);
      expect(result.recentReleaseNotes[0].version).toBe('0.50.0');
      expect(result.recentReleaseNotes[1].version).toBe('0.49.9');
    });

    it('attaches a CI build progress to each no-APK release that is still building', async () => {
      const MINUTE = 60000;
      const now = Date.now();
      // Route releases vs. workflow-runs requests to different payloads so each no-APK release
      // can be matched to its own active build run by tag.
      const fetchImpl = jest.fn(async (url) => {
        if (url.includes('/actions/workflows/')) {
          return {
            ok: true,
            json: async () => ({
              workflow_runs: [
                { status: 'in_progress', head_branch: 'penny-v0.50.5', run_started_at: new Date(now - 1.7 * MINUTE).toISOString() },
                { status: 'in_progress', head_branch: 'penny-v0.50.4', run_started_at: new Date(now - 8.5 * MINUTE).toISOString() },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ([
            { tag_name: 'v0.50.5', assets: [], body: 'Notes for 0.50.5' },
            { tag_name: 'v0.50.4', assets: [], body: 'Notes for 0.50.4' },
            { tag_name: 'v0.50.0', assets: [{ name: 'penny-0.50.0.apk', browser_download_url: 'https://example.com/penny-0.50.0.apk' }], body: 'Notes for 0.50.0' },
          ]),
        };
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.0',
        fetchImpl,
      });

      expect(result.errorCode).toBe('releases_without_apks');
      const byVersion = Object.fromEntries(result.releaseNotes.map((r) => [r.version, r]));
      expect(byVersion['0.50.5'].buildProgress.percent).toBe(10);
      expect(byVersion['0.50.4'].buildProgress.percent).toBe(50);
      // The newest active run is still surfaced top-level for the poller / legacy consumers.
      expect(result.buildProgress.version).toBe('0.50.5');
    });

    it('reports a failed CI build on the release whose APK never arrived', async () => {
      const fetchImpl = jest.fn(async (url) => {
        if (url.includes('/actions/workflows/')) {
          return {
            ok: true,
            json: async () => ({
              workflow_runs: [
                {
                  status: 'completed',
                  conclusion: 'failure',
                  head_branch: 'penny-v0.50.5',
                  run_started_at: '2026-08-25T04:11:35Z',
                  updated_at: '2026-08-25T04:12:15Z',
                  html_url: 'https://github.com/o/r/actions/runs/1',
                },
              ],
            }),
          };
        }
        return {
          ok: true,
          json: async () => ([
            { tag_name: 'v0.50.5', assets: [], body: 'Notes for 0.50.5' },
            { tag_name: 'v0.50.0', assets: [{ name: 'penny-0.50.0.apk', browser_download_url: 'https://example.com/penny-0.50.0.apk' }], body: 'Notes for 0.50.0' },
          ]),
        };
      });

      const result = await checkForAppUpdate({ currentVersion: '0.50.0', fetchImpl });

      expect(result.errorCode).toBe('releases_without_apks');
      const failed = result.releaseNotes.find((r) => r.version === '0.50.5');
      expect(failed.buildFailure).toEqual({
        conclusion: 'failure',
        completedAt: '2026-08-25T04:12:15Z',
        htmlUrl: 'https://github.com/o/r/actions/runs/1',
        version: '0.50.5',
      });
      expect(failed.buildProgress).toBeNull();
      // Nothing is left to poll for, so the top-level progress the poller watches stays empty.
      expect(result.buildProgress).toBeNull();
    });

    it('lists a newer no-APK release even when its body is empty', async () => {
      // Regression: releases were filtered by `notes`, so a bodyless tag whose build failed
      // vanished and the panel fell through to the generic "could not check updates" screen.
      const fetchImpl = jest.fn(async (url) => {
        if (url.includes('/actions/workflows/')) {
          return { ok: true, json: async () => ({ workflow_runs: [] }) };
        }
        return {
          ok: true,
          json: async () => ([
            { tag_name: 'v0.50.5', assets: [], body: '' },
            { tag_name: 'v0.50.0', assets: [{ name: 'penny-0.50.0.apk', browser_download_url: 'https://example.com/penny-0.50.0.apk' }], body: 'Notes for 0.50.0' },
          ]),
        };
      });

      const result = await checkForAppUpdate({ currentVersion: '0.50.0', fetchImpl });

      expect(result.errorCode).toBe('releases_without_apks');
      expect(result.releaseNotes.map((r) => r.version)).toContain('0.50.5');
    });

    it('returns invalid_release_data when releases list is empty', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.50.3',
        fetchImpl,
      });

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe('invalid_release_data');
    });

    it('finds a newer release even when a same-version release appears first in the list', async () => {
      // GitHub does not guarantee version-sorted order. The current version can appear
      // before newer releases in the list and must not cause the scan to stop early.
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v0.112.9',
            assets: [],
          },
          {
            tag_name: 'v0.112.12',
            assets: [{ name: 'penny-v0.112.12.apk', browser_download_url: 'https://example.com/penny-v0.112.12.apk' }],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.112.12',
            published_at: '2026-04-01T08:00:00Z',
          },
        ]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.112.9',
        fetchImpl,
      });

      expect(result.success).toBe(true);
      expect(result.isUpdateAvailable).toBe(true);
      expect(result.latestVersion).toBe('0.112.12');
      expect(result.downloadUrl).toContain('penny-v0.112.12.apk');
    });

    it('picks the highest-version APK when newer releases are out of date order', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v0.113.1',
            assets: [{ name: 'penny-v0.113.1.apk', browser_download_url: 'https://example.com/penny-v0.113.1.apk' }],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.113.1',
            published_at: '2026-05-01T08:00:00Z',
          },
          {
            tag_name: 'v0.112.9',
            assets: [],
          },
          {
            tag_name: 'v0.113.5',
            assets: [{ name: 'penny-v0.113.5.apk', browser_download_url: 'https://example.com/penny-v0.113.5.apk' }],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v0.113.5',
            published_at: '2026-04-15T08:00:00Z',
          },
        ]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.112.9',
        fetchImpl,
      });

      expect(result.success).toBe(true);
      expect(result.isUpdateAvailable).toBe(true);
      expect(result.latestVersion).toBe('0.113.5');
      expect(result.downloadUrl).toContain('penny-v0.113.5.apk');
    });

    it('finds newer releases that appear after a block of older ones (real-world API ordering)', async () => {
      // Mirrors the actual GitHub API response ordering that triggered this bug:
      // current version first, then older patch releases, then newer releases at the end.
      // [0.112.9 (current), 0.112.8, 0.112.7, ..., 0.112.13 (newest), 0.112.12, 0.112.11, 0.112.10]
      const apk = (v) => ({ name: `penny-v${v}.apk`, browser_download_url: `https://example.com/penny-v${v}.apk` });
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          { tag_name: 'penny-v0.112.9', assets: [apk('0.112.9')] },
          { tag_name: 'penny-v0.112.8', assets: [apk('0.112.8')] },
          { tag_name: 'penny-v0.112.7', assets: [apk('0.112.7')] },
          { tag_name: 'penny-v0.112.13', assets: [apk('0.112.13')], html_url: 'https://github.com/heywood8/money-tracker/releases/tag/penny-v0.112.13' },
          { tag_name: 'penny-v0.112.12', assets: [apk('0.112.12')], html_url: 'https://github.com/heywood8/money-tracker/releases/tag/penny-v0.112.12' },
          { tag_name: 'penny-v0.112.11', assets: [apk('0.112.11')] },
          { tag_name: 'penny-v0.112.10', assets: [apk('0.112.10')] },
        ]),
      });

      const result = await checkForAppUpdate({
        currentVersion: '0.112.9',
        fetchImpl,
      });

      expect(result.success).toBe(true);
      expect(result.isUpdateAvailable).toBe(true);
      expect(result.latestVersion).toBe('0.112.13');
      expect(result.downloadUrl).toContain('penny-v0.112.13.apk');
    });

    it('uses releases endpoint with per_page=20', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v1.0.0',
            assets: [{ name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/penny-v1.0.0.apk' }],
          },
        ]),
      });

      await checkForAppUpdate({ currentVersion: '0.50.3', fetchImpl });

      expect(fetchImpl).toHaveBeenCalledWith(
        expect.stringContaining('/releases?per_page=20'),
        expect.any(Object),
      );
    });

    it('replays the cached listing when GitHub answers 304 Not Modified', async () => {
      const releases = [
        {
          tag_name: 'v0.50.4',
          assets: [{ name: 'penny-v0.50.4.apk', browser_download_url: 'https://example.com/penny-v0.50.4.apk' }],
        },
      ];
      const fetchImpl = jest.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: { get: (name) => (name === 'etag' ? 'W/"abc123"' : null) },
          json: async () => releases,
        })
        // A conditional re-request: no body, and no charge against the rate limit.
        .mockResolvedValueOnce({ ok: false, status: 304, headers: { get: () => null } });

      const first = await checkForAppUpdate({ currentVersion: '0.50.3', fetchImpl });
      expect(first.success).toBe(true);
      expect(first.isUpdateAvailable).toBe(true);

      const second = await checkForAppUpdate({ currentVersion: '0.50.3', fetchImpl });

      // 304 is "unchanged", never an error.
      expect(second.success).toBe(true);
      expect(second.isUpdateAvailable).toBe(true);
      expect(second.latestVersion).toBe('0.50.4');
      expect(second.errorCode).toBeUndefined();
    });

    it('sends If-None-Match once an ETag has been seen', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        status: 200,
        headers: { get: (name) => (name === 'etag' ? 'W/"abc123"' : null) },
        json: async () => ([
          {
            tag_name: 'v0.50.4',
            assets: [{ name: 'penny-v0.50.4.apk', browser_download_url: 'https://example.com/penny-v0.50.4.apk' }],
          },
        ]),
      });

      await checkForAppUpdate({ currentVersion: '0.50.3', fetchImpl });
      expect(fetchImpl.mock.calls[0][1].headers['If-None-Match']).toBeUndefined();

      await checkForAppUpdate({ currentVersion: '0.50.3', fetchImpl });
      expect(fetchImpl.mock.calls[1][1].headers['If-None-Match']).toBe('W/"abc123"');
    });

    it('reuses the cached workflow runs when the build listing answers 304', async () => {
      const workflowRuns = {
        workflow_runs: [
          {
            id: 1,
            status: 'in_progress',
            head_branch: 'penny-v0.50.4',
            run_started_at: new Date().toISOString(),
          },
        ],
      };
      const fetchImpl = jest.fn()
        .mockResolvedValueOnce({
          ok: true,
          status: 200,
          headers: { get: (name) => (name === 'etag' ? 'W/"runs-1"' : null) },
          json: async () => workflowRuns,
        })
        .mockResolvedValueOnce({ ok: false, status: 304, headers: { get: () => null } });

      const first = await fetchActiveBuildRuns({ fetchImpl });
      expect(first).toHaveLength(1);

      const second = await fetchActiveBuildRuns({ fetchImpl });

      expect(fetchImpl.mock.calls[1][1].headers['If-None-Match']).toBe('W/"runs-1"');
      expect(second).toHaveLength(1);
      expect(second[0].version).toBe('0.50.4');
    });

    it('still reports an HTTP error for a 304 with nothing cached', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: false,
        status: 304,
        headers: { get: () => null },
      });

      const result = await checkForAppUpdate({ currentVersion: '0.50.3', fetchImpl });

      expect(result.success).toBe(false);
      expect(result.errorCode).toBe('http_error');
    });

    it('includes checksumUrl in result when checksum asset is present', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v1.0.0',
            assets: [
              { name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/penny-v1.0.0.apk' },
              { name: 'penny-v1.0.0.apk.md5', browser_download_url: 'https://example.com/penny-v1.0.0.apk.md5' },
            ],
            html_url: 'https://github.com/heywood8/money-tracker/releases/tag/v1.0.0',
          },
        ]),
      });

      const result = await checkForAppUpdate({ currentVersion: '0.50.3', fetchImpl });

      expect(result.checksumUrl).toBe('https://example.com/penny-v1.0.0.apk.md5');
    });

    it('returns checksumUrl null when no checksum asset present', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({
        ok: true,
        json: async () => ([
          {
            tag_name: 'v1.0.0',
            assets: [{ name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/penny-v1.0.0.apk' }],
          },
        ]),
      });

      const result = await checkForAppUpdate({ currentVersion: '0.50.3', fetchImpl });

      expect(result.checksumUrl).toBeNull();
    });
  });

  describe('sanitizeFilename', () => {
    it('passes through a safe APK filename unchanged', async () => {
      expect(sanitizeFilename('penny-v1.2.3.apk')).toBe('penny-v1.2.3.apk');
    });

    it('removes path separators preventing traversal outside the cache directory', async () => {
      const result = sanitizeFilename('../../../evil.apk');
      // The slash is stripped so the result is a flat filename, not a traversal path.
      expect(result).not.toContain('/');
      // The sanitized name is still a valid (if ugly) flat filename within the cache directory.
      expect(typeof result).toBe('string');
      expect(result.length).toBeGreaterThan(0);
    });

    it('replaces path separators in filenames', async () => {
      const result = sanitizeFilename('foo/bar.apk');
      expect(result).not.toContain('/');
      expect(result).toBe('foo_bar.apk');
    });

    it('returns default when result has no .apk extension', async () => {
      expect(sanitizeFilename('malicious')).toBe('penny-update.apk');
    });

    it('returns default for null input', async () => {
      expect(sanitizeFilename(null)).toBe('penny-update.apk');
    });

    it('returns default for empty string', async () => {
      expect(sanitizeFilename('')).toBe('penny-update.apk');
    });
  });

  describe('extractChecksumAsset', () => {
    it('finds a checksum asset matching the APK filename', async () => {
      const assets = [
        { name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/penny.apk' },
        { name: 'penny-v1.0.0.apk.md5', browser_download_url: 'https://example.com/penny.apk.md5' },
      ];
      const asset = extractChecksumAsset(assets, 'penny-v1.0.0.apk');
      expect(asset.browser_download_url).toBe('https://example.com/penny.apk.md5');
    });

    it('ignores the .sha256 asset, which the app has no cheap way to verify', async () => {
      // The pipeline still publishes it for people checking a download by hand; in the app a
      // SHA-256 meant a pure-JS pass over every byte of the APK. A release from before the
      // .md5 existed simply has no usable checksum, and falls back to the structural check.
      const assets = [
        { name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/penny.apk' },
        { name: 'penny-v1.0.0.apk.sha256', browser_download_url: 'https://example.com/penny.apk.sha256' },
      ];
      expect(extractChecksumAsset(assets, 'penny-v1.0.0.apk')).toBeNull();
    });

    it('returns null when no checksum asset is present', async () => {
      const assets = [{ name: 'penny-v1.0.0.apk', browser_download_url: 'https://example.com/penny.apk' }];
      expect(extractChecksumAsset(assets, 'penny-v1.0.0.apk')).toBeNull();
    });

    it('returns null when apkFilename is missing', async () => {
      expect(extractChecksumAsset([], null)).toBeNull();
    });
  });

  describe('fetchExpectedChecksum', () => {
    it('parses md5sum output and returns the hash for a matching filename', async () => {
      const checksumText = 'abc123def456abc123def456abc123de  penny-v1.0.0.apk\n';
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, text: async () => checksumText });
      const hash = await fetchExpectedChecksum('https://example.com/checksum.md5', 'penny-v1.0.0.apk', fetchImpl);
      expect(hash).toBe('abc123def456abc123def456abc123de');
    });

    it('handles binary-mode indicator (*) in md5sum output', async () => {
      const checksumText = 'abc123def456abc123def456abc123de *penny-v1.0.0.apk\n';
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, text: async () => checksumText });
      const hash = await fetchExpectedChecksum('https://example.com/checksum.md5', 'penny-v1.0.0.apk', fetchImpl);
      expect(hash).toBe('abc123def456abc123def456abc123de');
    });

    it('rejects a digest that is not md5-shaped', async () => {
      // A SHA-256 served under an .md5 name would otherwise be compared against an MD5 and
      // condemn every download as a mismatch.
      const sha = 'abc123def456abc123def456abc123def456abc123def456abc123def456abcd';
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, text: async () => `${sha}  penny-v1.0.0.apk\n` });
      const hash = await fetchExpectedChecksum('https://example.com/checksum.md5', 'penny-v1.0.0.apk', fetchImpl);
      expect(hash).toBeNull();
    });

    it('returns null when filename does not match', async () => {
      const checksumText = 'abc123def456abc123def456abc123de  other-file.apk\n';
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, text: async () => checksumText });
      const hash = await fetchExpectedChecksum('https://example.com/checksum.md5', 'penny-v1.0.0.apk', fetchImpl);
      expect(hash).toBeNull();
    });

    it('returns null when fetch fails', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: false });
      const hash = await fetchExpectedChecksum('https://example.com/checksum.md5', 'penny-v1.0.0.apk', fetchImpl);
      expect(hash).toBeNull();
    });

    it('returns null when network error occurs', async () => {
      const fetchImpl = jest.fn().mockRejectedValue(new Error('network error'));
      const hash = await fetchExpectedChecksum('https://example.com/checksum.md5', 'penny-v1.0.0.apk', fetchImpl);
      expect(hash).toBeNull();
    });

    it('deadlines the request so a stalled CDN connection cannot hang the caller', async () => {
      const checksumText = 'abc123def456abc123def456abc123de  penny-v1.0.0.apk\n';
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, text: async () => checksumText });

      await fetchExpectedChecksum('https://example.com/checksum.md5', 'penny-v1.0.0.apk', fetchImpl);

      const [, options] = fetchImpl.mock.calls[0];
      expect(options.signal).toBeInstanceOf(AbortSignal);
    });

    it('returns null when the request is aborted by its deadline', async () => {
      const abortError = new Error('Aborted');
      abortError.name = 'AbortError';
      const fetchImpl = jest.fn().mockRejectedValue(abortError);

      const hash = await fetchExpectedChecksum('https://example.com/checksum.md5', 'penny-v1.0.0.apk', fetchImpl);

      expect(hash).toBeNull();
    });
  });

  describe('checkAlreadyDownloaded - path traversal prevention', () => {
    it('sanitizes path traversal in URL filename before checking cache', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 5000000 });

      const uri = await checkAlreadyDownloaded(
        'https://example.com/../../../evil.apk',
        'file:///cache/',
      );

      // getInfoAsync must be called with a sanitized path that stays within the cache
      const calledWith = FileSystem.getInfoAsync.mock.calls[0]?.[0] || '';
      expect(calledWith).not.toContain('../');
      expect(calledWith).toMatch(/^file:\/\/\/cache\//);
      expect(uri).not.toBeNull();
    });

    it('uses sanitized filename even when URL has encoded separators replaced', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: false });

      await checkAlreadyDownloaded(
        'https://example.com/foo%2Fbar.apk',
        'file:///cache/',
      );

      const calledWith = FileSystem.getInfoAsync.mock.calls[0]?.[0] || '';
      expect(calledWith).not.toContain('/bar.apk');
    });
  });

  describe('computeFileMd5', () => {
    const FILE = 'file:///cache/penny.apk';
    const MD5 = '5d41402abc4b2a76b9719d911017c592'; // md5("hello")

    it('asks the platform for the digest instead of hashing in JavaScript', async () => {
      // Regression: the digest used to be a pure-JS SHA-256 fed by base64 slice reads, so it
      // walked all 55MB of an APK on the JS thread and dominated the time an update took. One
      // native call, no file reads.
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 5, md5: MD5 });

      await expect(computeFileMd5(FILE)).resolves.toBe(MD5);

      expect(FileSystem.getInfoAsync).toHaveBeenCalledTimes(1);
      expect(FileSystem.getInfoAsync).toHaveBeenCalledWith(FILE, { md5: true });
      expect(FileSystem.readAsStringAsync).not.toHaveBeenCalled();
    });

    it('lowercases the digest so it compares equal to the checksum file', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 5, md5: MD5.toUpperCase() });

      await expect(computeFileMd5(FILE)).resolves.toBe(MD5);
    });

    it('throws when the file is missing', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: false });

      await expect(computeFileMd5(FILE)).rejects.toThrow('Cannot hash file');
    });

    it('throws when the file is empty', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 0 });

      await expect(computeFileMd5(FILE)).rejects.toThrow('Cannot hash file');
    });

    it('throws rather than inventing a digest the platform did not return', async () => {
      // A missing digest read as a hash would compare unequal to every checksum and condemn
      // good downloads; the caller must see "could not verify" instead.
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 5 });

      await expect(computeFileMd5(FILE)).rejects.toThrow('no digest returned');
    });

    it('throws when the platform returns a malformed digest', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 5, md5: 'not-a-digest' });

      await expect(computeFileMd5(FILE)).rejects.toThrow('no digest returned');
    });

    it('propagates read errors to the caller', async () => {
      FileSystem.getInfoAsync.mockRejectedValue(new Error('read failed'));

      await expect(computeFileMd5(FILE)).rejects.toThrow('read failed');
    });
  });

  describe('deleteDownloadedApk', () => {
    it('removes the cached file so the next download starts from scratch', async () => {
      FileSystem.deleteAsync.mockResolvedValue(undefined);

      await expect(deleteDownloadedApk('file:///cache/penny-v1.0.0.apk')).resolves.toBe(true);
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith('file:///cache/penny-v1.0.0.apk', { idempotent: true });
    });

    it('does nothing when there is no uri to delete', async () => {
      await expect(deleteDownloadedApk(null)).resolves.toBe(false);
      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
    });

    it('reports failure instead of throwing when the file cannot be removed', async () => {
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      FileSystem.deleteAsync.mockRejectedValue(new Error('read-only'));

      await expect(deleteDownloadedApk('file:///cache/penny-v1.0.0.apk')).resolves.toBe(false);
      warn.mockRestore();
    });
  });

  describe('verifyCachedApk', () => {
    const URL = 'https://example.com/penny-v1.0.0.apk';
    const CHECKSUM_URL = 'https://example.com/penny-v1.0.0.apk.md5';
    const FILE_MD5 = '5d41402abc4b2a76b9719d911017c592';
    const OTHER_MD5 = 'ffffffffffffffffffffffffffffffff';
    // Base64 of the ZIP signatures used by the structural integrity fallback.
    const APK_HEAD_B64 = 'UEsDBA=='; // PK\x03\x04 — local file header
    const APK_EOCD_B64 = 'UEsFBg=='; // PK\x05\x06 — End Of Central Directory record
    // Make the structural check (head read, then tail read) see a complete archive.
    const mockIntactApkStructure = () => {
      FileSystem.readAsStringAsync
        .mockResolvedValueOnce(APK_HEAD_B64)
        .mockResolvedValueOnce(APK_EOCD_B64);
    };
    // getInfoAsync now answers two different questions: plain size/existence reads, and the
    // `{ md5: true }` digest request that replaced the in-app SHA-256.
    const mockInfo = ({ size = 12345, md5 = null, digestError = null } = {}) => {
      FileSystem.getInfoAsync.mockImplementation(async (uri, options) => {
        if (options?.md5) {
          if (digestError) throw digestError;
          return { exists: true, size, md5 };
        }
        return { exists: true, size };
      });
    };
    const checksumResponse = (digest) => jest.fn().mockResolvedValue({
      ok: true,
      text: async () => `${digest}  penny-v1.0.0.apk\n`,
    });

    it('reports exists:false when no cached APK is present', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: false, size: 0 });

      const result = await verifyCachedApk(URL, {
        checksumUrl: CHECKSUM_URL,
        cacheDir: 'file:///cache/',
        fetchImpl: jest.fn(),
      });

      expect(result).toEqual({ exists: false });
    });

    it('returns verified:false when no checksum URL is provided and the file is structurally intact', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 12345 });
      mockIntactApkStructure();

      const result = await verifyCachedApk(URL, { cacheDir: 'file:///cache/' });

      expect(result).toEqual({ exists: true, uri: 'file:///cache/penny-v1.0.0.apk', verified: false });
      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
    });

    it('deletes the file and reports corrupted when no checksum and the file is structurally truncated', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 12345 });
      FileSystem.deleteAsync.mockResolvedValue();
      // Valid header but the tail has no End Of Central Directory record (truncated download).
      FileSystem.readAsStringAsync
        .mockResolvedValueOnce(APK_HEAD_B64)
        .mockResolvedValueOnce('AAAAAAAA'); // decodes to zero bytes — no EOCD signature

      const result = await verifyCachedApk(URL, { cacheDir: 'file:///cache/' });

      expect(result).toEqual({ exists: false, corrupted: true });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        'file:///cache/penny-v1.0.0.apk',
        { idempotent: true },
      );
    });

    it('returns verified:true when the cached APK matches the checksum', async () => {
      mockInfo({ size: 5, md5: FILE_MD5 });
      const fetchImpl = checksumResponse(FILE_MD5);

      const result = await verifyCachedApk(URL, {
        checksumUrl: CHECKSUM_URL,
        cacheDir: 'file:///cache/',
        fetchImpl,
      });

      expect(result).toEqual({ exists: true, uri: 'file:///cache/penny-v1.0.0.apk', verified: true });
      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
      // The whole point of the change: verification reads no file content at all.
      expect(FileSystem.readAsStringAsync).not.toHaveBeenCalled();
    });

    it('deletes the file and reports corrupted when the checksum does not match', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockInfo({ size: 5, md5: FILE_MD5 });
      FileSystem.deleteAsync.mockResolvedValue();
      const fetchImpl = checksumResponse(OTHER_MD5);

      const result = await verifyCachedApk(URL, {
        checksumUrl: CHECKSUM_URL,
        cacheDir: 'file:///cache/',
        fetchImpl,
      });

      expect(result).toEqual({ exists: false, corrupted: true });
      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        'file:///cache/penny-v1.0.0.apk',
        { idempotent: true },
      );
    });

    it('falls back to the structural check (verified:false) when the checksum file cannot be fetched', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 12345 });
      mockIntactApkStructure();
      const fetchImpl = jest.fn().mockResolvedValue({ ok: false });

      const result = await verifyCachedApk(URL, {
        checksumUrl: CHECKSUM_URL,
        cacheDir: 'file:///cache/',
        fetchImpl,
      });

      expect(result).toEqual({ exists: true, uri: 'file:///cache/penny-v1.0.0.apk', verified: false });
      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
    });

    it('deletes the file when the checksum is unfetchable AND the file is structurally truncated', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 12345 });
      FileSystem.deleteAsync.mockResolvedValue();
      FileSystem.readAsStringAsync
        .mockResolvedValueOnce(APK_HEAD_B64)
        .mockResolvedValueOnce('AAAAAAAA'); // no EOCD
      const fetchImpl = jest.fn().mockResolvedValue({ ok: false });

      const result = await verifyCachedApk(URL, {
        checksumUrl: CHECKSUM_URL,
        cacheDir: 'file:///cache/',
        fetchImpl,
      });

      expect(result).toEqual({ exists: false, corrupted: true });
      expect(FileSystem.deleteAsync).toHaveBeenCalled();
    });

    it('keeps the file (verified:false) when the digest cannot be computed', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockInfo({ size: 50_000_000, digestError: new Error('could not read file') });
      mockIntactApkStructure();
      const fetchImpl = checksumResponse(FILE_MD5);

      const result = await verifyCachedApk(URL, {
        checksumUrl: CHECKSUM_URL,
        cacheDir: 'file:///cache/',
        fetchImpl,
      });

      expect(result).toEqual({ exists: true, uri: 'file:///cache/penny-v1.0.0.apk', verified: false });
      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
    });

    describe('deepVerify: false', () => {
      it('never fetches the checksum or hashes the file, even with a checksum URL', async () => {
        FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 53_000_000 });
        mockIntactApkStructure();
        const fetchImpl = jest.fn();

        const result = await verifyCachedApk(URL, {
          checksumUrl: CHECKSUM_URL,
          cacheDir: 'file:///cache/',
          fetchImpl,
          deepVerify: false,
        });

        expect(result).toEqual({ exists: true, uri: 'file:///cache/penny-v1.0.0.apk', verified: false });
        expect(fetchImpl).not.toHaveBeenCalled();
        // Head (4 bytes) and tail (<=64KB) only — never a pass over all 53MB.
        expect(FileSystem.readAsStringAsync).toHaveBeenCalledTimes(2);
        for (const [, options] of FileSystem.getInfoAsync.mock.calls) {
          expect(options?.md5).toBeFalsy();
        }
      });

      it('still deletes a structurally truncated file', async () => {
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 53_000_000 });
        FileSystem.deleteAsync.mockResolvedValue();
        FileSystem.readAsStringAsync
          .mockResolvedValueOnce(APK_HEAD_B64)
          .mockResolvedValueOnce('AAAAAAAA'); // no EOCD signature

        const result = await verifyCachedApk(URL, {
          checksumUrl: CHECKSUM_URL,
          cacheDir: 'file:///cache/',
          fetchImpl: jest.fn(),
          deepVerify: false,
        });

        expect(result).toEqual({ exists: false, corrupted: true });
      });
    });
  });

  describe('verifyApkStructure', () => {
    const FILE = 'file:///cache/penny-v1.0.0.apk';
    const APK_HEAD_B64 = 'UEsDBA=='; // PK\x03\x04
    const APK_EOCD_B64 = 'UEsFBg=='; // PK\x05\x06

    it('returns true for a complete archive (valid header + trailing EOCD)', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 40_000_000 });
      FileSystem.readAsStringAsync
        .mockResolvedValueOnce(APK_HEAD_B64)
        .mockResolvedValueOnce(APK_EOCD_B64);

      expect(await verifyApkStructure(FILE)).toBe(true);
    });

    it('reads only the head and tail, never the whole file', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 40_000_000 });
      FileSystem.readAsStringAsync
        .mockResolvedValueOnce(APK_HEAD_B64)
        .mockResolvedValueOnce(APK_EOCD_B64);

      await verifyApkStructure(FILE);

      expect(FileSystem.readAsStringAsync).toHaveBeenCalledTimes(2);
      // Head: first 4 bytes from position 0.
      expect(FileSystem.readAsStringAsync).toHaveBeenNthCalledWith(1, FILE, {
        encoding: 'base64', position: 0, length: 4,
      });
      // Tail: the last ≤64KB, never offset 0 on a large file.
      const tailCall = FileSystem.readAsStringAsync.mock.calls[1][1];
      expect(tailCall.length).toBe(65557);
      expect(tailCall.position).toBe(40_000_000 - 65557);
    });

    it('returns false when the End Of Central Directory record is missing (truncated)', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 40_000_000 });
      FileSystem.readAsStringAsync
        .mockResolvedValueOnce(APK_HEAD_B64)
        .mockResolvedValueOnce('AAAAAAAA'); // zero bytes, no signature

      expect(await verifyApkStructure(FILE)).toBe(false);
    });

    it('returns false when the local file header magic is wrong', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 40_000_000 });
      FileSystem.readAsStringAsync.mockResolvedValueOnce('AAAAAAAA'); // not PK\x03\x04

      expect(await verifyApkStructure(FILE)).toBe(false);
      // Bails out after the header read — never bothers reading the tail.
      expect(FileSystem.readAsStringAsync).toHaveBeenCalledTimes(1);
    });

    it('returns false when the file is too small to be a valid archive', async () => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 10 });

      expect(await verifyApkStructure(FILE)).toBe(false);
      expect(FileSystem.readAsStringAsync).not.toHaveBeenCalled();
    });

    it('returns true (cannot determine) when the file cannot be read', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 40_000_000 });
      FileSystem.readAsStringAsync.mockRejectedValue(new Error('read failed'));

      expect(await verifyApkStructure(FILE)).toBe(true);
    });
  });

  describe('downloadAndInstallApk - checksum error handling', () => {
    const IntentLauncher = require('expo-intent-launcher');
    const CHECKSUM_URL = 'https://example.com/penny-v1.0.0.apk.md5';
    const FILE_MD5 = '5d41402abc4b2a76b9719d911017c592';
    const OTHER_MD5 = 'ffffffffffffffffffffffffffffffff';
    // Base64 of the ZIP signatures the structural check looks for.
    const APK_HEAD_B64 = 'UEsDBA=='; // PK\x03\x04 — local file header
    const APK_EOCD_B64 = 'UEsFBg=='; // PK\x05\x06 — End Of Central Directory record
    // getInfoAsync answers both the plain size/existence reads and the `{ md5: true }` digest
    // request that replaced the in-app SHA-256.
    const mockInfo = ({ size = 12345, md5 = null, digestError = null } = {}) => {
      FileSystem.getInfoAsync.mockImplementation(async (uri, options) => {
        if (options?.md5) {
          if (digestError) throw digestError;
          return { exists: true, size, md5 };
        }
        return { exists: true, size };
      });
    };
    // Make the structural check (head read, then tail read) see a complete archive.
    const mockIntactApkStructure = () => {
      FileSystem.readAsStringAsync
        .mockResolvedValueOnce(APK_HEAD_B64)
        .mockResolvedValueOnce(APK_EOCD_B64);
    };
    const checksumResponse = (digest) => jest.fn().mockResolvedValue({
      ok: true,
      text: async () => `${digest}  penny-v1.0.0.apk\n`,
    });
    const mockDownload = (uri = 'file:///cache/penny-v1.0.0.apk') => {
      FileSystem.createDownloadResumable.mockReturnValue({
        downloadAsync: jest.fn().mockResolvedValue({ uri }),
      });
    };

    beforeEach(() => {
      mockInfo({ size: 5, md5: FILE_MD5 });
      FileSystem.readDirectoryAsync.mockResolvedValue([]);
      FileSystem.getContentUriAsync.mockResolvedValue('content://penny.apk');
      IntentLauncher.startActivityAsync.mockResolvedValue();
    });

    it('proceeds to install when the digest throws and the file cannot be inspected', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockDownload();
      mockInfo({ size: 50_000_000, digestError: new Error('could not read file') });
      FileSystem.readAsStringAsync.mockRejectedValue(new Error('could not read file'));

      const fetchImpl = checksumResponse(FILE_MD5);

      await expect(
        downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl },
        ),
      ).resolves.toMatchObject({ installDeferred: false });

      expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
      expect(IntentLauncher.startActivityAsync).toHaveBeenCalled();
    });

    // A silent install closes Penny. Started the moment a background download finished, it
    // would take the app away from under whatever the user was doing, so the caller asks first.
    describe('an install that would skip the confirmation screen', () => {
      const APK_URI = 'file:///cache/penny-v1.0.0.apk';

      beforeEach(() => {
        jest.spyOn(console, 'log').mockImplementation(() => {});
        mockDownload(APK_URI);
        mockCanInstallSilently.mockReturnValue(true);
        mockInstallSilently.mockResolvedValue({ status: 'pending' });
      });

      it('is left to the caller when the caller asks to defer it', async () => {
        const result = await downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl: checksumResponse(FILE_MD5), deferSilentInstall: true },
        );

        expect(result).toEqual({ localUri: APK_URI, installDeferred: true });
        expect(mockInstallSilently).not.toHaveBeenCalled();
        expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
      });

      it('still verifies the download, but leaves the backup to the install', async () => {
        // The snapshot belongs to the moment of the install. After "Later" that can be days away,
        // and a snapshot from download time would miss everything entered since.
        const onPhaseChange = jest.fn();

        await downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl: checksumResponse(FILE_MD5), deferSilentInstall: true, onPhaseChange },
        );

        expect(onPhaseChange).toHaveBeenCalledWith('verifying');
        expect(onPhaseChange).not.toHaveBeenCalledWith('backing_up');
      });

      it('still discards a download that fails its checksum', async () => {
        FileSystem.deleteAsync.mockResolvedValue();

        await expect(downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl: checksumResponse(OTHER_MD5), deferSilentInstall: true },
        )).rejects.toMatchObject({ code: UPDATE_ERROR.CHECKSUM_MISMATCH });
        expect(mockInstallSilently).not.toHaveBeenCalled();
      });

      it('installs at once when the caller does not ask to defer', async () => {
        const result = await downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl: checksumResponse(FILE_MD5) },
        );

        expect(result).toEqual({ localUri: APK_URI, installDeferred: false });
        expect(mockInstallSilently).toHaveBeenCalledWith(APK_URI);
        expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
      });
    });

    it('opens the system installer straight away, even when asked to defer, if the install cannot be silent', async () => {
      // That screen asks the user itself, so there is nothing for the caller to ask first.
      jest.spyOn(console, 'log').mockImplementation(() => {});
      mockDownload();

      const result = await downloadAndInstallApk(
        'https://example.com/penny-v1.0.0.apk',
        null,
        { checksumUrl: CHECKSUM_URL, fetchImpl: checksumResponse(FILE_MD5), deferSilentInstall: true },
      );

      expect(result).toEqual({ localUri: 'file:///cache/penny-v1.0.0.apk', installDeferred: false });
      expect(IntentLauncher.startActivityAsync).toHaveBeenCalled();
      expect(mockInstallSilently).not.toHaveBeenCalled();
    });

    it('deletes the file and throws when checksum does not match', async () => {
      mockDownload();
      FileSystem.deleteAsync.mockResolvedValue();
      const fetchImpl = checksumResponse(OTHER_MD5);

      await expect(
        downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl },
        ),
      ).rejects.toThrow('APK checksum mismatch — file discarded');

      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        'file:///cache/penny-v1.0.0.apk',
        { idempotent: true },
      );
    });

    it('refuses to install a hash-mismatched APK even when deleting it fails', async () => {
      // The mismatch is the verdict; a failed cleanup must not let the file through as merely
      // "unverified" and get waved past by the structural check.
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockDownload();
      FileSystem.deleteAsync.mockRejectedValue(new Error('EBUSY'));
      const fetchImpl = checksumResponse(OTHER_MD5);

      await expect(
        downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl },
        ),
      ).rejects.toThrow('APK checksum mismatch — file discarded');

      expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
    });

    it('calls onPhaseChange("verifying") before computing the hash', async () => {
      mockDownload();
      const fetchImpl = checksumResponse(FILE_MD5);
      const onPhaseChange = jest.fn();

      await downloadAndInstallApk(
        'https://example.com/penny-v1.0.0.apk',
        null,
        { checksumUrl: CHECKSUM_URL, fetchImpl, onPhaseChange },
      );

      expect(onPhaseChange).toHaveBeenCalledWith('verifying');
    });

    it('calls onPhaseChange("backing_up") but not "verifying" when no checksumUrl is provided', async () => {
      mockDownload();
      mockInfo({ size: 12345 });
      mockIntactApkStructure();

      const onPhaseChange = jest.fn();

      await downloadAndInstallApk(
        'https://example.com/penny-v1.0.0.apk',
        null,
        { onPhaseChange },
      );

      expect(onPhaseChange).toHaveBeenCalledWith('backing_up');
      expect(onPhaseChange).not.toHaveBeenCalledWith('verifying');
    });

    it('deletes a truncated download and throws when there is no checksum to verify it', async () => {
      // Without this, a half-written APK stays in the cache and the update panel keeps offering
      // to install it — the user can never get a fresh download.
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockDownload();
      FileSystem.deleteAsync.mockResolvedValue();
      mockInfo({ size: 12345 });
      FileSystem.readAsStringAsync
        .mockResolvedValueOnce(APK_HEAD_B64)
        .mockResolvedValueOnce('AAAAAAAA'); // decodes to zero bytes — no EOCD, so truncated

      await expect(
        downloadAndInstallApk('https://example.com/penny-v1.0.0.apk', null, {}),
      ).rejects.toThrow('Downloaded APK is incomplete — file deleted');

      expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
        'file:///cache/penny-v1.0.0.apk',
        { idempotent: true },
      );
      expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
    });

    it('deletes a truncated download when the checksum could not be computed', async () => {
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      mockDownload();
      FileSystem.deleteAsync.mockResolvedValue();
      mockInfo({ size: 12345, digestError: new Error('could not read file') });
      FileSystem.readAsStringAsync
        .mockResolvedValueOnce(APK_HEAD_B64)
        .mockResolvedValueOnce('AAAAAAAA'); // no EOCD
      const fetchImpl = checksumResponse(FILE_MD5);

      await expect(
        downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl },
        ),
      ).rejects.toThrow('Downloaded APK is incomplete — file deleted');

      expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
    });

    describe('expected-size check', () => {
      // The transfer reports the size it is working towards on every progress tick. Comparing
      // the finished file against it costs one stat call and needs no checksum asset at all,
      // which is what catches a truncated download on a release published before the pipeline
      // started attaching an .md5.
      const mockDownloadReporting = (expectedBytes, uri = 'file:///cache/penny-v1.0.0.apk') => {
        FileSystem.createDownloadResumable.mockImplementation(
          (url, target, options, onProgress) => ({
            downloadAsync: jest.fn().mockImplementation(async () => {
              onProgress({ totalBytesWritten: expectedBytes, totalBytesExpectedToWrite: expectedBytes });
              return { uri };
            }),
          }),
        );
      };

      it('deletes a file shorter than the transfer announced and never fetches the checksum', async () => {
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        mockDownloadReporting(50_000_000);
        FileSystem.deleteAsync.mockResolvedValue();
        mockInfo({ size: 12_000_000 });
        const fetchImpl = checksumResponse(FILE_MD5);

        await expect(
          downloadAndInstallApk(
            'https://example.com/penny-v1.0.0.apk',
            null,
            { checksumUrl: CHECKSUM_URL, fetchImpl },
          ),
        ).rejects.toThrow('Downloaded APK is incomplete (12000000 of 50000000 bytes) — file deleted');

        expect(FileSystem.deleteAsync).toHaveBeenCalledWith(
          'file:///cache/penny-v1.0.0.apk',
          { idempotent: true },
        );
        // Cheapest verdict first: no round trip for a checksum we already know cannot match.
        expect(fetchImpl).not.toHaveBeenCalled();
        expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
      });

      it('keeps the incomplete-download verdict even when deleting the file fails', async () => {
        // A failed cleanup must not replace the typed error with a raw one — the UI can only
        // describe an untyped failure as "something went wrong".
        jest.spyOn(console, 'warn').mockImplementation(() => {});
        mockDownloadReporting(50_000_000);
        FileSystem.deleteAsync.mockRejectedValue(new Error('EBUSY'));
        mockInfo({ size: 12_000_000 });

        await expect(
          downloadAndInstallApk(
            'https://example.com/penny-v1.0.0.apk',
            null,
            { checksumUrl: CHECKSUM_URL, fetchImpl: checksumResponse(FILE_MD5) },
          ),
        ).rejects.toMatchObject({ code: UPDATE_ERROR.INCOMPLETE_DOWNLOAD });

        expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
      });

      it('installs a file that matches the announced size', async () => {
        mockDownloadReporting(50_000_000);
        mockInfo({ size: 50_000_000, md5: FILE_MD5 });
        const fetchImpl = checksumResponse(FILE_MD5);

        await downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl },
        );

        expect(FileSystem.deleteAsync).not.toHaveBeenCalled();
        expect(IntentLauncher.startActivityAsync).toHaveBeenCalled();
      });

      it('leaves a file longer than announced to the checksum and structure checks', async () => {
        // Only "short" is a truncation. A longer file is something else, and the digest is
        // better placed to judge it than a size comparison.
        mockDownloadReporting(50_000_000);
        mockInfo({ size: 50_000_001, md5: FILE_MD5 });
        const fetchImpl = checksumResponse(FILE_MD5);

        await downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          null,
          { checksumUrl: CHECKSUM_URL, fetchImpl },
        );

        expect(IntentLauncher.startActivityAsync).toHaveBeenCalled();
      });

      it('still reports progress to the caller', async () => {
        mockDownloadReporting(50_000_000);
        mockInfo({ size: 50_000_000, md5: FILE_MD5 });
        const onProgress = jest.fn();

        await downloadAndInstallApk(
          'https://example.com/penny-v1.0.0.apk',
          onProgress,
          { checksumUrl: CHECKSUM_URL, fetchImpl: checksumResponse(FILE_MD5) },
        );

        expect(onProgress).toHaveBeenCalledWith(1);
      });
    });
  });

  describe('fetchBuildProgress', () => {
    const MINUTE = 60000;
    const now = new Date('2026-06-18T12:00:00Z').getTime();

    const runsResponse = (runs) => ({
      ok: true,
      json: async () => ({ workflow_runs: runs }),
    });

    it('derives a percentage from how long the active run has been going (17 min = 100%)', async () => {
      // Started ~8.5 minutes ago → roughly 50%.
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'in_progress', run_started_at: new Date(now - 8.5 * MINUTE).toISOString(), html_url: 'https://gh/run/1' },
      ]));

      const result = await fetchBuildProgress({ fetchImpl, now });

      expect(result).not.toBeNull();
      expect(result.percent).toBe(50);
      expect(result.status).toBe('in_progress');
      expect(result.htmlUrl).toBe('https://gh/run/1');
    });

    it('queries the build-release-apk workflow runs endpoint', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'queued', run_started_at: new Date(now).toISOString() },
      ]));

      await fetchBuildProgress({ fetchImpl, now });

      expect(fetchImpl).toHaveBeenCalledWith(
        expect.stringContaining('/actions/workflows/build-release-apk.yml/runs'),
        expect.any(Object),
      );
    });

    it('caps the percentage at 99% even when the build runs longer than expected', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'in_progress', run_started_at: new Date(now - 40 * MINUTE).toISOString() },
      ]));

      const result = await fetchBuildProgress({ fetchImpl, now });

      expect(result.percent).toBe(99);
    });

    it('picks the most recently started active run', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'in_progress', run_started_at: new Date(now - 15 * MINUTE).toISOString() },
        { status: 'in_progress', run_started_at: new Date(now - 1.7 * MINUTE).toISOString() },
      ]));

      const result = await fetchBuildProgress({ fetchImpl, now });

      expect(result.percent).toBe(10);
    });

    it('returns null when there are no active runs', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'completed', run_started_at: new Date(now - 5 * MINUTE).toISOString() },
      ]));

      const result = await fetchBuildProgress({ fetchImpl, now });

      expect(result).toBeNull();
    });

    it('returns null when the API responds with an error', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: false, status: 404 });

      const result = await fetchBuildProgress({ fetchImpl, now });

      expect(result).toBeNull();
    });

    it('returns null when the request throws', async () => {
      const fetchImpl = jest.fn().mockRejectedValue(new Error('network error'));

      const result = await fetchBuildProgress({ fetchImpl, now });

      expect(result).toBeNull();
    });

    it('returns null when the payload has no workflow_runs array', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: true, json: async () => ({}) });

      const result = await fetchBuildProgress({ fetchImpl, now });

      expect(result).toBeNull();
    });

    it('derives the release version from the run head_branch (tag)', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        {
          status: 'in_progress',
          head_branch: 'penny-v0.142.0',
          run_started_at: new Date(now - 8.5 * MINUTE).toISOString(),
        },
      ]));

      const result = await fetchBuildProgress({ fetchImpl, now });

      expect(result.version).toBe('0.142.0');
    });
  });

  describe('fetchActiveBuildRuns', () => {
    const MINUTE = 60000;
    const now = new Date('2026-06-18T12:00:00Z').getTime();

    const runsResponse = (runs) => ({
      ok: true,
      json: async () => ({ workflow_runs: runs }),
    });

    it('returns every active run with progress, newest first', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'in_progress', head_branch: 'penny-v0.141.4', run_started_at: new Date(now - 8.5 * MINUTE).toISOString() },
        { status: 'queued', head_branch: 'penny-v0.142.0', run_started_at: new Date(now - 1.7 * MINUTE).toISOString() },
        { status: 'completed', head_branch: 'penny-v0.140.0', run_started_at: new Date(now - 30 * MINUTE).toISOString() },
      ]));

      const result = await fetchActiveBuildRuns({ fetchImpl, now });

      expect(result).toHaveLength(2);
      // Newest first: 0.142.0 (1.7 min ago) then 0.141.4 (8.5 min ago).
      expect(result[0].version).toBe('0.142.0');
      expect(result[0].percent).toBe(10);
      expect(result[1].version).toBe('0.141.4');
      expect(result[1].percent).toBe(50);
    });

    it('returns an empty array on API error', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: false, status: 500 });

      const result = await fetchActiveBuildRuns({ fetchImpl, now });

      expect(result).toEqual([]);
    });
  });

  describe('fetchBuildStateByVersion', () => {
    const MINUTE = 60000;
    const now = new Date('2026-06-18T12:00:00Z').getTime();

    const runsResponse = (runs) => ({
      ok: true,
      json: async () => ({ workflow_runs: runs }),
    });

    it('reports progress for a running build and a failure for a finished one', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'in_progress', head_branch: 'penny-v0.142.0', run_started_at: new Date(now - 1.7 * MINUTE).toISOString() },
        {
          status: 'completed',
          conclusion: 'failure',
          head_branch: 'penny-v0.141.4',
          run_started_at: new Date(now - 30 * MINUTE).toISOString(),
          updated_at: new Date(now - 28 * MINUTE).toISOString(),
          html_url: 'https://github.com/o/r/actions/runs/2',
        },
      ]));

      const result = await fetchBuildStateByVersion({ fetchImpl, now });

      expect(result['0.142.0'].progress.percent).toBe(10);
      expect(result['0.142.0'].failure).toBeNull();
      expect(result['0.141.4'].progress).toBeNull();
      expect(result['0.141.4'].failure.conclusion).toBe('failure');
      expect(result['0.141.4'].failure.htmlUrl).toBe('https://github.com/o/r/actions/runs/2');
    });

    it('omits a version whose build succeeded', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'completed', conclusion: 'success', head_branch: 'penny-v0.142.0', run_started_at: new Date(now - 30 * MINUTE).toISOString() },
      ]));

      const result = await fetchBuildStateByVersion({ fetchImpl, now });

      expect(result).toEqual({});
    });

    it('lets a newer re-run supersede the attempt before it', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'completed', conclusion: 'success', head_branch: 'penny-v0.142.0', run_started_at: new Date(now - 10 * MINUTE).toISOString() },
        { status: 'completed', conclusion: 'failure', head_branch: 'penny-v0.142.0', run_started_at: new Date(now - 40 * MINUTE).toISOString(), html_url: 'https://github.com/o/r/actions/runs/3' },
      ]));

      const result = await fetchBuildStateByVersion({ fetchImpl, now });

      // The successful re-run is the newest, so the earlier failure must not be reported.
      expect(result['0.142.0']).toBeUndefined();
    });

    it('treats a cancelled build as a failure', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'completed', conclusion: 'cancelled', head_branch: 'penny-v0.142.0', run_started_at: new Date(now - 10 * MINUTE).toISOString() },
      ]));

      const result = await fetchBuildStateByVersion({ fetchImpl, now });

      expect(result['0.142.0'].failure.conclusion).toBe('cancelled');
    });

    it('returns an empty map on API error', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: false, status: 500 });

      expect(await fetchBuildStateByVersion({ fetchImpl, now })).toEqual({});
    });
  });

  describe('fetchBuildProgressByVersion', () => {
    const MINUTE = 60000;
    const now = new Date('2026-06-18T12:00:00Z').getTime();

    const runsResponse = (runs) => ({
      ok: true,
      json: async () => ({ workflow_runs: runs }),
    });

    it('maps each release version to its own build progress', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'in_progress', head_branch: 'penny-v0.141.4', run_started_at: new Date(now - 8.5 * MINUTE).toISOString() },
        { status: 'queued', head_branch: 'penny-v0.142.0', run_started_at: new Date(now - 1.7 * MINUTE).toISOString() },
      ]));

      const result = await fetchBuildProgressByVersion({ fetchImpl, now });

      expect(result['0.142.0'].percent).toBe(10);
      expect(result['0.141.4'].percent).toBe(50);
    });

    it('keeps the most recent run when multiple runs map to the same version', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'in_progress', head_branch: 'penny-v0.142.0', run_started_at: new Date(now - 1.7 * MINUTE).toISOString() },
        { status: 'in_progress', head_branch: 'penny-v0.142.0', run_started_at: new Date(now - 15 * MINUTE).toISOString() },
      ]));

      const result = await fetchBuildProgressByVersion({ fetchImpl, now });

      expect(Object.keys(result)).toEqual(['0.142.0']);
      expect(result['0.142.0'].percent).toBe(10);
    });

    it('skips runs whose version cannot be derived', async () => {
      const fetchImpl = jest.fn().mockResolvedValue(runsResponse([
        { status: 'in_progress', head_branch: 'main', run_started_at: new Date(now - 5 * MINUTE).toISOString() },
      ]));

      const result = await fetchBuildProgressByVersion({ fetchImpl, now });

      expect(result).toEqual({});
    });

    it('returns an empty map on API error', async () => {
      const fetchImpl = jest.fn().mockResolvedValue({ ok: false, status: 404 });

      const result = await fetchBuildProgressByVersion({ fetchImpl, now });

      expect(result).toEqual({});
    });
  });

  // Regression: every update attempt died right after the checksum step and the UI blamed the
  // download. The APK was fine — the installer launch was what failed, because a result that
  // never came back (or came back before expo-intent-launcher stored its promise) left the module
  // refusing every later launch with "IntentLauncher activity is already started".
  describe('launchApkInstaller', () => {
    const IntentLauncher = require('expo-intent-launcher');
    const APK = 'file:///cache/penny-v1.0.0.apk';

    beforeEach(() => {
      FileSystem.getInfoAsync.mockResolvedValue({ exists: true, size: 40_000_000 });
      FileSystem.getContentUriAsync.mockResolvedValue('content://penny.apk');
      jest.spyOn(console, 'log').mockImplementation(() => {});
      jest.spyOn(console, 'warn').mockImplementation(() => {});
      jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('does not ask for the installer to run in its own task', async () => {
      IntentLauncher.startActivityAsync.mockResolvedValue({ resultCode: 0 });

      await launchApkInstaller(APK);

      // FLAG_ACTIVITY_NEW_TASK (268435456) makes Android cancel the activity result outright,
      // which is what wedged the launcher. Only FLAG_GRANT_READ_URI_PERMISSION belongs here.
      expect(IntentLauncher.startActivityAsync).toHaveBeenCalledWith(
        'android.intent.action.VIEW',
        expect.objectContaining({ flags: 1, type: 'application/vnd.android.package-archive' }),
      );
    });

    it('reports the launch as done when no activity result ever arrives', async () => {
      // The pre-fix hang: the promise simply never settles.
      IntentLauncher.startActivityAsync.mockReturnValue(new Promise(() => {}));

      await expect(launchApkInstaller(APK, { timeoutMs: 10 }))
        .resolves.toEqual({ resultDelivered: false });
    });

    it('retries once when the launcher says an activity is already started', async () => {
      IntentLauncher.startActivityAsync
        .mockRejectedValueOnce(new Error('IntentLauncher activity is already started.'))
        .mockResolvedValueOnce({ resultCode: 0 });

      await expect(launchApkInstaller(APK, { timeoutMs: 10 }))
        .resolves.toEqual({ resultDelivered: true });
      expect(IntentLauncher.startActivityAsync).toHaveBeenCalledTimes(2);
    });

    it('throws INSTALLER_BUSY when the launcher stays wedged', async () => {
      IntentLauncher.startActivityAsync
        .mockRejectedValue(new Error('IntentLauncher activity is already started.'));

      await expect(launchApkInstaller(APK, { timeoutMs: 10 }))
        .rejects.toMatchObject({ code: UPDATE_ERROR.INSTALLER_BUSY });
    });

    it('throws INSTALL_FAILED for any other launch failure', async () => {
      IntentLauncher.startActivityAsync.mockRejectedValue(new Error('No Activity found to handle Intent'));

      await expect(launchApkInstaller(APK, { timeoutMs: 10 }))
        .rejects.toMatchObject({ code: UPDATE_ERROR.INSTALL_FAILED });
      expect(IntentLauncher.startActivityAsync).toHaveBeenCalledTimes(1);
    });

    it('recognises the busy launcher by its error code alone', async () => {
      IntentLauncher.startActivityAsync.mockRejectedValue(
        Object.assign(new Error('Call to function has been rejected'), { code: 'ERR_ACTIVITY_ALREADY_STARTED' }),
      );

      await expect(launchApkInstaller(APK, { timeoutMs: 10 }))
        .rejects.toMatchObject({ code: UPDATE_ERROR.INSTALLER_BUSY });
    });

    it('throws FILE_MISSING when the cached APK is gone', async () => {
      // Telling the user to install it again from the downloaded builds would be a loop with no
      // end: there is nothing left on disk to install.
      FileSystem.getInfoAsync.mockResolvedValue({ exists: false });

      await expect(launchApkInstaller(APK)).rejects.toMatchObject({ code: UPDATE_ERROR.FILE_MISSING });
      expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
    });

    it('throws INSTALL_FAILED when the APK cannot be exposed to the installer', async () => {
      FileSystem.getContentUriAsync.mockRejectedValue(new Error('file not found'));

      await expect(installApk(APK)).rejects.toMatchObject({ code: UPDATE_ERROR.INSTALL_FAILED });
    });

    describe('where Android allows an update without its confirmation screen', () => {
      beforeEach(() => {
        mockCanInstallSilently.mockReturnValue(true);
      });

      it('installs through a session and never opens the system installer', async () => {
        mockInstallSilently.mockResolvedValue({ status: 'pending_user_action', sessionId: 3 });

        await expect(launchApkInstaller(APK))
          .resolves.toEqual({ resultDelivered: true, silent: true, status: 'pending_user_action' });
        expect(mockInstallSilently).toHaveBeenCalledWith(APK);
        expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
        expect(FileSystem.getContentUriAsync).not.toHaveBeenCalled();
      });

      it('reports no result when Android said nothing in time', async () => {
        mockInstallSilently.mockResolvedValue({ status: 'pending' });

        await expect(launchApkInstaller(APK))
          .resolves.toEqual({ resultDelivered: false, silent: true, status: 'pending' });
      });

      it('passes a refusal on with the code that explains it', async () => {
        mockInstallSilently.mockRejectedValue(
          Object.assign(new Error('Android refused the update (conflict)'), { code: UPDATE_ERROR.INSTALL_REJECTED }),
        );

        await expect(launchApkInstaller(APK)).rejects.toMatchObject({ code: UPDATE_ERROR.INSTALL_REJECTED });
        expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
      });

      it('takes the decision a caller already made instead of asking again', async () => {
        mockCanInstallSilently.mockReturnValue(false);
        mockInstallSilently.mockResolvedValue({ status: 'pending' });

        await launchApkInstaller(APK, { silent: true });

        expect(mockCanInstallSilently).not.toHaveBeenCalled();
        expect(mockInstallSilently).toHaveBeenCalledWith(APK);
        expect(IntentLauncher.startActivityAsync).not.toHaveBeenCalled();
      });

      it('still reports a cached APK that is gone before trying', async () => {
        FileSystem.getInfoAsync.mockResolvedValue({ exists: false });

        await expect(installApk(APK)).rejects.toMatchObject({ code: UPDATE_ERROR.FILE_MISSING });
        expect(mockInstallSilently).not.toHaveBeenCalled();
      });
    });
  });
});
