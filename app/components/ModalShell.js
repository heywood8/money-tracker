// app/components/ModalShell.js
import React, { useCallback, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { Text, TouchableRipple } from 'react-native-paper';
import Icon from '@expo/vector-icons/MaterialCommunityIcons';
import PropTypes from 'prop-types';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import { BORDER_RADIUS, FONT_SIZE, ICON_SIZE, SPACING } from '../styles/designTokens';
import { MODAL_TITLE } from '../styles/componentStyles';
import BottomSheet from './BottomSheet';
import FormScrollView from './FormScrollView';

// The most of the screen a form takes, so that a strip of what is behind it shows.
const CARD_HEIGHT_SHARE = 0.88;

// Alpha of the error's background, over the sheet's surface.
const ERROR_TINT = '1F';

/**
 * ModalShell — the bottom sheet a form sits in: a `BottomSheet` with a title, a
 * scrolling body, an optional row for deleting and extra actions, and Cancel / Save.
 *
 * When onSave is omitted (shadow operations), only the cancel button is shown.
 * When onDelete is omitted, the delete row is hidden.
 *
 * `error` says why the form was not saved. It stands over the buttons, outside the
 * scrolling body: at the end of a long form it would come up out of sight, and Save
 * would look dead.
 *
 * `overlayPanel` is the subpanel slot (see CLAUDE.md): a secondary view inside a
 * modal slides in over the sheet instead of opening a modal of its own. It covers
 * the header and the action row too — a picker that leaves the sheet's Save button
 * tappable underneath it is a form the user can submit while looking at something
 * else.
 */
export default function ModalShell({
  visible,
  onDismiss,
  title,
  subtitle = null,
  onSave = null,
  onCancel,
  saveLabel = null,
  cancelLabel = null,
  saveDisabled = false,
  saveTestID = null,
  onDelete = null,
  deleteLabel = null,
  deleteDisabled = false,
  deleteTestID = null,
  extraActions = null,
  scrollRef = null,
  showBlurOverlay = false,
  overlayPanel = null,
  onBackIntercept = null,
  confirmDismiss = null,
  footer = null,
  footerDivider = true,
  error = null,
  errorTestID = null,
  children,
}) {
  const { colors } = useThemeColors();
  const { t } = useLocalization();

  // Whether the body is taller than the room it has, i.e. it scrolls. Only read by
  // `footerDivider="auto"`, which draws the line above a custom footer just while
  // the content runs under it.
  const [viewportHeight, setViewportHeight] = useState(0);
  const [contentHeight, setContentHeight] = useState(0);
  const handleScrollLayout = useCallback((event) => {
    setViewportHeight(event.nativeEvent.layout.height);
  }, []);
  const handleContentSizeChange = useCallback((_width, height) => {
    setContentHeight(height);
  }, []);
  const bodyOverflows = viewportHeight > 0 && contentHeight > viewportHeight + 1;
  const showFooterDivider = footerDivider === 'auto' ? bodyOverflows : Boolean(footerDivider);
  const footerLineColor = showFooterDivider ? colors.border : 'transparent';

  return (
    <BottomSheet
      visible={visible}
      onDismiss={onDismiss}
      confirmDismiss={confirmDismiss}
      onBackIntercept={onBackIntercept}
      heightShare={CARD_HEIGHT_SHARE}
      showBlurOverlay={showBlurOverlay}
      overlayPanel={overlayPanel}
      style={styles.card}
      cardTestID="modal-shell-card"
      header={(
        <View style={styles.header}>
          <Text accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{title}</Text>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: colors.mutedText }]}>
              {subtitle}
            </Text>
          ) : null}
        </View>
      )}
    >
      {(dismiss) => (
        <>
          {/* Scrollable form content */}
          <FormScrollView
            ref={scrollRef}
            testID="modal-shell-scroll"
            style={styles.scroll}
            contentContainerStyle={styles.scrollContent}
            onLayout={handleScrollLayout}
            onContentSizeChange={handleContentSizeChange}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {children}
          </FormScrollView>

          {/* Secondary actions: delete + extra actions in one compact row */}
          {(onDelete || extraActions) ? (
            <View style={styles.deleteWrapper}>
              {onDelete ? (
                <TouchableRipple
                  onPress={deleteDisabled ? undefined : onDelete}
                  disabled={deleteDisabled}
                  testID={deleteTestID}
                  rippleColor={colors.delete + '18'}
                  style={[
                    styles.btn,
                    styles.deleteRow,
                    { borderColor: colors.delete + '40' },
                    deleteDisabled && styles.disabled,
                  ]}
                  borderless={false}
                >
                  <View style={styles.deleteRowContent}>
                    <Icon name="delete-outline" size={18} color={colors.delete} />
                    <Text style={[styles.deleteRowText, { color: colors.delete }]}>
                      {deleteLabel || t('delete')}
                    </Text>
                  </View>
                </TouchableRipple>
              ) : null}
              {extraActions || null}
            </View>
          ) : null}

          {/* Always there, so that a screen reader is told of what comes up in it. */}
          <View testID="modal-shell-error" accessibilityLiveRegion="polite">
            {error ? (
              <View style={[styles.error, { backgroundColor: colors.destructive + ERROR_TINT }]}>
                <Icon name="alert-circle-outline" size={ICON_SIZE.sm} color={colors.destructive} />
                <Text style={[styles.errorText, { color: colors.destructive }]} testID={errorTestID}>
                  {error}
                </Text>
              </View>
            ) : null}
          </View>

          {/* A sheet whose buttons are not cancel/save (the search facet
              sheets apply as they are edited, so "Cancel" would be a lie)
              supplies its own row; it gets the same rule. A
              function footer is handed `dismiss`, which plays the same
              slide-out as Cancel before calling `onCancel`. */}
          {footer ? (
            <View
              testID="modal-shell-footer"
              style={[
                styles.actions,
                // The line keeps its 1 dp either way and only changes colour:
                // toggling its width would resize the body, and with it the
                // overflow that decides whether the line shows.
                { borderTopColor: footerLineColor },
              ]}
            >
              {typeof footer === 'function' ? footer(() => dismiss(onCancel)) : footer}
            </View>
          ) : (
            // Cancel / Save (or full-width Cancel when onSave is absent)
            <View testID="modal-shell-actions" style={[styles.actions, { borderTopColor: colors.border }]}>
              <TouchableRipple
                onPress={() => dismiss(onCancel)}
                style={[
                  styles.btn,
                  styles.cancelBtn,
                  { borderColor: colors.border },
                  !onSave && styles.fullWidthBtn,
                ]}
                rippleColor="rgba(0,0,0,0.05)"
                borderless={false}
              >
                <Text style={[styles.btnText, { color: colors.text }]}>
                  {cancelLabel || t('cancel')}
                </Text>
              </TouchableRipple>

              {onSave ? (
                <TouchableRipple
                  onPress={saveDisabled ? undefined : onSave}
                  disabled={saveDisabled}
                  testID={saveTestID}
                  accessibilityRole="button"
                  accessibilityState={{ disabled: saveDisabled, busy: saveDisabled }}
                  style={[
                    styles.btn,
                    { backgroundColor: colors.primaryFill },
                    saveDisabled && styles.disabled,
                  ]}
                  rippleColor="rgba(255,255,255,0.2)"
                  borderless={false}
                >
                  <Text style={[styles.btnText, { color: colors.onPrimaryFill }]}>
                    {saveLabel || t('save')}
                  </Text>
                </TouchableRipple>
              ) : null}
            </View>
          )}
        </>
      )}
    </BottomSheet>
  );
}

ModalShell.propTypes = {
  visible: PropTypes.bool.isRequired,
  onDismiss: PropTypes.func.isRequired,
  title: PropTypes.string.isRequired,
  subtitle: PropTypes.string,
  onSave: PropTypes.func,
  onCancel: PropTypes.func.isRequired,
  saveLabel: PropTypes.string,
  cancelLabel: PropTypes.string,
  saveDisabled: PropTypes.bool,
  saveTestID: PropTypes.string,
  onDelete: PropTypes.func,
  deleteLabel: PropTypes.string,
  deleteDisabled: PropTypes.bool,
  deleteTestID: PropTypes.string,
  extraActions: PropTypes.node,
  scrollRef: PropTypes.object,
  showBlurOverlay: PropTypes.bool,
  overlayPanel: PropTypes.node,
  onBackIntercept: PropTypes.func,
  // Called with `leave` before the sheet closes any way but by saving or deleting.
  // Return true to hold the sheet (to ask about unsaved input, say) and call
  // `leave` if it should close after all.
  confirmDismiss: PropTypes.func,
  footer: PropTypes.oneOfType([PropTypes.node, PropTypes.func]),
  // The line above a custom `footer`: `true` always (the default, as above
  // Cancel / Save), `false` never, `'auto'` only while the body overflows and
  // scrolls under the footer.
  footerDivider: PropTypes.oneOf([true, false, 'auto']),
  error: PropTypes.string,
  errorTestID: PropTypes.string,
  children: PropTypes.node.isRequired,
};

const styles = StyleSheet.create({
  actions: {
    borderTopWidth: 1,
    flexDirection: 'row',
    gap: SPACING.sm,
    paddingTop: SPACING.sm,
  },
  btn: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    flex: 1,
    overflow: 'hidden',
    paddingVertical: SPACING.sm,
  },
  btnText: {
    fontSize: FONT_SIZE.base,
    fontWeight: '600',
  },
  cancelBtn: {
    borderWidth: 1,
  },
  card: {
    paddingHorizontal: SPACING.lg,
  },
  deleteRow: {
    borderWidth: 1,
  },
  deleteRowContent: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: SPACING.sm,
  },
  deleteRowText: {
    fontSize: FONT_SIZE.row,
    fontWeight: '500',
  },
  deleteWrapper: {
    flexDirection: 'row',
    gap: SPACING.sm,
    marginTop: SPACING.sm,
  },
  disabled: {
    opacity: 0.5,
  },
  error: {
    alignItems: 'center',
    borderRadius: BORDER_RADIUS.md,
    flexDirection: 'row',
    gap: SPACING.sm,
    marginVertical: SPACING.sm,
    padding: SPACING.md,
  },
  errorText: {
    flex: 1,
    fontSize: FONT_SIZE.md,
  },
  fullWidthBtn: {
    flex: 1,
  },
  header: {
    marginBottom: SPACING.sm,
  },
  scroll: {
    flexShrink: 1,
  },
  scrollContent: {
    paddingBottom: 0,
  },
  subtitle: {
    fontSize: FONT_SIZE.sm,
    marginTop: 2,
  },
  title: {
    ...MODAL_TITLE,
  },
});
