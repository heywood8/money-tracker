package expo.modules.pennyinstaller

import android.content.Context
import android.os.Build
import android.os.Bundle
import android.os.SystemClock
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.util.concurrent.ConcurrentHashMap
import java.util.concurrent.atomic.AtomicBoolean

// Penny's self-updater: installs a downloaded build of Penny through a PackageInstaller session,
// with no confirmation screen where Android allows it. See SelfUpdateInstaller for the rules.
class PennyInstallerModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  // Sessions committed from this runtime, each waiting on the first status Android reports.
  private val pending = ConcurrentHashMap<Int, Promise>()

  // Held while a session is being replaced and its APK copied in, so two taps cannot stage at
  // once. This is the only lock of our own: whether an older session is still around is asked
  // of PackageInstaller (see SelfUpdateInstaller.abandonOpenSessions), not remembered here. A
  // remembered session whose status was lost kept refusing every tap for minutes.
  private val staging = AtomicBoolean(false)

  // When this process committed each session (SystemClock.elapsedRealtime). Android's own
  // SessionInfo has no creation time before API 34, so this is what tells a session committed
  // moments ago, which a second tap must not abandon, from one that has been silent for long.
  // A session this process never committed (an earlier run's) is not in here and counts as old.
  private val committedAt = ConcurrentHashMap<Int, Long>()

  private fun isRecent(sessionId: Int): Boolean =
    committedAt[sessionId]?.let { SystemClock.elapsedRealtime() - it < RECENT_SESSION_MS } ?: false

  // The first status of a session settles its promise. Any later one (how Android's own
  // confirmation ended, a status after the JS side stopped waiting) goes out as an event.
  private val statusListener = InstallStatusListener { sessionId, status, message ->
    val body = statusBody(sessionId, status, message)
    if (status != "pending_user_action") committedAt.remove(sessionId)
    val waiting = pending.remove(sessionId)
    if (waiting != null) {
      waiting.resolve(body)
    } else {
      sendEvent(STATUS_EVENT, body)
    }
  }

  override fun definition() = ModuleDefinition {
    Name("PennyInstaller")

    Events(STATUS_EVENT)

    OnCreate {
      InstallStatusBus.register(statusListener)
    }

    OnDestroy {
      InstallStatusBus.unregister(statusListener)
      val abandoned = pending.values.toList()
      pending.clear()
      committedAt.clear()
      abandoned.forEach {
        it.reject(CodedException("ERR_INSTALLER_GONE", "The app reloaded before the install reported back", null))
      }
    }

    // What this device and build allow, read fresh on every call: the user can grant or revoke
    // "Install unknown apps" at any time. supportedAbis is the device's CPU ABIs, preferred
    // first, which the updater matches against the release's APK names.
    Function("getCapabilities") {
      val installer = SelfUpdateInstaller(context)
      mapOf(
        "sdkInt" to Build.VERSION.SDK_INT,
        "canRequestPackageInstalls" to installer.canRequestPackageInstalls(),
        "declaresSilentUpdatePermission" to installer.declaresSilentUpdatePermission(),
        "silentUpdate" to installer.canUpdateWithoutUserAction(),
        "supportedAbis" to Build.SUPPORTED_ABIS.toList(),
      )
    }

    // True when `install` would refuse: an install is being staged, or a session was committed
    // moments ago and may be installing. The JS side asks before it takes a backup, so a refused
    // tap does not cost one.
    Function("isInstallBusy") {
      staging.get() || SelfUpdateInstaller(context).openSessionIds().any { isRecent(it) }
    }

    // Resolves with { sessionId, status, message } once Android reports on the session:
    // "pending_user_action" when it showed the confirmation instead, a failure name ("conflict",
    // "blocked", ...) when it refused, "superseded" when a later install replaced this one
    // before Android answered. A silent update that succeeds kills this process before anything
    // resolves. Rejects only when the APK never reached Android.
    AsyncFunction("install") { fileUri: String, promise: Promise ->
      if (!staging.compareAndSet(false, true)) {
        throw CodedException("ERR_INSTALL_IN_PROGRESS", "An install is still being handed to Android", null)
      }
      try {
        val installer = SelfUpdateInstaller(context)
        val apk = try {
          installer.validate(fileUri)
        } catch (error: InstallValidationException) {
          throw CodedException(error.code, error.message, null)
        }
        // A session of ours that is still open at this point never ended: its status was lost
        // (the result activity could not start while Penny was in the background), or it is a
        // confirmation screen nobody sees any more. The user tapping Install again is the answer
        // to both, so it is replaced instead of refusing the tap, unless it was committed only
        // moments ago (RECENT_SESSION_MS): Android may be installing it right now.
        try {
          installer.abandonOpenSessions({ id -> isRecent(id) }) { id ->
            committedAt.remove(id)
            pending.remove(id)?.resolve(statusBody(id, "superseded", "A newer install replaced this one"))
          }
        } catch (error: OpenSessionException) {
          throw CodedException("ERR_INSTALL_IN_PROGRESS", error.message, null)
        }
        var sessionId: Int? = null
        try {
          val committed = installer.stageAndCommit(apk) { id ->
            sessionId = id
            pending[id] = promise
          }
          // Stamped at the commit, not at the creation: copying the APK in is not part of the grace.
          if (pending.containsKey(committed)) committedAt[committed] = SystemClock.elapsedRealtime()
        } catch (error: Exception) {
          sessionId?.let { pending.remove(it) }
          throw CodedException("ERR_INSTALL_STAGING_FAILED", "Could not hand the APK to Android: ${error.message}", error)
        }
      } finally {
        staging.set(false)
      }
    }
  }
}

private fun statusBody(sessionId: Int, status: String, message: String?) = Bundle().apply {
  putInt("sessionId", sessionId)
  putString("status", status)
  putString("message", message)
}

private const val STATUS_EVENT = "onInstallStatus"
// A session younger than this is not abandoned by a second tap; it is refused instead.
private const val RECENT_SESSION_MS = 5_000L
