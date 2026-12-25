import React from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, ICON_SIZE, SPACING } from '../../styles/designTokens';
import { MODAL_TITLE } from '../../styles/componentStyles';
import BottomSheet from '../BottomSheet';
import Tappable from '../Tappable';
import { StoryText } from '../yearReview/StoryText';
import { GOLD, NAVY_KEY, NAVY_MUTED, NAVY_PANEL, WHITE } from '../yearReview/palette';

const RIPPLE = { color: `${GOLD}33` };
const SCRIM = 'rgba(0, 0, 0, 0.5)';

/**
 * One choice out of a list, in the colours of the tour: the language and the currency.
 *
 * @param {Array<{id: string, mark: string, name: string, note?: string}>} options `mark` is
 *   a flag or a symbol, what the eye finds first.
 */
const TourSheet = ({ visible, title, options, selected, onSelect, onClose, testIDPrefix }) => (
  <BottomSheet
    visible={visible}
    onDismiss={onClose}
    scrim={SCRIM}
    showBlurOverlay={false}
    style={styles.sheet}
    testID={testIDPrefix}
    header={(
      <StoryText color={WHITE} style={styles.title} accessibilityRole="header">{title}</StoryText>
    )}
  >
    <ScrollView style={styles.scroll} contentContainerStyle={styles.list} accessibilityRole="radiogroup">
      {options.map(({ id, mark, name, note }) => {
        const isSelected = id === selected;
        return (
          <Tappable
            key={id}
            onPress={() => {
              onSelect(id);
              onClose();
            }}
            android_ripple={RIPPLE}
            style={[styles.row, isSelected && styles.selected]}
            accessibilityRole="radio"
            accessibilityState={{ checked: isSelected }}
            accessibilityLabel={note ? `${name}, ${note}` : name}
            testID={`${testIDPrefix}-${id}`}
          >
            <View style={styles.mark}>
              <StoryText color={WHITE} style={styles.markText} numberOfLines={1}>{mark}</StoryText>
            </View>
            <View style={styles.words}>
              <StoryText color={WHITE} style={styles.name} numberOfLines={1}>{name}</StoryText>
              {note ? <StoryText color={NAVY_MUTED} style={styles.note} numberOfLines={1}>{note}</StoryText> : null}
            </View>
            {isSelected ? <Icon name="check" size={ICON_SIZE.md} color={GOLD} /> : null}
          </Tappable>
        );
      })}
    </ScrollView>
  </BottomSheet>
);

TourSheet.propTypes = {
  visible: PropTypes.bool.isRequired,
  title: PropTypes.string.isRequired,
  options: PropTypes.arrayOf(PropTypes.shape({
    id: PropTypes.string.isRequired,
    mark: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    note: PropTypes.string,
  })).isRequired,
  selected: PropTypes.string.isRequired,
  onSelect: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  testIDPrefix: PropTypes.string.isRequired,
};

const styles = StyleSheet.create({
  list: {
    gap: SPACING.xs,
    paddingBottom: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  mark: {
    alignItems: 'center',
    backgroundColor: NAVY_KEY,
    borderRadius: BORDER_RADIUS.pill,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  markText: {
    fontWeight: FONT_WEIGHT.bold,
  },
  name: {
    fontWeight: FONT_WEIGHT.semibold,
  },
  note: {
    fontSize: FONT_SIZE.sm,
  },
  row: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.pill,
    flexDirection: 'row',
    gap: SPACING.md,
    height: 56,
    paddingLeft: SPACING.sm,
    paddingRight: SPACING.lg,
  },
  scroll: {
    flexGrow: 0,
    flexShrink: 1,
  },
  selected: {
    backgroundColor: `${GOLD}1f`,
  },
  sheet: {
    backgroundColor: NAVY_PANEL,
  },
  title: {
    ...MODAL_TITLE,
    paddingBottom: SPACING.sm,
    paddingHorizontal: SPACING.lg,
  },
  words: {
    flex: 1,
  },
});

export default TourSheet;
