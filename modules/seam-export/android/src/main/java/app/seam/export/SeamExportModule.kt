package app.seam.export

import android.net.Uri
import expo.modules.kotlin.Promise
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import java.io.File
import java.util.concurrent.ConcurrentHashMap

/** The app-facing side: starts, reports on and cancels a render. The work is in Exporter.kt. */
class SeamExportModule : Module() {
  private val running = ConcurrentHashMap<String, Exporter>()

  override fun definition() = ModuleDefinition {
    Name("SeamExport")
    Events("onProgress")

    AsyncFunction("render") { id: String, planJson: String, sources: Map<String, String>, output: String, promise: Promise ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val target = Uri.parse(output).path ?: throw IllegalArgumentException("The video could not be saved.")
      val exporter = Exporter(
        context = context,
        plan = RenderPlan.parse(planJson),
        sources = sources.entries.associate { (part, uri) -> part.toInt() to Uri.parse(uri) },
        output = File(target),
        onProgress = { fraction -> sendEvent("onProgress", mapOf("id" to id, "fraction" to fraction)) },
        onEnd = { error ->
          running.remove(id)
          if (error == null) promise.resolve(null) else promise.reject("ERR_SEAM_EXPORT", error.message ?: "The video could not be made.", error)
        }
      )
      running[id] = exporter
      exporter.start()
    }

    Function("cancel") { id: String ->
      running[id]?.cancel()
    }

    OnDestroy {
      running.values.forEach { it.cancel() }
    }
  }
}
