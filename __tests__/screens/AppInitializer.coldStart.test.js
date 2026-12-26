/* eslint-disable react/prop-types */
/**
 * Wiring between AppInitializer, the cold-start screen and the first-launch tour.
 *
 * Their own behaviour is covered in __tests__/components/ColdStartScreen.test.js and
 * __tests__/screens/OnboardingScreen.test.js; here both are stubbed so these tests are
 * about who mounts them, when they go away and what one hands to the other.
 */

import React from 'react';
import { render, act } from '@testing-library/react-native';
import AppInitializer from '../../app/screens/AppInitializer';
import { useLocalization } from '../../app/contexts/LocalizationContext';
import { appEvents, EVENTS } from '../../app/services/eventEmitter';

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: jest.fn(),
}));

jest.mock('../../app/contexts/DialogContext', () => ({
  useDialog: jest.fn(() => ({ showDialog: jest.fn() })),
}));

jest.mock('../../app/contexts/UpdateDownloadContext', () => ({
  useUpdateDownload: jest.fn(() => ({ isDownloading: false, startDownload: jest.fn() })),
}));

jest.mock('../../app/contexts/AppBlurContext', () => ({
  useAppBlurControls: jest.fn(() => ({
    increment: jest.fn(),
    decrement: jest.fn(),
    blurCountRef: { current: 0 },
  })),
}));

jest.mock('../../app/hooks/useSqliteFileImport', () => ({ useSqliteFileImport: jest.fn() }));
jest.mock('../../app/hooks/useNotificationResponseRouter', () => jest.fn());
jest.mock('../../app/services/DailyBackupService', () => ({ performDailyBackupIfNeeded: jest.fn() }));
jest.mock('../../app/services/AppUpdateService', () => ({
  checkForAppUpdate: jest.fn(async () => ({ success: true, isUpdateAvailable: false })),
}));
jest.mock('../../app/services/notifications/processBankNotifications', () => ({
  processBankNotifications: jest.fn(async () => {}),
}));
jest.mock('../../app/services/notifications/backgroundBankTask', () => ({
  syncBackgroundBankTaskRegistrationAsync: jest.fn(async () => {}),
}));
jest.mock('../../app/services/notifications/acknowledgeTask', () => ({
  registerAcknowledgeTaskAsync: jest.fn(async () => {}),
}));
jest.mock('../../app/services/PreferencesDB', () => ({
  getPreference: jest.fn(async () => null),
  setPreference: jest.fn(async () => {}),
  PREF_KEYS: { UPDATE_LAST_PROMPTED_VERSION: 'v', UPDATE_SKIP_UNTIL: 's' },
}));

jest.mock('../../app/navigation/SimpleTabs', () => {
  const React = require('react');
  const { View } = require('react-native');
  return function MockSimpleTabs() {
    return <View testID="simple-tabs" />;
  };
});

jest.mock('../../app/modals/UpdateAvailableModal', () => () => null);

// Hands its props to the tests, which end the tour through `onDone`.
let mockTour = null;
jest.mock('../../app/screens/OnboardingScreen', () => {
  const React = require('react');
  const { View } = require('react-native');
  return function MockOnboardingScreen(props) {
    mockTour = props;
    return <View testID="onboarding-screen" />;
  };
});

// The stub records that it was mounted and hands back a way to finish. The
// real flag is module state that lives for the whole launch, so the tests own
// it here instead and reset it between them.
let mockColdStartPlayed = false;
let mockFinishColdStart = null;
jest.mock('../../app/components/startup/ColdStartScreen', () => {
  const React = require('react');
  const { View } = require('react-native');
  const MockColdStartScreen = ({ onFinish }) => {
    mockColdStartPlayed = true;
    mockFinishColdStart = onFinish;
    return <View testID="cold-start-screen" />;
  };
  MockColdStartScreen.displayName = 'MockColdStartScreen';
  return {
    __esModule: true,
    default: MockColdStartScreen,
    hasColdStartPlayed: () => mockColdStartPlayed,
  };
});

describe('AppInitializer cold start', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockColdStartPlayed = false;
    mockFinishColdStart = null;
    useLocalization.mockReturnValue({
      t: (key) => key,
      isLoading: false,
      isFirstLaunch: false,
      setFirstLaunchComplete: jest.fn(),
    });
  });

  it('covers the app with the cold-start screen on the first launch of the process', async () => {
    const { getByTestId } = await render(<AppInitializer />);

    expect(getByTestId('simple-tabs')).toBeTruthy();
    expect(getByTestId('cold-start-screen')).toBeTruthy();
  });

  it('takes the screen away once it reports it is finished', async () => {
    const { queryByTestId } = await render(<AppInitializer />);

    await act(async () => { mockFinishColdStart(); });

    expect(queryByTestId('cold-start-screen')).toBeNull();
    expect(queryByTestId('simple-tabs')).toBeTruthy();
  });

  it('does not mount it again later in the same launch', async () => {
    mockColdStartPlayed = true;

    const { queryByTestId } = await render(<AppInitializer />);

    expect(queryByTestId('cold-start-screen')).toBeNull();
  });

  it('shows nothing at all while the language preference is still being read', async () => {
    useLocalization.mockReturnValue({
      t: (key) => key,
      isLoading: true,
      isFirstLaunch: true,
      setFirstLaunchComplete: jest.fn(),
    });

    const { queryByTestId } = await render(<AppInitializer />);

    expect(queryByTestId('cold-start-screen')).toBeNull();
    expect(queryByTestId('simple-tabs')).toBeNull();
  });

  describe('around the tour', () => {
    const setFirstLaunchComplete = jest.fn();
    const localization = (isFirstLaunch) => ({
      t: (key) => key, language: 'pt', isLoading: false, isFirstLaunch, setFirstLaunchComplete,
    });
    /** Ends the tour as the real contexts do: the language is kept, and it is no first launch any more. */
    const endTour = async (screen, result) => {
      setFirstLaunchComplete.mockImplementation(() => useLocalization.mockReturnValue(localization(false)));
      await act(async () => { mockTour.onDone(result); });
      await screen.rerender(<AppInitializer />);
    };

    beforeEach(() => {
      mockTour = null;
      setFirstLaunchComplete.mockReset();
      useLocalization.mockReturnValue(localization(true));
    });

    it('goes from the splash straight into the tour, which covers the loading itself', async () => {
      const { getByTestId, queryByTestId } = await render(<AppInitializer />);

      expect(getByTestId('onboarding-screen')).toBeTruthy();
      expect(queryByTestId('cold-start-screen')).toBeNull();
      expect(mockTour.isReturning).toBe(false);
    });

    it('takes the app over from the tour with the cold start, in the language of the tour', async () => {
      const screen = await render(<AppInitializer />);
      await endTour(screen, { panel: null });

      expect(setFirstLaunchComplete).toHaveBeenCalledTimes(1);
      expect(setFirstLaunchComplete).toHaveBeenCalledWith('pt');
      expect(screen.queryByTestId('onboarding-screen')).toBeNull();
      expect(screen.getByTestId('simple-tabs')).toBeTruthy();
      expect(screen.getByTestId('cold-start-screen')).toBeTruthy();
    });

    it('knows a reset from a first launch, and plays the cold start again after it', async () => {
      useLocalization.mockReturnValue(localization(false));
      const screen = await render(<AppInitializer />);
      await act(async () => { mockFinishColdStart(); });

      // The reset puts the app back to its first launch without a restart.
      useLocalization.mockReturnValue(localization(true));
      await screen.rerender(<AppInitializer />);
      expect(mockTour.isReturning).toBe(true);

      await endTour(screen, { panel: null });
      expect(screen.getByTestId('cold-start-screen')).toBeTruthy();
    });

    it('opens the settings panel the user left the tour for, once, when the tabs are there', async () => {
      const opened = jest.fn();
      const stop = appEvents.on(EVENTS.OPEN_SETTINGS_PANEL, opened);
      const screen = await render(<AppInitializer />);
      expect(opened).not.toHaveBeenCalled();

      await endTour(screen, { panel: 'import' });
      await screen.rerender(<AppInitializer />);
      stop();

      expect(opened).toHaveBeenCalledTimes(1);
      expect(opened).toHaveBeenCalledWith({ panel: 'import' });
    });

    it('stays on the operations when the tour ends in the ordinary way', async () => {
      const opened = jest.fn();
      const stop = appEvents.on(EVENTS.OPEN_SETTINGS_PANEL, opened);
      const screen = await render(<AppInitializer />);

      await endTour(screen, { panel: null });
      stop();

      expect(opened).not.toHaveBeenCalled();
    });
  });
});
