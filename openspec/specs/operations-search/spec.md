# operations-search Specification

## Purpose
Lets the user find operations on the Operations screen by text and by facets
(period, category, type, account, amount, label), see what the found operations
add up to, and leave or reset a search without confusing the two.

## Requirements

### Requirement: Facet strip
While search is open, the screen SHALL show a horizontally scrollable strip of
facet chips directly under the search field, in this order: Period, Category,
Type, Account, Amount. A Label chip SHALL appear after them only while a label
filter is active. A facet with no value SHALL show the facet name; a facet with
a value SHALL show that value in the accent-tinted selected style and carry an
X that clears only that facet. A sideways drag anywhere on the strip, chips and
the gaps between them included, SHALL scroll the strip and SHALL NOT switch the
app's tab.

#### Scenario: Dragging the strip
- **WHEN** the user drags sideways across the facet strip
- **THEN** the strip scrolls and the Operations tab stays on screen

#### Scenario: Empty facets show their names
- **WHEN** the user opens search with no filters applied
- **THEN** the strip shows the chips Period, Category, Type, Account, Amount in that order, none selected

#### Scenario: Active facet shows its value
- **WHEN** the category filter holds the single category "Transport"
- **THEN** the Category chip reads "Transport" in the selected style

#### Scenario: Several values are summarised
- **WHEN** the account filter holds three accounts
- **THEN** the Account chip reads the first account's name followed by "+2"

#### Scenario: Clearing one facet
- **WHEN** the user taps the X on an active Period chip
- **THEN** the date range is cleared, every other filter and the search text are kept, and the chip returns to reading "Period"

#### Scenario: Label filter from "Find by"
- **WHEN** the user picks "Find by" a label from an operation's long-press menu and then opens search
- **THEN** a Label chip showing the label is present and its X clears it

### Requirement: Search does not survive a restart
The search text and every facet SHALL live only for the running app process.
A cold start SHALL begin with no text and no facets applied, whatever was
applied when the app was last closed. Leaving the app in the background without
the process being killed SHALL keep the search as it was.

#### Scenario: Cold start clears the search
- **WHEN** the user had text "taxi" and Period "Last month" applied and the app process is killed and started again
- **THEN** the Operations screen opens unfiltered with the plain resting pill

#### Scenario: Background keeps the search
- **WHEN** the user switches to another app with filters applied and comes back while the process is still alive
- **THEN** the same filters are still applied

### Requirement: One sheet per facet
Tapping a facet chip SHALL open a bottom sheet for that facet only. Changes made
in the sheet SHALL apply to the list immediately. The sheet SHALL offer a reset
for that facet and a primary button that closes the sheet and states the current
number of matching operations ("Show 14"); while the results are still
reloading the button SHALL read "Show" without a number. Closing the sheet by
back, by tapping outside it or by dragging it down SHALL keep the changes made.
In the Amount sheet a minimum above the maximum SHALL be swapped into order once
the user leaves the field or closes the sheet; "1,000" SHALL read as one
thousand and "12,50" as twelve and a half.

#### Scenario: Live count in the sheet
- **WHEN** the user selects "Expense" in the Type sheet and 14 operations match
- **THEN** the list behind the sheet is already filtered and the primary button reads "Show 14"

#### Scenario: Back closes only the sheet
- **WHEN** a facet sheet is open and the user presses system back
- **THEN** the sheet closes, the applied filters stay, and search stays open

### Requirement: Period presets
The Period sheet SHALL offer the presets "This month", "Last month", "Last 30
days" and "This year", computed from the device's local date, and a custom range
with independent from and to dates. When the applied range equals a preset for
the current date, the Period chip SHALL show the preset's name; otherwise it
SHALL show the formatted range in the app language, with the year when the
range is not entirely in the current year. When two presets give the same
range, the sheet SHALL mark both and the chip SHALL name "This month". Picking a
custom bound that crosses the other bound SHALL clear the other bound, leaving
an open-ended range.

#### Scenario: Last month preset
- **WHEN** today is 2026-12-09 and the user picks "Last month"
- **THEN** the date range becomes 2026-11-01 to 2026-11-30 and the chip reads "Last month"

#### Scenario: Last 30 days includes today
- **WHEN** today is 2026-12-09 and the user picks "Last 30 days"
- **THEN** the date range becomes 2026-11-10 to 2026-12-09

#### Scenario: Custom range
- **WHEN** the user sets a custom range from 2026-10-05 to 2026-10-20
- **THEN** the chip shows that range formatted in the app language

#### Scenario: Crossing bound opens the range
- **WHEN** the range is 2026-10-05 to 2026-10-20 and the user picks 2026-11-02 as the from date
- **THEN** the range becomes "from 2026-11-02" with no end date

#### Scenario: Preset range on a later day
- **WHEN** "This month" was applied in November and search is reopened on 2026-12-09 with the range still 2026-11-01 to 2026-11-30
- **THEN** the chip shows the formatted November range, not "This month"

### Requirement: Category and account facets use the shared grids
The Category sheet SHALL let the user pick several categories, with folders
navigable and selectable as a whole, using the app's standard category grid; the
Account sheet SHALL let the user pick several accounts using the app's standard
account grid. Selecting a folder SHALL match operations filed directly in the
folder or in any of its descendants. The Category sheet SHALL switch between
expense and income categories; it SHALL open on the side the Type facet names
when that facet holds exactly one of Expense or Income, otherwise on the side of
the first picked category, otherwise on Expense, and picks on both sides SHALL
be kept together. When the Type facet holds only Transfer, the Category sheet
SHALL explain that transfers have no categories in place of the grid.

#### Scenario: Selecting a folder
- **WHEN** the user selects the folder "Food" that contains "Groceries" and "Cafe"
- **THEN** operations in Food, Groceries and Cafe all match

#### Scenario: Picks kept across sides
- **WHEN** the user picks "Transport" on the Expense side and "Salary" on the Income side
- **THEN** both stay selected and operations in either category match

#### Scenario: Transfer-only type
- **WHEN** the Type facet holds only Transfer and the user opens the Category sheet
- **THEN** the sheet says transfers have no categories and shows no grid

#### Scenario: Account filter includes incoming transfers
- **WHEN** the account filter holds the account "Savings"
- **THEN** transfers into Savings from another account match

### Requirement: Result summary
While a search or any filter is active, a summary card SHALL appear at the top
of the results showing the number of matching operations and, per currency, the
total of matching expenses and the total of matching incomes. Amounts SHALL be
summed in exact decimal arithmetic, coloured with the app's expense and income
colours, and signed the way the day headers are: expense totals with a leading
minus, income totals with a leading plus. Transfers SHALL count toward the
number but not toward either total. Each operation's currency is the currency
of its account. When exactly one category is selected (or, with no category
selected, exactly one label) and no Period filter is applied, the card SHALL
also show the matching operations' totals for the last six months as bars, the
current month highlighted and a caption naming the six-month period; text,
Type, Account and Amount filters may be applied alongside and narrow what the
bars sum. While results reload after a change, the card SHALL keep showing the
last complete answer.

#### Scenario: Single currency
- **WHEN** 14 expenses in RUB totalling 6480 match and nothing else
- **THEN** the card reads 14 operations with an expense total of −6 480 ₽ and no income total

#### Scenario: Month bars for one category
- **WHEN** the only facet applied is the category "Transport", chosen either in the Category sheet or through "Find by"
- **THEN** the card shows six month bars for Transport with the current month highlighted

#### Scenario: Bars kept alongside other facets
- **WHEN** the category "Transport" and the Type "Expense" are applied
- **THEN** the card shows six month bars for the matching operations

#### Scenario: No bars under a Period filter
- **WHEN** the category "Transport" and a Period filter are applied
- **THEN** the card shows the count and totals without month bars

#### Scenario: No bars for a mixed search
- **WHEN** text "taxi" and a Period filter are applied, or two categories are selected
- **THEN** the card shows the count and totals without month bars

#### Scenario: Held during reload
- **WHEN** the user adds a facet and the results are still reloading
- **THEN** the card keeps the previous count and totals until the new answer is complete

#### Scenario: Several currencies
- **WHEN** matching expenses total 6480 RUB and 120 USD
- **THEN** the summary shows the RUB and the USD expense totals separately and does not convert either

#### Scenario: Transfers only counted
- **WHEN** 3 transfers and 2 expenses match
- **THEN** the count is 5 and the expense total covers only the 2 expenses

#### Scenario: No matches
- **WHEN** no operation matches
- **THEN** the summary reads 0 operations with no totals and the list shows its empty state

### Requirement: Exit and erase are distinct controls
In the open search field, exiting search SHALL be a back arrow at the left of
the field, and system back SHALL do the same. An X SHALL only ever erase: inside
the field it clears the text and is shown only while there is text; on a facet
chip it clears that facet; on the collapsed pill it clears everything. No
control labelled "Close" SHALL remain in search. Exiting SHALL never change the
filters.

#### Scenario: Exit keeps filters
- **WHEN** search is open with text "taxi" and a Period filter, and the user taps the back arrow
- **THEN** search closes, the list stays filtered, and the collapsed pill shows the applied filters

#### Scenario: Exit with nothing applied
- **WHEN** search is open with no text and no filters, and the user presses system back
- **THEN** search closes to the plain resting pill

#### Scenario: Clearing text
- **WHEN** the user taps the X inside the field while it holds "taxi"
- **THEN** the text is cleared, the facets are kept, and search stays open

### Requirement: Reset with undo
The summary card SHALL carry a "Reset" text button in its count row, styled less
prominently than any primary action and placed away from the back arrow. The
card SHALL have no other clear control of its own. Resetting from it, or
from the X on the collapsed pill, SHALL clear the text and every facet and SHALL
show a snackbar for the app's standard undo duration offering "Undo", which
restores the exact search state that was reset.

#### Scenario: Undo a reset
- **WHEN** the user taps "Reset" with text "taxi", Period "Last month" and Category "Transport" applied, then taps "Undo"
- **THEN** text, period and category are all restored and the list is filtered again

#### Scenario: Undo expires
- **WHEN** the user resets and does not tap "Undo" before the snackbar disappears
- **THEN** the reset stands

### Requirement: Collapsed pill shows applied filters
When search is closed while text or any facet is applied, the resting pill SHALL
use the accent tint and SHALL list the applied text and facet values in order,
truncated with an ellipsis when they do not fit, followed by an X that resets
everything (with undo). Tapping the pill outside the X SHALL reopen search with
the same state. When nothing is applied the pill SHALL show the plain "Search"
label.

#### Scenario: Collapsed with filters
- **WHEN** search is closed with text "taxi", Period "November" and Category "Transport"
- **THEN** the pill reads "taxi · November · Transport" with an X, in the accent tint

#### Scenario: Reopen from the pill
- **WHEN** the user taps the text of a filtered collapsed pill
- **THEN** search opens with the same text and facets

### Requirement: Background status shares the pill
A background job's status (today the Drive backup) SHALL take over the resting
pill only while that pill is plain, that is search is closed and nothing is
applied. Otherwise the status SHALL be shown as a snackbar carrying the same
text and the same cancel action, and the pill SHALL keep showing the applied
filters. When an undo snackbar is visible, it SHALL take precedence and the
status SHALL appear once the undo snackbar is gone.

#### Scenario: Status with no filters
- **WHEN** a Drive backup runs while search is closed and nothing is applied
- **THEN** the pill shows the backup status with a cancel action, as today

#### Scenario: Status with filters
- **WHEN** a Drive backup runs while the collapsed pill is listing applied filters
- **THEN** the pill keeps listing the filters and the backup status appears as a snackbar with a cancel action

#### Scenario: Cancel from the snackbar
- **WHEN** the user taps cancel on the status snackbar
- **THEN** the backup is cancelled exactly as cancelling from the pill does today

### Requirement: Accessibility
Every control in search SHALL be reachable by TalkBack with a role and a label
naming its action (exit search, clear text, clear a named facet, reset all,
undo). Facet chips SHALL expose their selected state. The summary card's count
SHALL be announced politely when it changes, and not again while the last answer
is held during a reload. Touch targets SHALL be at least 44 by
44 dp. Opening and leaving search SHALL animate: the pill's content crossfades
and the facet strip grows and shrinks with the list following it. Under the
system "Remove animations" setting, sheets, the pill and the strip SHALL change
state without animation.

#### Scenario: Facet chip announced
- **WHEN** TalkBack focuses an active Category chip reading "Transport"
- **THEN** it announces the facet, its value, that it is selected, and that it opens the category filter

#### Scenario: Reduced motion
- **WHEN** "Remove animations" is on and the user opens a facet sheet
- **THEN** the sheet appears in place without sliding
