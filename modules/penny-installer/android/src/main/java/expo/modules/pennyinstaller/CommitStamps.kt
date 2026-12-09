package expo.modules.pennyinstaller

import android.content.pm.PackageInstaller
import android.os.Build
import android.os.SystemClock
import java.util.concurrent.ConcurrentHashMap

// A session younger than this is not abandoned by a second tap on Install; the tap is refused
// instead. Best effort only: Android may still be verifying or installing a session after this
// (a big APK on a slow phone), and nothing reliable says so, so a very slow install can still be
// replaced by a tap made after the grace has run out.
internal const val RECENT_SESSION_MS = 5_000L

// When each session was committed, in SystemClock.elapsedRealtime. An object rather than a
// field of the module so it outlives the module: a JS reload (or an OTA bundle swap) re-creates
// the module in the same process, and the session it committed moments ago is still installing.
// Entries are removed when a terminal status arrives or the session is abandoned; one left over
// is harmless, since it is only ever read for sessions PackageInstaller still lists.
internal object CommitStamps {
  private val stamps = ConcurrentHashMap<Int, Long>()

  // At creation, before anything can report on the session, so a status that races the commit
  // already finds a stamp.
  fun stampCreated(sessionId: Int) {
    stamps[sessionId] = SystemClock.elapsedRealtime()
  }

  // At the commit, so copying the APK in is not counted against the grace. replace() writes only
  // when the entry is still there: a terminal status that already removed it is not undone.
  fun restampCommitted(sessionId: Int) {
    stamps.replace(sessionId, SystemClock.elapsedRealtime())
  }

  fun forget(sessionId: Int) {
    stamps.remove(sessionId)
  }

  // Our own stamp when this process committed the session. Otherwise (a previous process's
  // session) the creation time Android keeps, on API 30+ where it exists, and old when neither
  // is known. getCreatedMillis is wall-clock time, hence System.currentTimeMillis.
  fun isRecent(info: PackageInstaller.SessionInfo): Boolean {
    val stamp = stamps[info.sessionId]
    if (stamp != null) return SystemClock.elapsedRealtime() - stamp < RECENT_SESSION_MS
    if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) return false
    val created = info.createdMillis
    val age = System.currentTimeMillis() - created
    return created > 0 && age >= 0 && age < RECENT_SESSION_MS
  }
}
