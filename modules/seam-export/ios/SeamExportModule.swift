import ExpoModulesCore

/// The app-facing side: starts, reports on and cancels a render. The work is in Exporter.swift.
public class SeamExportModule: Module {
  private let lock = NSLock()
  private var running: [String: Exporter] = [:]

  public func definition() -> ModuleDefinition {
    Name("SeamExport")
    Events("onProgress")

    AsyncFunction("render") { (id: String, planJson: String, sources: [String: String], output: String, promise: Promise) in
      do {
        let plan = try RenderPlan.decode(planJson)
        let files = try Exporter.files(from: sources)
        guard let target = URL(string: output) else { throw ExportError.badAddress(output) }
        let exporter = Exporter(plan: plan, files: files, output: target)
        self.set(id, exporter)
        DispatchQueue.global(qos: .userInitiated).async {
          defer { self.set(id, nil) }
          do {
            try exporter.run { fraction in self.sendEvent("onProgress", ["id": id, "fraction": fraction]) }
            promise.resolve(nil)
          } catch {
            promise.reject("ERR_SEAM_EXPORT", error.localizedDescription)
          }
        }
      } catch {
        promise.reject("ERR_SEAM_EXPORT", error.localizedDescription)
      }
    }

    Function("cancel") { (id: String) in
      self.lock.lock()
      defer { self.lock.unlock() }
      self.running[id]?.cancel()
    }
  }

  private func set(_ id: String, _ exporter: Exporter?) {
    lock.lock()
    defer { lock.unlock() }
    running[id] = exporter
  }
}
