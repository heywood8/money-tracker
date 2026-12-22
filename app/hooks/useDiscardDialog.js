import { useCallback } from 'react';
import { Keyboard } from 'react-native';
import { useDialog } from '../contexts/DialogContext';
import { useLocalization } from '../contexts/LocalizationContext';

/**
 * The question a form asks before it closes over unsaved input.
 *
 * @returns {(onDiscard: () => void) => void} asks, and calls `onDiscard` only if
 *   the user chooses to lose the changes; any other answer leaves the form open.
 */
const useDiscardDialog = () => {
  const { showDialog } = useDialog();
  const { t } = useLocalization();

  return useCallback((onDiscard) => {
    Keyboard.dismiss();
    showDialog(t('discard_changes_title'), t('discard_changes_message'), [
      { text: t('keep_editing'), style: 'cancel' },
      { text: t('discard_changes'), style: 'destructive', onPress: onDiscard },
    ]);
  }, [showDialog, t]);
};

export default useDiscardDialog;
