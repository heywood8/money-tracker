/**
 * Tests for ThemeContext - Theme management (light/dark/system)
 * These tests ensure theme switching works correctly and persists preferences
 */

// Unmock the split contexts to use real implementations
jest.unmock('../../app/contexts/ThemeConfigContext');
jest.unmock('../../app/contexts/ThemeColorsContext');

import React from 'react';
import { renderHook, act, waitFor } from '@testing-library/react-native';
import { Appearance, AppState } from 'react-native';
import * as PreferencesDB from '../../app/services/PreferencesDB';
import { ThemeProvider, useTheme } from '../../app/contexts/ThemeContext';
import { lightTheme, darkTheme } from '../../app/contexts/ThemeColorsContext';
import { accentColors } from '../../app/styles/accentPresets';

// The phone's palette; none unless a test sets it.
const mockNative = { getPalette: jest.fn(() => null) };
jest.mock('../../modules/penny-system-colors', () => ({
  __esModule: true,
  default: { getPalette: (...args) => mockNative.getPalette(...args) },
}));

// Mock PreferencesDB
jest.mock('../../app/services/PreferencesDB');

describe('ThemeContext', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    // Default: no stored preference
    PreferencesDB.getPreference.mockResolvedValue(null);
    PreferencesDB.setPreference.mockResolvedValue(undefined);
  });

  const wrapper = ({ children }) => <ThemeProvider>{children}</ThemeProvider>;

  describe('Initialization', () => {
    it('provides theme context with default values', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });

      expect(result.current.theme).toBe('system');
      expect(result.current.colorScheme).toBeDefined();
      expect(result.current.colors).toBeDefined();
      expect(result.current.setTheme).toBeDefined();
    });

    it('uses OS color scheme as default', async () => {
      Appearance.getColorScheme.mockReturnValue('dark');

      const { result } = await renderHook(() => useTheme(), { wrapper });

      expect(result.current.colorScheme).toBe('dark');
    });

    it('loads saved theme preference from PreferencesDB', async () => {
      PreferencesDB.getPreference.mockResolvedValue('dark');

      const { result } = await renderHook(() => useTheme(), { wrapper });

      await waitFor(() => {
        expect(result.current.theme).toBe('dark');
      });
    });

    it('falls back to system when no preference is saved', async () => {
      PreferencesDB.getPreference.mockResolvedValue(null);

      const { result } = await renderHook(() => useTheme(), { wrapper });

      expect(result.current.theme).toBe('system');
    });
  });

  describe('Theme Switching', () => {
    it('switches to light theme', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('light');
      });

      expect(result.current.theme).toBe('light');
      expect(result.current.colorScheme).toBe('light');
      expect(result.current.colors.background).toBe('#f8f8f8'); // Light background
    });

    it('switches to dark theme', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('dark');
      });

      expect(result.current.theme).toBe('dark');
      expect(result.current.colorScheme).toBe('dark');
      expect(result.current.colors.background).toBe('#111111'); // Dark background
    });

    it('switches to system theme', async () => {
      Appearance.getColorScheme.mockReturnValue('dark');

      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('system');
      });

      expect(result.current.theme).toBe('system');
      expect(result.current.colorScheme).toBe('dark'); // Follows OS
    });

    it('persists theme preference to PreferencesDB', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('dark');
      });

      expect(PreferencesDB.setPreference).toHaveBeenCalledWith(
        PreferencesDB.PREF_KEYS.THEME,
        'dark',
      );
    });
  });

  describe('System Theme Behavior', () => {
    it('follows OS color scheme when theme is system', async () => {
      Appearance.getColorScheme.mockReturnValue('light');

      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('system');
      });

      expect(result.current.colorScheme).toBe('light');
    });

    it('updates color scheme when OS color scheme changes', async () => {
      Appearance.getColorScheme.mockReturnValue('light');
      let changeListener;
      Appearance.addChangeListener.mockImplementation((callback) => {
        changeListener = callback;
        return { remove: jest.fn() };
      });

      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('system');
      });

      expect(result.current.colorScheme).toBe('light');

      // Simulate OS color scheme change
      await act(async () => {
        changeListener({ colorScheme: 'dark' });
      });

      expect(result.current.colorScheme).toBe('dark');
    });

    it('does not follow OS changes when theme is manually set', async () => {
      let changeListener;
      Appearance.addChangeListener.mockImplementation((callback) => {
        changeListener = callback;
        return { remove: jest.fn() };
      });

      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('light');
      });

      expect(result.current.colorScheme).toBe('light');

      // Simulate OS color scheme change
      await act(async () => {
        changeListener({ colorScheme: 'dark' });
      });

      // Should still be light because theme is not 'system'
      expect(result.current.colorScheme).toBe('light');
    });
  });

  describe('Theme Colors', () => {
    it('provides light theme colors when colorScheme is light', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('light');
      });

      expect(result.current.colors.background).toBe('#f8f8f8');
      expect(result.current.colors.text).toBe('#111111');
      expect(result.current.colors.primary).toBe('#007AFF');
    });

    it('provides dark theme colors when colorScheme is dark', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('dark');
      });

      expect(result.current.colors.background).toBe('#111111');
      expect(result.current.colors.text).toBe('#ffffff');
      expect(result.current.colors.primary).toBe('#4da3ff');
    });

    it('includes all required color keys', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });

      const requiredKeys = [
        'background',
        'surface',
        'primary',
        'text',
        'mutedText',
        'border',
        'divider',
        'modalBackground',
        'inputBackground',
        'inputBorder',
        'danger',
        'delete',
        'selected',
        'altRow',
        'expense',
        'income',
        'transfer',
      ];

      requiredKeys.forEach((key) => {
        expect(result.current.colors).toHaveProperty(key);
      });
    });
  });

  describe('Accent', () => {
    // A store of preferences by key, so theme and accent can be seeded apart.
    const seed = (stored) => {
      PreferencesDB.getPreference.mockImplementation(async (key, fallback = null) => (
        Object.prototype.hasOwnProperty.call(stored, key) ? stored[key] : fallback
      ));
    };

    it('defaults to the blue the app always had when nothing is stored', async () => {
      seed({});
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));
      expect(result.current.accent).toBe('blue');
      expect(result.current.colors.primary).toBe('#007AFF');
      expect(result.current.colors.primaryFill).toBe('#0062CC');
      expect(result.current.colors.selected).toBe('#a8d0f5');
    });

    it('hands the default preset the base palette object itself', async () => {
      seed({ [PreferencesDB.PREF_KEYS.THEME]: 'light' });
      const { result } = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));

      // Not an equal copy: consumers memoised on `colors` must keep their identity.
      expect(result.current.colors).toBe(lightTheme.colors);
    });

    it('loads the stored accent and merges it over the light palette', async () => {
      seed({ [PreferencesDB.PREF_KEYS.THEME]: 'light', [PreferencesDB.PREF_KEYS.ACCENT]: 'emerald' });
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await waitFor(() => expect(result.current.accent).toBe('emerald'));
      expect(result.current.colors).toMatchObject(accentColors('emerald', 'light'));
      // The rest of the palette is the base, untouched.
      expect(result.current.colors.background).toBe(lightTheme.colors.background);
      expect(result.current.colors.text).toBe(lightTheme.colors.text);
      expect(result.current.colors.destructive).toBe(lightTheme.colors.destructive);
    });

    it('merges the dark set of the preset over the dark palette', async () => {
      seed({ [PreferencesDB.PREF_KEYS.THEME]: 'dark', [PreferencesDB.PREF_KEYS.ACCENT]: 'amber' });
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await waitFor(() => expect(result.current.accent).toBe('amber'));
      expect(result.current.colors).toMatchObject(accentColors('amber', 'dark'));
      expect(result.current.colors.background).toBe(darkTheme.colors.background);
    });

    it('follows a change of scheme without losing the accent', async () => {
      seed({ [PreferencesDB.PREF_KEYS.THEME]: 'light', [PreferencesDB.PREF_KEYS.ACCENT]: 'violet' });
      const { result } = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(result.current.accent).toBe('violet'));
      expect(result.current.colors.primary).toBe(accentColors('violet', 'light').primary);

      await act(async () => {
        await result.current.setTheme('dark');
      });

      expect(result.current.accent).toBe('violet');
      expect(result.current.colors.primary).toBe(accentColors('violet', 'dark').primary);
    });

    it('persists the choice and applies it at once', async () => {
      seed({ [PreferencesDB.PREF_KEYS.THEME]: 'light' });
      const { result } = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));

      await act(async () => {
        await result.current.setAccent('graphite');
      });

      expect(PreferencesDB.setPreference).toHaveBeenCalledWith(PreferencesDB.PREF_KEYS.ACCENT, 'graphite');
      expect(result.current.accent).toBe('graphite');
      expect(result.current.colors.primary).toBe(accentColors('graphite', 'light').primary);
    });

    it('round-trips: what setAccent stored is what the next launch loads', async () => {
      const store = { [PreferencesDB.PREF_KEYS.THEME]: 'light' };
      PreferencesDB.setPreference.mockImplementation(async (key, value) => { store[key] = value; });
      seed(store);

      const first = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(first.result.current.isThemeLoaded).toBe(true));
      await act(async () => {
        await first.result.current.setAccent('violet');
      });
      await first.unmount();

      const second = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(second.result.current.accent).toBe('violet'));
      expect(second.result.current.colors.primary).toBe(accentColors('violet', 'light').primary);
    });

    it.each([
      ['an id no preset has', 'chartreuse'],
      ['another preference value', 'dark'],
      ['an empty string', ''],
    ])('falls back to blue for %s in the store', async (_label, stored) => {
      seed({ [PreferencesDB.PREF_KEYS.THEME]: 'light', [PreferencesDB.PREF_KEYS.ACCENT]: stored });
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));
      expect(result.current.accent).toBe('blue');
      expect(result.current.colors.primary).toBe('#007AFF');
    });

    it('stores the default rather than an unknown id when asked to set one', async () => {
      seed({});
      const { result } = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));

      await act(async () => {
        await result.current.setAccent('chartreuse');
      });

      expect(PreferencesDB.setPreference).toHaveBeenCalledWith(PreferencesDB.PREF_KEYS.ACCENT, 'blue');
      expect(result.current.accent).toBe('blue');
    });

    it('reports the palette final only once the accent has been read too', async () => {
      let release;
      PreferencesDB.getPreference.mockImplementation((key) => {
        if (key === PreferencesDB.PREF_KEYS.ACCENT) {
          return new Promise((resolve) => { release = () => resolve('amber'); });
        }
        return Promise.resolve('light');
      });
      const { result } = await renderHook(() => useTheme(), { wrapper });

      expect(result.current.isThemeLoaded).toBe(false);
      await act(async () => { release(); });
      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));
      expect(result.current.accent).toBe('amber');
    });

    it('keeps the colours object stable between renders under a non-default accent', async () => {
      seed({ [PreferencesDB.PREF_KEYS.ACCENT]: 'emerald' });
      const { result, rerender } = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(result.current.accent).toBe('emerald'));

      const before = result.current.colors;
      rerender();

      expect(result.current.colors).toBe(before);
    });
  });

  describe('System accent', () => {
    // Every shade a colour of its own; `tint` tells two wallpapers apart.
    const palette = (tint) => ({
      accent1: Object.fromEntries([0, 100, 200, 600, 700, 800, 900].map((shade) => [
        shade, `#${tint}${(shade / 10).toString(16).padStart(2, '0')}00`,
      ])),
    });
    let onAppState;

    beforeEach(() => {
      jest.spyOn(AppState, 'addEventListener').mockImplementation((_event, handler) => {
        onAppState = handler;
        return { remove: jest.fn() };
      });
      PreferencesDB.getPreference.mockImplementation(async (key) => (
        key === PreferencesDB.PREF_KEYS.ACCENT ? 'system' : 'light'
      ));
    });

    afterEach(() => {
      mockNative.getPalette.mockReturnValue(null);
      AppState.addEventListener.mockRestore();
    });

    const comeBack = () => act(async () => {
      onAppState('background');
      onAppState('active');
    });

    it('draws the app in the phone’s colours', async () => {
      mockNative.getPalette.mockReturnValue(palette('aa'));
      const { result } = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));

      expect(result.current.accent).toBe('system');
      expect(result.current.colors.primary).toBe('#aa3c00');
      expect(result.current.colors.background).toBe(lightTheme.colors.background);
    });

    it('draws blue without a palette, and keeps the choice', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));

      expect(result.current.accent).toBe('system');
      expect(result.current.colors).toBe(lightTheme.colors);
      expect(PreferencesDB.setPreference).not.toHaveBeenCalled();
    });

    it('follows a wallpaper changed while the app was in the background', async () => {
      mockNative.getPalette.mockReturnValue(palette('aa'));
      const { result } = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));

      mockNative.getPalette.mockReturnValue(palette('bb'));
      await comeBack();

      expect(result.current.colors.primary).toBe('#bb3c00');
    });

    it('keeps the colours object when the palette comes back the same', async () => {
      mockNative.getPalette.mockImplementation(() => palette('aa'));
      const { result } = await renderHook(() => useTheme(), { wrapper });
      await waitFor(() => expect(result.current.isThemeLoaded).toBe(true));

      const before = result.current.colors;
      await comeBack();

      expect(result.current.colors).toBe(before);
    });
  });

  describe('Listener Cleanup', () => {
    it('removes appearance listener on unmount', async () => {
      const mockRemove = jest.fn();
      Appearance.addChangeListener.mockReturnValue({ remove: mockRemove });

      const { unmount } = await renderHook(() => useTheme(), { wrapper });

      await unmount();

      expect(mockRemove).toHaveBeenCalled();
    });
  });

  // Regression tests
  describe('Regression Tests', () => {
    it('handles missing OS color scheme gracefully', async () => {
      Appearance.getColorScheme.mockReturnValue(null);

      const { result } = await renderHook(() => useTheme(), { wrapper });

      expect(result.current.colorScheme).toBe('light'); // Falls back to light
    });

    it('maintains theme consistency after multiple changes', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('dark');
      });
      expect(result.current.theme).toBe('dark');

      await act(async () => {
        await result.current.setTheme('light');
      });
      expect(result.current.theme).toBe('light');

      await act(async () => {
        await result.current.setTheme('system');
      });
      expect(result.current.theme).toBe('system');

      expect(PreferencesDB.setPreference).toHaveBeenLastCalledWith(
        PreferencesDB.PREF_KEYS.THEME,
        'system',
      );
    });

    it('colors object remains immutable between renders', async () => {
      const { result, rerender } = await renderHook(() => useTheme(), { wrapper });

      const initialColors = result.current.colors;
      rerender();

      // Colors object should be the same reference if theme hasn't changed
      expect(result.current.colors).toBe(initialColors);
    });

    it('handles rapid theme changes', async () => {
      const { result } = await renderHook(() => useTheme(), { wrapper });

      await act(async () => {
        await result.current.setTheme('light');
        await result.current.setTheme('dark');
        await result.current.setTheme('system');
      });

      expect(result.current.theme).toBe('system');
    });
  });
});
