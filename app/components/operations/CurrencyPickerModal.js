import React, { useState, useMemo, useEffect, memo } from 'react';
import { View, Text, StyleSheet, FlatList, Modal, Pressable, TextInput } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import currencies from '../../../assets/currencies.json';
import IconButton from '../IconButton';
import ModalBlurOverlay from '../ModalBlurOverlay';
import Tappable from '../Tappable';
import { getTopSourceCurrencies } from '../../services/OperationsDB';
import { getCurrencyName } from '../../utils/currencyName';
import { SPACING, BORDER_RADIUS, FONT_SIZE } from '../../styles/designTokens';
import { MODAL_TITLE } from '../../styles/componentStyles';

const CurrencyPickerModal = memo(({ visible, onClose, onSelect, selectedCurrency = '', colors, t }) => {
  const [query, setQuery] = useState('');
  const [popularCodes, setPopularCodes] = useState([]);

  const alphabeticalList = useMemo(() => Object.entries(currencies).map(([code, data]) => ({
    code,
    name: getCurrencyName(t, code),
    englishName: data.name,
    symbol: data.symbol,
  })).sort((a, b) => a.name.localeCompare(b.name)), [t]);

  useEffect(() => {
    if (!visible) return;
    getTopSourceCurrencies(5)
      .then(codes => setPopularCodes(codes))
      .catch(() => setPopularCodes([]));
  }, [visible]);

  // Currencies sorted by popularity (pinned top), then alphabetically
  const sortedList = useMemo(() => {
    if (popularCodes.length === 0) return alphabeticalList;
    const popularSet = new Set(popularCodes);
    const popular = popularCodes
      .map(code => alphabeticalList.find(c => c.code === code))
      .filter(Boolean);
    const rest = alphabeticalList.filter(c => !popularSet.has(c.code));
    return [...popular, ...rest];
  }, [alphabeticalList, popularCodes]);

  // The English name is searched too: it is what a user may know the currency by.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return sortedList;
    return alphabeticalList.filter(c =>
      [c.code, c.name, c.englishName].some(text => text.toLowerCase().includes(q)),
    );
  }, [alphabeticalList, query, sortedList]);

  const handleClose = () => {
    setQuery('');
    onClose();
  };

  const handleSelect = (code) => {
    setQuery('');
    onSelect(code);
  };

  const renderItem = ({ item }) => {
    const isSelected = item.code === selectedCurrency;
    return (
      <Tappable
        style={[styles.row, { borderBottomColor: colors.border }]}
        onPress={() => handleSelect(item.code)}
        accessibilityRole="button"
        accessibilityState={{ selected: isSelected }}
      >
        <View style={styles.rowLeft}>
          <Text style={[styles.symbol, { color: colors.primaryStrong }]}>{item.symbol}</Text>
          <Text style={[styles.code, { color: colors.text }]}>{item.code}</Text>
          <Text style={[styles.name, { color: colors.mutedText }]}>{item.name}</Text>
        </View>
        {isSelected && (
          <Icon name="check" size={18} color={colors.primary} />
        )}
      </Tappable>
    );
  };

  return (
    <>
      {visible && <ModalBlurOverlay />}
      <Modal
        visible={visible}
        animationType="slide"
        transparent
        onRequestClose={handleClose}
      >
        <Pressable style={styles.overlay} onPress={handleClose}>
          <Pressable style={[styles.sheet, { backgroundColor: colors.card }]} onPress={() => {}}>
            <View style={[styles.header, { borderBottomColor: colors.border }]}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
                {t('select_currency')}
              </Text>
              <IconButton
                name="close"
                box={32}
                label={t('close')}
                color={colors.mutedText}
                onPress={handleClose}
              />
            </View>
            <View style={[styles.searchContainer, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
              <Icon name="magnify" size={18} color={colors.mutedText} style={styles.searchIcon} />
              <TextInput
                style={[styles.searchInput, { color: colors.text }]}
                value={query}
                onChangeText={setQuery}
                placeholder={t('search')}
                placeholderTextColor={colors.mutedText}
                autoCorrect={false}
                autoCapitalize="none"
              />
              {query.length > 0 && (
                <IconButton
                  name="close-circle"
                  size={16}
                  box={24}
                  label={t('clear_text')}
                  color={colors.mutedText}
                  onPress={() => setQuery('')}
                />
              )}
            </View>
            <FlatList
              data={filtered}
              keyExtractor={(item) => item.code}
              renderItem={renderItem}
              keyboardShouldPersistTaps="handled"
            />
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
});

CurrencyPickerModal.displayName = 'CurrencyPickerModal';

CurrencyPickerModal.propTypes = {
  visible: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSelect: PropTypes.func.isRequired,
  selectedCurrency: PropTypes.string,
  colors: PropTypes.object.isRequired,
  t: PropTypes.func.isRequired,
};

const styles = StyleSheet.create({
  code: {
    fontSize: FONT_SIZE.md,
    fontWeight: '600',
    width: 46,
  },
  header: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
  },
  name: {
    flex: 1,
    fontSize: FONT_SIZE.sm,
  },
  overlay: {
    backgroundColor: 'rgba(0,0,0,0.3)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  row: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm + 2,
  },
  rowLeft: {
    alignItems: 'center',
    flexDirection: 'row',
    flex: 1,
    gap: SPACING.sm,
  },
  searchContainer: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.sm,
    borderWidth: 1,
    flexDirection: 'row',
    margin: SPACING.sm,
    paddingHorizontal: SPACING.sm,
    paddingVertical: SPACING.xs,
  },
  searchIcon: {
    marginRight: SPACING.xs,
  },
  searchInput: {
    flex: 1,
    fontSize: FONT_SIZE.md,
    paddingVertical: 4,
  },
  sheet: {
    borderTopLeftRadius: BORDER_RADIUS.lg,
    borderTopRightRadius: BORDER_RADIUS.lg,
    maxHeight: '75%',
  },
  symbol: {
    fontSize: FONT_SIZE.md,
    fontWeight: '600',
    width: 28,
  },
  title: {
    ...MODAL_TITLE,
  },
});

export default CurrencyPickerModal;
