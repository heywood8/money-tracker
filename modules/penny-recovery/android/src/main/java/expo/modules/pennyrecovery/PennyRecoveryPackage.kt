package expo.modules.pennyrecovery

import android.app.Application
import android.content.Context
import com.facebook.react.ReactHost
import expo.modules.core.interfaces.ApplicationLifecycleListener
import expo.modules.core.interfaces.Package
import expo.modules.core.interfaces.ReactNativeHostHandler

// Found by Expo autolinking by its name (…Package.kt importing Package). Tells ScreenRecovery of
// the activities, from the start of the process, and of the exceptions that take React Native down.
class PennyRecoveryPackage : Package {
  override fun createApplicationLifecycleListeners(context: Context): List<ApplicationLifecycleListener> =
    listOf(
      object : ApplicationLifecycleListener {
        override fun onCreate(application: Application) {
          ScreenRecovery.watch(application)
        }
      },
    )

  override fun createReactNativeHostHandlers(context: Context): List<ReactNativeHostHandler> =
    listOf(
      object : ReactNativeHostHandler {
        override fun onDidCreateReactHost(context: Context, reactNativeHost: ReactHost) {
          ScreenRecovery.setHost(reactNativeHost)
        }

        // From SDK 59 on Expo closes the app unless a handler takes the exception, through
        // handleReactInstanceException: move this there then (docs/SCREEN_RECOVERY.md).
        override fun onReactInstanceException(useDeveloperSupport: Boolean, exception: Exception) {
          // A development build shows the exception on its red screen.
          if (!useDeveloperSupport) ScreenRecovery.onLost(exception)
        }
      },
    )
}
