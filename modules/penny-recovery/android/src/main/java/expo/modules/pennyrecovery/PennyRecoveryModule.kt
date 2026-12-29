package expo.modules.pennyrecovery

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

// Lets the JS that starts after a recovery know that there was one. See ScreenRecovery for the
// recovery itself and modules/penny-recovery/index.js for the JS side.
class PennyRecoveryModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("PennyRecovery")

    // Once per recovery: the next call returns null again.
    Function("takeCause") {
      ScreenRecovery.takeCause()
    }
  }
}
