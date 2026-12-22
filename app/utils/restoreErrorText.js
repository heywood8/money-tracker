const TEXT_KEYS = {
  BACKUP_INVALID: 'restore_invalid_file',
  BACKUP_TOO_NEW: 'restore_newer_version',
};

/**
 * What to tell the user when a restore fails. An error's own message is English
 * and written for the log, so it is never shown.
 *
 * @param {Error & { code?: string }} error
 * @param {(key: string) => string} t
 * @returns {string}
 */
export const restoreErrorText = (error, t) => t(TEXT_KEYS[error?.code] ?? 'restore_error');
