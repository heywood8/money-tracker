package expo.modules.pennyrecovery

import android.app.Activity
import android.app.Application
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import com.facebook.react.ReactActivity
import com.facebook.react.ReactHost
import com.facebook.react.bridge.ReactMarker
import com.facebook.react.bridge.ReactMarkerConstants

// Brings Penny back when React Native has taken the whole interface down.
//
// React Native does that on an exception nobody caught: a change to a view that is not there, an
// error in a press handler or in a native module. The app should then close, but Expo passes the
// exception to its handlers and leaves it at that (https://github.com/expo/expo/issues/41543, up
// to SDK 58). The window stayed, empty, until the user closed Penny.
//
// Now every activity is made anew once React Native is down, and brings a new React Native along,
// as when Penny is opened. Not in three cases:
//
// - The first seconds belong to expo-updates, which goes back from a bad update or closes Penny.
// - A second loss within a minute: starting again does not help, so the exception is thrown on,
//   which closes Penny.
// - Ten seconds later a window from before is still there: the same. An empty one must not stay.
//
// The exception itself is reported by Sentry's own handler (@sentry/react-native, expo-handler),
// the return by app/services/screenRecovery.js. See docs/SCREEN_RECOVERY.md.
internal object ScreenRecovery {
  // How long after the first content expo-updates still watches (its ErrorRecovery.kt).
  private const val UPDATES_WATCH_MS = 10_000L
  private const val AGAIN_SOON_MS = 60_000L
  // expo-updates takes up to five seconds to close the app, a restart one or two.
  private const val PATIENCE_MS = 10_000L

  private val main = Handler(Looper.getMainLooper())

  // Touched on the main thread only.
  private lateinit var host: ReactHost
  private val screens = mutableSetOf<Activity>()
  private var isGoingDown = false
  private var restartedAt: Long? = null

  @Volatile private var contentAppearedAt: Long? = null

  // What Penny came back from, for the JS that starts next.
  @Volatile private var cause: String? = null

  fun takeCause(): String? = cause.also { cause = null }

  fun setHost(host: ReactHost) {
    this.host = host
  }

  /** From the start of the process, so that no activity is missed. */
  fun watch(application: Application) {
    ReactMarker.addListener(object : ReactMarker.MarkerListener {
      override fun logMarker(name: ReactMarkerConstants, tag: String?, instanceKey: Int) {
        if (name != ReactMarkerConstants.CONTENT_APPEARED) return
        ReactMarker.removeListener(this)
        contentAppearedAt = SystemClock.uptimeMillis()
      }
    })
    application.registerActivityLifecycleCallbacks(object : Application.ActivityLifecycleCallbacks {
      override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) {
        if (activity is ReactActivity) screens += activity
      }

      override fun onActivityDestroyed(activity: Activity) {
        screens -= activity
      }

      override fun onActivityStarted(activity: Activity) {}
      override fun onActivityResumed(activity: Activity) {}
      override fun onActivityPaused(activity: Activity) {}
      override fun onActivityStopped(activity: Activity) {}
      override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) {}
    })
  }

  /** React Native is about to go down because of [exception]. On whatever thread that was thrown. */
  fun onLost(exception: Exception) {
    val isUpToUpdates = contentAppearedAt?.let { SystemClock.uptimeMillis() - it < UPDATES_WATCH_MS } ?: true
    main.post {
      // One fault often throws several times before React Native is down.
      if (isGoingDown) return@post
      val lost = openScreens()
      main.postDelayed({ if (isGoingDown || openScreens().any { it in lost }) throw exception }, PATIENCE_MS)
      if (isUpToUpdates) return@post
      val isSoonAgain = restartedAt?.let { SystemClock.uptimeMillis() - it < AGAIN_SOON_MS } ?: false
      if (isSoonAgain && lost.isNotEmpty()) throw exception
      isGoingDown = true
      // React Native is going down by itself. This waits until it is, on a thread of its own.
      host.destroy("Penny starts its interface again", exception) { main.post { restart(exception) } }
    }
  }

  // Not ReactHost.reload(): React Native has let go of the window by now, and would start without one.
  private fun restart(exception: Exception) {
    isGoingDown = false
    // Without a window (a widget or a bank notification woke Penny) there is nothing to fill. The
    // next one brings its own React Native.
    val open = openScreens()
    if (open.isEmpty()) return
    restartedAt = SystemClock.uptimeMillis()
    // The name of the class only: a message may quote what the user wrote.
    cause = exception.javaClass.name
    open.forEach { it.recreate() }
  }

  private fun openScreens() = screens.filterNot { it.isFinishing }
}
