import { logService } from './app/services/LogService';
logService.install();
import { initSentry, Sentry } from './app/services/sentry';
initSentry();
import { reportRecovery } from './app/services/screenRecovery';
reportRecovery();
import * as SplashScreen from 'expo-splash-screen';
SplashScreen.preventAutoHideAsync().catch(() => {});
import React from 'react';
import PropTypes from 'prop-types';
import AppInitializer from './app/screens/AppInitializer';
import { ThemeConfigProvider } from './app/contexts/ThemeConfigContext';
import { ThemeColorsProvider, useThemeColors } from './app/contexts/ThemeColorsContext';
import { AccountsDataProvider } from './app/contexts/AccountsDataContext';
import { AccountsActionsProvider } from './app/contexts/AccountsActionsContext';
import { CategoriesProvider } from './app/contexts/CategoriesContext';
import { OperationsDataProvider } from './app/contexts/OperationsDataContext';
import { OperationsActionsProvider } from './app/contexts/OperationsActionsContext';
import { BudgetsProvider } from './app/contexts/BudgetsContext';
import { BudgetPlansProvider } from './app/contexts/BudgetPlansContext';
import { LocalizationProvider } from './app/contexts/LocalizationContext';
import { DialogProvider } from './app/contexts/DialogContext';
import { ImportProgressProvider } from './app/contexts/ImportProgressContext';
import { UpdateDownloadProvider } from './app/contexts/UpdateDownloadContext';
import { DriveBackupProvider } from './app/contexts/DriveBackupContext';
import { AppBlurProvider, useAppBlurState } from './app/contexts/AppBlurContext';
import { OverlayHostProvider, OverlayOutlet, useOverlayHost } from './app/contexts/OverlayHostContext';
import { DisplaySettingsProvider } from './app/contexts/DisplaySettingsContext';
import { SearchProvider } from './app/contexts/SearchContext';
import { TabFocusProvider } from './app/contexts/TabFocusContext';
import { YearReviewProvider, useYearReviewState } from './app/contexts/YearReviewContext';
import { TourProvider, useTourState } from './app/contexts/TourContext';
import ErrorBoundary from './app/components/ErrorBoundary';
import TourHost from './app/components/onboarding/TourHost';
import YearReviewHost from './app/components/yearReview/YearReviewHost';
import ImportProgressModal from './app/modals/ImportProgressModal';
import { StatusBar, Platform, StyleSheet, View } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { PaperProvider } from 'react-native-paper';
import { useMaterialTheme } from './app/hooks/useMaterialTheme';

function ThemedStatusBar() {
  const { colorScheme } = require('./app/contexts/ThemeConfigContext').useThemeConfig();
  const { colors } = require('./app/contexts/ThemeColorsContext').useThemeColors();
  const barStyle = colorScheme === 'dark' ? 'light-content' : 'dark-content';
  React.useEffect(() => {
    try {
      StatusBar.setBarStyle(barStyle, true);
      if (Platform.OS === 'android') {
        StatusBar.setBackgroundColor(colors.background, true);
      }
    } catch (e) {
      // ignore
    }
  }, [barStyle, colors.background]);

  return <StatusBar translucent={false} />;
}

// The only subscriber to the blur count, deliberately: a modal opening or
// closing re-renders this wrapper and nothing else. The same goes for the Year in
// Review and the tour, which cover the app without being windows of their own, so
// what is under them has to be taken away from a screen reader by hand. `children` arrives as an
// element built by AppContent (which does not subscribe), so its reference is
// unchanged and React skips the whole app subtree — otherwise applying and
// removing the blur dragged a full re-render of the tree along with it, and the
// blur visibly outlived the modal that asked for it.
function BlurHost({ hostRef, children }) {
  const blurCount = useAppBlurState();
  const isYearShown = useYearReviewState() !== null;
  const isTourShown = useTourState();

  return (
    <View
      ref={hostRef}
      collapsable={false}
      style={[styles.container, blurCount > 0 && styles.blurred]}
      importantForAccessibility={isYearShown || isTourShown ? 'no-hide-descendants' : 'auto'}
    >
      {children}
    </View>
  );
}

BlurHost.propTypes = {
  hostRef: PropTypes.oneOfType([PropTypes.func, PropTypes.object]),
  children: PropTypes.node,
};

function AppContent() {
  const paperTheme = useMaterialTheme();
  const { hostRef } = useOverlayHost();
  const { colors } = useThemeColors();

  // The content view and the overlay outlet are siblings filling the same parent, so
  // they share an origin: anything measured against `hostRef` can be positioned in the
  // outlet with no coordinate translation. Overlays sit outside the blurred view on
  // purpose — the blur is for what's behind them (see OverlayHostContext).
  return (
    <PaperProvider theme={paperTheme}>
      {/* The blur fades the content out at the screen's edges, and what shows
          there is this view. Unpainted, it let the window's light background
          through as a white rim around every modal in the dark theme. */}
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <BlurHost hostRef={hostRef}>
          <ThemedStatusBar />
          <AppInitializer />
          <ImportProgressModal />
        </BlurHost>
        <OverlayOutlet />
        <YearReviewHost />
        <TourHost />
      </View>
    </PaperProvider>
  );
}

function App() {
  return (
    <ErrorBoundary>
      <GestureHandlerRootView style={styles.container}>
        <SafeAreaProvider>
          <LocalizationProvider>
            <ThemeConfigProvider>
              <DisplaySettingsProvider>
                <ThemeColorsProvider>
                  {/* Above every data provider: several of them (the budget
                      plans among them) wrap the navigator rather than sitting
                      inside a tab, and still need to know which tab is showing
                      so they can defer work for one nobody is looking at. */}
                  <TabFocusProvider>
                    <AppBlurProvider>
                      <OverlayHostProvider>
                        <SearchProvider>
                          <DialogProvider>
                            <UpdateDownloadProvider>
                              <DriveBackupProvider>
                                <ImportProgressProvider>
                                  <AccountsDataProvider>
                                    <AccountsActionsProvider>
                                      <CategoriesProvider>
                                        <OperationsDataProvider>
                                          <OperationsActionsProvider>
                                            <BudgetsProvider>
                                              <BudgetPlansProvider>
                                                <YearReviewProvider>
                                                  <TourProvider>
                                                    <AppContent />
                                                  </TourProvider>
                                                </YearReviewProvider>
                                              </BudgetPlansProvider>
                                            </BudgetsProvider>
                                          </OperationsActionsProvider>
                                        </OperationsDataProvider>
                                      </CategoriesProvider>
                                    </AccountsActionsProvider>
                                  </AccountsDataProvider>
                                </ImportProgressProvider>
                              </DriveBackupProvider>
                            </UpdateDownloadProvider>
                          </DialogProvider>
                        </SearchProvider>
                      </OverlayHostProvider>
                    </AppBlurProvider>
                  </TabFocusProvider>
                </ThemeColorsProvider>
              </DisplaySettingsProvider>
            </ThemeConfigProvider>
          </LocalizationProvider>
        </SafeAreaProvider>
      </GestureHandlerRootView>
    </ErrorBoundary>
  );
}

export default Sentry.wrap(App);

const styles = StyleSheet.create({
  blurred: {
    filter: [{ blur: 10 }],
  },
  container: {
    flex: 1,
  },
});