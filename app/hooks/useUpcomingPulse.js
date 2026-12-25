import { useEffect, useRef, useState } from 'react';

// Rows still being written carry a placeholder id ("_temp_…", "_pending_…") that
// the saved row then replaces. Only the saved one counts, or one add would pulse
// twice, and a failed one at all.
const isSaved = (id) => !id.startsWith('_');

/**
 * Counts the moments an operation joined the upcoming ones: one added, repeated,
 * edited to a later day, or brought back by Undo. The strip flashes on each, to
 * say where a row that is not in the list has gone.
 *
 * @param {Array<{ id: string | number }>} operations - The upcoming operations.
 * @param {boolean} settled - Whether they are the whole answer. While the list
 *   loads or a search holds it, rows arrive that nobody has just added; the first
 *   settled set after that is taken as known.
 * @returns {number} Grows by one each time; the value itself means nothing.
 */
export default function useUpcomingPulse(operations, settled) {
  const [pulse, setPulse] = useState(0);
  const knownIdsRef = useRef(null);

  useEffect(() => {
    if (!settled) {
      knownIdsRef.current = null;
      return;
    }
    const known = knownIdsRef.current;
    const ids = operations.map(({ id }) => String(id)).filter(isSaved);
    knownIdsRef.current = new Set(ids);
    if (known && ids.some(id => !known.has(id))) setPulse(count => count + 1);
  }, [operations, settled]);

  return pulse;
}
