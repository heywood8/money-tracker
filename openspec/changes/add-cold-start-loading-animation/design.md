# Design: Cold-start loading animation

## Context

`AppInitializer` currently returns `null` while `LocalizationContext.isLoading`
is true, deliberately, so the native splash stays up rather than flashing the
language-selection screen. That decision stands — this change only replaces the
blank render with a screen that continues the splash, and extends the window it
covers to include the first accounts/categories/operations reads.

## Decisions

### The screen is brand-navy, not themed

The loading screen paints `#00152b` — the navy behind the mark in the logo, and
the one brand navy (`BRAND.surface`) — in both themes, and the native splash
background is set to the same value. A themed loading screen would have to know
the resolved theme before `ThemeConfigContext` has read it from storage, which is
one of the very reads being waited on. A fixed brand surface removes that
ordering problem entirely.

The cost is real and accepted: a light-theme user dissolves from `#00152b` to
`#f8f8f8`. That transition gets 200 ms rather than 120 ms so it reads as a
dissolve and not as a flash.

### The whole timeline runs on the UI thread

The reason for the screen is that the JS thread is busy with SQLite reads. An
`Animated` timeline driven from JS would stutter exactly when those reads
resolve — the worst possible moment. The sequence is therefore built with
`react-native-reanimated` (already a dependency at 4.3.1).

That covers the animations, but not the *schedule*: a hold, a crouch and a
threshold expressed as `setTimeout` would collapse the moment the JS thread
blocked, which is the very case this screen exists for. So the entire timeline —
hold, hop, the idle loops, the slow-path caption — is handed to the UI thread at
mount as delayed animations (`withDelay`) on shared values. Nothing about the
motion waits on JS or on a React render.

JS timers survive in one place only: the hand-off after the data has landed. By
then the reads are done and the thread is free.

### The mark is layers that move, not a redrawing

The new Penny has no arms, so the motion is a body hop and a ponytail swing. The
mark (`PennyMark`) is drawn in two `react-native-svg` layers from the same shapes
as `PennyFace` — the ponytail behind, the coin in front — inside a hop layer. The
hop layer translates and squashes about the coin's lowest point; the ponytail
layer rotates about its base on the coin's rim. Both are animated view
transforms on the UI thread with a static `transformOrigin` (exactly three values:
React Native drops any other length). At rest every transform is the identity, so
the first frame is the same drawing as the native splash image.

Squash keeps volume: the width gives back half of what the height loses.

### The timeline

All in `COLD_START`, in ms from the start of the sequence:

| Phase | Time | What |
| --- | --- | --- |
| hold | 0-60 | motionless; the frame is the native splash's |
| crouch | 60-130 | she presses down (scaleY 0.92) |
| hop | 130-370 | 130 up and 110 down; a 60 ms stretch as she leaves the ground; the ponytail trails and is held back |
| landing | 370-520 | 50 ms squash, 100 ms recovery; the ponytail springs back past rest |
| settle | 370-870 | the spring has no fixed length; `tailSettle` waits until it is under half a degree |
| idle | 870- | a 3 dp bob and a ±6° ponytail sway, each repeating forever with a half-period of its own |

The idle waits for the spring because the sway is summed onto the tail's
rotation: starting it while the spring still rings would make the tail the
ringing plus a sway.

Three falling coins were tried first as the "money" motif and dropped: Penny is a
coin herself, and a stack beside a coin reads as clutter rather than a story.

### The hand-off needs no plan

When the data arrives, every pose value (hop, bob, squash, tail, sway) is sent
to rest over the length of the cross-fade, replacing whatever it was running —
the endless repeats and a hop still waiting to start included. That ride is
underneath the fade, so the screen never waits for a gesture to finish; the
fade is the exit. (An earlier design with falling coins needed a pure
`planWindDown` function for coins that could not be left in the air; with
nothing left that cannot be cut, it is gone.)

### The theme may not be known yet

`ThemeConfigContext` starts at `'system'` and reports the *device's* scheme
until the stored preference has been read, so a Light-theme user on a dark
device would briefly look like a dark-theme user. The context now exposes
`isThemeLoaded`, and the screen takes the longer, always-safe cross-fade until
that is true.

### "Cold start" is a module-level flag, not state

A `let played = false` at module scope in `ColdStartScreen.js`, flipped the
first time the screen mounts. Component state or a ref would replay the
animation on every remount; `AppState` transitions and tab switches must not
retrigger it. The flag lives for the lifetime of the JS runtime, which is
exactly the definition of "this launch".

### Readiness is the conjunction of the existing loading flags

`LocalizationContext.isLoading`, `AccountsDataContext.loading`,
`CategoriesContext.loading` and `OperationsDataContext.loading` already exist and
already start `true`. Readiness is their conjunction; no new signal, no timer, no
artificial minimum wait.

### Splash configuration

The top-level `splash` key with `resizeMode: 'contain'` scales the icon to the
screen width, so the mark on the splash and the mark on the loading screen are
different sizes and the seam is visible. The `expo-splash-screen` config plugin
pins it:

```json
["expo-splash-screen", {
  "image": "./assets/splash-icon.png",
  "imageWidth": 200,
  "backgroundColor": "#00152b"
}]
```

One background for both themes means no `dark` block and no change to
`userInterfaceStyle`.

`assets/splash-icon.png` is Penny alone on a transparent canvas, exported at
1024 px through the same square window of the logo artboard that `PennyMark`
draws through (`MARK_VIEWBOX`), so the two are one picture. Android 12+ shows the
icon inside a circle two thirds of its 288 dp canvas (192 dp), and the mark stays
inside it. The PNG is exported by hand; `brandAssets.test.js` checks where the
coin lands and its colours, so a drift fails a test.

### Layout

The mark is centred in the surface and nothing else shares its flow: the caption
is absolutely positioned 16 dp below the mark's box, so it cannot push the mark
off the position the splash left it in. The hop only ever moves the mark up,
away from the caption.

## Risks

- **Reduced motion.** Read through Reanimated's `useReducedMotion()`, which
  reports the setting as it was at app start and returns it synchronously — so
  the first frame already knows which path it is on, with no async read to race
  against. `AccessibilityInfo.isReduceMotionEnabled()` is a promise and would
  resolve after the first frames had already moved.
- **Very slow devices.** If the reads take longer than 1600 ms the mark simply
  idles. The spec adds a caption at that point rather than adding more motion,
  which would read as a progress bar that does not progress.
- **Needs a device.** Frame-0 alignment with the native splash, the Android 12+
  icon mask, and `transformOrigin` on the animated layers cannot be checked
  without a build.
