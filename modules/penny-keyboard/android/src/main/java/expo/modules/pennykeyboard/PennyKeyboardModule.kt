package expo.modules.pennykeyboard

import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.View
import android.view.ViewTreeObserver
import android.view.WindowInsets
import androidx.annotation.RequiresApi
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val HEIGHT_CHANGE = "onHeightChange"

// Tells JS the keyboard's height whenever it changes while the keyboard is up. React Native's
// ReactRootView looks at the same insets on the same occasion, but on Android 11+ compares only
// whether the keyboard is visible, so a keyboard that grows sends nothing.
// See modules/penny-keyboard/index.js for the JS side.
class PennyKeyboardModule : Module() {
  private val mainHandler = Handler(Looper.getMainLooper())

  // The rest is touched on the main thread only.
  private var isObserving = false
  private var watchedView: View? = null
  private var lastHeight = 0
  private val layoutListener = ViewTreeObserver.OnGlobalLayoutListener {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) checkHeight()
  }

  override fun definition() = ModuleDefinition {
    Name("PennyKeyboard")

    Events(HEIGHT_CHANGE)

    OnStartObserving(HEIGHT_CHANGE) {
      mainHandler.post {
        isObserving = true
        watch()
      }
    }

    OnStopObserving(HEIGHT_CHANGE) {
      mainHandler.post {
        isObserving = false
        unwatch()
      }
    }

    // The activity may have been recreated, with another window.
    OnActivityEntersForeground {
      mainHandler.post { if (isObserving) watch() }
    }

    OnDestroy {
      mainHandler.post {
        isObserving = false
        unwatch()
      }
    }
  }

  // The activity's window, not the Modal's: the keyboard's insets reach it under a Modal too, and
  // it is where React Native measures.
  private fun watch() {
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return
    val view = appContext.currentActivity?.window?.decorView ?: return
    if (view !== watchedView) {
      unwatch()
      watchedView = view
      view.viewTreeObserver.addOnGlobalLayoutListener(layoutListener)
    }
    checkHeight()
  }

  private fun unwatch() {
    watchedView?.viewTreeObserver?.removeOnGlobalLayoutListener(layoutListener)
    watchedView = null
    lastHeight = 0
  }

  @RequiresApi(Build.VERSION_CODES.R)
  private fun checkHeight() {
    val view = watchedView ?: return
    val insets = view.rootWindowInsets ?: return
    val height = if (insets.isVisible(WindowInsets.Type.ime())) {
      insets.getInsets(WindowInsets.Type.ime()).bottom -
        insets.getInsets(WindowInsets.Type.systemBars()).bottom
    } else {
      0
    }
    if (height == lastHeight) return
    lastHeight = height
    // One that goes away is React Native's to report.
    if (height <= 0) return
    sendEvent(HEIGHT_CHANGE, mapOf("height" to height / view.resources.displayMetrics.density))
  }
}
