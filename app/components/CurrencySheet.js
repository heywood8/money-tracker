import React, { memo, useCallback } from 'react';
import { View, Text, StyleSheet, Pressable } from 'react-native';
import PropTypes from 'prop-types';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import BottomSheet from './BottomSheet';
import CurrencyOptionList from './CurrencyOptionList';
import { SPACING, BORDER_RADIUS, FONT_SIZE } from '../styles/designTokens';
import { MODAL_TITLE } from '../styles/componentStyles';

/**
 * The app's currency *choice* surface: a Material 3 bottom sheet listing a known,
 * short set of currencies — the ones the user actually holds accounts in.
 *
 * It exists because that choice used to be posed as a dialog's action buttons
 * (`showDialog(t('currency'), null, currencies.map(...))`). MaterialDialog lays
 * its buttons out right-aligned with `flexWrap`, so seven currencies arrived as
 * two ragged rows of bare accent-blue codes with "Cancel" sitting in the middle
 * of them — a set of options wearing the clothes of a set of actions. M3 is
 * explicit that a dialog's buttons are for *acts* ("Delete", "Save") and that a
 * choice between values belongs in a list, where each option gets a row, a name
 * and a selected state.
 *
 * The rows are `CurrencyOptionList`, which a form with a subpanel of its own shows
 * there instead of opening this sheet over itself.
 *
 * Distinct from `components/operations/CurrencyPickerModal`, which picks from all
 * ~23 currencies in the catalogue and therefore needs a search field and
 * most-used pinning. Here the list is closed and typically 2-7 long: searching
 * it would be furniture over a list you can already see.
 */

const CurrencySheet = memo(({
  visible,
  codes,
  selectedCurrency = '',
  onSelect,
  onClose,
  colors,
  t,
  title,
  convertAll,
  onToggleConvert,
  testIDPrefix = 'currency-sheet',
}) => {
  const handleSelect = useCallback((code) => {
    onSelect(code);
    onClose();
  }, [onSelect, onClose]);

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onClose}
      scrim={colors.scrim}
      backdropLabel={t('cancel')}
      testID={`${testIDPrefix}-modal`}
      header={(
        <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
          {title || t('select_currency')}
        </Text>
      )}
    >
      {/* The set is short in practice but it is the user's account currencies, not
          a fixed number, and a plain column would silently clip the last rows on a
          long one (nine currencies already overrun a 640dp screen's 70%). */}
      <CurrencyOptionList
        codes={codes}
        selectedCurrency={selectedCurrency}
        onSelect={handleSelect}
        colors={colors}
        t={t}
        style={styles.scrollBody}
        contentContainerStyle={styles.list}
        testIDPrefix={testIDPrefix}
      />
      {/* "Convert the other currencies into this one" is a property of the
          choice above, not a separate screen control: it only means
          anything once there is more than one currency, and what it
          converts *to* is whatever this sheet last picked. It used to be
          an outlined disc in the header beside the chip, where nothing
          said which of the two it belonged to. Outside the ScrollView, so
          it stays put while a long list scrolls, and it deliberately does
          not dismiss the sheet — it is a setting, not a choice. */}
      {!!onToggleConvert && (
        <Pressable
          onPress={onToggleConvert}
          android_ripple={{ color: colors.primary + '1F' }}
          style={[styles.convertRow, { borderTopColor: colors.border }]}
          accessibilityRole="switch"
          accessibilityState={{ checked: !!convertAll }}
          accessibilityLabel={t('graphs_convert_currencies')}
          testID={`${testIDPrefix}-convert`}
        >
          <Icon
            name="cash-sync"
            size={20}
            color={convertAll ? colors.primary : colors.mutedText}
          />
          <Text style={[styles.convertLabel, { color: colors.text }]}>
            {t('graphs_convert_currencies')}
          </Text>
          <View style={[styles.switchTrack, {
            backgroundColor: convertAll ? colors.primary : colors.border,
          }]}
          >
            <View style={[styles.switchThumb, {
              transform: [{ translateX: convertAll ? 18 : 2 }],
            }]}
            />
          </View>
        </Pressable>
      )}
    </BottomSheet>
  );
});

CurrencySheet.displayName = 'CurrencySheet';

CurrencySheet.propTypes = {
  visible: PropTypes.bool.isRequired,
  codes: PropTypes.arrayOf(PropTypes.string).isRequired,
  selectedCurrency: PropTypes.string,
  onSelect: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
  title: PropTypes.string,
  // Both or neither: the row is only rendered when the host supplies a handler.
  convertAll: PropTypes.bool,
  onToggleConvert: PropTypes.func,
  testIDPrefix: PropTypes.string,
};

const styles = StyleSheet.create({
  convertLabel: {
    flex: 1,
    fontSize: FONT_SIZE.md,
  },
  convertRow: {
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: SPACING.md,
    minHeight: 56,
    paddingHorizontal: SPACING.lg,
  },
  list: {
    paddingBottom: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  // Grows no further than its rows, but yields to the convert row below it when
  // the sheet is up against its own maximum.
  scrollBody: {
    flexGrow: 0,
    flexShrink: 1,
  },
  switchThumb: {
    backgroundColor: '#fff',
    borderRadius: BORDER_RADIUS.pill,
    height: 16,
    width: 16,
  },
  switchTrack: {
    borderRadius: BORDER_RADIUS.pill,
    height: 20,
    justifyContent: 'center',
    width: 36,
  },
  title: {
    ...MODAL_TITLE,
    paddingBottom: SPACING.sm,
    paddingHorizontal: SPACING.lg,
  },
});

export default CurrencySheet;
