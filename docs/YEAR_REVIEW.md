# Year in Review

A year of records as a story of up to eight cards, a coin the year is minted into, and
an album of all years.

## Where it is

- **Graphs, a whole year selected:** a card at the top. It plays that year and opens the
  album. This is the permanent place.
- **Operations, 26 December to 10 January:** a card under the quick-add form offers the
  year. Needs at least 10 records, and a first record ever no later than 20 December of
  that year: whoever joined after that has no year to look back on yet. Hiding it is
  remembered per year (`PREF_KEYS.YEAR_REVIEW_DISMISSED`), and the bar that follows leads
  to Graphs through `EVENTS.OPEN_GRAPHS_YEAR`.

There is no notification, on purpose: the offer waits in the app.

## Files

| File | What it does |
| --- | --- |
| `app/utils/yearReview.js` | Every figure and rule, as pure functions |
| `app/services/YearReviewDB.js` | The reads, grouped by day, category and currency |
| `app/hooks/useReviewText.js` | Figures into words: language, currency, "Hide balances" |
| `app/contexts/YearReviewContext.js` | What is open: a story, the album or nothing |
| `app/components/yearReview/` | What is on screen |
| `app/services/shareImage.js` | A view into a PNG and the share sheet |

## Rules to keep

- **The coin rewards keeping records, never money.** 12 months with records make it gold,
  6 or more silver, fewer copper.
- **A month without records is not a month without spending.** Its days are left out of
  the calendar, of the "days without spending" and of the daily average.
- **A year that cost more than it brought in is stated plainly:** the same colours, no red,
  no minus, no advice.
- **A card with nothing to say is left out** (`storyCards`): no label used three times, no
  label card.
- **Every character comes with the figures that earned it** (`characterOf`, first rule
  that fits wins).
- **Sums stay out of the shared picture** until the switch is turned on, each time, and
  there is no switch while balances are hidden.
- The running year opens on 26 December and its figures stay live through the 31st.
- Balance adjustments (shadow categories) are not counted at all. Operations kept out of
  the charts count as records but not as money. Other currencies are converted at today's
  rate, as on Graphs; those without a rate are named on the cover.

## Things that are easy to break

- The host is a view, not a `Modal`, because the share sheet is a window of its own and has
  to come up over it. So the host handles the back button, and `App.js` hides the app under
  it from screen readers.
- The picture is laid out at 360×640 and scaled down for the preview by a parent's
  transform. `makeImageFromView` photographs the inner view at its own size.
- With "Remove animations" on, or a screen reader running, the cards do not turn by
  themselves.
- The bar filling at the top is mounted anew for every card, with an animated value of its
  own, and the bar of a card already seen is its track painted over, nothing animated. One
  value for all the bars was set back to 0 at each turn, and on Android that 0 could still
  reach the bar just passed, which then stayed empty.
- Hermes has no `Intl.PluralRules`, so `pluralForm` (`app/utils/pluralUtils.js`) picks among the `_one`, `_few` and
  `_many` keys.
- The colours are the brand's and do not follow the theme (`palette.js`); only the album's
  page around the coins does.
