import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';
import Tour from '../components/onboarding/Tour';
import { LanguageChip } from '../components/onboarding/TourChip';
import TourSheet from '../components/onboarding/TourSheet';
import { useAccountsActions } from '../contexts/AccountsActionsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { appEvents, EVENTS } from '../services/eventEmitter';
import { hasOwnBooks, startWithOwnMoney, startWithSampleData } from '../services/firstRun';
import { TOUR_STATE, rememberTour } from '../services/tourState';
import { ENGLISH_LANGUAGE_NAMES, LANGUAGE_FLAGS, NATIVE_LANGUAGE_NAMES } from '../utils/languages';

const languageOption = (code) => {
  const name = NATIVE_LANGUAGE_NAMES[code] ?? code;
  const inEnglish = ENGLISH_LANGUAGE_NAMES[code];
  return {
    id: code,
    mark: LANGUAGE_FLAGS[code] ?? code,
    name,
    // For whoever picked up a phone set to a script they cannot read.
    note: inEnglish === name ? undefined : inEnglish,
  };
};

/**
 * The first launch: the tour, in the language of the phone, and the first books, opened
 * with what the user did in it. See docs/ONBOARDING.md.
 *
 * @param {boolean} isReturning The user has just reset the database. They know the app, so
 *   it is only the books that are asked for. The tables may still be being made anew.
 * @param {function({ panel: string|null }): void} onDone `panel` is the settings panel the
 *   user wants to go on to, the one that restores a backup.
 */
const OnboardingScreen = ({ isReturning, onDone }) => {
  const { t, language, availableLanguages, previewLanguage } = useLocalization();
  const { whenResetIsOver } = useAccountsActions();
  const onDoneRef = useRef(onDone);
  onDoneRef.current = onDone;

  // Records that are here already, a restored backup's, are left as they are: then the
  // tour only shows the app. After a reset there can only be some if it has failed, and has
  // said so: then the user goes back to them.
  const [hasBooks, setHasBooks] = useState(false);
  const lookRef = useRef(null);
  useEffect(() => {
    let isMounted = true;
    const look = async () => {
      await whenResetIsOver();
      if (!await hasOwnBooks() || !isMounted) return;
      if (isReturning) {
        appEvents.emit(EVENTS.RELOAD_ALL);
        onDoneRef.current({ panel: null });
      } else {
        setHasBooks(true);
      }
    };
    lookRef.current = look()
      .catch((error) => console.error('[OnboardingScreen] Could not look for existing records:', error));
    return () => { isMounted = false; };
  }, [isReturning, whenResetIsOver]);

  const panelRef = useRef(null);
  const openBooks = useCallback(async (open) => {
    // Not into tables that are about to go, and not to be taken for records that were there.
    await lookRef.current;
    await open();
    // The app reads them while the user is still here.
    appEvents.emit(EVENTS.RELOAD_ALL);
  }, []);
  const start = useCallback((books) => (
    openBooks(() => startWithOwnMoney({ language, ...books }))
  ), [openBooks, language]);
  const lookAround = useCallback(() => (
    openBooks(() => startWithSampleData({ language }))
  ), [openBooks, language]);
  const restoreBackup = useCallback(async (books) => {
    await start(books);
    panelRef.current = 'import';
  }, [start]);
  const finish = useCallback(() => {
    rememberTour(TOUR_STATE.seen);
    onDone({ panel: panelRef.current });
  }, [onDone]);

  const [isLanguageOpen, setIsLanguageOpen] = useState(false);
  const openLanguages = useCallback(() => setIsLanguageOpen(true), []);
  const closeLanguages = useCallback(() => setIsLanguageOpen(false), []);
  // The phone's own first; choosing another does not shuffle the list under the finger.
  const guessedRef = useRef(language);
  const languages = useMemo(() => (
    [guessedRef.current, ...availableLanguages.filter((code) => code !== guessedRef.current)].map(languageOption)
  ), [availableLanguages]);

  return (
    <>
      <Tour
        language={language}
        t={t}
        hasSetup={!hasBooks}
        opensOnSetup={isReturning}
        // The categories are named in it for good, so it is offered wherever this opens.
        corner={<LanguageChip language={language} t={t} onPress={openLanguages} />}
        onStart={start}
        onSample={lookAround}
        onBackup={restoreBackup}
        onDone={finish}
      />
      <TourSheet
        visible={isLanguageOpen}
        title={t('language')}
        options={languages}
        selected={language}
        onSelect={previewLanguage}
        onClose={closeLanguages}
        testIDPrefix="tour-languages"
      />
    </>
  );
};

OnboardingScreen.propTypes = {
  isReturning: PropTypes.bool.isRequired,
  onDone: PropTypes.func.isRequired,
};

export default OnboardingScreen;
