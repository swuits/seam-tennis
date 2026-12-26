// Runs the phone's exporter on a Mac: main <plan.json> <output.mp4> <part0> [part1 …]
import Foundation

let args = CommandLine.arguments
guard args.count >= 4 else { fatalError("usage: main <plan.json> <output.mp4> <part0> [part1 …]") }
let plan = try RenderPlan.decode(String(contentsOfFile: args[1], encoding: .utf8))
let files = Dictionary(uniqueKeysWithValues: args[3...].enumerated().map { ($0.offset, URL(fileURLWithPath: $0.element)) })
let exporter = Exporter(plan: plan, files: files, output: URL(fileURLWithPath: args[2]))
if let after = ProcessInfo.processInfo.environment["CANCEL_AFTER"].flatMap(Double.init) {
  DispatchQueue.global().asyncAfter(deadline: .now() + after) { exporter.cancel() }
}
do {
  var last = 0.0
  try exporter.run { last = $0 }
  print("ok \(last)")
} catch {
  print("error \(error.localizedDescription)")
  exit(1)
}
