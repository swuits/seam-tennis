import CoreGraphics
import CoreImage
import CoreText
import Foundation

/// The caption plate, drawn once per cut and laid over each frame. Matches caption.web.ts.
enum CaptionImage {
  private static let maxWidth = 0.86
  private static let pad = (x: 0.7, y: 0.45)
  private static let gap = 0.25

  static func make(_ caption: RenderPlan.Caption, style: RenderPlan.CaptionStyle, width: Int, height: Int) -> CIImage? {
    guard let ctx = CGContext(data: nil, width: width, height: height, bitsPerComponent: 8, bytesPerRow: 0,
                              space: CGColorSpace(name: CGColorSpace.sRGB)!, bitmapInfo: CGImageAlphaInfo.premultipliedLast.rawValue) else { return nil }
    let limit = Double(width) * maxWidth
    let ball = CGColor(srgbRed: 0xE1 / 255, green: 0xF5 / 255, blue: 0x3E / 255, alpha: 1)
    let white = CGColor(srgbRed: 1, green: 1, blue: 1, alpha: 1)
    let title = fitted(caption.title, .emphasizedSystem, style.titleSize, limit, ball)
    let detail = fitted(caption.detail, .system, style.detailSize, limit, white)

    let box = CGSize(width: max(title.width, detail.width) + title.size * pad.x * 2,
                     height: title.size * (1 + gap) + detail.size + title.size * pad.y * 2)
    // Core Graphics counts from the bottom.
    let top = Double(height) - style.centerY + box.height / 2
    let rect = CGRect(x: (Double(width) - box.width) / 2, y: top - box.height, width: box.width, height: box.height)
    ctx.setFillColor(CGColor(srgbRed: 11 / 255, green: 12 / 255, blue: 14 / 255, alpha: 0.78))
    ctx.addPath(CGPath(roundedRect: rect, cornerWidth: title.size * 0.4, cornerHeight: title.size * 0.4, transform: nil))
    ctx.fillPath()
    draw(title, in: ctx, width: width, middle: top - title.size * (pad.y + 0.5))
    draw(detail, in: ctx, width: width, middle: top - title.size * (pad.y + 1 + gap) - detail.size / 2)
    return ctx.makeImage().map { CIImage(cgImage: $0) }
  }

  private struct Line {
    let line: CTLine
    let font: CTFont
    let size: Double
    let width: Double
  }

  /// Long names shrink to fit instead of being cut off.
  private static func fitted(_ text: String, _ kind: CTFontUIFontType, _ size: Double, _ limit: Double, _ color: CGColor) -> Line {
    let full = line(text, kind, size, color)
    return full.width <= limit ? full : line(text, kind, size * limit / full.width, color)
  }

  private static func line(_ text: String, _ kind: CTFontUIFontType, _ size: Double, _ color: CGColor) -> Line {
    let font = CTFontCreateUIFontForLanguage(kind, size, nil) ?? CTFontCreateWithName("Helvetica" as CFString, size, nil)
    let attributes = [kCTFontAttributeName: font, kCTForegroundColorAttributeName: color] as CFDictionary
    let made = CTLineCreateWithAttributedString(CFAttributedStringCreate(nil, text as CFString, attributes)!)
    return Line(line: made, font: font, size: size, width: CTLineGetTypographicBounds(made, nil, nil, nil))
  }

  private static func draw(_ l: Line, in ctx: CGContext, width: Int, middle: Double) {
    ctx.textPosition = CGPoint(x: (Double(width) - l.width) / 2, y: middle - CTFontGetCapHeight(l.font) / 2)
    CTLineDraw(l.line, ctx)
  }
}
