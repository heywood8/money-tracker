import { useCallback, useEffect, useRef, useState } from 'react';

export const FIELD_FLASH_MS = 1500;

/**
 * Briefly marks a form field as the one that stopped a save, so the host can
 * outline it in red: the review cards' counterpart to the quick-add form's
 * `flashError` (OperationFormFields), with the same 1.5 s beat.
 *
 * Keyed, so one host can run a flash per card (Settings lists every queued
 * notification at once). A repeat tap on the same omission restarts the beat.
 *
 * @param {number} [durationMs]
 * @returns {[Object<string, string>, (key: string, field: string) => void]}
 *   the field flashing per key, and the function that flashes one
 */
export default function useFieldFlash(durationMs = FIELD_FLASH_MS) {
  const [flashing, setFlashing] = useState({});
  const timersRef = useRef({});

  useEffect(() => () => {
    Object.values(timersRef.current).forEach(clearTimeout);
    timersRef.current = {};
  }, []);

  const flash = useCallback((key, field) => {
    clearTimeout(timersRef.current[key]);
    setFlashing((prev) => ({ ...prev, [key]: field }));
    timersRef.current[key] = setTimeout(() => {
      delete timersRef.current[key];
      setFlashing((prev) => {
        if (!(key in prev)) return prev;
        const next = { ...prev };
        delete next[key];
        return next;
      });
    }, durationMs);
  }, [durationMs]);

  return [flashing, flash];
}
