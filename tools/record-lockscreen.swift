// Records the wallpaper's lock-screen mode (web/index.html?lockscreen) as a seamlessly looping
// HEVC video, one exact frame at a time.
//   swift tools/record-lockscreen.swift web out.mov            -> the whole loop
//   swift tools/record-lockscreen.swift web out.mov preview    -> PNGs of a few frames instead
import AppKit
import AVFoundation
import WebKit

let FPS = 30
let BITRATE = 24_000_000

let args = CommandLine.arguments
let webDir = URL(fileURLWithPath: args[1]).standardizedFileURL
let outURL = URL(fileURLWithPath: args[2])
let isPreview = args.count > 3

let app = NSApplication.shared
app.setActivationPolicy(.accessory)

let screen = NSScreen.main!
let scale = screen.backingScaleFactor
let pixelW = Int(screen.frame.width * scale)
let pixelH = Int(screen.frame.height * scale)

let window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)) - 1)
let webView = WKWebView(frame: screen.frame)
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

func record(loop: Double) {
  try? FileManager.default.removeItem(at: outURL)
  let writer = try! AVAssetWriter(outputURL: outURL, fileType: .mov)
  let input = AVAssetWriterInput(mediaType: .video, outputSettings: [
    AVVideoCodecKey: AVVideoCodecType.hevc,
    AVVideoWidthKey: pixelW,
    AVVideoHeightKey: pixelH,
    AVVideoCompressionPropertiesKey: [AVVideoAverageBitRateKey: BITRATE],
  ])
  let adaptor = AVAssetWriterInputPixelBufferAdaptor(assetWriterInput: input, sourcePixelBufferAttributes: [
    kCVPixelBufferPixelFormatTypeKey as String: kCVPixelFormatType_32BGRA,
    kCVPixelBufferWidthKey as String: pixelW,
    kCVPixelBufferHeightKey as String: pixelH,
  ])
  writer.add(input)
  writer.startWriting()
  writer.startSession(atSourceTime: .zero)

  // frame N would be the same as frame 0, so the loop stops one frame short of it
  let frameCount = Int((loop * Double(FPS)).rounded())
  func next(_ i: Int) {
    if i == frameCount {
      input.markAsFinished()
      writer.finishWriting { print("wrote \(frameCount) frames to \(outURL.path)"); exit(0) }
      return
    }
    render(at: loop * Double(i) / Double(frameCount)) { image in
      var buffer: CVPixelBuffer?
      CVPixelBufferPoolCreatePixelBuffer(nil, adaptor.pixelBufferPool!, &buffer)
      let pixels = buffer!
      CVPixelBufferLockBaseAddress(pixels, [])
      let context = CGContext(
        data: CVPixelBufferGetBaseAddress(pixels), width: pixelW, height: pixelH, bitsPerComponent: 8,
        bytesPerRow: CVPixelBufferGetBytesPerRow(pixels), space: CGColorSpaceCreateDeviceRGB(),
        bitmapInfo: CGImageAlphaInfo.premultipliedFirst.rawValue | CGBitmapInfo.byteOrder32Little.rawValue)!
      context.draw(image, in: CGRect(x: 0, y: 0, width: pixelW, height: pixelH))
      CVPixelBufferUnlockBaseAddress(pixels, [])
      while !input.isReadyForMoreMediaData { RunLoop.current.run(until: Date().addingTimeInterval(0.005)) }
      adaptor.append(pixels, withPresentationTime: CMTime(value: CMTimeValue(i), timescale: CMTimeScale(FPS)))
      if i % 100 == 0 { print("frame \(i)/\(frameCount)") }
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
