import React, { memo } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import currencies from '../../assets/currencies.json';
import { SPACING, BORDER_RADIUS, FONT_SIZE, FONT_WEIGHT } from '../styles/designTokens';
import { getCurrencyName } from '../utils/currencyName';

/**
 * A scrolling list of a short, known set of currencies: symbol, code, name. The
 * host decides the surface, `CurrencySheet` for a screen or a subpanel for a form
 * that is a sheet already.
 *
 * Shape carries the selection rather than colour alone: the chosen row is a
 * fully-rounded tonal container (M3 Expressive's shape-as-emphasis), the others
 * are plain rows on the surface. That reads at a glance and survives both themes,
 * where a same-hue-different-alpha fill on its own does not.
 */
const CurrencyOptionList = memo(({
  codes,
  selectedCurrency = '',
  onSelect,
  colors,
  t,
  testIDPrefix,
  style,
  contentContainerStyle,
}) => (
  <ScrollView
    style={style}
    contentContainerStyle={[styles.list, contentContainerStyle]}
    accessibilityRole="radiogroup"
  >
    {codes.map((code) => {
      const meta = currencies[code];
      const name = getCurrencyName(t, code);
      const selected = code === selectedCurrency;
      return (
        <Pressable
          key={code}
          onPress={() => onSelect(code)}
          android_ripple={{ color: colors.primary + '1F' }}
          style={[
            styles.row,
            selected && { backgroundColor: colors.primary + '1F' },
          ]}
          accessibilityRole="radio"
          accessibilityState={{ selected }}
          accessibilityLabel={name ? `${code} · ${name}` : code}
          testID={`${testIDPrefix}-option-${code}`}
        >
          {/* The symbol, not an icon: it is the mark the amounts on the
              screen behind are printed in, so it identifies the row
              faster than the code does. Where the catalogue has no
              symbol — or lists the code as the symbol, which it does
              for CHF and others — the generic currency glyph stands in
              rather than the code, which the row already prints an inch
              to the right. */}
          <View style={[styles.symbolWrap, {
            backgroundColor: selected ? colors.primary + '29' : colors.glassSurfaceStrong,
          }]}
          >
            {meta?.symbol && meta.symbol !== code ? (
              <Text
                style={[styles.symbol, { color: selected ? colors.primaryStrong : colors.text }]}
                numberOfLines={1}
              >
                {meta.symbol}
              </Text>
            ) : (
              <Icon
                name="currency-sign"
                size={18}
                color={selected ? colors.primaryStrong : colors.mutedText}
              />
            )}
          </View>
          <View style={styles.rowText}>
            <Text style={[styles.code, { color: selected ? colors.primaryStrong : colors.text }]}>
              {code}
            </Text>
            {!!name && (
              <Text style={[styles.name, { color: colors.mutedText }]} numberOfLines={1}>
                {name}
              </Text>
            )}
          </View>
          {selected && <Icon name="check" size={20} color={colors.primaryStrong} />}
        </Pressable>
      );
    })}
  </ScrollView>
));

CurrencyOptionList.displayName = 'CurrencyOptionList';

CurrencyOptionList.propTypes = {
  codes: PropTypes.arrayOf(PropTypes.string).isRequired,
  selectedCurrency: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  testIDPrefix: PropTypes.string.isRequired,
  // The list's placement in its host, never the rows' own look.
  style: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
  contentContainerStyle: PropTypes.oneOfType([PropTypes.object, PropTypes.array]),
};

const styles = StyleSheet.create({
  code: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.semibold,
  },
  list: {
    gap: SPACING.xs,
  },
  name: {
    fontSize: FONT_SIZE.sm,
  },
  // Height 56 with a pill radius: `pill` clamps to half the height, so the
  // selected row is a stadium rather than a rounded rectangle — the shape
  // difference is what marks the selection at a glance, with the tonal fill
  // and the check confirming it.
  row: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.pill,
    flexDirection: 'row',
    gap: SPACING.md,
    height: 56,
    overflow: 'hidden',
    paddingHorizontal: SPACING.sm,
  },
  rowText: {
    flex: 1,
  },
  symbol: {
    fontSize: FONT_SIZE.base,
    fontWeight: FONT_WEIGHT.bold,
  },
  symbolWrap: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.pill,
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
});

export default CurrencyOptionList;
