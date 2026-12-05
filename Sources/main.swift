import AppKit
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var windows: [NSWindow] = []
    private var webViews: [WKWebView] = []
    private var statusItem: NSStatusItem?
    private var meter: AudioMeter?
    private var levels: (Float, Float, Float) = (0, 0, 0)

    func applicationDidFinishLaunching(_ notification: Notification) {
        setUpMenuBarItem()
        buildWallpapers()
        NotificationCenter.default.addObserver(
            self, selector: #selector(buildWallpapers),
            name: NSApplication.didChangeScreenParametersNotification, object: nil)

        meter = AudioMeter { level, bass, treble in
            DispatchQueue.main.async { self.levels = (level, bass, treble) }
        }
        Task {
            do { try await meter?.start() } catch { NSLog("Could not start audio capture: \(error)") }
        }

        Timer.scheduledTimer(withTimeInterval: 1.0 / 60.0, repeats: true) { _ in self.pushLevels() }
    }

    private func setUpMenuBarItem() {
        let item = NSStatusBar.system.statusItem(withLength: NSStatusItem.squareLength)
        item.button?.title = "◍"
        let menu = NSMenu()
        menu.addItem(NSMenuItem(title: "Quit ASCII Wallpaper", action: #selector(NSApplication.terminate(_:)), keyEquivalent: "q"))
        item.menu = menu
        statusItem = item
    }

    @objc private func buildWallpapers() {
        windows.forEach { $0.close() }
        let pages = Bundle.main.resourceURL!.appendingPathComponent("web").resolvingSymlinksInPath()
        let pairs = NSScreen.screens.map { makeWallpaper(on: $0, pages: pages) }
        windows = pairs.map { $0.0 }
        webViews = pairs.map { $0.1 }
    }

    // A borderless window parked at the desktop level sits above the real wallpaper
    // but below desktop icons and every normal window.
    private func makeWallpaper(on screen: NSScreen, pages: URL) -> (NSWindow, WKWebView) {
        let window = NSWindow(contentRect: screen.frame, styleMask: .borderless, backing: .buffered, defer: false)
        window.setFrame(screen.frame, display: false)
        window.level = NSWindow.Level(rawValue: Int(CGWindowLevelForKey(.desktopWindow)))
        window.collectionBehavior = [.canJoinAllSpaces, .stationary, .ignoresCycle]
        window.ignoresMouseEvents = true
        window.isReleasedWhenClosed = false
        window.backgroundColor = .black

        let webView = WKWebView(frame: NSRect(origin: .zero, size: screen.frame.size))
        webView.setValue(false, forKey: "drawsBackground")
        webView.loadFileURL(pages.appendingPathComponent("index.html"), allowingReadAccessTo: pages)
        window.contentView = webView
        window.orderFront(nil)
        return (window, webView)
    }

    private func pushLevels() {
        let (level, bass, treble) = levels
        let script = "window.setAudio && setAudio(\(level), \(bass), \(treble))"
        webViews.forEach { $0.evaluateJavaScript(script) }
    }
}

let app = NSApplication.shared
let delegate = AppDelegate()
app.delegate = delegate
app.setActivationPolicy(.accessory)
app.run()
