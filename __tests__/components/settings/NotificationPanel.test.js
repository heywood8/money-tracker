/* eslint-disable react/prop-types, react/display-name */
/**
 * Tests for the notification-processing subpanel. Its pages are separate content
 * panels already; what is under test is the tab navigation between them (which
 * page is the active one, what back does on each), and where the template editor
 * goes when it closes.
 */

import React from 'react';
import { Text } from 'react-native';
import { withSpring } from 'react-native-reanimated';
import { render, fireEvent, act } from '@testing-library/react-native';
import NotificationPanel from '../../../app/components/settings/NotificationPanel';
import SettingsStepContext from '../../../app/contexts/SettingsStepContext';
import * as pipeline from '../../../app/services/notifications/processBankNotifications';
import { syncBackgroundBankTaskRegistrationAsync } from '../../../app/services/notifications/backgroundBankTask';

jest.mock('../../../app/services/notifications/processBankNotifications');
jest.mock('../../../app/services/notifications/backgroundBankTask');

jest.mock('../../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: { mutedText: '#666666', primary: '#007AFF', text: '#000000' },
  }),
}));

jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key) => key }),
}));

const mockAskToDiscard = jest.fn();
jest.mock('../../../app/hooks/useDiscardDialog', () => ({
  __esModule: true,
  default: () => mockAskToDiscard,
}));

// Each content panel is stubbed down to a marker that reports whether it is the
// showing tab, plus whatever callback the panel under test is expected to wire up.
const stubPanel = (name) => {
  const React = require('react');
  const { Text } = require('react-native');
  return ({ active, processingEnabled }) => React.createElement(
    Text,
    { testID: `view-${name}`, accessibilityHint: processingEnabled ? 'processing' : undefined },
    active ? 'active' : 'inactive',
  );
};

jest.mock('../../../app/components/NotificationProcessingContentPanel', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return ({ active, onCreateTemplate }) => React.createElement(
    Text,
    { testID: 'view-feed', onPress: () => onCreateTemplate({ id: 'n1' }, []) },
    active ? 'active' : 'inactive',
  );
});
jest.mock('../../../app/components/NotificationFiltersContentPanel', () => stubPanel('filters'));
jest.mock('../../../app/components/NotificationBindingsContentPanel', () => stubPanel('bindings'));
jest.mock('../../../app/components/NotificationTemplatesContentPanel', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return ({ active, onEdit }) => React.createElement(
    Text,
    { testID: 'view-templates', onPress: () => onEdit({ id: 'tpl-1' }) },
    active ? 'active' : 'inactive',
  );
});
jest.mock('../../../app/components/NotificationTemplateEditorPanel', () => {
  const React = require('react');
  const { Text } = require('react-native');
  return ({ onDone, onDirtyChange, template }) => React.createElement(
    Text,
    {
      testID: template ? 'view-editor-existing' : 'view-editor-new',
      onPress: () => onDone(true),
      onLongPress: () => onDone(false),
      onLayout: () => onDirtyChange(true),
    },
    'editor',
  );
});

const noop = () => {};

const setup = (props = {}) => render(
  <NotificationPanel
    step="main"
    onPushStep={noop}
    onPopStep={noop}
    onBack={noop}
    onRegisterBack={noop}
    {...props}
  />,
);

// Drives the panel the way SettingsScreen does: it owns the step, closes the
// editor through what it registered, and pops once the editor has slid away.
const mockOnUnsavedChange = jest.fn();
const Host = () => {
  const [step, setStep] = React.useState('main');
  const stepRef = React.useRef(null);
  const stepHost = React.useMemo(() => ({
    hostGesture: null,
    isLocked: false,
    registerStep: (handle) => {
      stepRef.current = handle;
      return () => { stepRef.current = null; };
    },
    onStepLeaving: noop,
    onStepClosed: () => setStep('main'),
    onUnsavedChange: mockOnUnsavedChange,
  }), []);
  const back = () => stepRef.current?.requestClose();
  return (
    <SettingsStepContext.Provider value={stepHost}>
      <NotificationPanel
        step={step}
        onPushStep={setStep}
        onPopStep={() => stepRef.current.close()}
        onBack={back}
        onRegisterBack={noop}
      />
      <Text testID="test-back" onPress={back}>back</Text>
    </SettingsStepContext.Provider>
  );
};

/** The panel with the editor opened from the feed. */
const setupEditor = async () => {
  const utils = await render(<Host />);
  await act(async () => { fireEvent.press(utils.getByTestId('view-feed')); });
  expect(utils.getByTestId('view-editor-new')).toBeTruthy();
  return utils;
};

/** The tab whose page reports itself active. */
const activeView = (queryByTestId) => ['feed', 'bindings', 'templates', 'filters']
  .find((key) => queryByTestId(`view-${key}`)?.props.children === 'active') ?? null;

describe('NotificationPanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    pipeline.isBankNotificationsEnabled.mockResolvedValue(false);
    pipeline.setBankNotificationsEnabled.mockResolvedValue();
    pipeline.processBankNotifications.mockResolvedValue({ created: 0, pending: 0, skipped: 0 });
    syncBackgroundBankTaskRegistrationAsync.mockResolvedValue(true);
  });

  describe('processing switch', () => {
    const isOn = (getByTestId) => getByTestId('bank-notifications-toggle').props.accessibilityState.checked;

    it('is on the first tab and turns processing on', async () => {
      const { getByTestId } = await setup();
      expect(isOn(getByTestId)).toBe(false);

      await act(async () => { fireEvent.press(getByTestId('bank-notifications-toggle')); });

      expect(isOn(getByTestId)).toBe(true);
      expect(pipeline.setBankNotificationsEnabled).toHaveBeenCalledWith(true);
      expect(pipeline.processBankNotifications).toHaveBeenCalled();
      expect(syncBackgroundBankTaskRegistrationAsync).toHaveBeenCalled();
      expect(getByTestId('view-filters').props.accessibilityHint).toBe('processing');
    });

    it('turns processing off without running it', async () => {
      pipeline.isBankNotificationsEnabled.mockResolvedValue(true);
      const { getByTestId } = await setup();
      expect(isOn(getByTestId)).toBe(true);

      await act(async () => { fireEvent.press(getByTestId('bank-notifications-toggle')); });

      expect(pipeline.setBankNotificationsEnabled).toHaveBeenCalledWith(false);
      expect(pipeline.processBankNotifications).not.toHaveBeenCalled();
      expect(syncBackgroundBankTaskRegistrationAsync).toHaveBeenCalled();
    });

    it('registers the background task even when the first run fails', async () => {
      const { getByTestId } = await setup();
      pipeline.processBankNotifications.mockRejectedValue(new Error('network'));
      pipeline.isBankNotificationsEnabled.mockResolvedValue(true);

      await act(async () => { fireEvent.press(getByTestId('bank-notifications-toggle')); });

      expect(syncBackgroundBankTaskRegistrationAsync).toHaveBeenCalled();
      expect(isOn(getByTestId)).toBe(true);
    });

    it('goes back to the stored state when the write fails', async () => {
      pipeline.setBankNotificationsEnabled.mockRejectedValue(new Error('disk'));
      const { getByTestId } = await setup();

      await act(async () => { fireEvent.press(getByTestId('bank-notifications-toggle')); });

      expect(isOn(getByTestId)).toBe(false);
    });
  });

  describe('tabs', () => {
    it('opens on the notification feed', async () => {
      const { queryByTestId } = await setup();
      expect(activeView(queryByTestId)).toBe('feed');
    });

    it('offers a chip for each page', async () => {
      const { getByTestId } = await setup();
      ['feed', 'bindings', 'templates', 'filters'].forEach((key) => {
        expect(getByTestId(`notification-tab-${key}`)).toBeTruthy();
      });
    });

    it.each([
      ['bindings'],
      ['templates'],
      ['filters'],
    ])('switches to the %s page when its chip is tapped', async (key) => {
      const { getByTestId, queryByTestId } = await setup();

      await act(async () => {
        fireEvent.press(getByTestId(`notification-tab-${key}`));
      });

      expect(activeView(queryByTestId)).toBe(key);
    });

    it('keeps every page mounted so a swipe reveals a drawn one', async () => {
      const { queryByTestId } = await setup();
      // The idle callback that mounts the background pages has run by now.
      ['feed', 'bindings', 'templates', 'filters'].forEach((key) => {
        expect(queryByTestId(`view-${key}`)).toBeTruthy();
      });
    });
  });

  describe('back navigation', () => {
    it('does not claim the gesture on the first tab', async () => {
      const onRegisterBack = jest.fn();
      await setup({ onRegisterBack });

      expect(onRegisterBack.mock.calls[0][0]()).toBe(false);
    });

    it('claims the gesture on any other tab and returns to the feed', async () => {
      const onRegisterBack = jest.fn();
      const { getByTestId, queryByTestId } = await setup({ onRegisterBack });

      await act(async () => {
        fireEvent.press(getByTestId('notification-tab-filters'));
      });

      const back = onRegisterBack.mock.calls[onRegisterBack.mock.calls.length - 1][0];
      let claimed;
      await act(async () => { claimed = back(); });

      expect(claimed).toBe(true);
      expect(activeView(queryByTestId)).toBe('feed');
    });

    it('tells the host when a back-swipe has somewhere to go inside the panel', async () => {
      const onCanStepBackChange = jest.fn();
      const { getByTestId } = await setup({ onCanStepBackChange });

      expect(onCanStepBackChange).toHaveBeenLastCalledWith(false);

      await act(async () => {
        fireEvent.press(getByTestId('notification-tab-bindings'));
      });

      expect(onCanStepBackChange).toHaveBeenLastCalledWith(true);
    });

    it('registers a back hook and drops it on unmount', async () => {
      const onRegisterBack = jest.fn();
      const { unmount } = await setup({ onRegisterBack });

      expect(typeof onRegisterBack.mock.calls[0][0]).toBe('function');
      await act(async () => { unmount(); });
      expect(onRegisterBack).toHaveBeenLastCalledWith(null);
    });
  });

  describe('opening the editor', () => {
    it('opens a new template from the feed, flagged as not editing', async () => {
      const onPushStep = jest.fn();
      const { getByTestId } = await setup({ onPushStep });

      await act(async () => {
        fireEvent.press(getByTestId('view-feed'));
      });

      expect(onPushStep).toHaveBeenCalledWith('templateEditor', { editing: false });
    });

    it('opens an existing template from the list, flagged as editing', async () => {
      const onPushStep = jest.fn();
      const { getByTestId } = await setup({ onPushStep });

      await act(async () => {
        fireEvent.press(getByTestId('notification-tab-templates'));
      });
      await act(async () => {
        fireEvent.press(getByTestId('view-templates'));
      });

      expect(onPushStep).toHaveBeenCalledWith('templateEditor', { editing: true });
    });

    it('covers the tabs while the editor is open: none of them is the active one', async () => {
      const { queryByTestId } = await setupEditor();

      // Still mounted, but hidden: only queries that ask for hidden ones see them.
      expect(queryByTestId('notification-tab-bar')).toBeNull();
      expect(queryByTestId('view-feed', { includeHiddenElements: true }).props.children).toBe('inactive');
    });
  });

  describe('leaving the editor', () => {
    it('lands a saved template on the templates tab', async () => {
      const { getByTestId, queryByTestId } = await setupEditor();

      await act(async () => {
        fireEvent.press(getByTestId('view-editor-new'));
      });

      expect(queryByTestId('view-editor-new')).toBeNull();
      expect(activeView(queryByTestId)).toBe('templates');
    });

    it('leaves the tab alone when the edit was cancelled', async () => {
      const { getByTestId, queryByTestId } = await setupEditor();

      await act(async () => {
        fireEvent(getByTestId('view-editor-new'), 'longPress');
      });

      expect(queryByTestId('view-editor-new')).toBeNull();
      expect(activeView(queryByTestId)).toBe('feed');
    });

    it('closes an unchanged template on back without asking', async () => {
      const { getByTestId, queryByTestId } = await setupEditor();

      await act(async () => { fireEvent.press(getByTestId('test-back')); });

      expect(queryByTestId('view-editor-new')).toBeNull();
      expect(mockAskToDiscard).not.toHaveBeenCalled();
    });

    it('wakes the page under the editor as soon as the editor starts to leave', async () => {
      const { getByTestId, queryByTestId } = await setupEditor();

      let land;
      withSpring.mockImplementationOnce((value, _config, onEnd) => { land = onEnd; return value; });
      await act(async () => { fireEvent.press(getByTestId('test-back')); });

      expect(getByTestId('view-editor-new')).toBeTruthy();
      expect(queryByTestId('view-feed', { includeHiddenElements: true }).props.children).toBe('active');

      await act(async () => { land(true); });
      expect(queryByTestId('view-editor-new')).toBeNull();
    });

    it.each([
      ['back', (getByTestId) => fireEvent.press(getByTestId('test-back'))],
      ['Cancel', (getByTestId) => fireEvent(getByTestId('view-editor-new'), 'longPress')],
    ])('asks on %s before it drops a changed template', async (_name, leave) => {
      const { getByTestId, queryByTestId } = await setupEditor();
      await act(async () => { fireEvent(getByTestId('view-editor-new'), 'layout'); });
      expect(mockOnUnsavedChange).toHaveBeenLastCalledWith(true);

      await act(async () => { leave(getByTestId); });
      expect(mockAskToDiscard).toHaveBeenCalledTimes(1);
      expect(getByTestId('view-editor-new')).toBeTruthy();

      await act(async () => { mockAskToDiscard.mock.calls[0][0](); });
      expect(queryByTestId('view-editor-new')).toBeNull();
      expect(mockOnUnsavedChange).toHaveBeenLastCalledWith(false);
    });
  });
});
