import React, { createContext, useContext, useState, useCallback, useEffect, useRef, useMemo } from 'react';
import PropTypes from 'prop-types';
import { backupBeforeUpdate, downloadAndInstallApk, installApk, preflightInstall } from '../services/AppUpdateService';
import { canInstallSilently, onLateInstallFailure } from '../services/silentInstaller';
import { supportsInAppUpdates } from '../services/distribution';
import { UPDATE_ERROR, createUpdateError, describeUpdateError } from '../utils/updateErrors';
import { useDialog } from './DialogContext';
import { useLocalization } from './LocalizationContext';

const UpdateDownloadContext = createContext(null);

// Failures that leave no APK to retry with.
const APK_GONE_CODES = new Set([
  UPDATE_ERROR.INCOMPLETE_DOWNLOAD,
  UPDATE_ERROR.FILE_MISSING,
  // An APK for another CPU is no more installable on a second tap.
  UPDATE_ERROR.INCOMPATIBLE_APK,
]);

export function UpdateDownloadProvider({ children }) {
  const { showDialog } = useDialog();
  const { t } = useLocalization();
  const [downloadProgress, setDownloadProgress] = useState(null);
  const [downloadPhase, setDownloadPhase] = useState(null);
  // One download or install at a time: both end in the same installer.
  const isDownloadingRef = useRef(false);
  // A downloaded APK waiting for the user's tap. While it is set, a button above the tab bar
  // offers the install (see UpdateReadyButton): the download never interrupts what the user is
  // doing with a dialog over the whole screen. It stays until the update is installed (Penny
  // closes) or the APK is gone, so a cancelled confirmation or a failed install can be retried.
  const [readyUpdateUri, setReadyUpdateUriState] = useState(null);
  const readyUpdateUriRef = useRef(null);
  const setReadyUpdateUri = useCallback((uri) => {
    readyUpdateUriRef.current = uri;
    setReadyUpdateUriState(uri);
  }, []);

  const showInstallError = useCallback((error) => {
    showDialog(
      t('error') || 'Error',
      describeUpdateError(
        error,
        t,
        'update_install_error',
        'Android could not install the update. Please try again.',
      ),
      [{ text: t('ok') || 'OK' }],
    );
  }, [showDialog, t]);

  // A silent install can fail after it stopped being awaited: once Android showed its own
  // confirmation and the user went ahead, or after the wait for an answer ran out. Nobody else
  // is listening by then, so the failure is shown from here.
  useEffect(() => onLateInstallFailure((error) => {
    if (APK_GONE_CODES.has(error?.code)) setReadyUpdateUri(null);
    showInstallError(error);
  }), [showInstallError, setReadyUpdateUri]);

  // Installs an APK already in the cache. Every install backs up first: the snapshot belongs to
  // the moment of the install, and a download whose silent install was deferred took none. A
  // silent install then shows "Installing…" while Penny stages the APK, since nothing else is on
  // screen until Android closes the app; the system installer is its own screen.
  //
  // onStarted({ silent }) runs once the install is really going ahead, so a caller can get out of
  // the way without first closing itself for a tap that turns out to be refused.
  const installDownloaded = useCallback(async (localUri, { onError, onStarted } = {}) => {
    const fail = onError || showInstallError;
    // Play delivers updates itself and forbids any other route (see services/distribution).
    if (!supportsInAppUpdates()) return;
    if (isDownloadingRef.current) {
      fail(createUpdateError(UPDATE_ERROR.UPDATE_IN_PROGRESS, 'Another download or install is running'));
      return;
    }
    isDownloadingRef.current = true;
    const silent = canInstallSilently();
    try {
      // Everything that would refuse the install is asked before the backup: a refused tap
      // used to write a full copy of the database each time, five in a row in one field log.
      await preflightInstall(localUri, { silent });
      onStarted?.({ silent });
      setDownloadPhase('backing_up');
      setDownloadProgress(1);
      await backupBeforeUpdate();
      if (silent) {
        setDownloadPhase('installing');
      } else {
        setDownloadProgress(null);
        setDownloadPhase(null);
      }
      await installApk(localUri, { silent });
    } catch (e) {
      console.error(`[AppUpdate] install failed (${e?.code || 'unknown'}):`, e?.message);
      // The APK is still in the cache, and the button still offers it, unless Android called it
      // invalid or it went missing.
      if (APK_GONE_CODES.has(e?.code) && readyUpdateUriRef.current === localUri) setReadyUpdateUri(null);
      fail(e);
    } finally {
      isDownloadingRef.current = false;
      setDownloadProgress(null);
      setDownloadPhase(null);
    }
  }, [showInstallError, setReadyUpdateUri]);

  // Installs the APK the button offers. A no-op when nothing is waiting.
  const installReadyUpdate = useCallback(() => {
    const uri = readyUpdateUriRef.current;
    if (!uri) return Promise.resolve();
    return installDownloaded(uri);
  }, [installDownloaded]);

  const startDownload = useCallback(async (downloadUrl, { onError, checksumUrl = null } = {}) => {
    if (isDownloadingRef.current) {
      onError?.(createUpdateError(UPDATE_ERROR.UPDATE_IN_PROGRESS, 'Another download or install is running'));
      return;
    }
    isDownloadingRef.current = true;
    // A new download supersedes whatever was waiting: only its own result may offer an install.
    setReadyUpdateUri(null);
    setDownloadPhase('downloading');
    setDownloadProgress(0);
    let deferredUri = null;
    try {
      const result = await downloadAndInstallApk(downloadUrl, setDownloadProgress, {
        checksumUrl,
        deferSilentInstall: true,
        onPhaseChange: (phase) => {
          setDownloadPhase(phase);
          if (phase === 'verifying') setDownloadProgress(0);
        },
      });
      if (result?.installDeferred) deferredUri = result.localUri;
    } catch (e) {
      // The only record of what actually went wrong: the panel that shows the failure has long
      // since closed, and without this line a failed update leaves nothing in the logs between
      // "pre-update backup saved" and silence — which is exactly how the field report of
      // 2026-09-12 had to be diagnosed from the absence of entries.
      console.error(`[AppUpdate] update failed (${e?.code || 'unknown'}):`, e?.message);
      onError?.(e);
    } finally {
      isDownloadingRef.current = false;
      setDownloadProgress(null);
      setDownloadPhase(null);
    }
    // Installing now would close Penny without a word, so the install waits for a tap on the
    // button above the tab bar, which stays until then.
    if (deferredUri) setReadyUpdateUri(deferredUri);
  }, [setReadyUpdateUri]);

  const value = useMemo(() => ({
    downloadProgress,
    downloadPhase,
    isDownloading: downloadProgress !== null,
    startDownload,
    installDownloaded,
    isUpdateReady: readyUpdateUri !== null,
    installReadyUpdate,
  }), [downloadProgress, downloadPhase, startDownload, installDownloaded, readyUpdateUri, installReadyUpdate]);

  return (
    <UpdateDownloadContext.Provider value={value}>
      {children}
    </UpdateDownloadContext.Provider>
  );
}

UpdateDownloadProvider.propTypes = {
  children: PropTypes.node,
};

export function useUpdateDownload() {
  const ctx = useContext(UpdateDownloadContext);
  if (!ctx) throw new Error('useUpdateDownload must be used within UpdateDownloadProvider');
  return ctx;
}
