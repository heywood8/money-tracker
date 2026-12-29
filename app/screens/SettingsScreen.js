import React, { useEffect, useState, useCallback, useRef, useMemo } from 'react';
import PropTypes from 'prop-types';
// ToastAndroid is intentional: this is an Android-only app, so the platform-split lint rule
// doesn't apply here.
// eslint-disable-next-line react-native/split-platform-components
import { View, StyleSheet, BackHandler, AppState, ToastAndroid } from 'react-native';
import { HEIGHTS, HORIZONTAL_PADDING, SPACING, Z_INDEX } from '../styles/designTokens';
import { Text, Divider } from 'react-native-paper';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Animated from 'react-native-reanimated';
import { GestureDetector } from 'react-native-gesture-handler';
import { useSwipeDismiss } from '../hooks/useSwipeDismiss';
import useSettingsPanelStack from '../hooks/useSettingsPanelStack';
import IconButton from '../components/IconButton';
import TabBarFade from '../components/TabBarFade';
import SettingsList from '../components/settings/SettingsList';
import LanguagePanel from '../components/settings/LanguagePanel';
import AppearancePanel from '../components/settings/AppearancePanel';
import PrivacyPanel from '../components/settings/PrivacyPanel';
import UpdatePanel from '../components/settings/UpdatePanel';
import ExportPanel from '../components/settings/ExportPanel';
import ImportPanel from '../components/settings/ImportPanel';
import NotificationPanel from '../components/settings/NotificationPanel';
import LogsPanel from '../components/settings/LogsPanel';
import ResetPanel from '../components/settings/ResetPanel';
import GraphsPanel from '../components/settings/GraphsPanel';
import { useThemeColors } from '../contexts/ThemeColorsContext';
import { useLocalization } from '../contexts/LocalizationContext';
import SettingsStepContext from '../contexts/SettingsStepContext';
import { useTabFocused } from '../contexts/TabFocusContext';
import { appEvents, EVENTS } from '../services/eventEmitter';
import AccountsScreen from './AccountsScreen';
import CategoriesScreen from './CategoriesScreen';

export default function SettingsScreen({ setSubPanelActive, panelRequest = null, onRequestedPanelDismissed }) {
  const insets = useSafeAreaInsets();
  // Bottom padding applied to each subpanel's scrollable content so the last
  // items clear the floating tab bar while the scroll viewport itself still
  // extends to the screen bottom — letting content scroll behind the
  // translucent bar exactly like the operations list does.
  const scrollBottomInset = insets.bottom + HEIGHTS.tabBar;
  const { colors } = useThemeColors();
  const { t } = useLocalization();
  // Subpanel navigation. The stack owns which panel is open and how deep into
  // its nested views the user has stepped, so "can we go back?", the header
  // title and the back handler all derive from one place instead of from four
  // parallel conditional chains. The names below read the current step off it,
  // keeping the render body's existing shape.
  const panelStack = useSettingsPanelStack();
  const {
    open: openStack,
    openOver: openPanelOver,
    closeOver: closePanelOver,
    push: pushStep,
    pop: popStep,
    close: closeStack,
  } = panelStack;
  const activeSubPanel = panelStack.panel;

  // The nested steps on screen, the top one last (see SettingsStep). Going back
  // slides the top one away, and the stack is popped once it is gone.
  const stepsRef = useRef([]);
  const [stepLeaving, setStepLeaving] = useState(false);
  const registerStep = useCallback((step) => {
    stepsRef.current = [...stepsRef.current, step];
    return () => {
      stepsRef.current = stepsRef.current.filter((other) => other !== step);
      setStepLeaving(false);
    };
  }, []);
  const handleStepLeaving = useCallback(() => setStepLeaving(true), []);
  // Both at once: a render with only one of them would take the title of the wrong step.
  const handleStepClosed = useCallback(() => {
    setStepLeaving(false);
    popStep();
  }, [popStep]);
  // For a step that is done: nothing left in it to ask about.
  const closeStep = useCallback(() => {
    const step = stepsRef.current.at(-1);
    if (step) step.close();
    // Pushed a moment ago and not mounted yet.
    else popStep();
  }, [popStep]);
  // Nested view within the notification-processing subpanel: 'main' is the
  // tabbed body (feed / bindings / templates / filters, which the panel swipes
  // between itself), and 'templateEditor' the field-marking editor it pushes.
  const notificationView = panelStack.stepOf('notificationProcessing');
  // Measured size of the settings container. The subpanel overlay is sized in
  // explicit pixels from this rather than relying on `absoluteFillObject`'s
  // top+bottom inset stretch, which collapses to zero height under Reanimated 4 /
  // RN 0.85's Yoga (leaving the panel invisible / seemingly not opening).
  const [containerSize, setContainerSize] = useState(null);
  const exportStep = panelStack.stepOf('export');
  const importStep = panelStack.stepOf('import');
  const graphsStep = panelStack.stepOf('graphs');


  // Back navigation is locked while the open panel says it is mid-flight — a
  // Sheets export/import stage, or a database wipe. Only one panel is mounted at
  // a time and each releases the flag on unmount, so a single flag is enough and
  // the screen no longer has to know which panels have long operations.
  const [panelBusy, setPanelBusy] = useState(false);
  const isBackDisabled = panelBusy;

  // A panel can hook the back gesture for a level of its own that is not a step:
  // the notification tabs and the embedded screens do. The hook runs before the
  // host closes the panel; returning true claims the gesture.
  const panelBackRef = useRef(null);
  const registerPanelBack = useCallback((fn) => {
    panelBackRef.current = typeof fn === 'function' ? fn : null;
  }, []);

  // A panel can name itself in the header when its title depends on something
  // only it knows — the update panel says whether it found anything.
  const [panelTitle, setPanelTitle] = useState(null);
  const registerPanelTitle = useCallback((title) => {
    setPanelTitle(title ?? null);
  }, []);

  // A panel can offer the subpanel header an action (currently only the import
  // backup list, which gets a refresh button).
  const [panelRefresh, setPanelRefresh] = useState(null);
  const registerPanelRefresh = useCallback((fn) => {
    setPanelRefresh(() => (typeof fn === 'function' ? fn : null));
  }, []);

  // A panel with levels of its own that are not stack steps says so here, so a
  // completed back-swipe steps up inside it instead of closing the whole panel.
  // The notification tabs use it: any tab but the first steps back to the first.
  const [panelCanStepBack, setPanelCanStepBack] = useState(false);
  const registerPanelCanStepBack = useCallback((can) => {
    setPanelCanStepBack(!!can);
  }, []);

  // Whether the open panel holds input the user has not saved. Leaving the app or
  // following a notification resets the screen to its list, but not over that.
  const hasUnsavedInputRef = useRef(false);
  const registerUnsavedInput = useCallback((hasUnsaved) => {
    hasUnsavedInputRef.current = !!hasUnsaved;
  }, []);

  // Whether the open panel was asked for from outside the tab (see panelRequest).
  const isRequestedRef = useRef(false);

  // Resets all subpanel state and unmounts it. Called once the slide-away
  // animation has played (or immediately when another flow takes over).
  const closeSubPanel = useCallback(() => {
    isRequestedRef.current = false;
    closeStack();
    // Drop whatever the closing panel registered. Panels clear their own hooks
    // on unmount, but the embedded screens do not, and a stale handler would
    // swallow the next panel's back gesture.
    registerPanelBack(null);
    registerPanelRefresh(null);
    registerPanelTitle(null);
    registerPanelCanStepBack(false);
    registerUnsavedInput(false);
    setPanelBusy(false);
    setEmbeddedCanGoBack(false);
  }, [closeStack, registerPanelBack, registerPanelRefresh, registerPanelTitle, registerPanelCanStepBack,
    registerUnsavedInput]);

  // The user has gone back out of the panel, by the arrow, the swipe or system back. One
  // that something outside the tab opened was not entered from the list here, so back
  // from it leads to where it was asked for.
  const handlePanelDismissed = useCallback(() => {
    const wasRequested = isRequestedRef.current;
    closeSubPanel();
    if (wasRequested) onRequestedPanelDismissed?.();
  }, [closeSubPanel, onRequestedPanelDismissed]);

  // The wipe finished: close the panel and say so. The toast lives here rather
  // than in ResetPanel because acknowledging a completed subpanel is the host's
  // job — the panel is gone by the time the message shows.
  const handleResetDone = useCallback(() => {
    closeSubPanel();
    ToastAndroid.show(t('database_reset_done') || 'Database reset', ToastAndroid.SHORT);
  }, [closeSubPanel, t]);

  // Embedded screens (Accounts/Categories) report whether they can navigate back
  // one level internally (edit form open, subcategory drill, picker, …) so a swipe
  // / hardware-back steps up there before closing the whole panel.
  const [embeddedCanGoBack, setEmbeddedCanGoBack] = useState(false);
  const handleEmbeddedBackStateChange = useCallback((goBack) => {
    setEmbeddedCanGoBack(!!goBack);
    // Folded into the same registration the extracted panels use. An embedded
    // screen that can still pop claims the gesture, so the host leaves its own
    // stack alone.
    registerPanelBack(typeof goBack === 'function' ? () => { goBack(); return true; } : null);
  }, [registerPanelBack]);

  // Capture the container's pixel size so the subpanel overlay can be sized
  // explicitly (see containerSize above). Only update on real changes to avoid
  // an extra render loop.
  const handleContainerLayout = useCallback((event) => {
    const { width, height } = event.nativeEvent.layout;
    setContainerSize(prev => (prev && prev.width === width && prev.height === height ? prev : { width, height }));
  }, []);

  // Whether a completed swipe (or hardware-back) should step one level up rather
  // than dismiss the whole panel: nested Import/Export steps, an Export that the
  // Import sent the user to, or an embedded
  // Accounts/Categories screen that still has an internal level to pop.
  const canSwipeStepBack = useMemo(() => {
    if (activeSubPanel === 'accounts' || activeSubPanel === 'categories') return embeddedCanGoBack;
    return panelStack.canStepBack || panelCanStepBack;
  }, [activeSubPanel, embeddedCanGoBack, panelCanStepBack, panelStack.canStepBack]);

  // Unified back navigation for the swipe, hardware-back, and the header arrow.
  // The resolver is defined further down (it depends on dismissPanel, which this
  // hook returns), so reach it through a ref kept current each render. It pops one
  // level when possible (embedded screen / nested step) and otherwise closes.
  const subPanelBackRef = useRef(null);
  const navigateBack = useCallback(() => {
    subPanelBackRef.current?.();
  }, []);

  // Telegram-style interactive swipe: drag the subpanel right and it follows the
  // finger, sliding away to reveal the main settings list behind it. Every panel
  // is swipeable from anywhere on its surface; inside the Accounts/Categories
  // reorder lists, vertical drags/scroll yield to those gestures via failOffsetY,
  // and the drag handle is long-press activated, so the swipe never steals a
  // reorder.
  const { gesture: swipeGesture, animatedStyle: swipeStyle, open: openPanelAnim, dismiss: dismissPanel } =
    useSwipeDismiss({
      onDismiss: handlePanelDismissed,
      onStepBack: navigateBack,
      canStepBack: canSwipeStepBack,
      enabled: !isBackDisabled,
    });

  const stepHost = useMemo(() => ({
    hostGesture: swipeGesture,
    isLocked: isBackDisabled,
    registerStep,
    onStepLeaving: handleStepLeaving,
    onStepClosed: handleStepClosed,
    onUnsavedChange: registerUnsavedInput,
  }), [swipeGesture, isBackDisabled, registerStep, handleStepLeaving, handleStepClosed, registerUnsavedInput]);

  const openSubPanel = useCallback((panel) => {
    // Panels own their own entry state now: each mounts fresh at the step the
    // stack starts it on.
    openStack(panel);
    openPanelAnim();
  }, [openPanelAnim, openStack]);

  useEffect(() => {
    setSubPanelActive(activeSubPanel !== null);
  }, [activeSubPanel, setSubPanelActive]);

  // Android hardware back: step one level up when possible (nested step / embedded
  // screen), otherwise close the panel — mirroring the swipe and the back arrow.
  // Only while this tab is on screen: on another one back belongs to the navigator.
  const tabFocused = useTabFocused('Settings');
  useEffect(() => {
    if (!activeSubPanel || !tabFocused) return undefined;
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (isBackDisabled) return true;
      navigateBack();
      return true;
    });
    return () => subscription.remove();
  }, [activeSubPanel, isBackDisabled, navigateBack, tabFocused]);

  // Puts the screen back on its main list, for when the user has gone elsewhere.
  // Not while a long async step (Sheets export/import) is running, and not over
  // unsaved input: nobody is there to be asked about it.
  const resetToListRef = useRef(null);
  resetToListRef.current = () => {
    if (!activeSubPanel || isBackDisabled || hasUnsavedInputRef.current) return;
    closeSubPanel();
  };

  // Backgrounding the app, so that returning lands on the settings root rather
  // than mid-flow.
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') resetToListRef.current();
    });
    return () => subscription.remove();
  }, []);

  // A tapped "transactions to review" notification, which routes to the
  // operations page.
  useEffect(() => (
    appEvents.on(EVENTS.OPEN_PENDING_OPERATIONS, () => resetToListRef.current())
  ), []);

  // A panel asked for from outside the tab (EVENTS.OPEN_SETTINGS_PANEL). It takes the
  // place of the one that is open, unless that one holds something of the user's.
  const openRequestedRef = useRef(null);
  openRequestedRef.current = (panel) => {
    if (isBackDisabled || hasUnsavedInputRef.current) return;
    // The same panel stays mounted, and so must what it has registered.
    if (activeSubPanel !== panel) closeSubPanel();
    openSubPanel(panel);
    isRequestedRef.current = true;
  };
  useEffect(() => {
    if (panelRequest) openRequestedRef.current(panelRequest.panel);
  }, [panelRequest]);

  // When Sheets import dead-ends on "no spreadsheet configured", this CTA sends the user
  // straight to the export subpanel to set one up, and back from there returns to the
  // import. The subpanel is already slid in, so only its content changes (QoL-13).
  const handleSetupSheetsExport = useCallback(() => {
    openPanelOver('export');
  }, [openPanelOver]);

  // ─── Subpanel title resolver ───
  // A panel that named itself wins; the rest are named from their panel and step.
  // A step sliding away gives its title up at once, to the one it uncovers.
  const titleEntry = panelStack.stack.at(stepLeaving ? -2 : -1);
  const subPanelTitle = useMemo(() => {
    const { step = null, params = null } = titleEntry ?? {};
    if (panelTitle) return panelTitle;
    if (activeSubPanel === 'accounts') return t('accounts') || 'Accounts';
    if (activeSubPanel === 'categories') return t('categories') || 'Categories';
    if (activeSubPanel === 'language') return t('language');
    if (activeSubPanel === 'appearance') return t('appearance') || 'Appearance';
    if (activeSubPanel === 'privacy') return t('privacy') || 'Privacy';
    if (activeSubPanel === 'export') {
      if (step === 'sheets-progress') return 'Google Sheets';
      if (step === 'drive-auto') return t('drive_backup_row') || 'Auto-backup to Google Drive';
      return t('export_format') || 'Export Format';
    }
    if (activeSubPanel === 'import') {
      if (step === 'source') return t('import') || 'Import';
      if (step === 'sheets-progress') return t('google_sheets_import') || 'Import from Sheets';
      if (step === 'local-list') return t('local_backups') || 'Local Backups';
      return t('restore_database') || 'Restore Database';
    }
    if (activeSubPanel === 'logs') return t('logs') || 'Logs';
    if (activeSubPanel === 'notificationProcessing') {
      // The tabs name themselves in the strip below the header, so only the
      // pushed editor overrides the panel's own title.
      if (step === 'templateEditor') {
        return params?.editing
          ? (t('notification_template_edit') || 'Edit template')
          : (t('notification_template_new') || 'New template');
      }
      return t('notification_processing') || 'Notification processing';
    }
    if (activeSubPanel === 'reset') return t('reset_database') || 'Reset Database';
    if (activeSubPanel === 'graphs') {
      if (step === 'rateEditor') {
        return params?.editing ? t('rate_chart_edit') : t('rate_chart_new');
      }
      return t('graphs');
    }
    return '';
  }, [panelTitle, activeSubPanel, titleEntry, t]);

  // Resolver behind navigateBack — the single answer for all three back paths
  // (swipe, hardware back, header arrow). A nested step goes first: it asks if it
  // holds unsaved input, and slides away. Then the panel's own levels (a form or a
  // subcategory in Accounts/Categories, a notification tab), then the panel, which
  // gives way to the one that sent the user to it, if one did.
  subPanelBackRef.current = () => {
    if (isBackDisabled) return;
    const step = stepsRef.current.at(-1);
    if (step) {
      step.requestClose();
      return;
    }
    if (panelBackRef.current?.()) return;
    if (panelStack.isOverPanel) {
      closePanelOver();
      return;
    }
    dismissPanel();
  };


  // ─── RENDER ───
  // Header action slot (opposite the back arrow). A panel that wants a refresh
  // button registers one (the import backup list does, while it is showing);
  // everything else gets an empty spacer so the title stays centered. The
  // notification panel used to put a three-dots menu here for its other views —
  // those are tabs inside the panel now.
  let headerRightSlot = <View style={styles.backButton} />;
  if (panelRefresh) {
    headerRightSlot = (
      <IconButton
        iconSet="ionicons"
        name="refresh-outline"
        label={t('refresh')}
        color={colors.text}
        onPress={panelRefresh}
      />
    );
  }

  // The subpanel is an overlay that slides over the main settings list. Keeping
  // the list mounted behind it lets a rightward swipe (or the back arrow) reveal
  // it Telegram-style as the panel follows the finger off the right edge.
  const subPanelOverlay = activeSubPanel !== null ? (
    // Positioning/stacking live on a plain View (absolute fill + zIndex): under
    // Reanimated 4 / RN 0.85's Yoga, an `absoluteFillObject` stretch (top+bottom)
    // applied directly to the gesture-driven, transform-animated Animated.View is
    // dropped — the panel collapses to its header height and falls into normal
    // flow below the list. The inner Animated.View instead fills this concretely
    // sized parent with flex:1 and carries only the swipe transform + background.
    <View style={[
      styles.subPanelOverlay,
      containerSize && { width: containerSize.width, height: containerSize.height },
    ]}>
      <GestureDetector gesture={swipeGesture}>
        <Animated.View
          style={[styles.subPanelFill, { backgroundColor: colors.background }, swipeStyle]}
        >
          {/* Subpanel header */}
          <View style={styles.subPanelHeader}>
            <IconButton
              testID="settings-subpanel-back"
              iconSet="ionicons"
              name="arrow-back"
              size={24}
              label={t('back')}
              color={colors.text}
              disabled={isBackDisabled}
              onPress={navigateBack}
            />
            <Text testID="settings-subpanel-title" accessibilityRole="header" variant="titleLarge" numberOfLines={1} style={[styles.subPanelTitle, { color: colors.text }]}>
              {subPanelTitle}
            </Text>
            {headerRightSlot}
          </View>

          <Divider />

          {/* Subpanel body — fills to the screen bottom so list content can scroll
            behind the translucent floating tab bar. The bottom padding that keeps
            the last items reachable lives on each scrollable's contentContainerStyle
            instead, mirroring the operations list. */}
          <View style={[
            styles.subPanelBody,
            (activeSubPanel === 'accounts' || activeSubPanel === 'categories') && styles.subPanelBodyFlush,
          ]}>
            {activeSubPanel === 'accounts' && (
              <AccountsScreen
                tabKey="Settings"
                onBackStateChange={handleEmbeddedBackStateChange}
                onUnsavedChange={registerUnsavedInput}
              />
            )}
            {activeSubPanel === 'categories' && (
              <CategoriesScreen
                onBackStateChange={handleEmbeddedBackStateChange}
                onRegisterTitle={registerPanelTitle}
                onUnsavedChange={registerUnsavedInput}
              />
            )}

            {activeSubPanel === 'language' && (
              <LanguagePanel onSelected={dismissPanel} bottomInset={scrollBottomInset} />
            )}

            {activeSubPanel === 'appearance' && (
              <AppearancePanel bottomInset={scrollBottomInset} />
            )}

            {activeSubPanel === 'privacy' && (
              <PrivacyPanel onBusyChange={setPanelBusy} bottomInset={scrollBottomInset} />
            )}

            {activeSubPanel === 'export' && (
              <ExportPanel
                step={exportStep}
                onPushStep={pushStep}
                onPopStep={closeStep}
                onBusyChange={setPanelBusy}
                bottomInset={scrollBottomInset}
              />
            )}

            {activeSubPanel === 'reset' && (
              <ResetPanel onDone={handleResetDone} onBusyChange={setPanelBusy} />
            )}

            {activeSubPanel === 'import' && (
              <ImportPanel
                step={importStep}
                onPushStep={pushStep}
                onPopStep={closeStep}
                onBusyChange={setPanelBusy}
                onRegisterRefresh={registerPanelRefresh}
                onDone={closeSubPanel}
                onSetUpSheetsExport={handleSetupSheetsExport}
                bottomInset={scrollBottomInset}
              />
            )}

            {activeSubPanel === 'logs' && (
              <LogsPanel bottomInset={scrollBottomInset} />
            )}

            {activeSubPanel === 'update' && (
              <UpdatePanel
                onRegisterTitle={registerPanelTitle}
                onDone={closeSubPanel}
                bottomInset={scrollBottomInset}
              />
            )}

            {activeSubPanel === 'graphs' && (
              <GraphsPanel
                step={graphsStep}
                onPushStep={pushStep}
                onPopStep={closeStep}
                bottomInset={scrollBottomInset}
              />
            )}

            {activeSubPanel === 'notificationProcessing' && (
              <NotificationPanel
                step={notificationView}
                onPushStep={pushStep}
                onPopStep={closeStep}
                onBack={navigateBack}
                onRegisterBack={registerPanelBack}
                onCanStepBackChange={registerPanelCanStepBack}
                hostSwipeGesture={swipeGesture}
                bottomInset={scrollBottomInset}
              />
            )}
          </View>
        </Animated.View>
      </GestureDetector>
    </View>
  ) : null;

  // ─── Main settings list (base layer) + subpanel overlay ───
  return (
    <View
      style={[styles.container, { backgroundColor: colors.background }]}
      onLayout={handleContainerLayout}
    >
      <SettingsList onOpenPanel={openSubPanel} />
      {/* These two place the bar's fade themselves, under their add button, which
          takes the page's own away: the list needs one while they slide over it. */}
      {(activeSubPanel === 'accounts' || activeSubPanel === 'categories') && <TabBarFade />}
      <SettingsStepContext.Provider value={stepHost}>
        {subPanelOverlay}
      </SettingsStepContext.Provider>
    </View>
  );
}

const styles = StyleSheet.create({
  // HEIGHTS.input (48), not 40: an icon-only control still owes the platform's
  // minimum touch target, and 40dp is under it in both directions.
  backButton: {
    alignItems: 'center',
    height: HEIGHTS.input,
    justifyContent: 'center',
    width: HEIGHTS.input,
  },
  container: {
    flex: 1,
  },
  subPanelBody: {
    flex: 1,
  },
  subPanelBodyFlush: {
    paddingBottom: 0,
  },
  subPanelFill: {
    // Fills the absolutely-positioned overlay above. Carries the swipe transform
    // and the opaque background so a rightward swipe slides this layer off to
    // reveal the (transparent overlay →) settings list behind it.
    flex: 1,
  },
  subPanelHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: HORIZONTAL_PADDING,
    paddingVertical: SPACING.lg,
  },
  subPanelOverlay: {
    // Plain, transparent positioning + stacking layer covering the settings list
    // while a subpanel is open. Anchored top-left and sized in explicit pixels
    // (from the measured container) rather than `absoluteFillObject`'s top+bottom
    // inset stretch, which collapses to zero size under Reanimated 4 / RN 0.85's
    // Yoga — that left the panel invisible / seemingly not opening. Both elevation
    // and zIndex lift it above the base ScrollView: under the New Architecture
    // (Fabric) Android stacking follows the CSS model, where paint order among
    // positioned siblings is governed by zIndex while elevation only drives the
    // native shadow.
    elevation: 8,
    left: 0,
    position: 'absolute',
    top: 0,
    zIndex: Z_INDEX.dropdown,
  },
  subPanelTitle: {
    // Takes the row between the two slots rather than its own measured width:
    // Android can measure a title a hair narrower than it draws it, and then
    // wraps its last word out of sight ("Export format" read "Export").
    flex: 1,
    fontWeight: '600',
    textAlign: 'center',
  },
});

SettingsScreen.propTypes = {
  setSubPanelActive: PropTypes.func.isRequired,
  // The panel to open, as a new object for every time it is asked for.
  panelRequest: PropTypes.shape({ panel: PropTypes.string.isRequired }),
  // The user has gone back out of a panel opened by panelRequest.
  onRequestedPanelDismissed: PropTypes.func,
};
