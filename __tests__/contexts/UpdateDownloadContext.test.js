import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import { UpdateDownloadProvider, useUpdateDownload } from '../../app/contexts/UpdateDownloadContext';

let capturedOnPhaseChange = null;
let capturedOnProgress = null;

jest.mock('../../app/services/AppUpdateService', () => ({
  downloadAndInstallApk: jest.fn(),
  installApk: jest.fn(() => Promise.resolve()),
  backupBeforeUpdate: jest.fn(() => Promise.resolve()),
  preflightInstall: jest.fn(() => Promise.resolve()),
}));

const mockShowDialog = jest.fn();
jest.mock('../../app/contexts/DialogContext', () => ({
  useDialog: () => ({ showDialog: mockShowDialog }),
}));
jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key) => key }),
}));

const mockCanInstallSilently = jest.fn(() => false);
let mockLateFailureListener = null;
jest.mock('../../app/services/silentInstaller', () => ({
  canInstallSilently: () => mockCanInstallSilently(),
  onLateInstallFailure: (listener) => {
    mockLateFailureListener = listener;
    return () => { mockLateFailureListener = null; };
  },
}));

const mockSupportsInAppUpdates = jest.fn(() => true);
jest.mock('../../app/services/distribution', () => ({
  supportsInAppUpdates: () => mockSupportsInAppUpdates(),
}));

const wrapper = ({ children }) => (
  <UpdateDownloadProvider>{children}</UpdateDownloadProvider>
);

describe('UpdateDownloadContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockCanInstallSilently.mockReturnValue(false);
    mockSupportsInAppUpdates.mockReturnValue(true);
    // clearAllMocks keeps implementations; a test that parks one of these on a promise of its
    // own must not leave the next test waiting on it.
    const services = require('../../app/services/AppUpdateService');
    services.installApk.mockImplementation(() => Promise.resolve());
    services.backupBeforeUpdate.mockImplementation(() => Promise.resolve());
    services.preflightInstall.mockImplementation(() => Promise.resolve());
    capturedOnPhaseChange = null;
    capturedOnProgress = null;
    const { downloadAndInstallApk } = require('../../app/services/AppUpdateService');
    downloadAndInstallApk.mockImplementation((url, onProgress, options) => {
      capturedOnProgress = onProgress;
      capturedOnPhaseChange = options?.onPhaseChange ?? null;
      return Promise.resolve();
    });
  });

  it('exposes null downloadPhase initially', async () => {
    const { result } = await renderHook(() => useUpdateDownload(), { wrapper });
    expect(result.current.downloadPhase).toBeNull();
  });

  it('sets downloadPhase to "downloading" when startDownload is called', async () => {
    const { downloadAndInstallApk } = require('../../app/services/AppUpdateService');
    let resolveDownload;
    downloadAndInstallApk.mockImplementation((url, onProgress, options) => {
      capturedOnPhaseChange = options?.onPhaseChange ?? null;
      return new Promise((resolve) => { resolveDownload = resolve; });
    });

    const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

    await act(async () => {
      result.current.startDownload('https://example.com/penny.apk');
    });

    expect(result.current.downloadPhase).toBe('downloading');

    await act(async () => { resolveDownload(); });
  });

  it('resets downloadPhase to null after download completes', async () => {
    const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

    await act(async () => {
      await result.current.startDownload('https://example.com/penny.apk');
    });

    expect(result.current.downloadPhase).toBeNull();
  });

  it('sets downloadPhase to "verifying" and resets downloadProgress to 0 when onPhaseChange fires', async () => {
    const { downloadAndInstallApk } = require('../../app/services/AppUpdateService');
    let resolveDownload;
    downloadAndInstallApk.mockImplementation((url, onProgress, options) => {
      capturedOnPhaseChange = options?.onPhaseChange ?? null;
      capturedOnProgress = onProgress;
      return new Promise((resolve) => { resolveDownload = resolve; });
    });

    const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

    await act(async () => {
      result.current.startDownload('https://example.com/penny.apk', { checksumUrl: 'https://example.com/penny.apk.sha256' });
    });

    await act(async () => { capturedOnProgress?.(1); });
    expect(result.current.downloadProgress).toBe(1);

    await act(async () => { capturedOnPhaseChange?.('verifying'); });
    expect(result.current.downloadPhase).toBe('verifying');
    expect(result.current.downloadProgress).toBe(0);

    await act(async () => { resolveDownload(); });
  });

  it('passes checksumUrl to downloadAndInstallApk', async () => {
    const { downloadAndInstallApk } = require('../../app/services/AppUpdateService');
    const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

    await act(async () => {
      await result.current.startDownload('https://example.com/penny.apk', { checksumUrl: 'https://example.com/penny.apk.sha256' });
    });

    expect(downloadAndInstallApk).toHaveBeenCalledWith(
      'https://example.com/penny.apk',
      expect.any(Function),
      expect.objectContaining({ checksumUrl: 'https://example.com/penny.apk.sha256' }),
    );
  });

  // A silent install closes Penny. The download runs while the user does other things, so the
  // install it ends in waits for a tap on Install.
  describe('an update that installs without a confirmation screen', () => {
    const APK = 'file:///cache/penny-v1.1.0.apk';
    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
      const { downloadAndInstallApk } = require('../../app/services/AppUpdateService');
      downloadAndInstallApk.mockResolvedValue({ localUri: APK, installDeferred: true });
      mockCanInstallSilently.mockReturnValue(true);
    });

    it('asks the download to leave the install to the context', async () => {
      const { downloadAndInstallApk } = require('../../app/services/AppUpdateService');
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });

      expect(downloadAndInstallApk).toHaveBeenCalledWith(
        'https://example.com/penny.apk',
        expect.any(Function),
        expect.objectContaining({ deferSilentInstall: true }),
      );
    });

    it('marks the update ready for the button instead of covering the screen with a dialog', async () => {
      const { installApk } = require('../../app/services/AppUpdateService');
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });
      expect(result.current.isUpdateReady).toBe(false);

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });

      expect(result.current.isUpdateReady).toBe(true);
      expect(mockShowDialog).not.toHaveBeenCalled();
      // Nothing is installed until the tap.
      expect(installApk).not.toHaveBeenCalled();
      expect(result.current.isDownloading).toBe(false);
      expect(result.current.downloadPhase).toBeNull();
    });

    it('stays ready until the button is tapped', async () => {
      const { installApk } = require('../../app/services/AppUpdateService');
      const { result, rerender } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
      await rerender();
      await rerender();

      expect(result.current.isUpdateReady).toBe(true);
      expect(installApk).not.toHaveBeenCalled();
    });

    it('backs up, then installs, when the button is tapped, showing each step meanwhile', async () => {
      const { installApk, backupBeforeUpdate } = require('../../app/services/AppUpdateService');
      let finishBackup;
      let finishInstall;
      backupBeforeUpdate.mockImplementation(() => new Promise((resolve) => { finishBackup = resolve; }));
      installApk.mockImplementation(() => new Promise((resolve) => { finishInstall = resolve; }));
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
      await act(async () => { result.current.installReadyUpdate(); });

      // Still ready (a cancelled confirmation can be retried); the button hides while busy.
      expect(result.current.isUpdateReady).toBe(true);
      // The snapshot is taken at the tap, not when the download finished.
      expect(result.current.downloadPhase).toBe('backing_up');
      expect(result.current.isDownloading).toBe(true);
      expect(installApk).not.toHaveBeenCalled();

      await act(async () => { finishBackup(); });
      expect(result.current.downloadPhase).toBe('installing');
      // Decided once, at the tap, and passed down.
      expect(installApk).toHaveBeenCalledWith(APK, { silent: true });

      await act(async () => { finishInstall({ silent: true, status: 'pending' }); });
      expect(result.current.downloadPhase).toBeNull();
      expect(result.current.isDownloading).toBe(false);
    });

    it('stays ready after an install that did not close Penny, so it can be retried', async () => {
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
      await act(async () => { await result.current.installReadyUpdate(); });

      expect(result.current.isUpdateReady).toBe(true);
    });

    it('drops a waiting update as soon as a new download starts', async () => {
      const { downloadAndInstallApk } = require('../../app/services/AppUpdateService');
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
      expect(result.current.isUpdateReady).toBe(true);

      let finishDownload;
      downloadAndInstallApk.mockImplementation(() => new Promise((resolve) => { finishDownload = resolve; }));
      await act(async () => { result.current.startDownload('https://example.com/penny-2.apk'); });
      expect(result.current.isUpdateReady).toBe(false);

      // This one went through the system installer itself: nothing is left to offer.
      await act(async () => { finishDownload({ localUri: 'file:///cache/b.apk', installDeferred: false }); });
      expect(result.current.isUpdateReady).toBe(false);
    });

    it('drops the button when Android later reports the APK invalid', async () => {
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
      await act(async () => {
        mockLateFailureListener(Object.assign(new Error('invalid'), { code: 'incomplete_download' }));
      });

      expect(result.current.isUpdateReady).toBe(false);
    });

    it('keeps the button when Android later blocks the install', async () => {
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
      await act(async () => {
        mockLateFailureListener(Object.assign(new Error('blocked'), { code: 'install_blocked' }));
      });

      expect(result.current.isUpdateReady).toBe(true);
    });

    it('shows a failure Android reports after the install stopped being awaited', async () => {
      await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => {
        mockLateFailureListener(Object.assign(new Error('blocked'), { code: 'install_blocked' }));
      });

      expect(mockShowDialog).toHaveBeenCalledWith('error', 'update_install_blocked', expect.any(Array));
    });

    it('explains a refused install in a dialog of its own and keeps offering the button', async () => {
      const { installApk } = require('../../app/services/AppUpdateService');
      installApk.mockRejectedValue(Object.assign(new Error('refused'), { code: 'install_rejected' }));
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
      await act(async () => { await result.current.installReadyUpdate(); });

      expect(mockShowDialog).toHaveBeenLastCalledWith('error', 'update_install_rejected', expect.any(Array));
      expect(result.current.downloadPhase).toBeNull();
      expect(result.current.isUpdateReady).toBe(true);
    });

    // Field log of 2026-12-09: every refused tap wrote a full copy of the database first, five
    // of them in a row, for an install that was never going to start.
    it('takes no backup and starts nothing when the install would be refused', async () => {
      const { installApk, backupBeforeUpdate, preflightInstall } = require('../../app/services/AppUpdateService');
      preflightInstall.mockRejectedValue(Object.assign(new Error('busy'), { code: 'update_in_progress' }));
      const onStarted = jest.fn();
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
      await act(async () => { await result.current.installDownloaded(APK, { onStarted }); });

      expect(preflightInstall).toHaveBeenCalledWith(APK, { silent: true });
      expect(backupBeforeUpdate).not.toHaveBeenCalled();
      expect(installApk).not.toHaveBeenCalled();
      expect(onStarted).not.toHaveBeenCalled();
      expect(mockShowDialog).toHaveBeenLastCalledWith('error', 'update_in_progress', expect.any(Array));
      // Nothing is left running, so the next tap is judged afresh.
      expect(result.current.isDownloading).toBe(false);
      expect(result.current.isUpdateReady).toBe(true);
    });

    it('proceeds on the next tap once the preflight stops refusing', async () => {
      const { installApk, backupBeforeUpdate, preflightInstall } = require('../../app/services/AppUpdateService');
      preflightInstall
        .mockRejectedValueOnce(Object.assign(new Error('busy'), { code: 'update_in_progress' }))
        .mockResolvedValue(undefined);
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
      await act(async () => { await result.current.installReadyUpdate(); });
      expect(backupBeforeUpdate).not.toHaveBeenCalled();

      await act(async () => { await result.current.installReadyUpdate(); });
      expect(backupBeforeUpdate).toHaveBeenCalledTimes(1);
      expect(installApk).toHaveBeenCalledWith(APK, { silent: true });
    });

    it('asks before it backs up, and backs up only when the answer is yes', async () => {
      const { backupBeforeUpdate, preflightInstall } = require('../../app/services/AppUpdateService');
      const order = [];
      preflightInstall.mockImplementation(async () => { order.push('preflight'); });
      backupBeforeUpdate.mockImplementation(async () => { order.push('backup'); });
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.installDownloaded(APK); });

      expect(order).toEqual(['preflight', 'backup']);
    });

    it.each(['incomplete_download', 'file_missing', 'incompatible_apk'])(
      'drops the button when the install leaves no APK to retry with (%s)',
      async (code) => {
        const { installApk } = require('../../app/services/AppUpdateService');
        installApk.mockRejectedValue(Object.assign(new Error('gone'), { code }));
        const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

        await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });
        await act(async () => { await result.current.installReadyUpdate(); });

        expect(result.current.isUpdateReady).toBe(false);
      },
    );

    it('does nothing when tapped with no update waiting', async () => {
      const { installApk } = require('../../app/services/AppUpdateService');
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.installReadyUpdate(); });

      expect(installApk).not.toHaveBeenCalled();
    });

    it('offers nothing when the download installed through the system installer itself', async () => {
      const { downloadAndInstallApk } = require('../../app/services/AppUpdateService');
      downloadAndInstallApk.mockResolvedValue({ localUri: APK, installDeferred: false });
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk'); });

      expect(result.current.isUpdateReady).toBe(false);
      expect(mockShowDialog).not.toHaveBeenCalled();
    });

    it('offers nothing when the download failed', async () => {
      const { downloadAndInstallApk } = require('../../app/services/AppUpdateService');
      const failure = Object.assign(new Error('checksum'), { code: 'checksum_mismatch' });
      downloadAndInstallApk.mockRejectedValue(failure);
      const onError = jest.fn();
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.startDownload('https://example.com/penny.apk', { onError }); });

      expect(onError).toHaveBeenCalledWith(failure);
      expect(result.current.isUpdateReady).toBe(false);
      expect(mockShowDialog).not.toHaveBeenCalled();
    });
  });

  describe('installDownloaded', () => {
    beforeEach(() => {
      jest.spyOn(console, 'error').mockImplementation(() => {});
    });

    it('hands errors to the caller when it brings its own handler', async () => {
      const { installApk } = require('../../app/services/AppUpdateService');
      const failure = Object.assign(new Error('busy'), { code: 'installer_busy' });
      installApk.mockRejectedValue(failure);
      const onError = jest.fn();
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.installDownloaded('file:///cache/a.apk', { onError }); });

      expect(onError).toHaveBeenCalledWith(failure);
      expect(mockShowDialog).not.toHaveBeenCalled();
    });

    it('backs up on the system-installer route too, then gets out of that screen\'s way', async () => {
      // A download whose silent install was deferred took no backup, and the route can change
      // before the tap (the user revokes "Install unknown apps"), so every install backs up.
      const { installApk, backupBeforeUpdate } = require('../../app/services/AppUpdateService');
      let finishBackup;
      let finishInstall;
      backupBeforeUpdate.mockImplementation(() => new Promise((resolve) => { finishBackup = resolve; }));
      installApk.mockImplementation(() => new Promise((resolve) => { finishInstall = resolve; }));
      const onStarted = jest.fn();
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { result.current.installDownloaded('file:///cache/a.apk', { onStarted }); });
      expect(onStarted).toHaveBeenCalledWith({ silent: false });
      expect(result.current.downloadPhase).toBe('backing_up');
      expect(installApk).not.toHaveBeenCalled();

      await act(async () => { finishBackup(); });
      // The system installer is its own screen: no "Installing…" under it.
      expect(installApk).toHaveBeenCalledWith('file:///cache/a.apk', { silent: false });
      expect(result.current.downloadPhase).toBeNull();
      expect(result.current.isDownloading).toBe(false);

      await act(async () => { finishInstall({ resultDelivered: false }); });
    });

    it.each([
      [Object.assign(new Error('pending'), { code: 'installer_busy' }), 'update_installer_busy'],
      [Object.assign(new Error('gone'), { code: 'file_missing' }), 'update_apk_missing'],
      [new Error('something unexpected'), 'update_install_error'],
    ])('explains a failed install in its own dialog (%s)', async (failure, key) => {
      const { installApk } = require('../../app/services/AppUpdateService');
      installApk.mockRejectedValue(failure);
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.installDownloaded('file:///cache/a.apk'); });

      expect(mockShowDialog).toHaveBeenCalledWith('error', key, expect.any(Array));
      expect(result.current.isDownloading).toBe(false);
    });

    it('lets go of the lock when the caller\'s onStarted throws', async () => {
      const { installApk } = require('../../app/services/AppUpdateService');
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => {
        await result.current.installDownloaded('file:///cache/a.apk', {
          onStarted: () => { throw new Error('panel already gone'); },
          onError: () => {},
        });
      });
      await act(async () => { await result.current.installDownloaded('file:///cache/b.apk'); });

      expect(installApk).toHaveBeenCalledWith('file:///cache/b.apk', { silent: false });
    });

    it('tells the caller whether the install it started is silent', async () => {
      mockCanInstallSilently.mockReturnValue(true);
      const onStarted = jest.fn();
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.installDownloaded('file:///cache/a.apk', { onStarted }); });

      expect(onStarted).toHaveBeenCalledWith({ silent: true });
    });

    it('says so, rather than nothing, when another install or download is running', async () => {
      const { installApk, downloadAndInstallApk } = require('../../app/services/AppUpdateService');
      let finishInstall;
      installApk.mockImplementation(() => new Promise((resolve) => { finishInstall = resolve; }));
      const onError = jest.fn();
      const onStarted = jest.fn();
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      const onDownloadError = jest.fn();

      await act(async () => { result.current.installDownloaded('file:///cache/a.apk'); });
      await act(async () => { await result.current.installDownloaded('file:///cache/a.apk', { onError, onStarted }); });
      await act(async () => { await result.current.startDownload('https://example.com/penny.apk', { onError: onDownloadError }); });

      expect(installApk).toHaveBeenCalledTimes(1);
      expect(downloadAndInstallApk).not.toHaveBeenCalled();
      expect(onError).toHaveBeenCalledWith(expect.objectContaining({ code: 'update_in_progress' }));
      expect(onDownloadError).toHaveBeenCalledWith(expect.objectContaining({ code: 'update_in_progress' }));
      // The refused tap never counts as started, so a caller does not close itself for it.
      expect(onStarted).not.toHaveBeenCalled();

      await act(async () => { finishInstall({}); });
    });

    it('installs nothing on a Play build', async () => {
      mockSupportsInAppUpdates.mockReturnValue(false);
      const { installApk } = require('../../app/services/AppUpdateService');
      const onStarted = jest.fn();
      const { result } = await renderHook(() => useUpdateDownload(), { wrapper });

      await act(async () => { await result.current.installDownloaded('file:///cache/a.apk', { onStarted }); });

      expect(installApk).not.toHaveBeenCalled();
      expect(onStarted).not.toHaveBeenCalled();
    });
  });
});
