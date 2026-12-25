import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useTabFocusedEvent } from '../contexts/TabFocusContext';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { computeNetWorthSummary } from '../services/OperationsDB';
import * as Currency from '../services/currency';
import { sameDayPreviousMonth } from '../utils/dateUtils';

/**
 * The net worth of all accounts, its change since the same day last month, and
 * what each account puts into both. Read by the card on top of the Accounts
 * screen and by the rows under it.
 *
 * @param {Array} accounts - every account, archived ones included
 * @param {string} tabKey - the tab the screen is on: its refreshes wait while
 *   that tab is hidden. AccountsScreen is mounted twice (as the Accounts tab and
 *   as a Settings sub-panel), so an ungated one would be paid for twice.
 */
export default function useNetWorthSummary(accounts, tabKey) {
  const mountedRef = useRef(true);
  useEffect(() => {
    mountedRef.current = true;
    return () => { mountedRef.current = false; };
  }, []);

  // The first account's currency (or USD without one).
  const displayCurrency = accounts[0]?.currency || 'USD';

  // Only worth offering a convert toggle when accounts span more than one currency.
  const hasMultipleCurrencies = useMemo(
    () => new Set(accounts.map(acc => acc.currency || displayCurrency)).size > 1,
    [accounts, displayCurrency],
  );

  // When the toggle is on, every balance is converted to the display currency at
  // the current rate (offline first, live fallback) — the same path Graphs uses —
  // so foreign-currency accounts are included, not silently dropped. Off, the
  // summary covers only the display currency's own accounts (the pre-conversion
  // behaviour), which is the one case that needs no rate at all.
  const [convertAll, setConvertAll] = useState(true);
  const toggleConvertAll = useCallback(() => setConvertAll(v => !v), []);

  // Synchronous seed for the headline figure: the summary below can reach the
  // network for a rate, and the card must not flash a zero while it resolves.
  // Only same-currency accounts can be summed without a rate, so this is the
  // floor of the real total, never a wrong-by-conversion one.
  const seedTotal = useMemo(() => accounts
    .filter(acc => (acc.currency || displayCurrency) === displayCurrency)
    .reduce((sum, acc) => Currency.add(sum, String(acc.balance || '0')), '0'),
  [accounts, displayCurrency]);

  // The summary is computed in the DB layer (one query for the movement, one
  // rate lookup per foreign currency), so it lands in state rather than being
  // derived at render.
  const [summary, setSummary] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const reload = useCallback(() => {
    if (mountedRef.current) setReloadKey(key => key + 1);
  }, []);

  useEffect(() => {
    let cancelled = false;
    // Resolved per load, not memoized: this screen outlives midnight, and the
    // comparison has to follow the calendar rather than the mount time.
    const since = sameDayPreviousMonth();
    computeNetWorthSummary(accounts, displayCurrency, since, { convert: convertAll })
      .then((result) => {
        // Tagged with the toggle and the currency it was computed under. Flipping
        // the toggle, or moving another currency's accounts to the top, falls back
        // to the synchronous seed until the next load resolves, instead of leaving
        // the old figures on screen (under the new currency's symbol, at that).
        if (!cancelled && mountedRef.current) setSummary({ ...result, since, convertAll, displayCurrency });
      })
      .catch(() => {
        if (!cancelled && mountedRef.current) setSummary(null);
      });
    return () => { cancelled = true; };
  }, [accounts, convertAll, displayCurrency, reloadKey]);

  // Deferred while this screen's tab is hidden: the summary reaches the DB and
  // can reach the network for a live rate, for a figure nobody is looking at.
  // (issue #1346)
  useTabFocusedEvent(tabKey, [EVENTS.OPERATION_CHANGED, EVENTS.RELOAD_ALL], reload);

  // Not deferred: clearing is cheap, and stale balances must never outlive the
  // database they came from.
  useEffect(() => appEvents.on(EVENTS.DATABASE_RESET, () => {
    if (mountedRef.current) setSummary(null);
  }), []);

  // The change is the movement since the same day of the previous month, so it
  // only means anything once the summary that carries its date has resolved —
  // and only while that summary still describes the currency mode on screen.
  const current = summary?.convertAll === convertAll && summary.displayCurrency === displayCurrency
    ? summary
    : null;

  return useMemo(() => ({
    displayCurrency,
    hasMultipleCurrencies,
    convertAll,
    toggleConvertAll,
    total: current?.total ?? seedTotal,
    change: current?.change ?? '0',
    since: current?.since ?? null,
    unconvertible: (convertAll && current?.unconvertible) || [],
    byAccount: current?.byAccount ?? null,
  }), [displayCurrency, hasMultipleCurrencies, convertAll, toggleConvertAll, current, seedTotal]);
}
