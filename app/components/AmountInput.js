import React, { forwardRef, useCallback, useState } from 'react';
import PropTypes from 'prop-types';
import { TextInput } from 'react-native';
import { useLocalization } from '../contexts/LocalizationContext';
import { groupAmountText, ungroupEdit } from '../utils/groupedAmount';

/**
 * A text field for a money amount: thousands separators while it is only being
 * read ("300 000"), the plain number while it has focus. Grouping under the
 * cursor would move it on every third digit.
 *
 * `value` and `onChangeText` always speak the raw text, so a host keeps its own
 * handler and validation. `component` is the field to draw (a plain TextInput by
 * default, or Paper's, or FormInput); every other prop goes to it.
 */
const AmountInput = forwardRef(function AmountInput({
  component: Field = TextInput, value = '', onChangeText, onFocus, onBlur, ...rest
}, ref) {
  const { language } = useLocalization();
  const [focused, setFocused] = useState(false);
  const shown = focused ? value : groupAmountText(value, language);

  const handleFocus = useCallback((event) => {
    setFocused(true);
    onFocus?.(event);
  }, [onFocus]);

  const handleBlur = useCallback((event) => {
    setFocused(false);
    onBlur?.(event);
  }, [onBlur]);

  // A key pressed before the focused render lands still edits the grouped text.
  const handleChangeText = useCallback((text) => {
    onChangeText(shown === value ? text : ungroupEdit(text, shown, language));
  }, [language, onChangeText, shown, value]);

  return (
    <Field
      {...rest}
      {...(ref ? { ref } : null)}
      value={shown}
      onChangeText={handleChangeText}
      onFocus={handleFocus}
      onBlur={handleBlur}
    />
  );
});

AmountInput.propTypes = {
  component: PropTypes.elementType,
  value: PropTypes.string,
  onChangeText: PropTypes.func.isRequired,
  onFocus: PropTypes.func,
  onBlur: PropTypes.func,
};

export default AmountInput;
