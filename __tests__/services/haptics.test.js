import { Platform } from 'react-native';
import * as ExpoHaptics from 'expo-haptics';
import * as haptics from '../../app/services/haptics';

const { AndroidHaptics } = ExpoHaptics;

describe('haptics service', () => {
  const originalVersion = Platform.Version;

  const setApiLevel = (level) => {
    Object.defineProperty(Platform, 'Version', { configurable: true, value: level });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    ExpoHaptics.performAndroidHapticsAsync.mockImplementation(() => Promise.resolve());
    setApiLevel(35);
  });

  afterAll(() => {
    setApiLevel(originalVersion);
  });

  describe('which effect each call performs', () => {
    it('performs the system haptic, never the Vibrator-backed iOS-style calls', () => {
      haptics.selection();
      haptics.tapLight();
      haptics.success();
      haptics.warning();
      haptics.error();
      haptics.longPress();

      expect(ExpoHaptics.performAndroidHapticsAsync).toHaveBeenCalledTimes(6);
      expect(ExpoHaptics.selectionAsync).not.toHaveBeenCalled();
      expect(ExpoHaptics.impactAsync).not.toHaveBeenCalled();
      expect(ExpoHaptics.notificationAsync).not.toHaveBeenCalled();
    });

    it.each([
      ['selection', AndroidHaptics.Segment_Tick],
      ['tapLight', AndroidHaptics.Virtual_Key],
      ['keyPress', AndroidHaptics.Keyboard_Tap],
      ['success', AndroidHaptics.Confirm],
      ['warning', AndroidHaptics.Context_Click],
      ['error', AndroidHaptics.Reject],
      ['longPress', AndroidHaptics.Long_Press],
    ])('%s performs %s on a current Android', (name, expected) => {
      haptics[name]();

      expect(ExpoHaptics.performAndroidHapticsAsync).toHaveBeenCalledTimes(1);
      expect(ExpoHaptics.performAndroidHapticsAsync).toHaveBeenCalledWith(expected);
    });

    it('falls back to a clock tick where segment ticks do not exist yet (before API 34)', () => {
      setApiLevel(33);
      haptics.selection();

      expect(ExpoHaptics.performAndroidHapticsAsync).toHaveBeenCalledWith(AndroidHaptics.Clock_Tick);
    });

    it('falls back where confirm and reject do not exist yet (before API 30)', () => {
      setApiLevel(29);
      haptics.success();
      haptics.error();

      expect(ExpoHaptics.performAndroidHapticsAsync).toHaveBeenNthCalledWith(1, AndroidHaptics.Context_Click);
      expect(ExpoHaptics.performAndroidHapticsAsync).toHaveBeenNthCalledWith(2, AndroidHaptics.Long_Press);
    });
  });

  describe('fire and forget', () => {
    it('returns immediately without handing the caller a promise', () => {
      expect(haptics.selection()).toBeUndefined();
      expect(haptics.success()).toBeUndefined();
    });

    it('swallows a rejected haptic so no unhandled rejection escapes', async () => {
      const unhandled = jest.fn();
      process.on('unhandledRejection', unhandled);
      ExpoHaptics.performAndroidHapticsAsync.mockImplementation(
        () => Promise.reject(new Error('UnavailabilityError: Haptics')),
      );

      expect(() => haptics.error()).not.toThrow();
      await new Promise((resolve) => setImmediate(resolve));

      process.off('unhandledRejection', unhandled);
      expect(unhandled).not.toHaveBeenCalled();
    });

    it('swallows a synchronous throw from a missing native module', () => {
      ExpoHaptics.performAndroidHapticsAsync.mockImplementation(() => {
        throw new Error('native module missing');
      });

      expect(() => haptics.longPress()).not.toThrow();
    });
  });
});
