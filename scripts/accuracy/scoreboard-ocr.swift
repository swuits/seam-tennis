import Foundation
import Vision
import AppKit

// Usage: swift scripts/accuracy/scoreboard-ocr.swift <dir of score-box crops>  → prints "<file>\t<line1> | <line2>" for each PNG, sorted.
let dir = CommandLine.arguments[1]
let files = try FileManager.default.contentsOfDirectory(atPath: dir).filter { $0.hasSuffix(".png") }.sorted()
for f in files {
    guard let img = NSImage(contentsOfFile: dir + "/" + f), let cg = img.cgImage(forProposedRect: nil, context: nil, hints: nil) else { continue }
    let req = VNRecognizeTextRequest()
    req.recognitionLevel = .accurate
    req.usesLanguageCorrection = false
    try? VNImageRequestHandler(cgImage: cg).perform([req])
    let obs = (req.results ?? []).sorted { $0.boundingBox.midY > $1.boundingBox.midY || ($0.boundingBox.midY == $1.boundingBox.midY && $0.boundingBox.minX < $1.boundingBox.minX) }
    let text = obs.compactMap { o -> String? in
        guard let c = o.topCandidates(1).first else { return nil }
        return "\(c.string)@\(String(format: "%.2f,%.2f", o.boundingBox.midX, o.boundingBox.midY))"
    }.joined(separator: " ; ")
    print("\(f)\t\(text)")
}
