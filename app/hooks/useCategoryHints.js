import { useCallback, useEffect, useRef, useState } from 'react';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { clearCategoryHint, loadCategoryHints } from '../services/notifications/categoryHints';
import { dismissAddedOperationsAlertFor } from '../services/notifications/localNotifications';
import useOnForeground from './useOnForeground';

const NO_HINTS = Object.freeze({});

const without = (hints, operationId) => {
  const key = String(operationId);
  if (!(key in hints)) return hints;
  const next = { ...hints };
  delete next[key];
  return next;
};

/**
 * The category hints the operations list offers under its rows (see
 * services/notifications/categoryHints.js), and the two ways to answer one.
 *
 * The hints are stored outside React (the background pipeline records them, the
 * receipt's buttons answer them headless), so they are re-read whenever they may
 * have changed: on mount, on CATEGORY_HINTS_CHANGED and RELOAD_ALL, and on every
 * return to the foreground, which is also when a hint that lapsed while the
 * screen stayed mounted drops off.
 *
 * `applyHint` moves the operation through the operations context, so the row,
 * the balances and the budgets update as for any other edit. The strip goes at
 * once; if the move fails the context explains why, and the hint comes back.
 * Either answer also takes down the operation's receipt if it is still in the
 * tray: it asks the question just answered here.
 *
 * @param {{ updateOperation: (id: string, updates: Object) => Promise<void> }} deps
 * @returns {{ categoryHints: Object<string, { categoryId: string, alternatives: string[] }>,
 *   applyHint: (operationId: string, categoryId: string) => Promise<void>,
 *   dismissHint: (operationId: string) => Promise<void> }}
 */
export default function useCategoryHints({ updateOperation }) {
  const [categoryHints, setCategoryHints] = useState(NO_HINTS);
  const activeRef = useRef(true);
  // Reads can overlap (an event and a foreground return together); only the
  // newest may land, or an older read could restore a hint just answered.
  const readSeqRef = useRef(0);

  const reload = useCallback(() => {
    const seq = readSeqRef.current + 1;
    readSeqRef.current = seq;
    loadCategoryHints()
      .then((hints) => {
        if (!activeRef.current || seq !== readSeqRef.current) return;
        setCategoryHints(Object.keys(hints).length > 0 ? hints : NO_HINTS);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    activeRef.current = true;
    reload();
    const offChanged = appEvents.on(EVENTS.CATEGORY_HINTS_CHANGED, reload);
    const offReload = appEvents.on(EVENTS.RELOAD_ALL, reload);
    return () => {
      activeRef.current = false;
      offChanged();
      offReload();
    };
  }, [reload]);

  useOnForeground(reload);

  // An answer made here outranks any read already in flight: that read started
  // before it and would hand the answered hint straight back.
  const dropLocally = useCallback((operationId) => {
    readSeqRef.current += 1;
    setCategoryHints((prev) => without(prev, operationId));
  }, []);

  const applyHint = useCallback(async (operationId, categoryId) => {
    if (operationId == null || categoryId == null) return;
    dropLocally(operationId);
    try {
      await updateOperation(operationId, { categoryId });
    } catch (error) {
      // The context has already shown the failure; offer the hint again.
      reload();
      return;
    }
    await Promise.all([clearCategoryHint(operationId), dismissAddedOperationsAlertFor(operationId)]);
  }, [updateOperation, reload, dropLocally]);

  const dismissHint = useCallback(async (operationId) => {
    if (operationId == null) return;
    dropLocally(operationId);
    await Promise.all([clearCategoryHint(operationId), dismissAddedOperationsAlertFor(operationId)]);
  }, [dropLocally]);

  return { categoryHints, applyHint, dismissHint };
}
