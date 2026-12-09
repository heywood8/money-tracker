# Proposal: Cold-start loading animation

## Why

On a cold start the app has nothing in memory: the language preference, accounts,
categories and the first page of operations are all read from SQLite before the
first useful frame can be drawn. Today `AppInitializer` renders `null` for that
whole window, so the user stares at the frozen native splash and then the app
appears with no transition at all. The gap is short — roughly half a second on a
warm device — but it is the first thing anyone sees, and right now it says
nothing about what the app is for.

## What Changes

- A cold-start loading screen that continues the native splash instead of
  replacing it: the Penny mark (the smiling coin with a ponytail) stays at the
  same size and position, then crouches and hops, lands with a light squash while
  her ponytail springs, and settles into a slow bob with a swaying ponytail for as
  long as the data takes.
- The hop and landing take 520 ms and the idle begins at 870 ms. The sequence is
  bounded by the data, not by a timer: it never starts if the reads finish inside
  the first 60 ms, and when they finish mid-sequence the pose eases back to rest
  underneath the cross-fade instead of the screen waiting for it.
- It runs on the first launch of the process only. Returning from the background,
  switching tabs and every later read show no animation at all.
- The screen is the brand navy (`#00152b`, the navy behind the mark in the logo)
  whatever theme the app is in, so the native splash and the loading screen are
  one continuous surface. The same navy is the adaptive launcher icon's
  background.
- The native splash moves from the deprecated top-level `splash` key to the
  `expo-splash-screen` config plugin, so the icon size can be pinned to the size
  the loading screen draws and the background can match it.
- Motion durations become tokens in `app/styles/designTokens.js` rather than
  numbers spread through a component.

## Capabilities

### New Capabilities

- `app-startup`: what the user sees between process launch and the first
  interactive frame.

## Impact

- `app/components/startup/ColdStartScreen.js` (new): the animated screen.
- `app/components/startup/PennyMark.js`, `app/components/startup/pennyPose.js`
  (new): the mark as separately moving layers, and its geometry and poses.
- `app/components/PennyFace.js`: exposes the ponytail and the coin as separate
  pieces so the screen can swing the tail about its base.
- `app/screens/AppInitializer.js`: renders the screen while the first reads are
  in flight instead of returning `null`; owns the once-per-process flag.
- `app/styles/designTokens.js`: adds the cold-start duration tokens.
- `app/styles/semanticColors.js`: `BRAND.surface`, the one brand navy.
- `app.config.js`: replaces the `splash` key with the `expo-splash-screen`
  plugin (`imageWidth: 200`, `backgroundColor: '#00152b'`).
- `assets/splash-icon.png`: Penny alone on a transparent canvas, rendered
  through the window the loading screen draws her through.
- `__tests__/components/ColdStartScreen.test.js` (new),
  `__tests__/screens/AppInitializer.test.js` (new/updated).

No database, schema or migration changes. No user-facing setting is added.
