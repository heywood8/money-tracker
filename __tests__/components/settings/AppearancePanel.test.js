/* eslint-disable react/prop-types */
/**
 * The appearance subpanel: theme plus the three toggles that decide what the
 * bottom navigation and the operations screen offer. Moved here from the
 * settings root when the preferences were grouped into panels.
 */

import React from 'react';
import { StyleSheet } from 'react-native';
import { render, fireEvent, act, within } from '@testing-library/react-native';
import AppearancePanel from '../../../app/components/settings/AppearancePanel';
import { ACCENT_IDS, ACCENT_PRESETS, accentColors } from '../../../app/styles/accentPresets';

const mockSetTheme = jest.fn();
const mockSetAccent = jest.fn();
const mockSetShowAccountsTab = jest.fn();
const mockSetShowBudgetTab = jest.fn();
const mockSetShowQuickAddPanel = jest.fn();

const display = {
  showAccountsTab: false,
  showBudgetTab: true,
  showQuickAddPanel: true,
};
const themeState = { theme: 'system', colorScheme: 'light', accent: 'blue', systemAccent: null };

jest.mock('../../../app/contexts/ThemeColorsContext', () => ({
  useThemeColors: () => ({
    colors: {
      text: '#000', mutedText: '#888', border: '#ddd',
      primary: '#6200ee', destructive: '#d9534f', background: '#fff', surface: '#fff',
    },
  }),
}));
jest.mock('../../../app/contexts/ThemeConfigContext', () => ({
  useThemeConfig: () => ({
    theme: themeState.theme,
    colorScheme: themeState.colorScheme,
    setTheme: mockSetTheme,
    accent: themeState.accent,
    systemAccent: themeState.systemAccent,
    setAccent: mockSetAccent,
  }),
}));
jest.mock('../../../app/contexts/LocalizationContext', () => ({
  useLocalization: () => ({ t: (key) => key, language: 'en' }),
}));
jest.mock('../../../app/contexts/DisplaySettingsContext', () => ({
  useDisplaySettings: () => ({
    showAccountsTab: display.showAccountsTab,
    setShowAccountsTab: mockSetShowAccountsTab,
    showBudgetTab: display.showBudgetTab,
    setShowBudgetTab: mockSetShowBudgetTab,
    showQuickAddPanel: display.showQuickAddPanel,
    setShowQuickAddPanel: mockSetShowQuickAddPanel,
  }),
}));
jest.mock('@expo/vector-icons/Ionicons', () => {
  const React = require('react');
  const { Text } = require('react-native');
  const Icon = ({ name }) => React.createElement(Text, { testID: `icon-${name}` }, name);
  return Icon;
});

const setup = () => render(<AppearancePanel bottomInset={0} />);

describe('AppearancePanel', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    display.showAccountsTab = false;
    display.showBudgetTab = true;
    display.showQuickAddPanel = true;
    themeState.theme = 'system';
    themeState.colorScheme = 'light';
    themeState.accent = 'blue';
    themeState.systemAccent = null;
  });

  describe('accent', () => {
    it('offers one radio tile per preset, named by its translation key', async () => {
      const { getByTestId, getByText } = await setup();

      ACCENT_IDS.forEach((id) => {
        const tile = getByTestId(`settings-accent-${id}`);
        expect(tile.props.accessibilityRole).toBe('radio');
        expect(tile.props.accessibilityLabel).toBe(ACCENT_PRESETS[id].labelKey);
        expect(getByText(ACCENT_PRESETS[id].labelKey)).toBeTruthy();
      });
    });

    it('titles the section and groups the tiles as one radio group', async () => {
      const { getByText, getByTestId } = await setup();
      expect(getByText('accent')).toBeTruthy();
      expect(getByTestId('settings-accent-grid').props.accessibilityRole).toBe('radiogroup');
    });

    it('sits under the theme row and above the quick-add row', async () => {
      const { toJSON } = await setup();
      const json = JSON.stringify(toJSON());
      const at = (needle) => json.indexOf(needle);

      expect(at('settings-theme-row')).toBeGreaterThan(-1);
      expect(at('settings-accent-grid')).toBeGreaterThan(at('settings-theme-row'));
      expect(at('settings-show-quickadd-panel-row')).toBeGreaterThan(at('settings-accent-grid'));
    });

    it('marks the default blue as selected when nothing else is chosen', async () => {
      const { getByTestId } = await setup();

      expect(getByTestId('settings-accent-blue').props.accessibilityState).toEqual({ selected: true, checked: true });
      ACCENT_IDS.filter((id) => id !== 'blue').forEach((id) => {
        expect(getByTestId(`settings-accent-${id}`).props.accessibilityState).toEqual({ selected: false, checked: false });
      });
    });

    describe('as the phone', () => {
      const scheme = (primaryFill) => ({ primaryFill, onPrimaryFill: '#ffffff' });

      it('leads the tiles where the phone has a palette, in its colour', async () => {
        themeState.systemAccent = { light: scheme('#123456'), dark: scheme('#654321') };
        const { getByTestId, toJSON } = await setup();

        const tile = getByTestId('settings-accent-system');
        expect(tile.props.accessibilityLabel).toBe('accent_system');
        const json = JSON.stringify(toJSON());
        expect(json).toContain('#123456');
        expect(json.indexOf('settings-accent-system')).toBeLessThan(json.indexOf('settings-accent-blue'));

        await fireEvent.press(tile);
        expect(mockSetAccent).toHaveBeenCalledWith('system');
      });

      it('is marked when chosen', async () => {
        themeState.systemAccent = { light: scheme('#123456'), dark: scheme('#654321') };
        themeState.accent = 'system';
        const { getByTestId } = await setup();
        expect(getByTestId('settings-accent-system').props.accessibilityState.selected).toBe(true);
        expect(getByTestId('settings-accent-blue').props.accessibilityState.selected).toBe(false);
      });

      // Chosen on another phone, restored from a backup here.
      it('is not offered without a palette, and blue, which is drawn instead, is marked', async () => {
        themeState.accent = 'system';
        const { getByTestId, queryByTestId } = await setup();
        expect(queryByTestId('settings-accent-system')).toBeNull();
        expect(getByTestId('settings-accent-blue').props.accessibilityState.selected).toBe(true);
      });
    });

    it('marks the stored accent as selected', async () => {
      themeState.accent = 'violet';
      const { getByTestId } = await setup();

      expect(getByTestId('settings-accent-violet').props.accessibilityState.selected).toBe(true);
      expect(getByTestId('settings-accent-blue').props.accessibilityState.selected).toBe(false);
    });

    it('shows the default as selected for an accent id it does not know', async () => {
      themeState.accent = 'chartreuse';
      const { getByTestId } = await setup();

      expect(getByTestId('settings-accent-blue').props.accessibilityState.selected).toBe(true);
    });

    it('outlines the selected tile in the accent and the others in the border colour', async () => {
      themeState.accent = 'amber';
      const { getByTestId } = await setup();
      const borderOf = (id) => StyleSheet.flatten(getByTestId(`settings-accent-${id}`).props.style);

      expect(borderOf('amber').borderColor).toBe('#6200ee');
      expect(borderOf('amber').borderWidth).toBe(2);
      expect(borderOf('emerald').borderColor).toBe('#ddd');
      expect(borderOf('emerald').borderWidth).toBeLessThan(2);
    });

    it('puts a check on the selected swatch only', async () => {
      themeState.accent = 'emerald';
      const { getByTestId, queryAllByTestId } = await setup();

      expect(queryAllByTestId('icon-checkmark')).toHaveLength(1);
      expect(within(getByTestId('settings-accent-emerald')).getByTestId('icon-checkmark')).toBeTruthy();
    });

    it('paints each swatch in the preset fill colour of the scheme in use', async () => {
      const { getByTestId, rerender } = await setup();
      const fillOf = (id) => StyleSheet.flatten(
        getByTestId(`settings-accent-${id}`).children[0].props.style,
      ).backgroundColor;

      ACCENT_IDS.forEach((id) => expect(fillOf(id)).toBe(accentColors(id, 'light').primaryFill));

      themeState.colorScheme = 'dark';
      await rerender(<AppearancePanel bottomInset={0} />);
      ACCENT_IDS.forEach((id) => expect(fillOf(id)).toBe(accentColors(id, 'dark').primaryFill));
    });

    it('selects the preset that was pressed', async () => {
      const { getByTestId } = await setup();
      await act(async () => { fireEvent.press(getByTestId('settings-accent-emerald')); });

      expect(mockSetAccent).toHaveBeenCalledTimes(1);
      expect(mockSetAccent).toHaveBeenCalledWith('emerald');
    });

    it('leaves the theme alone when an accent is chosen', async () => {
      const { getByTestId } = await setup();
      await act(async () => { fireEvent.press(getByTestId('settings-accent-graphite')); });

      expect(mockSetTheme).not.toHaveBeenCalled();
    });
  });

  describe('theme', () => {
    it.each(['system', 'light', 'dark'])('sets the %s theme', async (theme) => {
      const { getByTestId } = await setup();
      await act(async () => { fireEvent.press(getByTestId(`settings-theme-${theme}`)); });
      expect(mockSetTheme).toHaveBeenCalledWith(theme);
    });

    it('marks the chosen theme, not the scheme it resolves to', async () => {
      const { getByTestId } = await setup();
      expect(getByTestId('settings-theme-system').props.accessibilityState).toEqual({ selected: true, checked: true });
      expect(getByTestId('settings-theme-light').props.accessibilityState).toEqual({ selected: false, checked: false });
    });
  });

  describe('tab visibility', () => {
    it('turns the accounts tab on', async () => {
      const { getByTestId } = await setup();
      await act(async () => { fireEvent.press(getByTestId('settings-show-accounts-tab-row')); });
      expect(mockSetShowAccountsTab).toHaveBeenCalledWith(true);
    });

    it('turns the budget tab off', async () => {
      const { getByTestId } = await setup();
      await act(async () => { fireEvent.press(getByTestId('settings-show-budget-tab-row')); });
      expect(mockSetShowBudgetTab).toHaveBeenCalledWith(false);
    });
  });

  describe('quick-add panel', () => {
    it('collapses the panel behind the + button', async () => {
      const { getByTestId } = await setup();
      await act(async () => { fireEvent.press(getByTestId('settings-show-quickadd-panel-row')); });
      expect(mockSetShowQuickAddPanel).toHaveBeenCalledWith(false);
    });

    it('pins the panel open again', async () => {
      display.showQuickAddPanel = false;
      const { getByTestId } = await setup();
      await act(async () => { fireEvent.press(getByTestId('settings-show-quickadd-panel-row')); });
      expect(mockSetShowQuickAddPanel).toHaveBeenCalledWith(true);
    });
  });
});
