import AVFoundation
import ExpoModulesCore
import ImageIO

/**
 * Works beside expo-camera. An AVCaptureDevice is shared by the whole app, so this sets the frame
 * rate and exposure of the camera expo-camera already has open. When a format is set, the session
 * adopts it (its preset becomes inputPriority). If anything here fails, expo-camera keeps
 * recording with its own defaults.
 */
public class SeamCaptureModule: Module {
  private var observers: [NSObjectProtocol] = []

  public func definition() -> ModuleDefinition {
    Name("SeamCapture")

    Events("onThermalState", "onInterruption")

    OnStartObserving {
      self.observe()
    }

    OnStopObserving {
      self.stopObserving()
    }

    OnDestroy {
      self.stopObserving()
    }

    Function("thermalState") { () -> String in
      Self.thermalName(ProcessInfo.processInfo.thermalState)
    }

    /// Sizes the lens can film, each with its highest frame rate.
    Function("formats") { (lens: String) -> [[String: Double]] in
      guard let device = Self.device(lens) else {
        return []
      }
      return device.formats.map { format in
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        return ["width": Double(size.width), "height": Double(size.height), "maxFps": Self.maxFps(format)]
      }
    }

    /// Sets size and frame rate. Does nothing when they are already set.
    AsyncFunction("configure") { (lens: String, width: Int, height: Int, fps: Double) in
      let device = try Self.requireDevice(lens)
      let frame = CMTime(value: 1, timescale: CMTimeScale(fps))
      let size = CMVideoFormatDescriptionGetDimensions(device.activeFormat.formatDescription)
      if Int(size.width) == width, Int(size.height) == height, device.activeVideoMinFrameDuration == frame,
        device.activeVideoMaxFrameDuration == frame {
        return
      }
      guard let format = Self.bestFormat(device, width: width, height: height, fps: fps) else {
        throw FormatUnavailableException("\(width)x\(height) at \(Int(fps)) fps")
      }
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      device.activeFormat = format
      device.activeVideoMinFrameDuration = frame
      device.activeVideoMaxFrameDuration = frame
    }

    /// The camera's light meter, or nil when exposure can't be set on this lens.
    Function("meter") { (lens: String) -> [String: Double]? in
      guard let device = Self.device(lens), device.isExposureModeSupported(.custom) else {
        return nil
      }
      return [
        "iso": Double(device.iso),
        "duration": device.exposureDuration.seconds,
        "offset": Double(device.exposureTargetOffset),
        "minISO": Double(device.activeFormat.minISO),
        "maxISO": Double(device.activeFormat.maxISO),
        "minDuration": device.activeFormat.minExposureDuration.seconds
      ]
    }

    AsyncFunction("setExposure") { (lens: String, iso: Double, duration: Double) in
      let device = try Self.requireDevice(lens)
      guard device.isExposureModeSupported(.custom), iso.isFinite, duration.isFinite else {
        return
      }
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      let format = device.activeFormat
      // AVFoundation throws an uncatchable exception outside these ranges.
      let safeIso = min(max(Float(iso), format.minISO), format.maxISO)
      let longest = min(format.maxExposureDuration, device.activeVideoMaxFrameDuration)
      let wanted = CMTime(seconds: duration, preferredTimescale: 1_000_000_000)
      let safeDuration = max(min(wanted, longest), format.minExposureDuration)
      device.setExposureModeCustom(duration: safeDuration, iso: safeIso, completionHandler: nil)
    }

    /// Back to the phone's own automatic exposure.
    AsyncFunction("resetExposure") { (lens: String) in
      let device = try Self.requireDevice(lens)
      guard device.isExposureModeSupported(.continuousAutoExposure) else {
        return
      }
      try device.lockForConfiguration()
      defer { device.unlockForConfiguration() }
      device.exposureMode = .continuousAutoExposure
    }

    /// A photo as small grey pixels (base64, one byte each), then deletes it. For the framing check.
    AsyncFunction("greyPicture") { (uri: URL, maxSize: Int) -> [String: Any] in
      defer { try? FileManager.default.removeItem(at: uri) }
      let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true,
        kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: maxSize
      ]
      guard let source = CGImageSourceCreateWithURL(uri as CFURL, nil),
        let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary) else {
        throw PictureUnreadableException()
      }
      let width = image.width
      let height = image.height
      var pixels = [UInt8](repeating: 0, count: width * height)
      let drawn = pixels.withUnsafeMutableBytes { buffer -> Bool in
        guard let context = CGContext(
          data: buffer.baseAddress, width: width, height: height, bitsPerComponent: 8, bytesPerRow: width,
          space: CGColorSpaceCreateDeviceGray(), bitmapInfo: CGImageAlphaInfo.none.rawValue) else {
          return false
        }
        context.draw(image, in: CGRect(x: 0, y: 0, width: width, height: height))
        return true
      }
      guard drawn else {
        throw PictureUnreadableException()
      }
      return ["width": width, "height": height, "data": Data(pixels).base64EncodedString()]
    }
  }

  // MARK: - Camera

  private static func device(_ lens: String) -> AVCaptureDevice? {
    AVCaptureDevice.default(AVCaptureDevice.DeviceType(rawValue: lens), for: .video, position: .back)
  }

  private static func requireDevice(_ lens: String) throws -> AVCaptureDevice {
    guard let device = device(lens) else {
      throw LensUnavailableException(lens)
    }
    return device
  }

  private static func maxFps(_ format: AVCaptureDevice.Format) -> Double {
    format.videoSupportedFrameRateRanges.map(\.maxFrameRate).max() ?? 0
  }

  /// Several formats share a size. Prefer the widest view (so the court fits), then the one whose
  /// top frame rate is closest to what is asked, which usually means the better sensor mode.
  private static func bestFormat(_ device: AVCaptureDevice, width: Int, height: Int, fps: Double) -> AVCaptureDevice.Format? {
    let fullRange = kCVPixelFormatType_420YpCbCr8BiPlanarFullRange
    let videoRange = kCVPixelFormatType_420YpCbCr8BiPlanarVideoRange
    return device.formats
      .filter { format in
        let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
        let pixels = CMFormatDescriptionGetMediaSubType(format.formatDescription)
        return Int(size.width) == width && Int(size.height) == height && maxFps(format) >= fps
          && (pixels == fullRange || pixels == videoRange)
      }
      .sorted { a, b in
        if a.videoFieldOfView != b.videoFieldOfView {
          return a.videoFieldOfView > b.videoFieldOfView
        }
        return maxFps(a) < maxFps(b)
      }
      .first
  }

  // MARK: - Events

  private func observe() {
    guard observers.isEmpty else {
      return
    }
    let center = NotificationCenter.default
    observers = [
      center.addObserver(forName: ProcessInfo.thermalStateDidChangeNotification, object: nil, queue: .main) { [weak self] _ in
        self?.sendEvent("onThermalState", ["state": Self.thermalName(ProcessInfo.processInfo.thermalState)])
      },
      center.addObserver(forName: AVCaptureSession.wasInterruptedNotification, object: nil, queue: .main) { [weak self] note in
        let code = note.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int
        self?.sendEvent("onInterruption", ["active": true, "reason": Self.reasonName(code)])
      },
      center.addObserver(forName: AVCaptureSession.interruptionEndedNotification, object: nil, queue: .main) { [weak self] _ in
        self?.sendEvent("onInterruption", ["active": false, "reason": "none"])
      }
    ]
  }

  private func stopObserving() {
    observers.forEach(NotificationCenter.default.removeObserver)
    observers = []
  }

  private static func reasonName(_ code: Int?) -> String {
    switch code.flatMap(AVCaptureSession.InterruptionReason.init(rawValue:)) {
    case .videoDeviceNotAvailableDueToSystemPressure: return "heat"
    case .audioDeviceInUseByAnotherClient: return "call"
    case .videoDeviceInUseByAnotherClient, .videoDeviceNotAvailableWithMultipleForegroundApps: return "otherApp"
    case .videoDeviceNotAvailableInBackground: return "background"
    default: return "unknown"
    }
  }

  private static func thermalName(_ state: ProcessInfo.ThermalState) -> String {
    switch state {
    case .nominal: return "nominal"
    case .fair: return "fair"
    case .serious: return "serious"
    case .critical: return "critical"
    @unknown default: return "serious"
    }
  }
}

internal final class LensUnavailableException: GenericException<String> {
  override var reason: String {
    "This iPhone has no camera of type \(param)"
  }
}

internal final class FormatUnavailableException: GenericException<String> {
  override var reason: String {
    "This camera can't film \(param)"
  }
}

internal final class PictureUnreadableException: Exception {
  override var reason: String {
    "The picture for the framing check could not be read"
  }
}
