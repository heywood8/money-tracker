import React from 'react';
import PropTypes from 'prop-types';
import { View, StyleSheet } from 'react-native';
import { Text, Switch } from 'react-native-paper';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT, SPACING } from '../styles/designTokens';

// One look for on/off options inside a form: a bordered card of rows, each a
// title in sentence case with a muted hint under it and the switch on the right,
// a hairline between rows. The account form introduced it; the operation form's
// switches use it too, so the same kind of setting reads the same in both.

/**
 * A card that stacks `SwitchCardRow`s. Rows may be rendered conditionally
 * (`cond && <SwitchCardRow …/>`): the card draws a divider under every row but
 * the last one it actually shows, and renders nothing when no row is shown.
 */
export const SwitchCard = ({ children, style, testID }) => {
  const { colors } = useThemeColors();
  const rows = React.Children.toArray(children);
  if (rows.length === 0) return null;

  return (
    <View
      style={[styles.card, { borderColor: colors.border, backgroundColor: colors.surface }, style]}
      testID={testID}
    >
      {rows.map((row, index) => React.cloneElement(row, { divider: index < rows.length - 1 }))}
    </View>
  );
};

SwitchCard.propTypes = {
  children: PropTypes.node,
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  testID: PropTypes.string,
};

/**
 * One row of a `SwitchCard`. `divider` is set by the card; a host does not pass it.
 * `testID` names the switch; the row itself is `${testID}-row`.
 */
export const SwitchCardRow = ({ title, hint, value, onValueChange, divider = false, testID }) => {
  const { colors } = useThemeColors();

  return (
    <View
      style={[styles.row, divider && [styles.rowDivider, { borderBottomColor: colors.border }]]}
      testID={testID ? `${testID}-row` : undefined}
    >
      <View style={styles.rowText}>
        <Text style={[styles.title, { color: colors.text }]}>{title}</Text>
        {!!hint && (
          <Text style={[styles.hint, { color: colors.mutedText }]}>{hint}</Text>
        )}
      </View>
      <Switch
        testID={testID}
        value={!!value}
        onValueChange={onValueChange}
        color={colors.primary}
        accessibilityLabel={title}
      />
    </View>
  );
};

SwitchCardRow.propTypes = {
  title: PropTypes.string.isRequired,
  hint: PropTypes.string,
  value: PropTypes.bool,
  onValueChange: PropTypes.func.isRequired,
  divider: PropTypes.bool,
  testID: PropTypes.string,
};

const styles = StyleSheet.create({
  card: {
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    marginTop: SPACING.sm,
    overflow: 'hidden',
  },
  hint: {
    fontSize: FONT_SIZE.sm,
    marginTop: 2,
  },
  row: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  rowDivider: {
    borderBottomWidth: 1,
  },
  rowText: {
    flex: 1,
    marginRight: SPACING.lg,
  },
  title: {
    fontSize: FONT_SIZE.row,
    fontWeight: FONT_WEIGHT.medium,
  },
});

export default SwitchCard;
