import CoreGraphics
import Foundation

/// Mirrors `RenderPlan` in src/domain/exportPlan.ts, which decides everything about the content.
struct RenderPlan: Decodable {
  struct Focus: Decodable {
    let t: Double
    let x: Double
  }
  struct Caption: Decodable, Equatable {
    let title: String
    let detail: String
  }
  struct Cut: Decodable {
    let part: Int
    let from: Double
    let to: Double
    let focus: [Focus]
    let caption: Caption?
    var length: Double { to - from }
  }
  struct CaptionStyle: Decodable {
    let centerY: Double
    let titleSize: Double
    let detailSize: Double
  }
  enum Frame: String, Decodable { case fit, fill }

  let width: Int
  let height: Int
  let fps: Int
  let bitrate: Int
  let frame: Frame
  let captionStyle: CaptionStyle
  let duration: Double
  let cuts: [Cut]

  static func decode(_ json: String) throws -> RenderPlan {
    try JSONDecoder().decode(RenderPlan.self, from: Data(json.utf8))
  }

  /// Same as `focusAt` in exportPlan.ts.
  static func focus(_ path: [Focus], at t: Double) -> Double {
    guard let after = path.firstIndex(where: { $0.t >= t }) else { return path.last?.x ?? 0.5 }
    if after == 0 { return path[0].x }
    let (a, b) = (path[after - 1], path[after])
    return a.x + (b.x - a.x) * (t - a.t) / (b.t - a.t)
  }

  /// Same as `placeFrame` in exportPlan.ts. The rectangle is centred vertically, so it reads the
  /// same with the origin at the top or the bottom.
  func place(source: CGSize, focusX: Double) -> CGRect {
    let out = CGSize(width: width, height: height)
    let ratios = [out.width / source.width, out.height / source.height]
    let scale = frame == .fill ? ratios.max()! : ratios.min()!
    let size = CGSize(width: source.width * scale, height: source.height * scale)
    let x = size.width > out.width
      ? min(0, max(out.width - size.width, out.width / 2 - focusX * size.width))
      : (out.width - size.width) / 2
    return CGRect(x: x, y: (out.height - size.height) / 2, width: size.width, height: size.height)
  }
}

enum ExportError: LocalizedError {
  case badAddress(String)
  case missingPart(Int)
  case unreadable(Int, String?)
  case failed(String)
  case cancelled

  var errorDescription: String? {
    switch self {
    case .badAddress: return "The video could not be found on this phone."
    case .missingPart(let n): return "Video part \(n + 1) isn’t on this phone."
    case .unreadable(let n, let why): return "Video part \(n + 1) can’t be read" + (why.map { ": \($0)" } ?? ".")
    case .failed(let why): return "The video could not be made: \(why)"
    case .cancelled: return "Cancelled."
    }
  }
}
