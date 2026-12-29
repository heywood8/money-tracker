import PennyRecovery from '../../modules/penny-recovery';
import { captureMessage } from './sentry';

/**
 * Says so when this start of the app is a return: React Native took the whole
 * interface down over an exception nobody caught, and Penny started it anew
 * (modules/penny-recovery, docs/SCREEN_RECOVERY.md). Sentry's native half has
 * reported the exception when it happened; this adds that the user has their
 * screen back, which nothing else tells. Call once at start-up, after initSentry.
 * Never throws.
 */
export function reportRecovery() {
  try {
    // The class of the exception, never its message: that may quote user text.
    const cause = PennyRecovery?.takeCause();
    if (!cause) return;
    console.warn('[recovery] the screen was lost and is back, after', cause);
    captureMessage('Screen lost and brought back', { level: 'warning', tags: { lost_to: cause } });
  } catch (error) {
    console.warn('[recovery] could not ask what Penny came back from:', error?.message);
  }
}
