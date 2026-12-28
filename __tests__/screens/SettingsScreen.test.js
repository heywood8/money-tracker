/**
 * Tests for SettingsScreen Component
 */

import React from 'react';
import { render, fireEvent, act, waitFor } from '@testing-library/react-native';
import SettingsScreen from '../../app/screens/SettingsScreen';

// Create mock functions we can spy on
const mockSetLanguage = jest.fn();
const mockShowDialog = jest.fn();
const mockResetDatabase = jest.fn(() => Promise.resolve());
const mockStartImport = jest.fn();
const mockCancelImport = jest.fn();
const mockCompleteImport = jest.fn();
const mockSetHideBalances = jest.fn();
const mockAuthenticateWithBiometrics = jest.fn();
const mockSetSubPanelActive = jest.fn();

// Mutable state so individual tests can control hideBalances
const displaySettingsMockState = { hideBalances: false };

// Mock all context dependencies
jest.mock('../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      card: '#ffffff',
      text: '#000000',
      border: '#cccccc',
      primary: '#007AFF',
      mutedText: '#666666',
      surface: '#f5f5f5',
    },
  }),
}));

jest.mock('../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({
    t: (key) => key,
    language: 'en',
    setLanguage: mockSetLanguage,
    availableLanguages: ['en', 'ru', 'es', 'fr', 'de', 'it', 'zh'],
  }),
}));

jest.mock('../../app/contexts/DialogContext', () => ({
  useDialog: () => ({
    showDialog: mockShowDialog,
  }),
}));

jest.mock('../../app/contexts/AccountsActionsContext', () => ({
  useAccountsActions: () => ({
    resetDatabase: mockResetDatabase,
  }),
}));

jest.mock('../../app/contexts/ImportProgressContext', () => ({
  useImportProgress: () => ({
    startImport: mockStartImport,
    cancelImport: mockCancelImport,
    completeImport: mockCompleteImport,
    getCancelToken: jest.fn(() => ({ cancelled: false })),
  }),
}));

jest.mock('../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: () => ({
    hideBalances: displaySettingsMockState.hideBalances,
    setHideBalances: mockSetHideBalances,
    showAccountsTab: false,
    setShowAccountsTab: jest.fn(),
    showBudgetTab: true,
    setShowBudgetTab: jest.fn(),
    showQuickAddPanel: true,
    setShowQuickAddPanel: jest.fn(),
  }),
}));

jest.mock('../../app/services/BiometricService', () => ({
  authenticateWithBiometrics: (...args) => mockAuthenticateWithBiometrics(...args),
  BiometricResult: {
    SUCCESS: 'success',
    FAILED: 'failed',
    CANCELLED: 'cancelled',
    NOT_AVAILABLE: 'not_available',
    NOT_ENROLLED: 'not_enrolled',
  },
}));

jest.mock('../../app/contexts/UpdateDownloadContext', () => ({
  useUpdateDownload: () => ({
    isDownloading: false,
    downloadProgress: null,
    startDownload: jest.fn(),
  }),
}));

// The export list's Drive row reads the run state from this context; the panel
// itself has its own tests, so an idle context is all this file needs.
jest.mock('../../app/contexts/DriveBackupContext', () => ({
  useDriveBackup: () => ({ isRunning: false, progress: null, lastResult: null, startBackup: jest.fn() }),
}));

// Mock BackupRestore service
const mockExportBackup = jest.fn(() => Promise.resolve());
const mockPickImportFile = jest.fn(() => Promise.resolve({ fileUri: '/mock/file.json', filename: 'backup.json' }));
const mockImportBackupFromFile = jest.fn(() => Promise.resolve());
const mockRestoreBackup = jest.fn(() => Promise.resolve());
const mockCreateBackup = jest.fn(() => Promise.resolve({ version: 1, data: {} }));
const mockGetPreRestoreSnapshots = jest.fn(() => Promise.resolve([]));
jest.mock('../../app/services/BackupRestore', () => ({
  exportBackup: (...args) => mockExportBackup(...args),
  pickImportFile: (...args) => mockPickImportFile(...args),
  importBackupFromFile: (...args) => mockImportBackupFromFile(...args),
  restoreBackup: (...args) => mockRestoreBackup(...args),
  createBackup: (...args) => mockCreateBackup(...args),
  getPreRestoreSnapshots: (...args) => mockGetPreRestoreSnapshots(...args),
}));

// Mock DailyBackupService
const mockGetStoredBackups = jest.fn(() => Promise.resolve([]));
jest.mock('../../app/services/DailyBackupService', () => ({
  getStoredBackups: (...args) => mockGetStoredBackups(...args),
  DAILY_BACKUP_DIR: '/mock/docs/daily_backups/',
  // The export panel reads the automatic-backup status on mount (#1715).
  getBackupStatus: jest.fn().mockResolvedValue({
    lastDailyDate: null, lastWeeklyWeek: null, skipped: null,
  }),
  acceptBackupBaseline: jest.fn().mockResolvedValue(true),
}));

// Mock expo-file-system/legacy
jest.mock('expo-file-system/legacy', () => ({
  documentDirectory: '/mock/docs/',
  getInfoAsync: jest.fn(() => Promise.resolve({ size: 1024, exists: true })),
  readDirectoryAsync: jest.fn(() => Promise.resolve([])),
  readAsStringAsync: jest.fn(() => Promise.resolve(JSON.stringify({ version: 1, data: {} }))),
  writeAsStringAsync: jest.fn(() => Promise.resolve()),
  deleteAsync: jest.fn(() => Promise.resolve()),
  makeDirectoryAsync: jest.fn(() => Promise.resolve()),
}));

// Mock useLogEntries hook
const mockClearLogs = jest.fn();
const mockGetExportText = jest.fn(() => 'log text');
jest.mock('../../app/hooks/useLogEntries', () => ({
  useLogEntries: () => ({
    entries: [],
    counts: { all: 0, error: 0, warn: 0, info: 0, debug: 0 },
    clearLogs: mockClearLogs,
    getExportText: mockGetExportText,
  }),
}));

// Mock expo-file-system
const mockFileWrite = jest.fn();
jest.mock('expo-file-system', () => ({
  File: jest.fn().mockImplementation(() => ({
    uri: '/tmp/cache/penny-logs.txt',
    write: mockFileWrite,
  })),
  Paths: { cache: '/tmp/cache/' },
}));

// Mock expo-sharing
jest.mock('expo-sharing', () => ({
  shareAsync: jest.fn(() => Promise.resolve()),
  isAvailableAsync: jest.fn(() => Promise.resolve(false)),
}));

// Mock Ionicons
jest.mock('@expo/vector-icons', () => ({
  Ionicons: 'Ionicons',
}));

// Mock AppUpdateService
jest.mock('../../app/services/AppUpdateService', () => ({
  checkForAppUpdate: jest.fn(() => Promise.resolve(null)),
  listDownloadedApks: jest.fn(() => Promise.resolve([])),
  installApk: jest.fn(() => Promise.resolve()),
  checkAlreadyDownloaded: jest.fn(() => Promise.resolve(null)),
  verifyCachedApk: jest.fn(() => Promise.resolve({ exists: false })),
}));

const mockGetDefaultAccountId = jest.fn(() => Promise.resolve(null));
const mockSetDefaultAccountId = jest.fn(() => Promise.resolve());
const mockVisibleAccounts = [
  { id: 1, name: 'Savings', currency: 'USD', balance: '100' },
  { id: 2, name: 'Checking', currency: 'EUR', balance: '200' },
];

jest.mock('../../app/contexts/AccountsDataContext', () => ({
  useAccountsData: () => ({
    visibleAccounts: [
      { id: 1, name: 'Savings', currency: 'USD', balance: '100' },
      { id: 2, name: 'Checking', currency: 'EUR', balance: '200' },
    ],
  }),
}));

// Mock PreferencesDB
jest.mock('../../app/services/PreferencesDB', () => ({
  getPreference: jest.fn(() => Promise.resolve(null)),
  setPreference: jest.fn(() => Promise.resolve()),
  PREF_KEYS: {
    GOOGLE_SHEETS_SPREADSHEET_ID: 'google_sheets_spreadsheet_id',
  },
  getDefaultAccountId: jest.fn(() => Promise.resolve(null)),
  setDefaultAccountId: jest.fn(() => Promise.resolve()),
}));

// Mock GoogleSheetsService
jest.mock('../../app/services/GoogleSheetsService', () => ({
  getValidAccessToken: jest.fn(() => Promise.resolve(null)),
  signIn: jest.fn(() => Promise.resolve(null)),
  exportToSheets: jest.fn(() => Promise.resolve()),
  importFromSheets: jest.fn(() => Promise.resolve()),
}));

// Mock UpdateContentPanel — capture the props it receives so tests can assert
// what the screen forwards (e.g. currentVersion for installed-version highlighting).
const updatePanelProps = { last: null };
jest.mock('../../app/components/UpdateContentPanel', () => {
  const React = require('react');
  const { View } = require('react-native');
  return function UpdateContentPanel(props) {
    updatePanelProps.last = props;
    return React.createElement(View, { testID: 'update-content-panel' });
  };
});

// Captures the embedded accounts screen's reported internal back handler so a
// test can verify the parent drills into it before closing the panel.
const mockAccountsBack = { goBack: null };

// Mock AccountsScreen (embedded in the accounts subpanel) to avoid pulling in
// its heavy dependency tree (draggable list, accounts/operations contexts, etc.)
jest.mock('../../app/screens/AccountsScreen', () => {
  const React = require('react');
  const { View } = require('react-native');
  const PropTypes = require('prop-types');
  function AccountsScreen({ embedded, onBackStateChange, onUnsavedChange }) {
    mockAccountsBack.setUnsaved = onUnsavedChange;
    // Simulate an internal level being open so the parent should step back here.
    React.useEffect(() => {
      mockAccountsBack.goBack = jest.fn();
      onBackStateChange?.(mockAccountsBack.goBack);
      return () => onBackStateChange?.(null);
    }, [onBackStateChange]);
    return React.createElement(View, { testID: 'accounts-screen', accessibilityLabel: embedded ? 'embedded' : 'standalone' });
  }
  AccountsScreen.propTypes = {
    embedded: PropTypes.bool, onBackStateChange: PropTypes.func, onUnsavedChange: PropTypes.func,
  };
  return AccountsScreen;
});

// Mock CategoriesScreen (embedded in the categories subpanel)
jest.mock('../../app/screens/CategoriesScreen', () => {
  const React = require('react');
  const { View } = require('react-native');
  const PropTypes = require('prop-types');
  function CategoriesScreen({ embedded }) {
    return React.createElement(View, { testID: 'categories-screen', accessibilityLabel: embedded ? 'embedded' : 'standalone' });
  }
  CategoriesScreen.propTypes = { embedded: PropTypes.bool };
  return CategoriesScreen;
});

describe('SettingsScreen', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    mockSetLanguage.mockClear();
    mockShowDialog.mockClear();
    mockResetDatabase.mockClear();
    mockStartImport.mockClear();
    mockCancelImport.mockClear();
    mockCompleteImport.mockClear();
    mockExportBackup.mockClear();
    mockPickImportFile.mockClear();
    mockImportBackupFromFile.mockClear();
    mockRestoreBackup.mockClear();
    mockCreateBackup.mockClear();
    mockGetStoredBackups.mockClear();
    mockGetPreRestoreSnapshots.mockClear();
    mockSetHideBalances.mockClear();
    mockAuthenticateWithBiometrics.mockClear();
    mockSetSubPanelActive.mockClear();
    displaySettingsMockState.hideBalances = false;
  });

  describe('Basic Rendering', () => {
    it('renders the settings rows', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getByTestId('settings-language-row')).toBeTruthy();
      expect(getByTestId('settings-export-row')).toBeTruthy();
    });

    it('renders accounts row', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getByTestId('settings-accounts-row')).toBeTruthy();
    });

    it('opens the accounts subpanel when the accounts row is pressed', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByTestId('settings-accounts-row'));

      expect(getByTestId('accounts-screen')).toBeTruthy();
      expect(mockSetSubPanelActive).toHaveBeenCalledWith(true);
    });

    // The embedded screen takes the page's own fade away for its own, which
    // slides in with it; the list it slides over keeps one meanwhile.
    it('keeps the bar fade over the list under the accounts subpanel only', async () => {
      const { TabSlotProvider } = require('../../app/contexts/TabBarContext');
      const { getByTestId, queryByTestId } = await render(
        <TabSlotProvider value="Settings"><SettingsScreen setSubPanelActive={jest.fn()} /></TabSlotProvider>,
      );
      expect(queryByTestId('tab-gradient-Settings')).toBeNull();

      await fireEvent.press(getByTestId('settings-accounts-row'));

      expect(getByTestId('tab-gradient-Settings')).toBeTruthy();
    });

    it('back navigation drills into the embedded accounts screen before closing the panel', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await act(async () => {
        await fireEvent.press(getByTestId('settings-accounts-row'));
      });

      // The embedded screen reported an internal back handler (form/picker open);
      // pressing back should step up there rather than close the whole panel.
      await act(async () => {
        await fireEvent.press(getByTestId('settings-subpanel-back'));
      });

      expect(mockAccountsBack.goBack).toHaveBeenCalled();
      // Panel stays open — the embedded screen popped a level, not the panel.
      expect(getByTestId('accounts-screen')).toBeTruthy();
    });

    it('renders categories row', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getByTestId('settings-categories-row')).toBeTruthy();
    });

    it('opens categories subpanel when categories row is pressed', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByTestId('settings-categories-row'));

      expect(getByTestId('categories-screen')).toBeTruthy();
      expect(mockSetSubPanelActive).toHaveBeenCalledWith(true);
    });

    // The grouping: the preference toggles are not on the root any more, they
    // are one tap in behind the Appearance and Privacy rows.
    it('opens the appearance subpanel with the display toggles', async () => {
      const { getByTestId, queryByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(queryByTestId('settings-theme-row')).toBeNull();

      await act(async () => {
        await fireEvent.press(getByTestId('settings-appearance-row'));
      });

      expect(getByTestId('settings-theme-row')).toBeTruthy();
      expect(getByTestId('settings-show-accounts-tab-row')).toBeTruthy();
      expect(getByTestId('settings-show-budget-tab-row')).toBeTruthy();
      expect(getByTestId('settings-show-quickadd-panel-row')).toBeTruthy();
      expect(mockSetSubPanelActive).toHaveBeenCalledWith(true);
    });

    it('opens the privacy subpanel with the hide-balances toggle', async () => {
      const { getByTestId, queryByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(queryByTestId('settings-hide-balances-row')).toBeNull();

      await act(async () => {
        await fireEvent.press(getByTestId('settings-privacy-row'));
      });

      expect(getByTestId('settings-hide-balances-row')).toBeTruthy();
      expect(queryByTestId('settings-location-row')).toBeNull();
    });

    it('renders language row', async () => {
      const { getAllByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      // "language" appears as row label and in language submodal header
      expect(getAllByText('language').length).toBeGreaterThanOrEqual(1);
    });

    it('renders database section label', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getByText('database')).toBeTruthy();
    });

    it('renders export row', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getByText('export')).toBeTruthy();
    });

    it('renders import row', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getByText('import')).toBeTruthy();
    });

    it('renders reset database row', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getByText('reset_database')).toBeTruthy();
    });

    it('renders English language value', async () => {
      const { getAllByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getAllByText(/English/).length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('setSubPanelActive signalling', () => {
    it('calls setSubPanelActive(false) on initial mount (no subpanel open)', async () => {
      await render(<SettingsScreen setSubPanelActive={mockSetSubPanelActive} />);
      expect(mockSetSubPanelActive).toHaveBeenCalledWith(false);
    });

    it('calls setSubPanelActive(true) when a subpanel opens', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );
      mockSetSubPanelActive.mockClear();

      await fireEvent.press(getByTestId('settings-language-row'));

      expect(mockSetSubPanelActive).toHaveBeenCalledWith(true);
    });

    it('calls setSubPanelActive(true) when export subpanel opens', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );
      mockSetSubPanelActive.mockClear();

      await fireEvent.press(getByTestId('settings-export-row'));

      expect(mockSetSubPanelActive).toHaveBeenCalledWith(true);
    });

    // A tapped "transactions to review" notification navigates to the Operations
    // tab, so an open subpanel here must not stay active behind the user's back
    // (it would keep swipe navigation disabled and hijack hardware back).
    it('closes an open subpanel when the pending-operations deep link fires', async () => {
      const { appEvents, EVENTS } = require('../../app/services/eventEmitter');
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );
      await fireEvent.press(getByTestId('settings-language-row'));
      mockSetSubPanelActive.mockClear();

      await act(async () => {
        appEvents.emit(EVENTS.OPEN_PENDING_OPERATIONS);
      });

      expect(mockSetSubPanelActive).toHaveBeenCalledWith(false);
    });

    describe('when a panel is asked for from outside the tab', () => {
      const screen = (panelRequest) => (
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} panelRequest={panelRequest} />
      );

      it('opens it, in place of another one', async () => {
        const { getByTestId, queryByTestId, rerender } = await render(screen({ panel: 'accounts' }));
        expect(getByTestId('accounts-screen')).toBeTruthy();
        expect(mockSetSubPanelActive).toHaveBeenLastCalledWith(true);

        await rerender(screen({ panel: 'categories' }));
        expect(getByTestId('categories-screen')).toBeTruthy();
        expect(queryByTestId('accounts-screen')).toBeNull();
      });

      it('opens it once: closed, it stays closed until it is asked for again', async () => {
        const request = { panel: 'categories' };
        const { getByTestId, queryByTestId, rerender } = await render(screen(request));
        await fireEvent.press(getByTestId('settings-subpanel-back'));
        await rerender(screen(request));
        expect(queryByTestId('categories-screen')).toBeNull();

        await rerender(screen({ panel: 'categories' }));
        expect(getByTestId('categories-screen')).toBeTruthy();
      });

      it('leads back to whoever asked for it, and only from that panel', async () => {
        const onRequestedPanelDismissed = jest.fn();
        const { getByTestId } = await render(
          <SettingsScreen
            setSubPanelActive={mockSetSubPanelActive}
            panelRequest={{ panel: 'categories' }}
            onRequestedPanelDismissed={onRequestedPanelDismissed}
          />,
        );
        await fireEvent.press(getByTestId('settings-subpanel-back'));
        expect(onRequestedPanelDismissed).toHaveBeenCalledTimes(1);

        // One opened from the list goes back to the list.
        await fireEvent.press(getByTestId('settings-language-row'));
        await fireEvent.press(getByTestId('settings-subpanel-back'));
        expect(onRequestedPanelDismissed).toHaveBeenCalledTimes(1);
      });

      it('leads back through the import when it sent the user to the export', async () => {
        const onRequestedPanelDismissed = jest.fn();
        const { getByTestId, queryByTestId } = await render(
          <SettingsScreen
            setSubPanelActive={mockSetSubPanelActive}
            panelRequest={{ panel: 'import' }}
            onRequestedPanelDismissed={onRequestedPanelDismissed}
          />,
        );
        await fireEvent.press(getByTestId('settings-import-google-sheets'));
        await fireEvent.press(getByTestId('settings-import-setup-export'));
        expect(getByTestId('settings-subpanel-title')).toHaveTextContent('export_format');

        await fireEvent.press(getByTestId('settings-subpanel-back'));
        expect(getByTestId('settings-import-google-sheets')).toBeTruthy();
        expect(getByTestId('settings-subpanel-title')).toHaveTextContent('import');
        expect(onRequestedPanelDismissed).not.toHaveBeenCalled();

        await fireEvent.press(getByTestId('settings-subpanel-back'));
        expect(queryByTestId('settings-subpanel-title')).toBeNull();
        expect(onRequestedPanelDismissed).toHaveBeenCalledTimes(1);
      });

      it('leaves the one that is open already its way back', async () => {
        const { getByTestId, rerender } = await render(screen({ panel: 'accounts' }));
        await rerender(screen({ panel: 'accounts' }));
        await fireEvent.press(getByTestId('settings-subpanel-back'));

        // A level inside the panel, which has told the screen of it when it was mounted.
        expect(mockAccountsBack.goBack).toHaveBeenCalledTimes(1);
        expect(getByTestId('accounts-screen')).toBeTruthy();
      });

      it('does not take the place of unsaved input', async () => {
        const { getByTestId, queryByTestId, rerender } = await render(screen({ panel: 'accounts' }));
        await act(async () => { mockAccountsBack.setUnsaved(true); });
        await rerender(screen({ panel: 'reset' }));

        expect(getByTestId('accounts-screen')).toBeTruthy();
        expect(queryByTestId('categories-screen')).toBeNull();
      });
    });

    describe('when the user goes elsewhere', () => {
      const { AppState, BackHandler } = require('react-native');
      const { appEvents, EVENTS } = require('../../app/services/eventEmitter');
      const { TabFocusProvider, useSetActiveTab } = require('../../app/contexts/TabFocusContext');
      // Swapped by hand: restoring a spy empties the preset's mock for every
      // later test in the file.
      const originalAddEventListener = AppState.addEventListener;
      let emitAppState;

      beforeEach(() => {
        AppState.addEventListener = jest.fn((_name, handler) => {
          emitAppState = handler;
          return { remove: jest.fn() };
        });
      });
      afterEach(() => { AppState.addEventListener = originalAddEventListener; });

      const openAccounts = async () => {
        const utils = await render(<SettingsScreen setSubPanelActive={mockSetSubPanelActive} />);
        await fireEvent.press(utils.getByTestId('settings-accounts-row'));
        return utils;
      };
      const LEAVE = [
        ['the app goes to the background', () => emitAppState('background')],
        ['a notification opens the operations', () => appEvents.emit(EVENTS.OPEN_PENDING_OPERATIONS)],
      ];

      it.each(LEAVE)('goes back to the list when %s', async (_name, leave) => {
        const { queryByTestId } = await openAccounts();
        await act(async () => { leave(); });
        expect(queryByTestId('accounts-screen')).toBeNull();
      });

      it.each(LEAVE)('keeps unsaved input when %s', async (_name, leave) => {
        const { queryByTestId } = await openAccounts();
        await act(async () => { mockAccountsBack.setUnsaved(true); });
        await act(async () => { leave(); });
        expect(queryByTestId('accounts-screen')).toBeTruthy();

        // Saved or discarded, it no longer holds the panel.
        await act(async () => { mockAccountsBack.setUnsaved(false); });
        await act(async () => { leave(); });
        expect(queryByTestId('accounts-screen')).toBeNull();
      });

      it('leaves the back button to the navigator while another tab is showing', async () => {
        const handlers = [];
        const backSpy = jest.spyOn(BackHandler, 'addEventListener').mockImplementation((_name, handler) => {
          handlers.push(handler);
          return { remove: () => handlers.splice(handlers.indexOf(handler), 1) };
        });
        let setActiveTab;
        const Grab = () => {
          setActiveTab = useSetActiveTab();
          return null;
        };
        try {
          const { getByTestId } = await render(
            <TabFocusProvider>
              <Grab />
              <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />
            </TabFocusProvider>,
          );
          await act(async () => { setActiveTab('Settings'); });
          await fireEvent.press(getByTestId('settings-accounts-row'));
          expect(handlers).toHaveLength(1);

          await act(async () => { setActiveTab('Operations'); });
          expect(handlers).toHaveLength(0);

          await act(async () => { setActiveTab('Settings'); });
          expect(handlers).toHaveLength(1);
        } finally {
          backSpy.mockRestore();
        }
      });
    });
  });

  describe('Language Selection', () => {
    it('displays current language with flag in the row', async () => {
      const { getAllByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getAllByText(/English/).length).toBeGreaterThanOrEqual(1);
    });

    it('opens language modal when language row is pressed', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await act(async () => {
        await fireEvent.press(getByTestId('settings-language-row'));
      });
    });

    it('applies language immediately on selection', async () => {
      const { getByTestId, getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      // Open language modal
      await act(async () => {
        await fireEvent.press(getByTestId('settings-language-row'));
      });

      // Select Spanish
      await act(async () => {
        await fireEvent.press(getByText(/Español/));
      });

      expect(mockSetLanguage).toHaveBeenCalledWith('es');
    });
  });

  describe('Database Operations', () => {
    it('shows reset confirmation subpanel when reset row is pressed', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('reset_database'));

      expect(getByText('reset_database_confirm')).toBeTruthy();
      expect(getByText('reset')).toBeTruthy();
    });

    it('shows import source picker when import row is pressed', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('import'));

      expect(getByText('import_from_file')).toBeTruthy();
      expect(getByText('import_from_local')).toBeTruthy();
    });

    it('performs import when confirm button is pressed after selecting from file', async () => {
      const { getByText, getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('import'));
      await fireEvent.press(getByText('import_from_file'));

      expect(getByText('restore_confirm')).toBeTruthy();

      await act(async () => {
        await fireEvent.press(getByTestId('confirm-import-file-btn'));
      });

      expect(mockPickImportFile).toHaveBeenCalled();
      expect(mockCancelImport).not.toHaveBeenCalled();

      await waitFor(() => {
        expect(mockImportBackupFromFile).toHaveBeenCalledWith({ fileUri: '/mock/file.json', filename: 'backup.json' }, expect.any(Object));
        expect(mockStartImport).toHaveBeenCalled();
      });
    });

    it('performs reset when subpanel confirm button is pressed', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('reset_database'));

      await act(async () => {
        await fireEvent.press(getByText('reset'));
      });

      expect(mockResetDatabase).toHaveBeenCalled();
    });
  });

  describe('Export Functionality', () => {
    it('opens export format modal when export row is pressed', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await act(async () => {
        await fireEvent.press(getByText('export'));
      });
    });

    it('shows export format options when export is pressed', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await act(async () => {
        await fireEvent.press(getByText('export'));
      });

      expect(getByText('Save externally to JSON')).toBeTruthy();
      expect(getByText('Save externally to CSV')).toBeTruthy();
      expect(getByText('Save externally to SQLite')).toBeTruthy();
    });

    it('renders export format descriptions', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await act(async () => {
        await fireEvent.press(getByText('export'));
      });

      expect(getByText('json_description')).toBeTruthy();
      expect(getByText('csv_description')).toBeTruthy();
      expect(getByText('sqlite_description')).toBeTruthy();
    });

    it('shows success state after SQLite export completes', async () => {
      mockExportBackup.mockResolvedValue();
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('export'));

      await act(async () => {
        await fireEvent.press(getByText('Save externally to SQLite'));
      });

      expect(mockExportBackup).toHaveBeenCalledWith('sqlite');
      expect(getByText('export_success')).toBeTruthy();
    });

    it('shows success state after CSV export completes', async () => {
      mockExportBackup.mockResolvedValue();
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('export'));

      await act(async () => {
        await fireEvent.press(getByText('Save externally to CSV'));
      });

      expect(mockExportBackup).toHaveBeenCalledWith('csv');
      expect(getByText('export_success')).toBeTruthy();
    });

    it('shows success state after JSON export completes', async () => {
      mockExportBackup.mockResolvedValue();
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('export'));

      await act(async () => {
        await fireEvent.press(getByText('Save externally to JSON'));
      });

      expect(mockExportBackup).toHaveBeenCalledWith('json');
      expect(getByText('export_success')).toBeTruthy();
    });

    it('shows error dialog when an external export fails', async () => {
      mockExportBackup.mockRejectedValue(new Error('Export failed'));
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('export'));

      await act(async () => {
        await fireEvent.press(getByText('Save externally to SQLite'));
      });

      expect(mockShowDialog).toHaveBeenCalled();
    });

    it('shows loading indicator while SQLite export is in progress', async () => {
      let resolveExport;
      mockExportBackup.mockReturnValue(new Promise(resolve => { resolveExport = resolve; }));

      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );
      await fireEvent.press(getByText('export'));
      // Do NOT await — the export never resolves until we call resolveExport,
      // and act() would block forever waiting for the hanging Promise.
      fireEvent.press(getByText('Save externally to SQLite'));

      await waitFor(() => expect(getByText('exporting')).toBeTruthy());

      await act(async () => { resolveExport(); });
      await waitFor(() => expect(getByText('export_success')).toBeTruthy());
    });

    it('shows loading indicator while CSV export is in progress', async () => {
      let resolveExport;
      mockExportBackup.mockReturnValue(new Promise(resolve => { resolveExport = resolve; }));

      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );
      await fireEvent.press(getByText('export'));
      fireEvent.press(getByText('Save externally to CSV'));

      await waitFor(() => expect(getByText('exporting')).toBeTruthy());

      await act(async () => { resolveExport(); });
      await waitFor(() => expect(getByText('export_success')).toBeTruthy());
    });

    it('shows loading indicator while JSON export is in progress', async () => {
      let resolveExport;
      mockExportBackup.mockReturnValue(new Promise(resolve => { resolveExport = resolve; }));

      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );
      await fireEvent.press(getByText('export'));
      fireEvent.press(getByText('Save externally to JSON'));

      await waitFor(() => expect(getByText('exporting')).toBeTruthy());

      await act(async () => { resolveExport(); });
      await waitFor(() => expect(getByText('export_success')).toBeTruthy());
    });
  });

  describe('Developer Section', () => {
    it('renders developer section label', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getByText('developer')).toBeTruthy();
    });

    it('renders logs row', async () => {
      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      expect(getByTestId('logs-row')).toBeTruthy();
    });

    it('renders logs label text', async () => {
      const { getAllByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      // "logs" appears in the settings row and in the logs sub-modal header
      expect(getAllByText('logs').length).toBeGreaterThanOrEqual(1);
    });
  });

  describe('Import Flow', () => {
    it('shows three source options in the source picker', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('import'));

      expect(getByText('import_from_file')).toBeTruthy();
      expect(getByText('import_from_local')).toBeTruthy();
    });

    it('shows confirm step after selecting from file', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('import'));
      await fireEvent.press(getByText('import_from_file'));

      expect(getByText('restore_confirm')).toBeTruthy();
    });

    it('back button from confirm-file returns to source picker', async () => {
      const { getByText, getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('import'));
      await fireEvent.press(getByText('import_from_file'));
      await fireEvent.press(getByTestId('settings-subpanel-back'));

      expect(getByText('import_from_file')).toBeTruthy();
    });

    it('back button from local-list returns to the source picker', async () => {
      const { getByText, getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await act(async () => {
        await fireEvent.press(getByText('import'));
      });
      await act(async () => {
        await fireEvent.press(getByText('import_from_local'));
      });
      await act(async () => {
        await fireEvent.press(getByTestId('settings-subpanel-back'));
      });

      expect(getByText('import_from_file')).toBeTruthy();
    });

    it('names the step being uncovered while the one over it slides away', async () => {
      const { withSpring } = require('react-native-reanimated');
      const { getByText, getByTestId, queryByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );
      await fireEvent.press(getByText('import'));
      const parentTitle = getByTestId('settings-subpanel-title').props.children;
      await fireEvent.press(getByText('import_from_file'));
      expect(getByTestId('settings-subpanel-title').props.children).not.toBe(parentTitle);

      let land;
      withSpring.mockImplementationOnce((value, _config, onEnd) => { land = onEnd; return value; });
      await fireEvent.press(getByTestId('settings-subpanel-back'));
      expect(getByText('restore_confirm')).toBeTruthy();
      expect(getByTestId('settings-subpanel-title').props.children).toBe(parentTitle);

      await act(async () => { land(true); });
      expect(queryByText('restore_confirm')).toBeNull();
      expect(getByTestId('settings-subpanel-title').props.children).toBe(parentTitle);
    });

    it('walks back out of the deepest import step one level at a time', async () => {
      // source → local-list → confirm-local. Each back steps up exactly one
      // level; the confirmation returns to the list it was chosen from rather
      // than skipping to the source picker or closing the panel outright.
      mockGetStoredBackups.mockResolvedValueOnce(['file:///backups/manual_2026-01-01_10-30.json']);

      const { getByText, getByTestId, queryByText, getAllByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await act(async () => {
        await fireEvent.press(getByText('import'));
      });
      await act(async () => {
        await fireEvent.press(getByText('import_from_local'));
      });

      // The list's own restore button — the header also carries a refresh icon,
      // and it is rendered first.
      await act(async () => {
        await fireEvent.press(getAllByTestId('icon-refresh-outline')[1]);
      });

      expect(getByText('restore_confirm')).toBeTruthy();

      // Back once: onto the local backups list (its delete affordance is back).
      await act(async () => {
        await fireEvent.press(getByTestId('settings-subpanel-back'));
      });
      expect(getAllByTestId('icon-trash-outline').length).toBeGreaterThan(0);
      expect(queryByText('restore_confirm')).toBeNull();

      // Back again: onto the source picker, panel still open.
      await act(async () => {
        await fireEvent.press(getByTestId('settings-subpanel-back'));
      });
      expect(getByText('import_from_file')).toBeTruthy();
      expect(queryByText('restore_confirm')).toBeNull();
    });
  });

  describe('Save Local Backup', () => {
    it('shows save local backup option in export panel', async () => {
      const { getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('export'));

      expect(getByText('save_local_backup')).toBeTruthy();
    });

    it('calls createBackup when save local backup row is pressed', async () => {
      mockCreateBackup.mockResolvedValue({ version: 1, data: {} });

      const { getByTestId, getByText } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await fireEvent.press(getByText('export'));

      await act(async () => {
        await fireEvent.press(getByTestId('settings-export-save-local-backup'));
      });

      expect(mockCreateBackup).toHaveBeenCalled();
    });
  });

  // The toggle now lives one level in, in the privacy subpanel — these go
  // through the row that opens it.
  describe('Hide Balances Toggle', () => {
    it.each([
      ['NOT_AVAILABLE', 'not_available'],
      ['NOT_ENROLLED', 'not_enrolled'],
    ])('silently allows unhide and calls setHideBalances(false) when biometrics %s', async (_name, result) => {
      displaySettingsMockState.hideBalances = true;
      mockAuthenticateWithBiometrics.mockResolvedValue(result);

      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await act(async () => {
        await fireEvent.press(getByTestId('settings-privacy-row'));
      });

      await act(async () => {
        await fireEvent.press(getByTestId('settings-hide-balances-row'));
      });

      expect(mockShowDialog).not.toHaveBeenCalled();
      expect(mockSetHideBalances).toHaveBeenCalledWith(false);
    });
  });

  describe('Update check', () => {
    const { checkForAppUpdate } = require('../../app/services/AppUpdateService');

    it('forwards currentVersion to the panel when up to date so the latest card can be highlighted', async () => {
      checkForAppUpdate.mockResolvedValueOnce({
        success: true,
        isUpdateAvailable: false,
        currentVersion: '1.2.3',
        recentReleaseNotes: [{ version: '1.2.3', notes: 'Latest release' }],
        releasesUrl: 'https://github.com/example/releases',
      });

      const { getByTestId } = await render(
        <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
      );

      await act(async () => {
        fireEvent.press(getByTestId('check-updates-row'));
      });

      await waitFor(() => {
        expect(updatePanelProps.last?.updateResult?.type).toBe('up_to_date');
      });
      // Regression: the up_to_date result must carry currentVersion, otherwise the
      // installed/latest release is never matched to its card and the confirmation
      // falls back to a standalone bottom block instead of the green card hint.
      expect(updatePanelProps.last.updateResult.currentVersion).toBe('1.2.3');
    });

    it('re-polls build progress on an interval while a release awaits its CI build', async () => {
      jest.useFakeTimers();
      try {
        checkForAppUpdate
          .mockResolvedValueOnce({
            success: false,
            errorCode: 'releases_without_apks',
            currentVersion: '1.2.3',
            releaseNotes: [{ version: '1.3.0', notes: 'Building', hasApk: false }],
            releasesUrl: 'https://github.com/example/releases',
            buildProgress: { percent: 40, status: 'in_progress' },
          })
          .mockResolvedValueOnce({
            success: false,
            errorCode: 'releases_without_apks',
            currentVersion: '1.2.3',
            releaseNotes: [{ version: '1.3.0', notes: 'Building', hasApk: false }],
            releasesUrl: 'https://github.com/example/releases',
            buildProgress: { percent: 50, status: 'in_progress' },
          });

        const { getByTestId } = await render(
          <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
        );

        await act(async () => {
          fireEvent.press(getByTestId('check-updates-row'));
        });

        await waitFor(() => {
          expect(updatePanelProps.last?.updateResult?.buildProgress?.percent).toBe(40);
        });
        expect(checkForAppUpdate).toHaveBeenCalledTimes(1);

        // Advancing past the poll interval triggers a silent re-check that updates the percent.
        await act(async () => {
          jest.advanceTimersByTime(30000);
        });

        await waitFor(() => {
          expect(updatePanelProps.last?.updateResult?.buildProgress?.percent).toBe(50);
        });
        expect(checkForAppUpdate).toHaveBeenCalledTimes(2);
      } finally {
        jest.useRealTimers();
      }
    });

    it('stops polling once the build finishes and an APK becomes available', async () => {
      jest.useFakeTimers();
      try {
        checkForAppUpdate
          .mockResolvedValueOnce({
            success: false,
            errorCode: 'releases_without_apks',
            currentVersion: '1.2.3',
            releaseNotes: [{ version: '1.3.0', notes: 'Building', hasApk: false }],
            releasesUrl: 'https://github.com/example/releases',
            buildProgress: { percent: 90, status: 'in_progress' },
          })
          .mockResolvedValueOnce({
            success: true,
            isUpdateAvailable: true,
            latestVersion: '1.3.0',
            currentVersion: '1.2.3',
            downloadUrl: 'https://example.com/penny-1.3.0.apk',
            releasesUrl: 'https://github.com/example/releases',
          });

        const { getByTestId } = await render(
          <SettingsScreen setSubPanelActive={mockSetSubPanelActive} />,
        );

        await act(async () => {
          fireEvent.press(getByTestId('check-updates-row'));
        });

        await waitFor(() => {
          expect(updatePanelProps.last?.updateResult?.buildProgress?.percent).toBe(90);
        });

        await act(async () => {
          jest.advanceTimersByTime(30000);
        });

        await waitFor(() => {
          expect(updatePanelProps.last?.updateResult?.type).toBe('available');
        });
        expect(checkForAppUpdate).toHaveBeenCalledTimes(2);

        // The build is done — no further polling should occur.
        await act(async () => {
          jest.advanceTimersByTime(120000);
        });
        expect(checkForAppUpdate).toHaveBeenCalledTimes(2);
      } finally {
        jest.useRealTimers();
      }
    });
  });
});
