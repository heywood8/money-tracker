import { useCallback, useRef, useState } from 'react';
import { isReduceMotionEnabled } from '../utils/reducedMotion';
import { ARRIVALS, createArrival, startArrival } from './useArrivalClock';

const NO_ARRIVALS = new Map();

/**
 * The rows that are new to the operations list, and the review card on its way into one.
 *
 * An arrival is kept for the session: a row that mounts again after its time is up just
 * stands there (see useArrivalClock).
 */
export default function useArrivals() {
  const [arrivals, setArrivals] = useState(NO_ARRIVALS);
  const [folding, setFolding] = useState(null);
  const foldingArrivalRef = useRef(null);

  /** @param {Array<[string, Object]>} entries - Operation id and its arrival */
  const arrive = useCallback((entries) => setArrivals((prev) => new Map([...prev, ...entries])), []);

  /**
   * Fold a saved card into the row its operation has just got under a placeholder id.
   *
   * @param {Object} card
   * @param {Object} card.item - The notification
   * @param {Object} card.choice - What it was saved with
   * @param {string} card.rowId
   * @param {number} card.formHeight - The quick-add form that opens in the card's place,
   *   0 when none does
   * @param {number} card.gap - What the card leaves of its place, for the list to close
   */
  const foldCard = useCallback(({ rowId, ...card }) => {
    if (isReduceMotionEnabled()) return;
    // A second card saved before the first one is down takes its place.
    if (foldingArrivalRef.current) startArrival(foldingArrivalRef.current, ARRIVALS.fold.content[0]);
    const arrival = createArrival('fold', rowId);
    arrive([[rowId, arrival]]);
    foldingArrivalRef.current = arrival;
    setFolding({ ...card, arrival });
  }, [arrive]);
  /** The card is in its row, or could not get there: then the row shows without it. */
  const finishFold = useCallback(() => {
    if (foldingArrivalRef.current) startArrival(foldingArrivalRef.current, ARRIVALS.fold.content[0]);
    foldingArrivalRef.current = null;
    setFolding(null);
  }, []);
  /** The row is gone: its save failed, and the card is back in the deck. */
  const cancelFold = useCallback((rowId) => {
    if (foldingArrivalRef.current?.rowKey === rowId) finishFold();
  }, [finishFold]);

  /** The placeholder's row goes on under the saved operation's own id. */
  const passArrival = useCallback((fromId, toId) => setArrivals((prev) => (
    prev.has(fromId) ? new Map([...prev, [toId, prev.get(fromId)]]) : prev
  )), []);

  return { arrivals, arrive, passArrival, folding, foldCard, finishFold, cancelFold };
}
