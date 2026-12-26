# First launch

Penny shows herself in about a minute, and what the user does meanwhile is their own first
data. The goal is not that they know the app when it is over, but that they have used it:
one purchase recorded, their real balance on the screen.

## Where it is

- **The first launch, and the launch after a database reset:** `OnboardingScreen`. After a
  reset it opens on the balances, with the story a step back: the user knows the app.
- **Settings → How Penny works:** the story again, over the whole app. It asks for nothing
  and keeps nothing. `TourHost` draws it, opened through `TourContext`.
- **Operations, for someone who had the app before the tour:** a card that offers it, once.
  It is the same card as the first steps, below, and leads to the same replay.
- **Operations, afterwards:** the "First steps" card, with whatever is still to be done
  (`useGettingStarted`). It waits while bank notifications are up for review: they take the
  place of the quick-add form, and approving one is a first record too. Over the sample data
  the card is the way to real books instead.

## The pages

| Page | What the user does | What it says |
| --- | --- | --- |
| Hello | Chooses to look or to skip; the language is in the corner | She remembers, so you don't have to. No sign-up, no ads, on this phone |
| Record | Types an amount and taps a category, or lets her show it | It takes seconds, and this one counts |
| Bank | Watches | Two notifications turn into records by themselves |
| Ahead | Rolls her along the month | She draws how it ends |
| Plan | Rolls her to set a limit | What is left to spend is counted for them |
| Balances | Types what is on the card and in cash | Roughly is fine |
| Finale | Opens the app | This year's coin, with the first of twelve dots lit |

## What is written, and when

Nothing at all until the user has chosen how to start (`services/firstRun.js`):

- **Start:** a card and a cash account with the balances as typed (none is needed), and the
  purchase from the Record page. The user gave the balance as it is now, after that
  purchase, so the account it was paid from is opened with that much more.
- **Try sample data:** `defaults/defaultAccounts.js` and `defaultOperations.js`.
- **I have a backup:** the same two accounts, empty, and then Settings → Import. The backup
  takes their place.

The categories are created in all three cases, in the language on the screen. All of it is one
transaction, together with the stored language, which is what marks the first launch as done:
after a failed write, or an app closed half way, the next try finds nothing and starts over.

## Who has seen it

`tour_state` in the preferences (`services/tourState.js`) is `seen` once the tour has been on
the screen, on the first launch or from the settings, to the end or not. It is `declined` when
someone who had the app before the tour has put its offer away. Without either the user is
offered the tour on Operations.

- The first versions with a tour left only `getting_started` behind. It counts as seen.
- The offer goes for good with the first look at the tour, wherever it was opened from, and
  with its cross. The tour itself stays in the settings.
- It is not there in a search, nor while the year's offer or the review deck is up, nor right
  after the year's offer has been put away.
- A restore keeps what this device knows, because the backup can be older than the tour. A
  device that knows nothing takes what the backup says.
- A reset forgets it with everything else, and opens the tour itself.

## Files

| File | What it does |
| --- | --- |
| `app/screens/OnboardingScreen.js` | The first launch: language, books, where to go next |
| `app/components/onboarding/Tour.js` | The pages, her way between them, the way out |
| `app/components/onboarding/*Stage.js` | What there is to do on a page |
| `app/components/onboarding/tourLayout.js` | Where everything is, in dp |
| `app/hooks/usePennyRoll.js` | Penny under a finger, for Ahead and Plan |
| `app/services/firstRun.js` | What is written |
| `app/services/tourState.js` | Whether the tour has been seen |
| `app/utils/tourFigures.js` | The example amounts, counted in cups of coffee |
| `app/utils/deviceLocale.js` | The phone's language and currency, as a first guess |
| `app/components/operations/GettingStartedCard.js` | The first steps, and the offer of the tour |

## Rules to keep

- **Records that are there already are never added to and never deleted** (`hasOwnBooks`). A
  restored backup can bring a first launch with it, because an old one has no language in
  it. The tour then only shows the app.
- **A replay writes nothing but that it was seen.** Whoever opens it has books, and their
  accounts, balances and records are none of its business. What is typed in it is an example.
- **An example never becomes a record.** It is marked "Example" on the screen, and only what
  the user has typed goes into the books.
- **No page has to be earned.** The button works before the page's own thing is done, it is
  only an outline until then. "Skip" leads to the balances, which can be left empty.
- **One message and one thing to do a page.** A new feature belongs in the first steps, or
  on its own screen, rather than on one more page.
- **It says only what the app does.** Bank notifications are read on the phone and only once
  they are turned on, so the page says "show me one" and not "I read them all".
- **It asks for no permission.** That is asked for where the feature is turned on, by
  someone who has just decided to.
- Examples are counted in cups of coffee, so that they make sense in dollars and in drams.
  Whatever adds up on the screen has to add up after rounding too (`planAmounts`).
- The example month is the current one and as long as it really is (`daysInMonth`). A forecast
  that ends on December 30 would not be believed.
- The colours are the brand's and the same in both themes, like the Year in Review's
  (`yearReview/palette.js`).

## Things that are easy to break

- **The hand-overs.** The tour starts and ends with her exactly where the native splash and
  `ColdStartScreen` draw her (`splashSpot`), so neither can be seen. `MARK_SIZE` and the
  splash image go together.
- **Nothing flows.** The pages do not scroll, and she rolls between fixed points, so
  `tourLayout` gives every piece its place before it is drawn. There are three rhythms, the
  tightest for a 360×640 phone with a button bar. A title is one or two lines, a text under
  it three; a longer translation is shrunk, so keep them short.
- **There is one Penny.** `TourPenny` draws her over all pages; a page only has a spot for
  her. A new page needs one in `spots`.
- **Two gestures on one drag.** On Ahead and Plan the panel takes it and the one that turns
  the pages waits (`blocksExternalGesture`). Around the panel a swipe still turns the page.
- **A reset is still running** when the first launch comes up. It looks at the tables, and
  writes to them, only once that is over (`whenResetIsOver` in `AccountsActionsContext`).
  Finding the old records then means that it has failed, and the user goes back to them.
- **`setLanguage` stores the language, `previewLanguage` does not.** During the first launch
  only the second may be used.
- With "Remove animations" on everything is in place at once, and she neither arrives nor
  goes home. The screenshots of CI are taken this way.
- The names of categories on the Record page are one word in every language
  (`tourCategories.js`): a chip has no room for two.

## Looking at it

It needs a fresh install or a reset, so on an emulator use `penny_maestro` and never
`penny_agent`, which holds real data; there "Settings → How Penny works" shows the story.
The Maestro flow photographs every page (`.maestro/flows/tour.yaml`). At its end it resets
the sample data and photographs the finale and the first steps as well
(`.maestro/take-screenshots.yaml`). That is with animations off. `.maestro/first-launch.yaml`
goes through the tour with them on, types, rolls and checks the books it leaves.
