import React, { createContext, useContext, useEffect, useState } from 'react';
import PropTypes from 'prop-types';
import { Appearance } from 'react-native';
import { getPreference, setPreference, PREF_KEYS } from '../services/PreferencesDB';
import { DEFAULT_ACCENT_ID, resolveAccentId } from '../styles/accentPresets';

const ThemeConfigContext = createContext();

export const ThemeConfigProvider = ({ children }) => {
  const [theme, setTheme] = useState('system'); // 'light' | 'dark' | 'system'
  // Id of the accent preset (app/styles/accentPresets.js). Always a valid id:
  // whatever was stored is resolved on the way in, so an unknown value from an
  // older or newer build or a foreign backup draws as the default blue.
  const [accent, setAccentId] = useState(DEFAULT_ACCENT_ID);
  const [osColorScheme, setOsColorScheme] = useState(Appearance.getColorScheme() || 'light');
  // Whether the stored preferences have been read yet. Until they have, `theme`
  // is the 'system' default and `colorScheme` therefore reports the OS scheme —
  // which is the wrong answer for anyone who chose the other one. Callers that
  // act on the scheme during the first frames (ColdStartScreen) need to know.
  // The accent is read in the same pass so that flag also means "the palette is
  // final", not just "the scheme is".
  const [isThemeLoaded, setIsThemeLoaded] = useState(false);
  // Load theme and accent preferences from storage
  useEffect(() => {
    Promise.all([
      getPreference(PREF_KEYS.THEME, 'system').then(stored => {
        if (stored) setTheme(stored);
      }),
      getPreference(PREF_KEYS.ACCENT, DEFAULT_ACCENT_ID).then(stored => {
        setAccentId(resolveAccentId(stored));
      }),
    ]).finally(() => setIsThemeLoaded(true));
  }, []);

  // Listen to OS color scheme changes
  useEffect(() => {
    const sub = Appearance.addChangeListener(({ colorScheme }) => setOsColorScheme(colorScheme || 'light'));
    setOsColorScheme(Appearance.getColorScheme() || 'light');
    return () => sub.remove();
  }, []);

  const colorScheme = theme === 'system' ? osColorScheme : theme;

  const updateTheme = async (newTheme) => {
    setTheme(newTheme);
    await setPreference(PREF_KEYS.THEME, newTheme);
  };

  const updateAccent = async (newAccent) => {
    const resolved = resolveAccentId(newAccent);
    setAccentId(resolved);
    await setPreference(PREF_KEYS.ACCENT, resolved);
  };

  return (
    <ThemeConfigContext.Provider
      value={{ theme, colorScheme, accent, isThemeLoaded, setTheme: updateTheme, setAccent: updateAccent }}
    >
      {children}
    </ThemeConfigContext.Provider>
  );
};

ThemeConfigProvider.propTypes = {
  children: PropTypes.node,
};

export const useThemeConfig = () => useContext(ThemeConfigContext);
