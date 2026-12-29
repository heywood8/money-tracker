# The patch to Reanimated

`patches/react-native-reanimated@4.3.4.patch` (`patchedDependencies` in `package.json`, applied by `bun install`) keeps React and the animations from changing the views in the wrong order. Every place it touches is marked `Penny patch` in the C++.

## What it cures

The whole app went empty: a bare page in the colour of the background, for good, until Penny was closed and opened again. No crash.

The views are changed from two threads: by React from the JS thread, by the animations from the UI thread. On Android a change goes there in two steps: it is taken out of the tree, then put into the queue of the views. Nothing kept the threads in order between the two, so a change could overtake the one it builds on:

- **React overtakes an animation.** A panel slides away, and React removes it while the last step of the slide is still on its way. The step finds no view.
- **An animation overtakes React.** The tour leaves, and the end of an animation inside it is with the views before React has put the app beside it. The app's views find no place.

React Native answers a change to a view that is not there with an exception and takes the whole screen down. Expo drops that exception, so Android sees no crash. By now Penny comes back from it by itself (`docs/SCREEN_RECOVERY.md`), but on Operations, and without what was being typed: the patch is needed all the same.

It takes a coincidence of a few milliseconds. On CI's emulators the app came up empty in 6 of 184 restarts of its activity (Android does that after a new font size, say), and the screenshots run stopped several times in one week.

## What it does

The two threads wait for each other:

- **React waits** in the commit hook until the UI thread is through with the changes it has begun (`keepOrderWithUIThread`). Half a second at most: should the threads ever wait for each other in a circle, the app stutters instead of freezing.
- **The animations wait** from then until React's changes are with the views, at the end of the JS task (`isReactOnItsWay`). The UI thread does not stand still, it puts its changes off to the next frame. Reanimated has a pause of its own for this, but the report of an earlier change ended it too soon, and layout animations did not know it.
- **The last step of a layout animation** that ends in between goes along with React's changes. Reanimated forgets it otherwise, and the view stays where the step before had left it. With animations turned off in Android the last step is the only one, and the blocks of the Graphs tab stayed in their old places, over the link they should have made room for.

The price: a layout animation (`entering`, `exiting`, `layout`) that starts while React is busy begins when React is through with its task. On emulators the blocks of the Graphs tab moved the same with the patch and without it.

A version without waiting was built, measured and dropped. In it the changes of both threads stood in line for the views. The blocks moved hardly any better for it, and last steps were lost again.

## What it leaves

Both faults are there without the patch as well, and both are rare:

- **A layout animation thrown away.** One that starts right after the end of the one before, before the next frame, is forgotten together with it. The view keeps its old place until it is laid out again. In a model of the two threads: 19 of 10,800 moves, 70 of 10,900 without the patch. A line in `createLayoutAnimation` ended it there: `if (std::erase(finishedAnimationTags_, tag)) count = 1;`, after the count is taken. Not tried on Android, take it along when the patch is touched anyway.
- **A change of the window's size overtakes React.** React Native makes it from the UI thread, past the patch. The app is portrait only, so that leaves split screen and the moment Android restarts the activity. On emulators, with a delay of 100 ms put in, 1 of 164 restarts ended with the outermost view 0 wide (6 of 240 without the patch): everything is drawn, but a swipe moves nothing, and a screen reader finds nothing. It also takes along what React has on its way to the views, and React's next changes can get there first, which empties the screen. In the model, with a new size on every frame, that was 1 of 30,000 of React's changes at a phone's pace. With both threads busy without a pause and a new size in one frame of twenty, it was 1 in 80 to 170.

  It has most likely been seen once: 1 of 113 first launches on CI's emulators lost the screen as the tour gave way to the app, seconds after the emulator had booted and Android had restarted the activity. Changing the size all along did not bring it about again (21 launches). So early `expo-updates` closes Penny, later Penny comes back by itself. Should it turn up in Sentry from a release with the patch (`addViewAt: failed to insert view`), let React wait for such a change as well, with the lock of `performOperations`: in the model that left between a third and a tenth of the losses.

## Upgrading Reanimated

1. `bun patch react-native-reanimated`, carry over the places marked `Penny patch`, `bun patch --commit node_modules/react-native-reanimated`.
2. `__tests__/config/reanimated.test.js` fails when one of them is missing. Whether they still do their work only an emulator can tell: #2124 holds the workflow and the scripts that measured it (`panel-probe`). They put small delays into the library at the dangerous moments, open and close panels, and count the empty screens.
3. Shared element transitions are off. They have a layout animations proxy of their own (`LayoutAnimationsProxy_Experimental`), which the patch leaves as it is: look at it before turning them on.

The patch can go with a React Native that hands changes to the views on the UI thread alone (the flag `enableMountingCoordinatorPullModelAndroid`, off in 0.89). No Reanimated up to 4.9 cures the fault.
