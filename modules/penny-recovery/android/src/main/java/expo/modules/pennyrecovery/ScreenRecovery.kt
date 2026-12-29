package expo.modules.pennyrecovery

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.Process
import android.os.SystemClock
import com.facebook.react.bridge.ReactMarker
import com.facebook.react.bridge.ReactMarkerConstants

// Brings Penny back when React Native has taken the whole interface down.
//
// React Native does that on an exception nobody caught: a change to a view that is not there, an
// error in a press handler or in a native module. The app should then close, but Expo passes the
// exception to its handlers and leaves it at that (https://github.com/expo/expo/issues/41543, up
// to SDK 58). The window stayed, empty, until the user closed Penny.
//
// Now Penny starts anew in a new process, as if it had been closed and opened. The old process will
// not do for that: a save that was cut off half way keeps the database locked in it (expo-sqlite,
// up to SDK 57, never closes the connection), and Penny would look well and save nothing.
//
// Not in two cases:
//
// - The first seconds belong to expo-updates, which goes back from a bad update or closes Penny.
//   Penny starts anew only if there is still nothing to see when expo-updates has had its turn.
// - A second loss within a minute: starting anew does not help, so the exception is thrown on,
//   which closes Penny.
//
// The exception itself is reported by Sentry's own handler (@sentry/react-native, expo-handler),
// the return by app/services/screenRecovery.js. See docs/SCREEN_RECOVERY.md.
internal object ScreenRecovery {
  // How long after the first content expo-updates still watches (its ErrorRecovery.kt).
  private const val UPDATES_WATCH_MS = 10_000L
  // It waits up to five seconds for a new update, and then Penny has to start with one.
  private const val UPDATES_TURN_MS = 20_000L
  // Sentry writes its report to the disk on a thread of its own.
  private const val REPORT_MS = 1_000L
  private const val AGAIN_SOON_MS = 60_000L

  private val main = Handler(Looper.getMainLooper())
  private lateinit var app: Application

  // The windows there are, and those that can be seen. Touched on the main thread only.
  private var windows = 0
  private val visible = mutableSetOf<Activity>()

  // When a window first had something to show, when one last did, and when React Native last went
  // down. 0 until then.
  @Volatile private var firstContentAt = 0L
  @Volatile private var lastContentAt = 0L
  @Volatile private var lostAt = 0L

  // For the process that comes next: when Penny last started anew, and after what.
  private val memory by lazy { app.getSharedPreferences("penny_recovery", Context.MODE_PRIVATE) }

  /** What Penny came back from. Once: the next call returns null again. */
  fun takeCause(): String? =
    memory.getString("cause", null)?.also { memory.edit().remove("cause").apply() }

  /** From the start of the process, so that nothing is missed. */
  fun watch(application: Application) {
    app = application
    ReactMarker.addListener(object : ReactMarker.MarkerListener {
      override fun logMarker(name: ReactMarkerConstants, tag: String?, instanceKey: Int) {
        if (name != ReactMarkerConstants.CONTENT_APPEARED) return
        lastContentAt = SystemClock.uptimeMillis()
        if (firstContentAt == 0L) firstContentAt = lastContentAt
      }
    })
    application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
      override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
        windows += 1
      }

      override fun onActivityDestroyed(activity: Activity) {
        windows -= 1
      }

      override fun onActivityStarted(activity: Activity) {
        visible += activity
      }

      override fun onActivityStopped(activity: Activity) {
        visible -= activity
      }

      override fun onActivityResumed(activity: Activity) {}
      override fun onActivityPaused(activity: Activity) {}
      override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
    })
  }

  /** React Native is about to go down because of [exception]. On whatever thread that was thrown. */
  fun onLost(exception: Exception) {
    val now = SystemClock.uptimeMillis()
    lostAt = now
    val isUpToUpdates = firstContentAt == 0L || now - firstContentAt < UPDATES_WATCH_MS
    main.postDelayed(
      {
        // Content since then: Penny is back, by expo-updates or because the user has opened it
        // again. A later loss: expo-updates has tried once more, which gives it another turn.
        // Without a window there is no content to tell it by, and no page to stay empty either.
        val isSettled = lastContentAt >= now || lostAt > now || windows == 0
        if (!isUpToUpdates || !isSettled) startAnew(exception)
      },
      if (isUpToUpdates) UPDATES_TURN_MS else REPORT_MS,
    )
  }

  private fun startAnew(exception: Exception) {
    val launcher = app.packageManager.getLaunchIntentForPackage(app.packageName)?.component
    visible.find { it.componentName == launcher }?.let { window ->
      val now = SystemClock.elapsedRealtime()
      if (now - memory.getLong("at", -AGAIN_SOON_MS) in 0 until AGAIN_SOON_MS) throw exception
      // The name of the class only: a message may quote what the user wrote.
      memory.edit().putLong("at", now).putString("cause", exception.javaClass.name).commit()
      window.startActivity(Intent.makeRestartActivityTask(window.componentName))
    }
    // Out of sight that is all: Android starts Penny when the user comes back to it.
    Process.killProcess(Process.myPid())
  }
}
