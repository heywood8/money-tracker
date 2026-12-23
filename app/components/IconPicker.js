import React, { useCallback } from 'react';
import PropTypes from 'prop-types';
import { View, Text, Modal, StyleSheet, FlatList, useWindowDimensions } from 'react-native';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import IconButton from './IconButton';
import ModalBlurOverlay from './ModalBlurOverlay';
import Tappable from './Tappable';
import { MODAL_TITLE } from '../styles/componentStyles';
import { BORDER_RADIUS } from '../styles/designTokens';

export const COMMON_ICONS = [
  // Money & Finance
  'cash', 'cash-multiple', 'credit-card', 'credit-card-outline', 'wallet', 'bank',
  'currency-usd', 'currency-eur', 'currency-gbp', 'chart-line', 'chart-bar',

  // Food & Dining
  'food', 'food-variant', 'silverware-fork-knife', 'coffee', 'coffee-outline',
  'cart', 'cart-outline', 'beer', 'glass-wine',

  // Transportation
  'car', 'car-side', 'bus', 'train', 'airplane', 'bike', 'walk',
  'gas-station', 'taxi', 'ferry', 'motorbike',

  // Shopping
  'shopping', 'shopping-outline', 'hanger', 'tshirt-crew', 'watch',
  'laptop', 'phone', 'television', 'headphones',

  // Home & Bills
  'home', 'home-outline', 'lightning-bolt', 'water', 'wifi', 'cellphone',
  'file-document', 'file-document-outline', 'receipt',

  // Entertainment
  'movie', 'movie-open', 'gamepad-variant', 'controller', 'music',
  'basketball', 'football', 'tennis', 'dumbbell',

  // Health
  'heart-pulse', 'hospital-box', 'pill', 'medical-bag', 'doctor',
  'run', 'yoga', 'meditation',

  // Work & Business
  'briefcase', 'briefcase-outline', 'domain', 'office-building',
  'account-tie', 'laptop-account',

  // Education
  'school', 'book-open-variant', 'library', 'pencil',

  // Gifts & Others
  'gift', 'gift-outline', 'hand-coin', 'piggy-bank', 'sale',
  'percent', 'tag', 'calendar', 'clock-outline',

  // Categories & Organization
  'folder', 'folder-outline', 'folder-open', 'label', 'tag-outline',
  'bookmark', 'star', 'flag',
];

const NUM_COLUMNS = 6;

export default function IconPicker({ visible, onClose, onSelect, selectedIcon }) {
  const { colors } = useThemeColors();
  const { t } = useLocalization();
  const { width } = useWindowDimensions();
  const iconSize = Math.floor((width - 64) / NUM_COLUMNS);

  const handleSelect = useCallback((icon) => {
    onSelect(icon);
    onClose();
  }, [onSelect, onClose]);

  const renderItem = useCallback(({ item: iconName }) => {
    const isSelected = selectedIcon === iconName;
    const dynamicStyle = {
      width: iconSize,
      height: iconSize,
      backgroundColor: isSelected ? colors.primary + '22' : colors.background,
      borderColor: isSelected ? colors.primary : 'transparent',
    };
    return (
      <Tappable
        style={[styles.iconButton, dynamicStyle]}
        onPress={() => handleSelect(iconName)}
        accessibilityLabel={iconName}
        accessibilityRole="button"
      >
        <Icon
          name={iconName}
          size={28}
          color={isSelected ? colors.primary : colors.text}
        />
      </Tappable>
    );
  }, [selectedIcon, colors, iconSize, handleSelect]);

  return (
    <>
      {visible && <ModalBlurOverlay />}
      <Modal
        visible={visible}
        animationType="slide"
        transparent={true}
        onRequestClose={onClose}
      >
        <View style={styles.overlay}>
          <View style={[styles.container, { backgroundColor: colors.surface }]}>
            <View style={[styles.header, { borderBottomColor: colors.border }]}>
              <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>
                {t('select_icon')}
              </Text>
              <IconButton
                testID="close-button"
                iconTestID="icon-close"
                name="close"
                size={24}
                box={32}
                label={t('close')}
                color={colors.text}
                onPress={onClose}
              />
            </View>

            <FlatList
              data={COMMON_ICONS}
              keyExtractor={(item) => item}
              numColumns={NUM_COLUMNS}
              renderItem={renderItem}
              contentContainerStyle={styles.listContent}
              columnWrapperStyle={styles.row}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    maxHeight: '80%',
  },
  header: {
    alignItems: 'center',
    borderBottomWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    padding: 16,
  },
  iconButton: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 2,
    justifyContent: 'center',
    margin: 3,
  },
  listContent: {
    padding: 10,
  },
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  row: {
    justifyContent: 'flex-start',
  },
  title: {
    ...MODAL_TITLE,
  },
});

IconPicker.propTypes = {
  visible: PropTypes.bool.isRequired,
  onClose: PropTypes.func.isRequired,
  onSelect: PropTypes.func.isRequired,
  selectedIcon: PropTypes.string,
};
