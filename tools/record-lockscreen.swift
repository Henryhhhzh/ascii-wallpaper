// Records the wallpaper's lock-screen mode (web/index.html?lockscreen) as a seamlessly looping
// HEVC video, one exact frame at a time.
//   swift tools/record-lockscreen.swift web out.mov            -> the whole loop
//   swift tools/record-lockscreen.swift web out.mov preview    -> PNGs of a few frames instead
import AppKit
import AVFoundation
import VideoToolbox
import WebKit

// matches Apple's own aerial videos, which the lock screen's player expects:
// 4K, 240 fps, 10-bit HEVC tagged as Rec. 709 / sRGB, a keyframe every second
let PIXEL_W = 3840
let PIXEL_H = 2160
let FPS = 240
let BITRATE = 14_000_000
// The lock screen speeds the aerial up and down by dropping frames, which needs the video
// split into HEVC "temporal layers": a base layer of 15 fps that plays on its own, with the
// rest layered on top. Without them it plays once, then goes black on later locks.
let BASE_LAYER_FPS = 15
// The lock screen resumes an aerial where it last stopped, assuming Apple's ~6 minute
// length; a shorter video freezes when it resumes past its end. So the loop is repeated
// until the video is at least this long.
let MIN_SECONDS = 361.0

let args = CommandLine.arguments
let webDir = URL(fileURLWithPath: args[1]).standardizedFileURL
let outURL = URL(fileURLWithPath: args[2])
let isPreview = args.count > 3

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

let scale = NSScreen.main!.backingScaleFactor
let pixelW = PIXEL_W
let pixelH = PIXEL_H
let pageFrame = NSRect(x: 0, y: 0, width: CGFloat(PIXEL_W) / scale, height: CGFloat(PIXEL_H) / scale)

let window = NSWindow(contentRect: pageFrame, styleMask: .borderless, backing: .buffered, defer: false)
window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) - 1)
let webView = WKWebView(frame: pageFrame)
window.contentView = webView
window.orderBack(nil)

func snapshot(_ done: @escaping (CGImage) -> Void) {
  webView.takeSnapshot(with: WKSnapshotConfiguration()) { image, error in
    guard let image, let cg = image.cgImage(forProposedRect: nil, context: nil, hints: nil) else {
      fatalError("snapshot failed: \(String(describing: error))")
    }
    done(cg)
  }
}

func render(at seconds: Double, _ done: @escaping (CGImage) -> Void) {
  webView.evaluateJavaScript("renderAt(\(seconds))") { _, error in
    if let error { fatalError("renderAt failed: \(error)") }
    snapshot(done)
  }
}

func savePNG(_ image: CGImage, _ url: URL) {
  let dest = CGImageDestinationCreateWithURL(url as CFURL, "public.png" as CFString, 1, nil)!
  CGImageDestinationAddImage(dest, image, nil)
  CGImageDestinationFinalize(dest)
}

func preview(loop: Double) {
  let times = [0, loop / 2, loop]
  func next(_ i: Int) {
    if i == times.count { exit(0) }
    render(at: times[i]) { image in
      savePNG(image, outURL.deletingPathExtension().appendingPathExtension("\(i).png"))
      next(i + 1)
    }
  }
  next(0)
}

// copies the one-loop video end to end until it's at least MIN_SECONDS long (no re-encoding)
func repeatLoop(from loopURL: URL) {
  let loopAsset = AVURLAsset(url: loopURL)
  let track = loopAsset.tracks(withMediaType: .video)[0]
  let range = CMTimeRange(start: .zero, duration: loopAsset.duration)
  let composition = AVMutableComposition()
  let videoTrack = composition.addMutableTrack(withMediaType: .video, preferredTrackID: kCMPersistentTrackID_Invalid)!
  let repeats = Int((MIN_SECONDS / CMTimeGetSeconds(loopAsset.duration)).rounded(.up))
  for _ in 0..<repeats { try! videoTrack.insertTimeRange(range, of: track, at: composition.duration) }
  try? FileManager.default.removeItem(at: outURL)
  let export = AVAssetExportSession(asset: composition, presetName: AVAssetExportPresetPassthrough)!
  export.outputURL = outURL
  export.outputFileType = .mov
  export.exportAsynchronously {
    if export.status != .completed { fatalError("export failed: \(String(describing: export.error))") }
    try? FileManager.default.removeItem(at: loopURL)
    print("wrote \(repeats) loops to \(outURL.path)")
    exit(0)
  }
}

// Frames go straight to Apple's hardware HEVC encoder (VideoToolbox), which exposes the
// temporal-layer settings; AVAssetWriter is only used to save the encoded frames.
func makeEncoder() -> VTCompressionSession {
  var session: VTCompressionSession?
  let status = VTCompressionSessionCreate(
    allocator: nil, width: Int32(pixelW), height: Int32(pixelH), codecType: kCMVideoCodecType_HEVC,
    encoderSpecification: [kVTVideoEncoderSpecification_RequireHardwareAcceleratedVideoEncoder: true] as CFDictionary,
    imageBufferAttributes: [
      kCVPixelBufferPixelFormatTypeKey: kCVPixelFormatType_32BGRA,
      kCVPixelBufferWidthKey: pixelW,
      kCVPixelBufferHeightKey: pixelH,
    ] as CFDictionary,
    compressedDataAllocator: nil, outputCallback: nil, refcon: nil, compressionSessionOut: &session)
  guard status == noErr, let session else { fatalError("couldn't create encoder: \(status)") }
  let settings: [CFString: Any] = [
    kVTCompressionPropertyKey_ProfileLevel: kVTProfileLevel_HEVC_Main10_AutoLevel,
    kVTCompressionPropertyKey_ExpectedFrameRate: FPS,
    kVTCompressionPropertyKey_BaseLayerFrameRate: BASE_LAYER_FPS,
    kVTCompressionPropertyKey_AllowFrameReordering: true,
    kVTCompressionPropertyKey_RealTime: false,
    kVTCompressionPropertyKey_AverageBitRate: BITRATE,
    kVTCompressionPropertyKey_MaxKeyFrameIntervalDuration: 1,
    kVTCompressionPropertyKey_ColorPrimaries: kCVImageBufferColorPrimaries_ITU_R_709_2,
    kVTCompressionPropertyKey_TransferFunction: kCVImageBufferTransferFunction_sRGB,
    kVTCompressionPropertyKey_YCbCrMatrix: kCVImageBufferYCbCrMatrix_ITU_R_709_2,
  ]
  for (key, value) in settings {
    let status = VTSessionSetProperty(session, key: key, value: value as CFTypeRef)
    if status != noErr { fatalError("encoder refused \(key): \(status)") }
  }
  VTCompressionSessionPrepareToEncodeFrames(session)
  return session
}

func record(loop: Double) {
  let loopURL = outURL.deletingLastPathComponent().appendingPathComponent("one-loop.mov")
  try? FileManager.default.removeItem(at: loopURL)
  let writer = try! AVAssetWriter(outputURL: loopURL, fileType: .mov)
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: nil)
  input.expectsMediaDataInRealTime = false
  writer.add(input)
  writer.startWriting()
  writer.startSession(atSourceTime: .zero)
  let encoder = makeEncoder()
  let pool = VTCompressionSessionGetPixelBufferPool(encoder)!

  // frame N would be the same as frame 0, so the loop stops one frame short of it
  let frameCount = Int((loop * Double(FPS)).rounded())
  func next(_ i: Int) {
    if i == frameCount {
      VTCompressionSessionCompleteFrames(encoder, untilPresentationTimeStamp: .invalid)
      input.markAsFinished()
      writer.finishWriting { DispatchQueue.main.async { repeatLoop(from: loopURL) } }
      return
    }
    render(at: loop * Double(i) / Double(frameCount)) { image in
      var buffer: CVPixelBuffer?
      CVPixelBufferPoolCreatePixelBuffer(nil, pool, &buffer)
      let pixels = buffer!
      CVPixelBufferLockBaseAddress(pixels, [])
      let context = CGContext(
        data: CVPixelBufferGetBaseAddress(pixels), width: pixelW, height: pixelH, bitsPerComponent: 8,
        bytesPerRow: CVPixelBufferGetBytesPerRow(pixels), space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
      context.draw(image, in: CGRect(x: 0, y: 0, width: pixelW, height: pixelH))
      CVPixelBufferUnlockBaseAddress(pixels, [])
      let time = CMTime(value: CMTimeValue(i), timescale: CMTimeScale(FPS))
      VTCompressionSessionEncodeFrame(
        encoder, imageBuffer: pixels, presentationTimeStamp: time,
        duration: CMTime(value: 1, timescale: CMTimeScale(FPS)), frameProperties: nil, infoFlagsOut: nil
      ) { status, _, sample in
        guard status == noErr, let sample else { fatalError("encoding failed: \(status)") }
        while !input.isReadyForMoreMediaData { usleep(1000) }
        input.append(sample)
      }
      if i % 1000 == 0 { print("frame \(i)/\(frameCount)") }
      next(i + 1)
    }
  }
  next(0)
}

class Loader: NSObject, WKNavigationDelegate {
  func webView(_ webView: WKWebView, didFinish navigation: WKNavigation!) {
    // give the cover image a moment to decode before the first frame
    DispatchQueue.main.asyncAfter(deadline: .now() + 1.5) {
      webView.evaluateJavaScript("window.lockscreenLoopSeconds") { value, _ in
        guard let loop = value as? Double else { fatalError("page isn't in lock-screen mode") }
        isPreview ? preview(loop: loop) : record(loop: loop)
      }
    }
  }
}

let loader = Loader()
webView.navigationDelegate = loader
var page = URLComponents(url: webDir.appendingPathComponent("index.html"), resolvingAgainstBaseURL: false)!
page.query = "lockscreen"
webView.loadFileURL(page.url!, allowingReadAccessTo: webDir)
app.run()
