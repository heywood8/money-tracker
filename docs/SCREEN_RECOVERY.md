# Coming back from a lost screen

An exception nobody caught takes Penny's whole interface down. Penny then starts anew by itself, in a new process, as if it had been closed and opened. `modules/penny-recovery` sees to it, in Kotlin.

## What it cures

React Native answers such an exception by going down, views and all, and leaves the rest to the app. Expo's part of the app passes the exception to its handlers and does nothing more ([expo#41543](https://github.com/expo/expo/issues/41543), up to SDK 58). Android sees no crash either. So the window stayed: a bare page in the colour of the background, until the user closed Penny.

What ends there:

- a change to a view that is not there (`docs/REANIMATED_PATCH.md` cures the one we know of)
- an error in JavaScript outside of rendering, in a press handler or a timer
- an exception on one of React Native's threads in a native module

What does not: an error while rendering (`ErrorBoundary` shows its page), a rejected promise, a crash in C++ (Android closes the app).

## What happens now

1. `PennyRecoveryPackage` hears of the exception from Expo (`onReactInstanceException`), like Sentry and `expo-updates`.
2. A second later, when Sentry has written its report to the phone, `ScreenRecovery` asks Android to open Penny and ends the process.
3. The JavaScript that starts in the new one asks for the cause (`takeCause()`) and reports the return.

The user sees the empty page for that second, then the splash screen, and lands on Operations. What was saved is there, what was being typed is not. A bank notification that comes in between is not lost: the listener takes it from the shade when Android binds it again (`plugins/withNotificationListener.js`).

**The process has to be a new one.** There are two ways to stay in the old one, and neither will do:

- `Activity.recreate()` brings the interface back, but a save that was cut off half way keeps the database locked for as long as the process lives. `expo-sqlite` means to close its connections when React Native goes down and closes none (up to SDK 57). Penny would look well and save nothing.
- `ReactHost.reload()` starts React Native without the window: it has let go of it by then.

## When it does not

| When | What happens | Why |
| --- | --- | --- |
| Until 10 seconds after the first content | `expo-updates` goes back to the update before, or closes Penny. Penny starts anew only if there is still nothing to see 20 seconds after the last loss | An update that breaks the start is its business |
| Again within a minute of starting anew | Penny closes | Starting anew does not help |
| Penny is not on the screen | The process ends, and nothing is shown | Android starts Penny when the user comes back to it |
| It never was: a bank notification or a widget woke it | `expo-updates` starts React Native again, or closes Penny | There is no page to stay empty |
| The settings of a widget are open, from the home screen | They close, and the widget has to be added again | Only the home screen can open them |
| In a development build | Nothing | The red screen shows the exception |

"Closes" is a crash like any other: Android and Google Play count it, and Penny opens as usual after it. A process that ends to start anew is not one.

## What Sentry gets

- **The exception**, as unhandled, whether Penny came back or not. Sentry's own handler reports it (`expo-handler` in `@sentry/react-native`, mechanism `expoReactHost`), or its JavaScript half when the error was in JavaScript (mechanism `onerror`).
- **"Screen lost and brought back"**, a warning from `app/services/screenRecovery.js`, with the class of the exception in the tag `lost_to`. Never the message: that may quote what the user wrote. An exception without this warning after it: Penny closed, or was not on the screen.

## Upgrading Expo

- **SDK 59 closes the app** over an exception that no handler takes ([expo#53500](https://github.com/expo/expo/pull/53500)), and asks the handlers through `handleReactInstanceException`. Move the code of `onReactInstanceException` there and return `true` where `ScreenRecovery` takes over, or Penny closes before it can come back.
- `ScreenRecovery` counts the seconds `expo-updates` watches for (`UPDATES_WATCH_MS`).

`__tests__/config/screenRecovery.test.js` fails when either changes, and when the module is no longer linked.

## Checking it

Jest runs none of the Kotlin, and no check of a pull request compiles it. Start the "Emulator Screenshots" workflow by hand on the branch, or the run after the merge is the first to.

That builds it and shows that Penny is as before, not that it comes back. What proved that was a build that throws on request, on emulators: `scripts/recovery-probe` and its workflow, in commit 4e938017.
