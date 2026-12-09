# Tasks

## 1. Tokens and splash configuration
- [x] 1.1 Add a `COLD_START` timing group to `app/styles/designTokens.js` (hold 60, crouch 70, stretch 60, rise 130, fall 110, land squash 50, land recover 100, tail settle 500, bob half 700, sway half 520, dissolve 120, dissolve-to-light 200, caption threshold 1600, caption fade 200) — its own export, since `DURATION` is a flat scale of independent speeds
- [x] 1.2 Replace the top-level `splash` key in `app.config.js` with the `expo-splash-screen` plugin (`imageWidth: 200`, `backgroundColor: '#00152b'`)
- [x] 1.3 Export `assets/splash-icon.png` (Penny alone, transparent) through the same window `PennyMark` draws through, and keep it inside the Android 12+ icon mask
- [ ] 1.4 Verify on a device that the splash mark and the loading-screen mark are the same size and position (needs a build; not verifiable from here)

## 2. ColdStartScreen component
- [x] 2.1 Create `app/components/startup/ColdStartScreen.js` with the brand-navy surface and the centred 200 dp mark
- [x] 2.2 Create `PennyMark` and `pennyPose`: the ponytail and the coin as two layers, the hop layer squashing about the coin's lowest point and the ponytail layer swinging about its base
- [x] 2.3 Build the Reanimated timeline: hold, crouch, hop with a trailing ponytail, landing squash and spring, then an idle bob and sway that starts once the spring has settled
- [x] 2.4 Implement the module-level once-per-process flag
- [x] 2.5 Implement the hand-off: ease every pose value to rest under the cross-fade and replace the running repeats
- [x] 2.6 Implement the 1600 ms caption using an existing `i18n` key, positioned below the mark
- [x] 2.7 Implement the reduced-motion path (static mark at rest, dissolve only)

## 3. Wiring
- [x] 3.1 Consume `loading` from the accounts, categories and operations contexts plus `isLoading` from localization in `AppInitializer`
- [x] 3.2 Render `ColdStartScreen` instead of `null` while those are pending on the first launch
- [x] 3.3 Confirm no animation on background return, tab switch or any later read

## 4. Tests
- [x] 4.1 Component tests: renders on first mount, does not animate on a second mount, reduced-motion path, caption after the threshold
- [x] 4.2 `AppInitializer` tests: screen shows while any first read is pending and unmounts once all resolve
- [x] 4.3 Regression test: reads resolving inside the hold window produce no animated frame
- [x] 4.4 Asset tests: the PNGs' sizes, the navy, the safe zones, and where the splash coin lands and what colour it is against `PennyMark`

## 5. Ship
- [x] 5.1 `npx eslint . --ext .js,.jsx,.ts,.tsx --max-warnings 0` clean
- [x] 5.2 `npx jest --testPathIgnorePatterns=/node_modules/` green
- [ ] 5.3 Code review, then PR, then CI green
