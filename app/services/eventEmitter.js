/**
 * Simple event emitter for coordinating actions across React contexts
 * Used primarily for triggering data reloads after database operations
 */

class EventEmitter {
  constructor() {
    this.events = {};
  }

  on(event, listener) {
    if (!this.events[event]) {
      this.events[event] = [];
    }
    this.events[event].push(listener);

    // Return unsubscribe function
    return () => {
      this.events[event] = this.events[event].filter(l => l !== listener);
    };
  }

  emit(event, data) {
    if (!this.events[event]) {
      return;
    }
    this.events[event].forEach(listener => {
      try {
        listener(data);
      } catch (error) {
        console.error(`Error in event listener for ${event}:`, error);
      }
    });
  }

  off(event, listener) {
    if (!this.events[event]) {
      return;
    }
    this.events[event] = this.events[event].filter(l => l !== listener);
  }
}

// Create singleton instance
export const appEvents = new EventEmitter();

// Event names
export const EVENTS = {
  DATABASE_RESET: 'database:reset',
  RELOAD_ALL: 'reload:all',
  OPERATION_CHANGED: 'operation:changed',
  BUDGETS_NEED_REFRESH: 'budgets:refresh',
  ACCOUNTS_INITIALIZED: 'accounts:initialized',
  // Emitted when the user taps a background "transactions to review" notification.
  // Handled by SimpleTabs (switch to the Operations tab) and OperationsScreen
  // (surface the suggestion deck over the quick-add form).
  OPEN_PENDING_OPERATIONS: 'navigate:pendingOperations',
  // Emitted when the user taps the background "operations added" notification.
  // Handled by SimpleTabs only (switch to the Operations tab): the operations
  // are already booked, so there is nothing to review — the list is the target.
  OPEN_ADDED_OPERATIONS: 'navigate:addedOperations',
  // Emitted with { operationId } when the user presses that receipt's "Change
  // category" button. Handled by SimpleTabs (switch to the Operations tab) and
  // OperationsScreen (open that operation's form on its category picker): the
  // booking is right, its auto-guessed category is what the user came to fix.
  OPEN_OPERATION_CATEGORY: 'navigate:operationCategory',
  // Emitted with { filters, returnTo } (a partial search state, and where back leads:
  // { tab, restore }, see navigation/backTrail.js) when another tab wants the
  // operations behind a figure it shows, e.g. a budget line's actual. Handled by
  // SimpleTabs (switch to the Operations tab) and OperationsScreen (run that
  // search in place of whatever was being searched).
  OPEN_FILTERED_OPERATIONS: 'navigate:filteredOperations',
  // Emitted with { year } when another tab sends the user to a whole year on the
  // Graphs tab. Handled by SimpleTabs (switch to it) and GraphsScreen (show that
  // year).
  OPEN_GRAPHS_YEAR: 'navigate:graphsYear',
  // Emitted with { panel } (a name from SettingsScreen, e.g. 'import') when something
  // outside the Settings tab leads to one of its panels: a first step on the Operations
  // tab, the end of the first launch. Handled by SimpleTabs, which switches to the tab
  // and hands the panel on, so it opens even if the screen is not mounted yet.
  OPEN_SETTINGS_PANEL: 'navigate:settingsPanel',
  // Emitted when a first step leads to the month's plan. Handled by SimpleTabs only
  // (switch to the Budget tab, which has to be shown).
  OPEN_BUDGET: 'navigate:budget',
  // Emitted with the saved list whenever the exchange-rate charts are added,
  // edited, reordered or removed in Settings → Graphs, so the Graphs tab (which
  // stays mounted) redraws without a restart.
  EXCHANGE_RATE_CHARTS_CHANGED: 'exchangeRates:chartsChanged',
  // Emitted whenever a category hint is recorded or answered (see
  // notifications/categoryHints.js), so the operations list shows or drops the
  // strip of alternatives under a row without waiting for a reload.
  CATEGORY_HINTS_CHANGED: 'categoryHints:changed',
  // Emitted when the tour has been seen or turned down (services/tourState.js), so the
  // Operations tab stops offering it.
  TOUR_STATE_CHANGED: 'tour:stateChanged',
};
