import { useCallback, useLayoutEffect, useRef, useState } from 'react';

/**
 * Runs `callback` once the state set alongside the call has been rendered.
 *
 * For a panel that is mounted and slid in by the same tap. An animation started in
 * the handler runs on its own clock while the panel's content is still rendering,
 * and an ease-out spends itself first: content that takes 50 ms to mount shows up
 * with half the slide already gone, and the panel appears to jump in.
 *
 * @param {() => void} callback the latest one is called
 * @returns {() => void} stable
 */
export default function useAfterCommit(callback) {
  const callbackRef = useRef(callback);
  callbackRef.current = callback;
  const [requests, setRequests] = useState(0);
  useLayoutEffect(() => {
    if (requests > 0) callbackRef.current();
  }, [requests]);
  return useCallback(() => setRequests((count) => count + 1), []);
}
