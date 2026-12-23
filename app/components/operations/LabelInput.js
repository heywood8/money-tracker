import React, { useState, useCallback, useRef, useEffect, useMemo, forwardRef, useImperativeHandle } from 'react';
import {
  View,
  TextInput,
  ScrollView,
  Text,
  StyleSheet,
  Animated,
} from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import IconButton from '../IconButton';
import Tappable from '../Tappable';
import { SPACING, BORDER_RADIUS, FONT_SIZE } from '../../styles/designTokens';
import { parseLabels, serializeLabels, addLabel, removeLabel, hasLabel, displayLabel } from '../../utils/labelUtils';
import { CHIP, CHIP_TEXT } from '../../styles/componentStyles';

const MAX_SUGGESTION_CHIPS = 8;

const REMOVE_HIT_SLOP = { top: 10, bottom: 10, left: 8, right: 12 };

// Characters that commit the typed text into a label as soon as they are entered.
const COMMIT_SPLIT = /[|,\n]/;

/**
 * LabelInput
 *
 * A tag-style editor for an operation's labels. The whole `description` field is
 * a delimited list of labels (see labelUtils), so this component reads/writes the
 * description string via the same `value` / `onChangeText` contract the previous
 * single-line field used — the form hook and DB layer need no changes.
 *
 * Existing labels render as removable chips; a trailing text input adds new ones
 * (on submit, on typing a delimiter/comma, or by tapping an autocomplete chip).
 */
const LabelInput = forwardRef(({
  value = '',
  onChangeText,
  suggestions = [],
  placeholder = '',
  editable = true,
  colors,
  containerStyle,
  suggestionsStyle,
  onFocus,
  t,
  testID,
}, ref) => {
  const labels = useMemo(() => parseLabels(value), [value]);
  const [input, setInput] = useState('');
  const [isFocused, setIsFocused] = useState(false);
  const [renderChips, setRenderChips] = useState(false);
  const blurTimerRef = useRef(null);
  const fadeAnim = useRef(new Animated.Value(0)).current;
  const inputRef = useRef(null);

  const commitLabels = useCallback((newLabels) => {
    onChangeText(serializeLabels(newLabels));
  }, [onChangeText]);

  const addFromText = useCallback((text) => {
    const next = addLabel(labels, text);
    if (next.length !== labels.length) {
      commitLabels(next);
    }
  }, [labels, commitLabels]);

  // Imperative flush for the parent's Save handler. Tapping Save does not reliably
  // blur the TextInput before onPress fires, and even when it does the blur's
  // onChangeText -> setValues update is async and won't be visible to the save
  // closure in the same tick. flush() commits any half-typed label synchronously
  // (still firing onChangeText so the field stays in sync) AND returns the resulting
  // description string so the caller can persist it directly without the race.
  useImperativeHandle(ref, () => ({
    flush: () => {
      const pending = input.trim();
      if (pending) {
        const next = addLabel(labels, pending);
        setInput('');
        if (next.length !== labels.length) {
          commitLabels(next);
          return serializeLabels(next);
        }
      }
      return serializeLabels(labels);
    },
  }), [input, labels, commitLabels]);

  // Suggestions: not already applied, and substring-matching the current input.
  const filteredSuggestions = useMemo(() => {
    if (!suggestions || suggestions.length === 0) return [];
    const trimmed = input.trim().toLowerCase();
    return suggestions
      .filter(s => s && !hasLabel(labels, s))
      .filter(s => trimmed === '' || s.toLowerCase().includes(trimmed))
      .slice(0, MAX_SUGGESTION_CHIPS);
  }, [suggestions, labels, input]);

  const showSuggestions = isFocused && editable && filteredSuggestions.length > 0;

  useEffect(() => {
    if (showSuggestions) {
      setRenderChips(true);
      fadeAnim.setValue(0);
      Animated.timing(fadeAnim, { toValue: 1, duration: 150, useNativeDriver: true }).start();
    } else {
      Animated.timing(fadeAnim, { toValue: 0, duration: 120, useNativeDriver: true }).start(({ finished }) => {
        if (finished) setRenderChips(false);
      });
    }
  }, [showSuggestions, fadeAnim]);

  useEffect(() => () => {
    if (blurTimerRef.current) clearTimeout(blurTimerRef.current);
  }, []);

  const handleFocus = useCallback(() => {
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
    setIsFocused(true);
    if (onFocus) onFocus();
  }, [onFocus]);

  const handleBlur = useCallback(() => {
    // Commit any pending text so a label isn't silently lost on blur.
    if (input.trim()) {
      addFromText(input);
      setInput('');
    }
    blurTimerRef.current = setTimeout(() => setIsFocused(false), 200);
  }, [input, addFromText]);

  const handleInputChange = useCallback((text) => {
    if (COMMIT_SPLIT.test(text)) {
      const parts = text.split(COMMIT_SPLIT);
      const remainder = parts.pop();
      let next = labels;
      parts.forEach((p) => { next = addLabel(next, p); });
      if (next.length !== labels.length) commitLabels(next);
      setInput(remainder);
    } else {
      setInput(text);
    }
  }, [labels, commitLabels]);

  const handleSubmit = useCallback(() => {
    if (input.trim()) {
      addFromText(input);
      setInput('');
    }
  }, [input, addFromText]);

  const handleRemove = useCallback((label) => {
    commitLabels(removeLabel(labels, label));
  }, [labels, commitLabels]);

  const handleSuggestionPress = useCallback((label) => {
    if (blurTimerRef.current) {
      clearTimeout(blurTimerRef.current);
      blurTimerRef.current = null;
    }
    addFromText(label);
    setInput('');
    inputRef.current?.focus();
  }, [addFromText]);

  return (
    <View style={[styles.container, containerStyle]} testID={testID}>
      <View
        style={[
          styles.field,
          {
            backgroundColor: colors.inputBackground,
            borderColor: isFocused ? colors.primary : colors.inputBorder,
          },
          !editable && styles.disabled,
        ]}
      >
        {labels.map((label) => (
          <View
            key={label}
            style={[styles.chip, { backgroundColor: colors.altRow, borderColor: colors.border }]}
            testID={`label-chip-${label}`}
          >
            <Text style={[styles.chipText, { color: colors.text }]} numberOfLines={1}>{displayLabel(label)}</Text>
            {editable && (
              // The chips wrap into rows, so the touch area stops short of the
              // chips above and below instead of reaching the usual 48dp.
              <IconButton
                testID={`label-remove-${label}`}
                name="close"
                size={14}
                box={14}
                label={`${t ? t('remove') : 'remove'}: ${label}`}
                color={colors.mutedText}
                hitSlop={REMOVE_HIT_SLOP}
                onPress={() => handleRemove(label)}
              />
            )}
          </View>
        ))}
        {editable && (
          <TextInput
            ref={inputRef}
            style={[styles.input, { color: colors.text }]}
            value={input}
            onChangeText={handleInputChange}
            placeholder={labels.length === 0 ? placeholder : ''}
            placeholderTextColor={colors.mutedText}
            onFocus={handleFocus}
            onBlur={handleBlur}
            onSubmitEditing={handleSubmit}
            blurOnSubmit={false}
            returnKeyType="done"
            editable={editable}
            testID="label-input-field"
          />
        )}
      </View>

      <Animated.View
        style={[styles.chipsWrapper, suggestionsStyle, { opacity: fadeAnim }]}
        pointerEvents={renderChips ? 'auto' : 'none'}
      >
        {renderChips && (
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="always"
            contentContainerStyle={styles.chipsContent}
            testID="label-suggestions-scroll"
          >
            {filteredSuggestions.map((label) => (
              <Tappable
                key={label}
                style={[styles.suggestionChip, { backgroundColor: colors.surface, borderColor: colors.border }]}
                onPress={() => handleSuggestionPress(label)}
                accessibilityRole="button"
                accessibilityLabel={`${t ? t('label') : 'label'}: ${displayLabel(label)}`}
                testID={`label-suggestion-${label}`}
              >
                <Icon name="plus" size={12} color={colors.primaryStrong} />
                <Text style={[styles.suggestionText, { color: colors.primaryStrong }]} numberOfLines={1}>{displayLabel(label)}</Text>
              </Tappable>
            ))}
          </ScrollView>
        )}
      </Animated.View>
    </View>
  );
});

LabelInput.displayName = 'LabelInput';

LabelInput.propTypes = {
  value: PropTypes.string,
  onChangeText: PropTypes.func.isRequired,
  suggestions: PropTypes.arrayOf(PropTypes.string),
  placeholder: PropTypes.string,
  editable: PropTypes.bool,
  colors: PropTypes.object.isRequired,
  containerStyle: PropTypes.object,
  // Overrides the suggestion strip's wrapper (its margins), for a host that sits
  // the editor in a tight layout.
  suggestionsStyle: PropTypes.object,
  onFocus: PropTypes.func,
  t: PropTypes.func,
  testID: PropTypes.string,
};

const styles = StyleSheet.create({
  chip: {
    ...CHIP,
    maxWidth: '100%',
  },
  chipText: {
    ...CHIP_TEXT,
    maxWidth: 220,
  },
  chipsContent: {
    alignItems: 'center',
    paddingHorizontal: 2,
  },
  chipsWrapper: {
    marginBottom: SPACING.md,
    marginTop: SPACING.xs,
  },
  container: {
    marginBottom: SPACING.md,
  },
  disabled: {
    opacity: 0.6,
  },
  field: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: SPACING.xs,
    minHeight: 48,
    padding: SPACING.sm,
  },
  input: {
    flexGrow: 1,
    flexShrink: 1,
    fontSize: FONT_SIZE.base,
    minWidth: 80,
    paddingVertical: SPACING.xs,
  },
  suggestionChip: {
    ...CHIP,
    marginRight: SPACING.xs,
  },
  suggestionText: {
    fontSize: FONT_SIZE.sm,
    fontWeight: '500',
    maxWidth: 160,
  },
});

export default LabelInput;
