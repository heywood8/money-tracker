# Bank Notification Processing

Turn incoming bank push notifications into Penny operations automatically.

This document describes the full design. **All rounds are now implemented** —
parser, storage/resolver, ingestion pipeline, and UI. The round breakdown below
is kept as a map of the implementation; each section lists the files involved.

## Motivation

Banking apps post each card transaction as an OS notification. Penny already has
a notification-listener foundation (see "Existing infrastructure" below) that can
read those notifications. Instead of the user re-entering every purchase by hand,
Penny can parse the notification and create the operation for them.

We start with the **PURCHASE** notification kind, using the Ameria "ARCA
transaction" template as the reference:

```
title: АРКА транзакции
text:  PURCHASE | 3,900.00 AMD | 4000***4242, | SAMPLE MERCHANT, AM | 28.06.2026 10:15 | BALANCE: 123,456.78 AMD
```

| Template field    | Example          | Becomes                                  |
| ----------------- | ---------------- | ---------------------------------------- |
| kind              | `PURCHASE`       | operation `type: 'expense'`              |
| amount            | `3,900.00`       | `amount: '3900.00'`                      |
| currency          | `AMD`            | used to validate/match the account       |
| card mask         | `4000***4242`    | bound to an **account**                  |
| merchant          | `SAMPLE MERCHANT`| bound to a **category**                  |
| country           | `AM`             | kept as context (label / future use)     |
| date + time       | `28.06.2026 10:15`| `date: '2026-06-28'`                     |
| balance           | `123,456.78 AMD` | **ignored**                              |

### Client-to-client transfers (`C2C`)

The same Ameria template also emits **C2C** notifications for transfers to
another person:

```
text: C2C | 19,200.00 AMD | 4000***4242, | TO: J. SAMPLEMAN | AMERIABANK API GATE, AM | 28.06.2026 16:23 | BALANCE: 112,233.44 AMD
```

C2C parses exactly like `PURCHASE` (also an `expense`), with two differences:

- The recipient segment carries a `TO:` / `FROM:` label, which is stripped so the
  counterparty name (`J. SAMPLEMAN`) becomes the `merchant`/description.
- **The category is never inferred and never learned.** A transfer to a friend
  can be for many different reasons (a loan, splitting a bill, a gift), so a
  single learned `merchant → category` rule would be wrong as often as right.
  C2C descriptors carry `requiresCategory: true`; they always land in the review
  queue with the category blank, and the user must pick one before saving. No
  merchant rule is stored, so the next transfer to the same person asks again.

### Charges that name nobody: the charge and its details

A direct debit (`DEBIT ACCOUNT`) always has the same counterparty, the bank's own
gateway. Who was paid is in a second notification from the same app:

```
title: Автоплатёж выполнен
text:  Ucom (абонент: 10000001) 4,000.00 AMD автоплатёж был успешно выполнен

title: АРКА транзакции
text:  DEBIT ACCOUNT | 4,000.00 AMD | 4000***4242, | AMERIABANK API GATE, AM | 02.01.2027 11:56 | BALANCE: 643,679.15 AMD
```

`app/services/notifications/chargeDetails.js` puts the two together. It knows no
provider and no wording of any bank:

- **Which charges.** Only *faceless* ones: an expense of a kind whose parser lists it in
  `kindLacksPayee`, or one parsed with no payee at all. A purchase that names its shop
  and a transfer to a person are never touched.
- **What is a pair.** The same app, amount and currency, posted within `PAIR_WINDOW_MS`
  (10 minutes), where the second notification is not a transaction itself. A parser's
  `isTransactionFormat` also names the transactions it leaves out (a hold, a credit).
- **The payee** is the text before the amount (`Ucom (абонент: 10000001)`), or after it
  when nothing is before. It is the key of the binding, so another subscriber number is
  another binding.
- **Details book nothing.** The charge is the one source of money, and a pair is always
  one operation.
- **It never guesses.** Two charges of one amount close together, with details that name
  different payees or with fewer details than charges, stay as they were: a card with
  no payee, a category picked by hand, nothing learned. The same message posted twice
  counts once.

A paired charge has the payee as its `merchant`, so bindings, names, category hints and
"don't bind to category" all work as for a shop: the first one is reviewed, the next ones
book on their own. `detailPayee` marks the pair and `statedMerchant` keeps what the charge
itself said (`pending_notifications.detail_payee` and `.merchant`, migration 0035).
`itemRequiresCategory(item)` is what to ask about a queued item; `kindRequiresCategory`
knows only the kind. A rejection is remembered by the stated merchant, and a booked
operation by the text of its charge as well (`rememberBookedOperation`), so both hold
whether or not the details are there when the bank posts the charge again.

**Either may come first.** The whole native window is searched, not only what is new. A
charge that was queued before its details came is looked at again on every pass
(`pairQueuedCharges`): its card takes the payee, or, if that payee is already bound, it is
booked and the card goes. A card being saved or rejected at that moment is left to the
user (`actOnRow`), and a charge the user added again is only named, never booked: it is
exempt from the duplicate check that would stop a second booking.

**When the guess reads wrong** ("С вашего счёта списано 4,000.00 AMD в пользу Ucom" gives
the words before the amount, the same for everyone), the user builds a template of the
type **Details** from that notification and marks the amount and the name. Such a template
(`type: 'detail'`) books nothing, and where one matches, guesses from other messages are
ignored. Unlike other templates it yields to the built-in parser: one marked loosely would
otherwise swallow the charges themselves.

### ATM cash withdrawals (`ATM CASH`) — transfers, not expenses

Ameria also emits an **ATM CASH** notification when the user withdraws cash:

```
text: ATM CASH | 200,000.00 AMD | 4000***4242, | ATM 100 EXAMPLES 10/1, AM | 01.07.2026 09:13 | BALANCE: 110,220.30 AMD
```

A withdrawal does not reduce net worth — the money moves from the card account
into physical cash — so it is booked as an operation `type: 'transfer'`, not an
expense. It therefore needs a **target account** (a "cash" account) instead of a
category:

- The parser maps `ATM CASH` to `type: 'transfer'` and flags the descriptor with
  `isTransfer: true` (see `TRANSFER_KINDS` / `kindIsTransfer` in
  `bankParsers/ameriabank.js`). The ATM location (`ATM 100 EXAMPLES 10/1`) becomes
  the operation's description.
- The destination is the account bound in the `BANK_NOTIFICATIONS_ATM_ACCOUNT`
  preference. **Bound on first sight:** the first ATM withdrawal lands in the
  review queue with a "To account" picker; saving it remembers the chosen account
  (and the card → source-account binding) so subsequent withdrawals auto-create a
  transfer silently.
- Auto-create fires only when the card resolves to a source account, a target cash
  account is bound, and the source is trusted (same learn-on-trust gate as
  purchases). Cross-currency withdrawals are converted at the current rate exactly
  like a manual multi-currency transfer (`amount` in source currency,
  `destinationAmount` in target currency, `exchangeRate` source→target); a missing
  rate routes to review instead of booking a wrong amount.

### Tinkoff / T-Bank (`com.idamob.tinkoff.android`) — a second bank, a new format

Tinkoff posts a different shape from Ameria's single pipe-delimited line: the
**merchant is the notification title** and the short Russian body carries the
kind, amount and account currency, followed by a balance line.

```
title: МегаФон
text:  Платеж на 1 000 ₽, счет RUB
       Баланс 39 000 ₽
```

| Template field    | Example        | Becomes                                  |
| ----------------- | -------------- | ---------------------------------------- |
| kind              | `Платеж`       | operation `type: 'expense'`              |
| amount            | `1 000`        | `amount: '1000'` (space grouping stripped) |
| account currency  | `счет RUB`     | `currency: 'RUB'` (account matching)     |
| merchant (title)  | `МегаФон`      | bound to a **category**                  |
| balance           | `Баланс 39 000 ₽` | **ignored**                           |

A second, newer template carries no merchant title and puts an *available*
balance (`Доступно`) on the same line as the transaction, separated by `. `:

```
text:  Пополнение на 123 456,85 ₽, счет RUB. Доступно 162 456,85 ₽
```

Here `Пополнение` maps to `income`, `amount` is `123456.85`, `currency` is `RUB`,
and the `Доступно 162 456,85 ₽` balance segment is stripped and ignored just like
`Баланс`.

The parser lives in `app/services/notifications/bankParsers/tinkoff.js` and is
registered in `bankParsers/index.js`. Key differences from the Ameria parser,
each driven by the format:

- **Merchant comes from the title**, not the body.
- **No card mask** in this format, so account resolution relies on the single
  currency-matching account. The currency is read from the explicit ISO code in
  `счет RUB` (an unambiguous account signal), falling back to the amount's ₽/$/€
  symbol when absent.
- **The balance line is stripped first** so `39 000 ₽` can never be read as the
  transaction amount. Both `Баланс` and `Доступно` are recognized as balance
  keywords, whether on their own line or trailing the transaction after `. `.
- **Russian numerics**: space thousands grouping (regular / non-breaking / narrow)
  and a comma decimal separator (`1 000,50`) are both normalized.
- **No date/time in the body**, so the ingestion layer falls back to the
  notification's post time.

Recognized kinds map to `expense` (`Покупка`, `Платеж`, `Оплата`, `Списание`) or
`income` (`Пополнение`, `Возврат`). Kinds needing their own layout or a target
account (`Перевод`, `Снятие`) are not yet handled — an unrecognized kind returns
`null` and the notification is skipped rather than mis-booked. Covered by
`__tests__/services/notifications/tinkoffParser.test.js`.

### Live auto-refresh

While the processing panel is open it re-runs the pipeline and reloads both the
review queue and the **Recent notifications** feed every 3 seconds
(`NotificationProcessingContentPanel`), so notifications captured while the panel
is visible surface on their own — no pull-to-refresh needed (that still works).
The refresh is silent (no spinner) and guarded so a slow run can't overlap the
next tick; pull-to-refresh keeps its own spinner. A newly-captured card fades and
slides into the feed (content-stable keys mean only genuinely new cards animate;
the initial batch appears at rest).

### Opening the panel never waits on ingestion

The feed paints from what is already on the device — the custom parse templates,
the review queue, and the native rolling window — and nothing else. The messages
arrived on the phone long ago and reading them back is a SharedPreferences
lookup, so showing them needs no network and no permission beyond the one
already granted.

The panel used to `await processBankNotifications()` before its first render,
which put three things the user never asked for behind the spinner: a
best-effort GPS fix (bounded at 8 s, taken once per run when the *attach
location* opt-in is on), a live exchange-rate lookup for every foreign-currency
charge that auto-creates, and a duplicate-check query per notification. On a
weak or captive connection those rate lookups dominate — two CDNs, 5 s timeout
each — and nothing on screen said why the feed was still loading. The pass now
starts *after* the first paint, and its results land through the same reload the
auto-refresh uses.

Two supporting changes keep it that way:

- A currency whose live lookup fails outright twice in a row goes straight to the
  bundled offline table for the next minute (`currency.js`), so an offline batch
  pays the two-CDN timeout a couple of times rather than once per item. Two
  failures, not one: a converted amount is written into an operation for good, so
  a single flaky request must not switch a whole batch onto snapshot rates.
- The slow phases are timed and written to the app log (Settings → Logs, `debug`
  level, `[perf]` prefix) by `app/services/perfTrace.js` — `notifications.panel-open`,
  `notifications.process` with its phase breakdown, `notifications.native-read`,
  `notifications.book`, `location.fix`, and `currency.rate`. Logging is
  threshold-gated (250 ms, and 3 s for a pass that found nothing to do) because
  the panel re-runs the pipeline every three seconds and a line per tick would
  evict the 500-entry log ring within the hour.

### Dismissing a review item is remembered

Dismissing a queued item used to only delete its `pending_notifications` row,
which left nothing to stop the next pass from queueing the same transaction
again. The seen-signature is keyed on the notification's **post time**, so a bank
that re-posts or updates a notification presents it to the pipeline as new — and
the signature list is a bounded rolling window, so an old entry eventually falls
off regardless. Either way, a rejected card came back.

`dismissPendingNotification` now records the transaction in
`dismissed_notifications` before deleting the queue row
(`app/services/DismissedNotificationsDB.js`), and ingestion loads those
fingerprints once per pass and drops a match **before** resolution — so a
rejected transaction is neither re-queued nor, once its bindings become
resolvable, auto-created behind the user's back.

The cost, stated plainly: two genuinely distinct charges the bank announced in
byte-identical words share one fingerprint, so a repeat within the retention
window is dropped rather than queued. Nothing in such a pair distinguishes them —
that is what byte-identical means — so no fingerprint could separate them either.
In practice both built-in parsers read a running balance (and Ameriabank a clock
time) out of the text, which differs between two charges; the exposure is a terser
source, mainly a user-defined template. The way back is **Re-add operation**
below.

That cost is why a rejection expires after **14 days**, enforced on read as well
as pruned on write. It only has to outlive the two rolling windows that can
re-present a notification — the native listener's 50 entries and the pipeline's
100 remembered signatures, both of which turn over in days on an active device. A
rejection that outlived them would start suppressing charges nobody would call a
repeat: the same subscription billed a month later reads exactly the same and is
a transaction the user does want queued.

### Re-adding an already-processed notification

Each already-processed notification stays visible in the **Recent notifications**
feed. A bank-parseable card there shows a **Re-add operation** action that
re-runs the parse → resolve → book pipeline for just that notification
(`reAddNotification` in `processBankNotifications.js`), bypassing the
seen-signature dedup and the learn-on-trust gate (the user is explicitly asking
for it). It creates the operation when it fully resolves, or enqueues it for
review otherwise — useful after deleting the original operation or dismissing a
review item by mistake. It also forgets any recorded rejection for that
transaction first: without that, the item would be re-added here and dropped
again by the very next automatic pass.

## Agreed design decisions

These were chosen up front and drive the architecture:

1. **Processing model — auto-create when fully matched.** If the card resolves to
   an account, the merchant resolves to a category, *and* a display-name (label)
   binding is set for that merchant, the operation is created silently and the user
   is told. Anything not fully matched goes to a review queue. (Balances trust
   against control.) Requiring the name too means a purchase whose merchant string
   the bank sends truncated to a length the user hasn't named yet surfaces for
   review — where the name is set — instead of being booked with the raw shop
   string.
2. **Card binding — field + learn-on-sight.** Accounts gain a `cardMask` field
   that can be set up front, *and* the first time an unknown card appears the user
   is asked which account it belongs to; the answer is written back to that field.
3. **Merchant binding — learn from first categorization.** When the user
   categorizes a merchant's first transaction, Penny remembers `merchant →
   category` and auto-applies it next time. Self-improving, zero setup. If the
   name field is left blank on that first save, the suggested name it showed (the
   shop name tidied from ALL CAPS, `GURMAN` → `Gurman`) is bound as the merchant's
   name too, so the next transaction can auto-create instead of asking again.

   **"Don't bind to category"** (off by default) opts a merchant out: the review
   card's checkbox books the chosen category for that one operation and marks the
   merchant's rule `skip_category` instead of learning it (migration 0031). A
   marked merchant resolves no category at all, not even a template's default, so
   every one of its notifications waits in the review queue. On those later cards
   the box shows ticked and locked; a tap explains the choice was saved and lives
   in Settings. Settings → Bindings lists the merchant under category bindings,
   where the mark can be removed or replaced by a category. Kinds that never learn
   a category (C2C, DEBIT ACCOUNT without its details) show the box ticked and locked too, with their
   own explanation.

   **Secondary labels.** A binding's name is its primary label, remembered for
   the merchant. The review card (expense/income) also takes secondary labels: a
   chip editor under the name, suggesting labels already in use. They are booked
   after the name on **that operation only** (`prependPrimaryLabel` in
   `app/utils/labelUtils.js`, which also drops one equal to the name) and are
   never learned: they describe the purchase, not the shop, so the merchant's
   next card starts empty and an auto-created operation carries the name alone.
   This is what "don't bind to category" merchants (a marketplace, a person) need:
   each of their notifications is reviewed by hand anyway, and the labels say what
   that one was. Save commits a label still being typed. Penny 0.312.0 briefly
   stored them on the rule (`secondary_labels`, migration 0032). Nothing reads
   that column now: the `clearSecondaryLabels` repair (`drizzle/dataRepairs.js`)
   empties it once and deletes the rules 0.312.0 created for the labels alone,
   and backups leave it out.

## Architecture

```
                    ┌─────────────────────────────┐
  Android OS  ───►  │ PennyNotificationListener     │  (native, already exists)
  notifications     │ records {title,text,pkg,time} │
                    └──────────────┬────────────────┘
                                   │ getRecentNotifications()
                                   ▼
                    ┌─────────────────────────────┐
                    │ Ingestion (foreground + background)│  ← round 3
                    └──────────────┬────────────────┘
                                   ▼
                    ┌─────────────────────────────┐
                    │ parseBankNotification()       │  ← round 1 (THIS ROUND)
                    │ pure: text → descriptor|null  │
                    └──────────────┬────────────────┘
                                   ▼
                    ┌─────────────────────────────┐
                    │ Resolver                      │  ← round 2
                    │ cardMask → account            │
                    │ merchant → category + name     │
                    └──────────────┬────────────────┘
                       fully matched │ unmatched
                          ▼          ▼
                  createOperation   pending review queue → user resolves,
                  (silent)          bindings learned, then createOperation
```

### Round 1 — Parser ✅

`app/services/notifications/parseBankNotification.js` (dispatcher) +
`app/services/notifications/bankParsers/` (per-app parsers).

**Parsing rules are grouped per source app.** Each banking app formats its
notifications differently, so each gets its own parser module registered against
its Android package name. Today only Ameriabank (`com.banqr.ameriabank`) is
supported — `bankParsers/ameriabank.js` holds the `PURCHASE` / `C2C` pipe-format
rules. Adding another bank is just another module in `bankParsers/`, registered
in `bankParsers/index.js`; nothing in the dispatcher changes.

`parseBankNotification(notification)` routes by `notification.packageName` to the
matching parser. When the package is unknown or missing (e.g. a manual paste),
it falls back to trying every registered parser — each returns `null` for formats
it doesn't handle, so the first that recognizes the text wins.

Each parser exposes a pure function:
`({ title, text, packageName, postTime }) → descriptor | null`.

```js
{
  kind: 'PURCHASE',
  type: 'expense',
  amount: '3900.00',   // normalized decimal string, grouping separators stripped
  currency: 'AMD',
  cardMask: '4000***4242',
  merchant: 'SAMPLE MERCHANT',
  country: 'AM',
  date: '2026-06-28',  // ISO, converted from DD.MM.YYYY
  time: '10:15',
  packageName: 'am.ameriabank.mobile',
  raw: '…original text…',
}
```

Key properties:

- **Pattern-based, not positional.** Each pipe segment is classified by shape
  (amount+currency, card mask, merchant, date/time, balance), so minor layout
  changes still parse and the `BALANCE:` segment is never mistaken for the amount.
- **Returns `null` for anything unrecognized**, so callers cheaply skip the flood
  of non-transaction notifications the listener also receives.
- **Extensible kinds.** A `KIND_TO_TYPE` table maps keywords to operation types;
  add `REFUND → income`, etc., without touching parsing logic.
- **No floats.** Amount stays a string end-to-end for the decimal currency layer.

Covered by `__tests__/services/notifications/parseBankNotification.test.js`
(canonical template, amount normalization, robustness, and rejection cases).

### Round 2 — Storage & resolver ✅

**Schema** (migration `drizzle/0010_bank_notifications.js`, schema in
`app/db/schema.js`):

- `accounts.cardMask TEXT NULL` — the card linked to this account.
- `notification_merchant_rules` — learned merchant → category rules:
  | column      | type    | notes                                   |
  | ----------- | ------- | --------------------------------------- |
  | `id`        | text PK | uuid                                    |
  | `merchant`  | text    | normalized merchant key (uppercased)    |
  | `packageName` | text NULL | scope rules per bank app when needed  |
  | `categoryId`| text FK | → categories.id                         |
  | `labelOverride` | text NULL | the merchant's name, its primary label (0011) |
  | `skipCategory` | integer | 1 = "don't bind to category" (0031)  |
  | `secondaryLabels` | text NULL | unused, always NULL (0032; see `clearSecondaryLabels`) |
  | `createdAt` / `updatedAt` | text | ISO timestamps             |
- `pending_notifications` — the review queue (parsed descriptor + best-effort
  account/category suggestions).
- `dismissed_notifications` — the rejection log (migration 0029). One row per
  transaction the user dismissed from the review queue, keyed by a `fingerprint`
  of the transaction the notification described (source app, kind, type, amount,
  currency, card mask, merchant, and the bank's own text) rather than of the
  notification's delivery. The date the item would be booked with is deliberately
  *not* in it: for a bank that sends no date, that date is derived from the very
  post time whose change is why the notification is being read again. Rows expire
  after 14 days and, like the pending queue, stay out of backups: this is local
  dedup state, not user data.

  > Alternative considered: store rules as a JSON blob in `appMetadata`. Rejected
  > — a real table gives indexed lookups and a clean "rules list" UI later.

  > **Migration note:** this project applies migrations through a custom path
  > (`app/services/db.js`), so adding a migration also requires updating
  > `isSchemaComplete` and `detectAppliedMigrations` there — done for 0010.

**DB services**: `app/services/NotificationRulesDB.js` (merchant-rule CRUD +
lookup) and `app/services/PendingNotificationsDB.js` (queue CRUD). Card lookups
live on `AccountsDB` (`getAccountByCardMask`, `setAccountCardMask`).

**Resolver** (`app/services/notifications/resolveNotification.js`):

- `resolveAccountId(descriptor)` — account whose `cardMask` matches; else a
  single currency-matching (non-hidden) account; else `null`.
- `resolveCategoryId(descriptor)` — learned `merchant` rule, else `null`.
- `resolveNotification(descriptor)` — both, plus a `fullyMatched` flag.

### Round 3 — Ingestion & pipeline ✅

`app/services/notifications/processBankNotifications.js`:

- `processBankNotifications()` reads `getRecentNotifications()`, de-dupes against
  a rolling set of signatures (`postTime + text hash`) persisted in preferences,
  parses + resolves each, drops anything the user has already rejected (see
  *Dismissing a review item is remembered*), and either `createOperation` (fully
  matched — account, category, and a name binding all resolved — description
  seeded with the learned label) or enqueues a pending item. Emits
  `RELOAD_ALL` when operations are created. No-op when disabled.
- `resolvePendingNotification(id, choices)` — creates the operation from a
  reviewed item and learns the card → account and merchant → category bindings.
  A merchant rule created by this save also takes the booked name (typed, or the
  tidied suggestion when the field was blank); an existing rule's name is left
  as it is.
- Triggered on app open and on every foreground transition via an `AppState`
  listener in `app/screens/AppInitializer.js`, and — when background alerts are
  on — from the periodic background task (below).
- The binding-card deck on the operations page
  (`app/hooks/usePendingOperationSuggestions.js`) re-reads the review queue on
  mount, on `RELOAD_ALL` / `OPERATION_CHANGED`, on pull-to-refresh, and on every
  return to the foreground. The last one is not redundant: a queue filled while
  the user was away is announced by a `RELOAD_ALL` this JS context never hears
  (the background task runs headless), and the foreground pass that follows stays
  silent because those notifications are already marked seen. Screens stay
  mounted for the whole session (`SimpleTabs`), so without the foreground re-read
  a queued card would never reach the operations page at all. It runs the
  pipeline rather than only re-reading, which joins the pass `AppInitializer`
  starts on the same transition (overlapping runs share one pass), and it
  reconciles the queue again before publishing: the pass reconciles at its
  *start*, so a row it then makes redundant (it auto-created the same
  transaction) would otherwise be shown as a card the next reconciling reload
  takes straight back off the screen.
- The deck is rendered **outside** the quick-add clip, as a sibling of it, and a
  queued card collapses the form rather than being laid over it. That is not a
  layout preference: a container inside the clip is a container the clip can
  shut, and once Reanimated has written a `maxHeight: 0` into it behind a
  stopped activity nothing React renders can clear it —
  `useAnimatedStyle` hands React an opaque object, so React never renders a
  literal `maxHeight` and its diff has nothing to undo. Six repairs were made
  inside that clip before the logs showed it (`clipHeight: 0` beside
  `deckHostHeight: 444` at every arrival: a content view measuring nothing while
  its own child measures the full card frame). Do not move the cards back in.
- The front card sizes to its **content**. It is laid out in normal flow (the
  cards behind it are anchored to its edges), bounded below by the quick-add
  form's height (`deckCardMinHeight`, floored at `MIN_CARD_HEIGHT`) so the list
  does not jump when the form comes back, and above by a share of the window
  (`deckCardMaxHeight`), past which only its body scrolls and Save stays in
  view. A frame pinned to the form's height used to clip the category chips
  whenever the form had not been measured yet and the card fell to the 260dp
  floor.
- The deck does not wait for the quick-add panel to be measured. With the panel
  setting off the form may never have reported a height, so the cards open with
  only their floor (`MIN_CARD_HEIGHT`) as a minimum, and `OperationsScreen`
  scrolls the list to the top the moment the queue becomes non-empty — whether
  a tapped alert, the foreground resync or a pull-to-refresh filled it. The `+`
  button stands down while cards are up, so a deck above the viewport would
  leave the user with neither.
- `[deck] on screen` reports the deck container's rect via `measureInWindow`.
  Read it together with `clipHeight`/`deckHostHeight` on the same line and never
  alone: `measureInWindow` reports a layout frame and cannot see `overflow:
  hidden`, so a clipped container reports a perfectly healthy rect while
  painting nothing.
- Tapped alerts reach the page through `useNotificationResponseRouter`
  (`app/hooks/`), mounted in `AppInitializer`. It queues a cold-start response
  until `SimpleTabs` is on screen (nothing is subscribed before then), re-reads
  the last response on every return to the foreground and routes a **Select**,
  **Change category** or body tap the listener did not deliver — once, keyed by
  press — and clears the response natively once routed. **Reject** and
  **Acknowledged** are never re-run from that re-check: they were performed
  headless when pressed.
- **Known limitation:** the native service keeps only the **last 50**
  notifications and is pull-only (no JS events). For lossless capture under
  bursty/backgrounded conditions, extend the Kotlin
  `PennyNotificationListenerService` to persist a durable queue (and optionally
  emit a JS event). The parser, resolver, and pipeline do not depend on this.

### Background processing

`app/services/notifications/backgroundBankTask.js` runs the *same*
`processBankNotifications()` pipeline while the app is backgrounded or closed —
including the silent auto-create path, so a fully-matched purchase is booked
without the app ever being opened. The task is defined at bundle load (imported
from `index.js`) so the OS can invoke it in a headless JS context, and registered
with Android WorkManager via `expo-background-task`.

Two gates govern it, and both must be on: bank processing itself, and
**Background alerts** (`BANK_NOTIFICATIONS_BACKGROUND_ALERTS`, default off) —
with the latter off the task is unregistered entirely and ingestion happens only
in the foreground.

Each run reports what it did, via two separate tray notifications (distinct
identifiers, so one never replaces the other, and a run that both books and
queues posts both):

| Alert | Posted when | Copy |
| ----- | ----------- | ---- |
| **Operations added** | the run auto-created operations (`summary.created > 0`) **and the app is not on screen** | one operation: title `amount · payee · category` (`To: <cash account>` for a transfer), body `account · balance <current balance>`; several: one `amount · payee — where it landed` line each |
| **Transactions to review** | the run queued new items (`summary.pending > 0`) | amount · payee, what resolved, and the field still missing |

The single-operation receipt is built for the collapsed row, which shows only
the title and the first body line. So the category shares the title with the
amount and payee, and the one body line is the account and what it holds now.
It carries no "added automatically" line and no date: every receipt is an
automatic booking from moments ago, so neither says anything, and a booking that
needs the user is announced by the review alert instead. The balance is left out
(the line shows just the account) while **Hide balances** is on, since a tray
row is readable from the lock screen; `addedAlertItems.js` withholds it before
the copy layer ever sees it.

Both are posted only from the background task: in the foreground the user is
already looking at the app, where `RELOAD_ALL` refreshes the lists instead.
Tapping either opens the Operations tab; only the review alert additionally
surfaces the suggestion deck.

**Status-bar icons.** Android draws a notification's small icon as an alpha mask
— every non-transparent pixel is painted flat white, colour discarded — so the
launcher icon (a mascot on a filled disc) arrived in the status bar as a
featureless white circle. Each alert now carries its own monochrome glyph:
banknote + clock for the review task, banknote + tick for the receipt. Which one
arrived is readable without pulling the shade down.

Android picks the small icon per notification, but expo-notifications exposes
only one app-wide icon: its config plugin writes the
`expo.modules.notifications.default_notification_icon` meta-data, and
`ExpoNotificationBuilder` reads that for every notification it builds. The
per-alert choice is therefore made natively. `plugins/withNotificationIcons.js`
declares a `NotificationsService` subclass at intent-filter priority 0 — expo's
own receiver sits at -1 and dispatch resolves through
`queryBroadcastReceivers().firstOrNull()`, so the app-level one wins — whose
builder overrides `icon` by reading the `route` value already carried in each
alert's payload. Nothing else is replaced: tap routing, the action buttons,
dismissal and scheduling are inherited, and a route the override does not
recognise falls back to the app-wide icon. The glyphs themselves are generated
by `scripts/generate-notification-icon.js` (Material Design Icons path data,
rendered to a PNG for the expo plugin and to vector drawables for the variants).

**The receipt is skipped under an open app.** A wakeup never *starts* while the
app is foregrounded — `expo-background-task`'s scheduler bails out and
re-enqueues — but it routinely *finishes* under one: a run released from Doze, or
one already in flight as the user launches the app, reports after the app is in
front of them. Opening the app also kicks off an ingestion of its own, so such a
wakeup is often reporting a booking the user just watched appear. The receipt
exists because an auto-create is invisible until the app is next opened, which is
exactly what is no longer true here: the booking emitted `RELOAD_ALL` into a live
app, so a tray row only repeats what the lists already hold.

`appForeground.js` reads `AppState.currentState` (a headless run reports
`'background'`; one whose app has come to the front reports `'active'`;
transitional `'inactive'` counts as backgrounded, so an uncertain state still
posts). It is read at *reporting* time, after the pipeline, since a run that
started backgrounded and ended foregrounded is the whole case.

The trade-off is deliberate: "app open" is taken as "the user can find the
operation", even when they are on another tab or the operations list is filtered.
The review alert is not skipped this way — a queued item is a task to come back
to, not a receipt for something already done, so it is worth a tray row either
way.

**One booking, one receipt.** The pipeline coalesces overlapping calls into a
single run and hands *every* caller the same summary, so a wakeup can find itself
reporting work another caller performed. That is not something to suppress — the
performer is often an app-open ingestion or a panel refresh, which post nothing
at all, so a wakeup that stayed quiet would lose the alert entirely. Instead each
alert is idempotent in what it puts in the tray:

- the review alert has a fixed identifier, so a repeat refreshes it in place;
- the receipt's identifier is derived from the ids of the operations it
  describes, so two wakeups handed the same run's summary land on one tray row.
  Receipts for *different* bookings still get different identifiers, preserving
  the never-erase-an-unread-notice property.

Wakeups do arrive together in practice — Doze holds them back and releases
several at once, often alongside the app-open ingestion — and before the receipt
was keyed this way, each of them posted its own copy of one purchase.

This keys *reporting*, not booking: two operations genuinely created for one
purchase carry different ids and rightly get their own receipts. Not
double-booking them is the ingestion pipeline's job (`findExistingOperation`).

**The "Acknowledged" button.** The receipt is a statement, not a task, so its one
useful reply is "seen" — the messenger *mark as read* gesture. It carries a
notification action (category `bank-operations-added`, action `acknowledge`)
declared with `opensAppToForeground: false`, so pressing it never launches the
app. The review alert deliberately has no such button: its items still need the
user.

**The "Change category" button.** A booking made without asking still *guessed*
its category from the merchant binding, and that guess is the part users most
often want to correct — which, before this button, meant opening the app, finding
the row in the list and tapping into it. The button (category
`bank-operations-added-category`, action `change-category`,
`opensAppToForeground: true`) carries the booked operation's id in the payload
(`operationId`) and lands the user on that operation's form with the category
picker already open.

It names one row, so it is offered only on a receipt about a single booking —
`recategorizableOperationId` in `backgroundBankTask.js` decides, and withholds it
for a batch (the collapsed row does not say which operation the button would
edit), for a transfer (no category to change — its counterpart is an account) and
for an operation whose id the pipeline did not record. Those receipts keep the
acknowledge-only set.

The press routes as a deep link, not as an answered button: `deliver` emits
`OPEN_OPERATION_CATEGORY` with the id, `SimpleTabs` switches to Operations, and
`OperationsScreen` reads the row with `getOperationById` — the loaded list holds
one window of dates, and a booking dated outside it is simply not there — then
renders `OperationModal` with `openCategoryPicker`. The modal waits for the form
to have loaded that operation before opening the picker: the picker is handed a
snapshot of `filteredCategories`, which is keyed on the loaded type, so opening a
frame early would show the previous operation's categories. A receipt that
somehow carries no id falls back to `OPEN_ADDED_OPERATIONS` (the operations list)
rather than swallowing the press.

**Shops that span several categories (category hints).** A merchant rule binds
a shop to one category, which is what lets a purchase book without asking. A
food-delivery app is groceries one day, a restaurant the next, fast food the day
after; unbinding it ("Don't bind to category") sends every purchase to review,
which is the chore the binding exists to avoid. So the rule keeps its default and
the booking goes ahead, and the shop's *other* habits are offered as a one-tap
switch (`app/services/notifications/categoryHints.js`):

- **Where the alternatives come from.** Nothing is configured. On each auto-create
  the pipeline reads the shop's history (`OperationsDB.getCategoryUsageForPayees`,
  the same label match the review card's source ranking uses) and keeps the
  categories other than the booked one used at least `HINT_MIN_USES` (2) times in
  the last `HINT_HISTORY_DAYS` (180), most used first, at most
  `MAX_HINT_ALTERNATIVES` (2). A shop that is always one thing gets none, and
  nothing changes for it. Each switch is itself history, so the hints sharpen
  with use. The merchant rule is never changed: an alternative moves that one
  operation, not the shop.
- **On the receipt.** Android shows at most three action buttons, so a receipt
  for a hinted booking carries "Acknowledged", the top alternative by name
  ("Restaurants"), and "Other…" (the "Change category" action under a title short
  enough to share the row). The middle button (`apply-suggested-category`,
  `opensAppToForeground: false`) moves the operation headless through the same
  response task as "Acknowledged" and "Reject" (`applySuggestedCategoryAction.js`),
  then clears the receipt; a failed move leaves it up with "Other…" still there.
  The button set's title is a category name, so each suggested category registers
  its own set (`bank-operations-added-suggest-<hash>`): Android reads the set when
  it builds the notification, and one shared set re-registered per post could
  hand a receipt another's title.
- **Under the row.** The operations list shows the alternatives (up to two) in a
  strip under the operation, "✕ Or maybe: [Restaurants] [Fast food]"
  (`CategoryHintRow`, state in `useCategoryHints`). A chip moves the operation
  through the operations context; ✕ keeps it. The strip has a fixed height that
  `OperationsList`'s `getItemLayout` adds for every row showing one, so date jumps
  still land exactly.
- **When a hint ends.** Picking an alternative, "Acknowledged" on the receipt or
  ✕ under the row answers it; so does moving the operation any other way (a row
  whose category is no longer the booked one shows no strip). Unanswered, it
  lapses after `HINT_TTL_MS` (3 days): it is a question about a purchase made
  moments ago, not a standing task. Hints are kept in one preference
  (`BANK_NOTIFICATIONS_CATEGORY_HINTS`), bounded and pruned on write, like the
  booked-operations registry.
- **When an alternative becomes the usual one (default-category offers).** Habits
  drift: a delivery app bound to Groceries can turn into mostly Restaurants, and
  then every purchase needs the same move. So when a hint is answered by a move
  (a chip under the row or the receipt's button, both through
  `categoryHints.settleMovedHint`), `defaultCategoryOffers.js` checks whether the
  category picked now leads the shop's operations of the last
  `DEFAULT_OFFER_HISTORY_DAYS` (90), with at least `DEFAULT_OFFER_MIN_USES` (3)
  uses and strictly more than the rule's category (the move just made counts).
  If so, the same strip under that row asks "✕ Always book as Restaurants?
  [✓ Make default]". "Make default" rebinds the shop's rule
  (`upsertMerchantRule`, the merchant and bank app the booking used, which every
  hint now records), so later purchases book there and the old default becomes
  one of the hints. ✕ keeps the rule and snoozes that same switch for that shop
  for `DEFAULT_OFFER_SNOOZE_MS` (90 days). No offer is made, and "Make default"
  changes nothing, once the rule no longer holds the category the operation was
  booked under (edited in the bindings since). An offer shows only while the
  operation still sits in the category picked, one per shop at a time, and lapses
  after `DEFAULT_OFFER_TTL_MS` (7 days). Offers and declines share one preference
  (`BANK_NOTIFICATIONS_DEFAULT_OFFERS`), announced with the hints'
  `CATEGORY_HINTS_CHANGED`. A move made in the operation form rather than from a
  hint leads to no offer.

Pressing an action button does **not** clear the notification on its own —
Android's auto-cancel only covers a tap on the body — so the dismissal is ours,
and it has to work with the app not running. Two paths cover the states:

| App state | Path |
| --------- | ---- |
| running | the response listener in `useNotificationResponseRouter` |
| backgrounded / killed | `acknowledgeTask.js`, run headless by expo-notifications (`registerTaskAsync`) |

Both may fire for a backgrounded-but-alive app; dismissing an already-dismissed
notification is a no-op. The router checks the acknowledge action *before* the
route matchers — the response still carries the added-operations route, and
treating it as a tap would yank the user into the app, defeating the button.
The task is defined at bundle load from `index.js` (the OS starts the headless
context before any screen mounts) and registered from `AppInitializer`.

Supporting modules: `addedAlertItems.js` / `pendingAlertItems.js` resolve
account and category names for a whole batch in one pass (the pipeline records
only ids on the booking path), and `notificationStrings.js` renders both alerts
in the user's language without a React tree.

**Cadence.** `MINIMUM_INTERVAL_MINUTES` is 1, so a purchase is picked up within a
minute rather than up to a quarter of an hour later. On Android 8+ that is taken
fairly literally: `expo-background-task` avoids WorkManager's periodic work there
(whose 15-minute floor would clamp it) and instead chains a one-shot request with
`setInitialDelay(interval)`, re-enqueueing after each run. Doze still stretches
wakeups on an idle device and the worker carries a `CONNECTED` network
constraint, so treat the interval as a ceiling. The cost — a wakeup a minute for
a run that is usually a no-op — is why the whole thing sits behind the
background-alerts opt-in.

Because the OS persists the registration (interval included) across restarts and
app updates, `registerBackgroundBankTaskAsync` records the interval it registered
with in `BANK_NOTIFICATIONS_TASK_INTERVAL` and re-registers on a mismatch —
otherwise a cadence change would reach fresh installs only.

Pushing each notification into a headless run from the native listener, instead
of this pull-based poll, would be both cheaper and faster; it is the natural next
step, and would also retire the rolling-window loss described above.

### Round 4 — UI ✅

- **Review queue** (`app/components/BankNotificationsContentPanel.js`, shown as a
  Settings subpanel): an enable toggle plus the pending list, each item with an
  account + category picker, Save and Dismiss. Saving calls
  `resolvePendingNotification`, which learns both bindings. Wired into
  `app/screens/SettingsScreen.js` as the `bankNotifications` subpanel.
- **Account editor** (`app/screens/AccountsScreen.js`): a "Card number" field,
  persisted through `AccountsActionsContext` → `AccountsDB`.
- **Settings**: a "Bank notifications" row opens the subpanel. (A standalone
  merchant-rules manager remains a future enhancement; rules are currently
  learned automatically and editable by re-categorizing.)

### App filters

The notification-processing subpanel is a set of four tabs
(`app/components/settings/NotificationPanel.js`), swiped between Telegram-style
or picked from the chip strip under the header: **Notifications** (the review
queue + the recent-notifications feed), **Bindings**, **Templates** and
**Filters**. A back-swipe on the first tab closes the subpanel and returns to the
settings list; on any other tab it returns to the first. The **Filters** tab
(`app/components/NotificationFiltersContentPanel.js`) groups:

- **Notification access** (grant/manage the OS listener permission) and the
  **Process bank notifications** toggle — moved here from the main page.
- **App filters** — a checkbox per app. Every app is shown by default; unchecking
  one hides its notifications from the feed.

`app/services/notifications/notificationFilters.js` backs this with two persisted
lists in `appMetadata`:

- `NOTIFICATION_FILTER_KNOWN` — every package seen, merged with the shipped
  defaults (`com.banq.ameriabank`, `com.android.systemui`,
  `org.telegram.messenger`) so the list is never empty and stays stable even as
  apps age out of the native rolling window.
- `NOTIFICATION_FILTER_HIDDEN` — packages the user unchecked. An app is visible
  iff it is not in this set, so new/unknown apps default to visible.

The filter is display-only: it curates the feed, while the auto-create path keeps
its own source allowlist (learn-on-trust) for safety.

## Safety hardening (from code review)

The money-writing path is guarded against several failure modes:

- **Currency gate** — auto-create requires the resolved account's currency to
  equal the notification's. A foreign-currency purchase on a bound card resolves
  the account but is routed to the review queue, never booked in the wrong
  currency.
- **Source allowlist (learn-on-trust)** — auto-create only fires for packages the
  user has previously resolved from the queue (`BANK_NOTIFICATIONS_PACKAGES`).
  An unknown or forged source can at most create a *pending* item the user must
  approve; it can never silently book money.
- **Never-null date** — `operations.date` is NOT NULL, so a missing/invalid date
  falls back to the notification's post-time date, then today — both in the
  pipeline and when resolving a pending item.
- **Concurrency guard** — overlapping `processBankNotifications` runs (foreground
  listener + panel) share a single in-flight run, so an operation can't be
  double-created.
- **Card single-ownership** — binding a card mask clears it from any other
  account, and lookups are deterministically ordered, so a card can't be
  mis-booked to an arbitrary account.
- **Amount/date parsing** — the parser handles both `1,234.56` and `1.234,56`
  decimal conventions and rejects impossible calendar dates.
- **Backup/restore** — `accounts.card_mask`, `accounts.auto_txn_rounding`, the
  learned `notification_merchant_rules` and the user-built
  `notification_templates` are included in JSON/CSV/SQLite backup and restore
  (the transient `pending_notifications` queue is intentionally not). A source
  that cannot carry them — "Import from Google Sheets", or a CSV written before
  the `[NOTIFICATION_MERCHANT_RULES]` / `[NOTIFICATION_TEMPLATES]` sections
  existed — leaves the live rules and templates untouched rather than clearing
  them: the restore only clears a table the backup actually carries.
- **i18n** — the new strings exist in all 11 locale files.

### Automatic-transaction rounding

Accounts have an optional `auto_txn_rounding` setting (10, 100, or 1000; null/0 =
off). When set, the amount of an operation **auto-created** from a notification is
rounded to the nearest multiple of the step, with ties rounded up — e.g. with step
100, `1216 → 1200` and `150 → 200`; with step 1000, `2500 → 3000`. Only the booked
`amount` (in the account currency) is rounded; on a currency mismatch the rounding
is applied to the converted amount while the preserved foreign `destination_amount`
keeps the original charged value. Rounding applies only to the silent auto-create
path — items resolved manually from the review queue are booked as-is.

## Operation mapping

```js
createOperation({
  type: descriptor.type,          // 'expense'
  amount: descriptor.amount,      // '3900.00'
  accountId: resolvedAccountId,   // from cardMask
  categoryId: resolvedCategoryId, // from merchant rule, or null
  date: descriptor.date,          // '2026-06-28'
  // The learned name (or the tidied merchant). A review save adds the card's
  // secondary labels after it, for that operation only.
  description: serializeLabels([name]),
  fromNotification: 'automatic',  // the bolt on its row; 'confirmed' from a review save
});
```

Currency is used to validate the resolved account (warn on mismatch), not stored
on the operation directly. Balance is ignored.

### The bolt

An operation made from a bank notification has a small bolt after its title, in the
accent colour (`NotificationBolt.js`), in the operations list and in the list under a
chart. There are two:

| Bolt | `fromNotification` | Column | When | To a screen reader |
|---|---|---|---|---|
| Filled | `'automatic'` | 2 | Penny booked it on its own | "Added automatically" |
| Hollow | `'confirmed'` | 1 | The user confirmed its review card: the first time a shop comes up, and every time for one that always asks | "From a bank notification" |

The first-launch tour shows the filled one, in gold.

- **It means how the record was made.** So every `createOperation` in
  `processBankNotifications.js` passes one of the two. One added again from the
  notification list and booked at once is automatic: the user picked nothing.
- **It stays with the record** (`operations.from_notification`): an edit keeps it, and
  both halves of a split have it. A repeated operation is the user's own and has none,
  and neither has a hand-typed one that a notification was matched to.
- **It is in every kind of backup and in Google Sheets.** A backup from before the
  column still has the pipeline's list of what it booked
  (`bank_notifications_booked_ops`), and a restore marks the operations by that.
- **Operations booked before the column** were marked from the same list by migration
  0034, as far back as it goes: 45 days, at most 500, without the cash withdrawals that
  had no merchant.
- **An older 1 can be either kind.** Migration 0034, Penny 0.350.0 and the backups made
  with it did not tell them apart, so their bolt is hollow: it is true of both. The
  one-off `markAutomaticOperations` repair (`drizzle/dataRepairs.js`) fills it where
  there is proof that Penny booked the operation on its own: its category is the one its
  shop's rule already held by then, and no rule of that shop has changed since. Cash
  withdrawals stay hollow.

### How a new row comes into the list

Both ways into the operations list are shown, so it is clear where a row came from. Each
new row has an *arrival* (`hooks/useArrivalClock.js`): a clock that everything drawing a
part of it reads, with all the timings in `ARRIVALS`. `ArrivingRow` makes room for the row,
brings it in and lets it glow, `NotificationBolt` pops its bolt in, and the day's total
counts up (`useRollingSums`). `OperationsList` only passes `arrivals` on.

- **A review card that is saved folds into its row** (`fold`). `useArrivals.foldCard`
  starts it. `NotificationBindingStack` keeps the saved card mounted over the deck,
  measures the row and hands both to `CardFold`; `FoldGap` closes the card's place at the
  same pace. The row keeps its content back until the card is on it, so every way out must
  end in `finishFold`. When the card cannot fold (the row is not drawn or is under the tab
  bar, the form that opens has never been measured), it just leaves.
- **What Penny booked on its own slides in** (`slide`), one row after another, oldest
  first; more than three come together. `useAutoBookedArrivals` holds such rows back from
  the list until the user is looking at it. New means booked after
  `LAST_SHOWN_AUTO_BOOKING`, which is stored, because most are booked with the app closed.
  With the list scrolled away or a form over it they are simply there and count as shown.
  A search shows them and leaves the mark alone.
- **With reduced motion** neither happens.
- **The placeholder and the saved operation are one row**: `rowKey` keeps its key in the
  list when the id changes. `resolvePendingNotification` announces `RELOAD_ALL` last, so
  the swap comes before the reload.
- `LayoutAnimation` moves nothing here: React Native has it switched off on Android under
  the New Architecture (`enableLayoutAnimationsOnAndroid`).

## Privacy

All processing is on-device, consistent with the existing listener (nothing
leaves the phone). The `raw` text is retained only transiently for auditing a
pending item and is not exported.

## Existing infrastructure (for reference)

- `plugins/withNotificationListener.js` — Expo config plugin that installs the
  Android `NotificationListenerService`, a bridge module, and its package. Stores
  the latest 50 notifications (`{title, text, packageName, postTime}`) in private
  SharedPreferences.
- `app/services/NotificationAccess.js` — JS wrapper: `isNotificationAccessEnabled()`,
  `getRecentNotifications()`, `openNotificationAccessSettings()`.
- `app/components/NotificationsContentPanel.js` — current in-app viewer of recent
  notifications.
