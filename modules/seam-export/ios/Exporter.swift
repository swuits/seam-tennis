import AVFoundation
import CoreImage
import Foundation

/// Carries out a render plan with AVFoundation. No app code in here, so it also runs on a Mac:
/// see checks/run.sh.
final class Exporter {
  private static let sampleRate = 48_000
  private static let channels = 2
  private static let audioBitrate = 128_000
  private static let keyframeSec = 2
  /// Fades each cut's sound in and out, so joins don't click.
  private static let fadeSamples = 480
  private static let soundChunk = sampleRate / 4

  private let plan: RenderPlan
  private let files: [Int: URL]
  private let output: URL
  private let lock = NSLock()
  private var isCancelled = false
  /// No colour conversion while drawing: the decoder already delivers Rec. 709, which is what is written.
  /// Letting Core Image convert as well made every export look washed out.
  private let ci = CIContext(options: [.cacheIntermediates: false, .workingColorSpace: NSNull(), .outputColorSpace: NSNull()])

  init(plan: RenderPlan, files: [Int: URL], output: URL) {
    self.plan = plan
    self.files = files
    self.output = output
  }

  static func files(from sources: [String: String]) throws -> [Int: URL] {
    var out: [Int: URL] = [:]
    for (part, address) in sources {
      guard let index = Int(part), let url = URL(string: address) else { throw ExportError.badAddress(address) }
      out[index] = url
    }
    return out
  }

  func cancel() {
    lock.lock()
    isCancelled = true
    lock.unlock()
  }

  private func stopIfCancelled() throws {
    lock.lock()
    defer { lock.unlock() }
    if isCancelled { throw ExportError.cancelled }
  }

  /// Blocks until the file is written. Call it off the main thread.
  func run(progress: (Double) -> Void) throws {
    try? FileManager.default.removeItem(at: output)
    let writer = try AVAssetWriter(outputURL: output, fileType: .mp4)
    writer.shouldOptimizeForNetworkUse = true
    let video = AVAssetWriterInput(mediaType: .video, outputSettings: [
      AVVideoCodecKey: AVVideoCodecType.h264,
      AVVideoWidthKey: plan.width,
      AVVideoHeightKey: plan.height,
      AVVideoColorPropertiesKey: rec709,
      AVVideoCompressionPropertiesKey: [
        AVVideoAverageBitRateKey: plan.bitrate,
        AVVideoMaxKeyFrameIntervalKey: plan.fps * Self.keyframeSec,
        AVVideoProfileLevelKey: AVVideoProfileLevelH264HighAutoLevel,
      ],
    ])
    video.expectsMediaDataInRealTime = false
    let pixels = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: video, sourcePixelBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey as String: plan.width,
      kCVPixelBufferHeightKey as String: plan.height,
    ])
    let audio = AVAssetWriterInput(mediaType: .audio, outputSettings: [
      AVFormatIDKey: kAudioFormatMPEG4AAC,
      AVSampleRateKey: Self.sampleRate,
      AVNumberOfChannelsKey: Self.channels,
      AVEncoderBitRateKey: Self.audioBitrate,
    ])
    audio.expectsMediaDataInRealTime = false
    writer.add(video)
    writer.add(audio)
    guard writer.startWriting() else { throw failure(writer) }
    writer.startSession(atSourceTime: .zero)

    do {
      // The writer interleaves the tracks and makes either one wait for the other, so each needs its
      // own thread: feeding both from one loop can leave them waiting for each other for ever.
      var soundError: Error?
      let soundDone = DispatchGroup()
      DispatchQueue.global(qos: .userInitiated).async(group: soundDone) {
        do {
          try self.writeSound(to: audio, writer)
          audio.markAsFinished()
        } catch {
          soundError = error
          self.cancel()
        }
      }
      do {
        try writePicture(to: video, pixels, writer, progress: progress)
        video.markAsFinished()
      } catch {
        cancel()
        soundDone.wait()
        throw first(soundError, error)
      }
      soundDone.wait()
      if let soundError { throw soundError }
      let done = DispatchSemaphore(value: 0)
      writer.finishWriting { done.signal() }
      done.wait()
      guard writer.status == .completed else { throw failure(writer) }
    } catch {
      if writer.status == .writing { writer.cancelWriting() }
      try? FileManager.default.removeItem(at: output)
      throw error
    }
  }

  /// When one track fails the other is told to stop; report the failure, not the stopping.
  private func first(_ sound: Error?, _ picture: Error) -> Error {
    if case ExportError.cancelled = picture, let sound { return sound }
    return picture
  }

  private func failure(_ writer: AVAssetWriter) -> ExportError {
    .failed(writer.error?.localizedDescription ?? "the encoder stopped")
  }

  private func writePicture(to video: AVAssetWriterInput, _ pixels: AVAssetWriterInputPixelBufferAdaptor, _ writer: AVAssetWriter, progress: (Double) -> Void) throws {
    var frame = 0
    var start = 0.0
    for cut in plan.cuts {
      guard let url = files[cut.part] else { throw ExportError.missingPart(cut.part) }
      let picture = try FrameReader(asset: AVURLAsset(url: url), from: cut.from, to: cut.to, part: cut.part)
      let caption = cut.caption.flatMap { CaptionImage.make($0, style: plan.captionStyle, width: plan.width, height: plan.height) }
      let first = frame
      // Counted against the whole video, so rounding never adds up between cuts.
      let end = Int(((start + cut.length) * Double(plan.fps)).rounded())
      while frame < end {
        try autoreleasepool {
          try stopIfCancelled()
          let t = Double(frame - first) / Double(plan.fps)
          let image = compose(try picture.image(at: cut.from + t), caption: caption, focusX: RenderPlan.focus(cut.focus, at: t))
          guard let pool = pixels.pixelBufferPool else { throw failure(writer) }
          var buffer: CVPixelBuffer?
          CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
          guard let buffer else { throw ExportError.failed("out of memory") }
          ci.render(image, to: buffer, bounds: CGRect(x: 0, y: 0, width: plan.width, height: plan.height), colorSpace: nil)
          try wait(for: video, writer)
          guard pixels.append(buffer, withPresentationTime: CMTime(value: CMTimeValue(frame), timescale: CMTimeScale(plan.fps))) else { throw failure(writer) }
          progress(min(1, Double(frame) / Double(plan.fps) / max(plan.duration, 0.001)))
        }
        frame += 1
      }
      start += cut.length
    }
  }

  private func writeSound(to audio: AVAssetWriterInput, _ writer: AVAssetWriter) throws {
    var sample = 0
    var start = 0.0
    for cut in plan.cuts {
      guard let url = files[cut.part] else { throw ExportError.missingPart(cut.part) }
      let end = Int(((start + cut.length) * Double(Self.sampleRate)).rounded())
      let count = max(0, end - sample)
      let sound = try pcm(AVURLAsset(url: url, options: [AVURLAssetPreferPreciseDurationAndTimingKey: true]), cut: cut, count: count)
      for from in stride(from: 0, to: count, by: Self.soundChunk) {
        try autoreleasepool {
          try wait(for: audio, writer)
          guard audio.append(try soundBuffer(sound, from..<min(count, from + Self.soundChunk), at: sample + from)) else { throw failure(writer) }
        }
      }
      sample = end
      start += cut.length
    }
  }

  private func wait(for input: AVAssetWriterInput, _ writer: AVAssetWriter) throws {
    while !input.isReadyForMoreMediaData {
      try stopIfCancelled()
      guard writer.status == .writing else { throw failure(writer) }
      Thread.sleep(forTimeInterval: 0.002)
    }
  }

  private func compose(_ image: CIImage, caption: CIImage?, focusX: Double) -> CIImage {
    let rect = plan.place(source: image.extent.size, focusX: focusX)
    let bars = CIImage(color: CIColor(red: 11 / 255, green: 12 / 255, blue: 14 / 255)).cropped(to: CGRect(x: 0, y: 0, width: plan.width, height: plan.height))
    let placed = image
      .transformed(by: CGAffineTransform(translationX: -image.extent.minX, y: -image.extent.minY))
      .transformed(by: CGAffineTransform(scaleX: rect.width / image.extent.width, y: rect.height / image.extent.height), highQualityDownsample: true)
      .transformed(by: CGAffineTransform(translationX: rect.minX, y: rect.minY))
      .composited(over: bars)
    return caption?.composited(over: placed) ?? placed
  }

  // MARK: Sound

  /// The cut's sound at exactly the length asked for; silence wherever the recording has none.
  private func pcm(_ asset: AVAsset, cut: RenderPlan.Cut, count: Int) throws -> [Float] {
    let channels = Self.channels
    var out = [Float](repeating: 0, count: count * channels)
    guard let track = asset.tracks(withMediaType: .audio).first else { return out }
    let reader = try AVAssetReader(asset: asset)
    reader.timeRange = timeRange(cut.from, cut.to)
    let source = AVAssetReaderTrackOutput(track: track, outputSettings: [
      AVFormatIDKey: kAudioFormatLinearPCM, AVSampleRateKey: Self.sampleRate, AVNumberOfChannelsKey: channels,
      AVLinearPCMBitDepthKey: 32, AVLinearPCMIsFloatKey: true, AVLinearPCMIsNonInterleaved: false, AVLinearPCMIsBigEndianKey: false,
    ])
    guard reader.canAdd(source) else { return out }
    reader.add(source)
    guard reader.startReading() else { return out }
    while let buffer = source.copyNextSampleBuffer() {
      try stopIfCancelled()
      guard let block = CMSampleBufferGetDataBuffer(buffer) else { continue }
      var chunk = [Float](repeating: 0, count: CMBlockBufferGetDataLength(block) / MemoryLayout<Float>.size)
      CMBlockBufferCopyDataBytes(block, atOffset: 0, dataLength: chunk.count * MemoryLayout<Float>.size, destination: &chunk)
      let first = Int(((CMSampleBufferGetPresentationTimeStamp(buffer).seconds - cut.from) * Double(Self.sampleRate)).rounded()) * channels
      let begin = max(0, -first)
      let end = min(chunk.count, out.count - first)
      if begin < end { out.replaceSubrange((first + begin)..<(first + end), with: chunk[begin..<end]) }
    }
    let fade = min(Self.fadeSamples, count / 2)
    for i in 0..<fade {
      let gain = Float(i) / Float(fade)
      for c in 0..<channels {
        out[i * channels + c] *= gain
        out[(count - 1 - i) * channels + c] *= gain
      }
    }
    return out
  }

  private func soundBuffer(_ pcm: [Float], _ range: Range<Int>, at position: Int) throws -> CMSampleBuffer {
    let stride = Self.channels * MemoryLayout<Float>.size
    var layout = AudioStreamBasicDescription(
      mSampleRate: Double(Self.sampleRate), mFormatID: kAudioFormatLinearPCM, mFormatFlags: kAudioFormatFlagIsFloat | kAudioFormatFlagIsPacked,
      mBytesPerPacket: UInt32(stride), mFramesPerPacket: 1, mBytesPerFrame: UInt32(stride), mChannelsPerFrame: UInt32(Self.channels), mBitsPerChannel: 32, mReserved: 0)
    var format: CMAudioFormatDescription?
    CMAudioFormatDescriptionCreate(allocator: nil, asbd: &layout, layoutSize: 0, layout: nil, magicCookieSize: 0, magicCookie: nil, extensions: nil, formatDescriptionOut: &format)
    let bytes = range.count * stride
    var block: CMBlockBuffer?
    CMBlockBufferCreateWithMemoryBlock(allocator: nil, memoryBlock: nil, blockLength: bytes, blockAllocator: nil, customBlockSource: nil, offsetToData: 0,
                                       dataLength: bytes, flags: kCMBlockBufferAssureMemoryNowFlag, blockBufferOut: &block)
    guard let block, let format else { throw ExportError.failed("out of memory") }
    pcm.withUnsafeBytes { raw in
      _ = CMBlockBufferReplaceDataBytes(with: raw.baseAddress! + range.lowerBound * stride, blockBuffer: block, offsetIntoDestination: 0, dataLength: bytes)
    }
    var buffer: CMSampleBuffer?
    CMAudioSampleBufferCreateReadyWithPacketDescriptions(allocator: nil, dataBuffer: block, formatDescription: format, sampleCount: range.count,
                                                         presentationTimeStamp: CMTime(value: CMTimeValue(position), timescale: CMTimeScale(Self.sampleRate)),
                                                         packetDescriptions: nil, sampleBufferOut: &buffer)
    guard let buffer else { throw ExportError.failed("out of memory") }
    return buffer
  }
}

private let rec709 = [
  AVVideoColorPrimariesKey: AVVideoColorPrimaries_ITU_R_709_2,
  AVVideoTransferFunctionKey: AVVideoTransferFunction_ITU_R_709_2,
  AVVideoYCbCrMatrixKey: AVVideoYCbCrMatrix_ITU_R_709_2,
]

func timeRange(_ from: Double, _ to: Double) -> CMTimeRange {
  CMTimeRange(start: CMTime(seconds: from, preferredTimescale: 48_000), end: CMTime(seconds: to, preferredTimescale: 48_000))
}

/// Reads a part's pictures in order: for each moment, the newest frame that isn't after it.
private final class FrameReader {
  private let reader: AVAssetReader
  private let source: AVAssetReaderTrackOutput
  private let orientation: CGImagePropertyOrientation
  private let part: Int
  private var current: CMSampleBuffer?
  private var upcoming: CMSampleBuffer?

  init(asset: AVAsset, from: Double, to: Double, part: Int) throws {
    guard let track = asset.tracks(withMediaType: .video).first else { throw ExportError.unreadable(part, nil) }
    self.part = part
    reader = try AVAssetReader(asset: asset)
    reader.timeRange = timeRange(from, to)
    source = AVAssetReaderTrackOutput(track: track, outputSettings: [
      kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
      AVVideoColorPropertiesKey: rec709, // iPhones record HDR by default; this turns it into a normal picture
    ])
    source.alwaysCopiesSampleData = false
    // Phones store the picture sideways with a note saying how to turn it.
    let m = track.preferredTransform
    switch Int((atan2(m.b, m.a) * 180 / .pi).rounded()) {
    case 90: orientation = .right
    case 180, -180: orientation = .down
    case -90, 270: orientation = .left
    default: orientation = .up
    }
    guard reader.canAdd(source) else { throw ExportError.unreadable(part, nil) }
    reader.add(source)
    guard reader.startReading() else { throw ExportError.unreadable(part, reader.error.map { String(describing: $0) }) }
    upcoming = source.copyNextSampleBuffer()
  }

  deinit { reader.cancelReading() }

  func image(at t: Double) throws -> CIImage {
    let rounding = 0.002
    while let next = upcoming, current == nil || CMSampleBufferGetPresentationTimeStamp(next).seconds <= t + rounding {
      if CMSampleBufferGetImageBuffer(next) != nil { current = next }
      upcoming = source.copyNextSampleBuffer()
    }
    if reader.status == .failed { throw ExportError.unreadable(part, reader.error.map { String(describing: $0) }) }
    guard let current, let pixels = CMSampleBufferGetImageBuffer(current) else { throw ExportError.unreadable(part, reader.error.map { String(describing: $0) }) }
    return CIImage(cvPixelBuffer: pixels).oriented(orientation)
  }
}
