package local.finasta.kdf

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.functions.Coroutine
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.bouncycastle.crypto.generators.SCrypt

class FinastaKdfModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("FinastaKdf")

    AsyncFunction("derive") Coroutine { password: ByteArray, salt: ByteArray ->
      try {
        require(password.size in 1..1024 && salt.size == 16)
        withContext(Dispatchers.Default) {
          // Fixed format 2 costs. No cost comes from an imported header.
          SCrypt.generate(password, salt, 32768, 8, 3, 32)
        }
      } finally {
        password.fill(0)
      }
    }
  }
}
