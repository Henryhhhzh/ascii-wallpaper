import AppKit
import IOKit.ps
import WebKit

final class AppDelegate: NSObject, NSApplicationDelegate {
    private var windows: [NSWindow] = []
    private var webViews: [WKWebView] = []
    private var statusItem: NSStatusItem?
    private var meter: AudioMeter?
    private var levels: (Float, Float, Float) = (0, 0, 0)
    private var settingsChanged: Date?

    func applicationDidFinishLaunching(_ notification: Notification) {
        setUpMenuBarItem()
        buildWallpapers()
        NotificationCenter.default.addObserver(
            self, selector: #selector(buildWallpapers),
            name: NSApplication.didChangeScreenParametersNotification, object: nil)

        NotificationCenter.default.addObserver(
            self, selector: #selector(visibilityChanged(_:)),
            name: NSWindow.didChangeOcclusionStateNotification, object: nil)

        let meter = AudioMeter { level, bass, treble in
            DispatchQueue.main.async { self.levels = (level, bass, treble) }
        }
        do { try meter.prepare() } catch { NSLog("Could not set up audio capture: \(error)") }
        self.meter = meter

        Timer.scheduledTimer(withTimeInterval: 1.0 / 60.0, repeats: true) { _ in self.pushLevels() }
        Timer.scheduledTimer(withTimeInterval: 1.0, repeats: true) { _ in
            self.checkPowerAndSound()
            self.reloadIfSettingsChanged()
        }
    }

    // saving web/config.js redraws the wallpaper with the new settings
    private func reloadIfSettingsChanged() {
        let settings = Bundle.main.resourceURL!.appendingPathComponent("web/config.js").resolvingSymlinksInPath()
        let changed = (try? settings.resourceValues(forKeys: [.contentModificationDateKey]))?.contentModificationDate
        defer { settingsChanged = changed }
        guard let previous = settingsChanged, changed != previous else { return }
        webViews.forEach { $0.reloadFromOrigin() }
    }

    // a wallpaper completely hidden behind windows stops drawing
    @objc private func visibilityChanged(_ notification: Notification) {
        guard let window = notification.object as? NSWindow, let index = windows.firstIndex(of: window) else { return }
        let isHidden = !window.occlusionState.contains(.visible)
        webViews[index].evaluateJavaScript("window.setPaused && setPaused(\(isHidden))")
    }

    private func checkPowerAndSound() {
        meter?.setListening(AudioMeter.isSomethingPlaying())
        let sources = IOPSCopyPowerSourcesInfo().takeRetainedValue()
        let onBattery = IOPSGetProvidingPowerSourceType(sources).takeUnretainedValue() as String == kIOPMBatteryPowerKey
        webViews.forEach { $0.evaluateJavaScript("window.setOnBattery && setOnBattery(\(onBattery))") }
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
        // nothing to send while nothing is playing, beyond one last silence so it settles
        if meter?.isListening != true {
            if levels == (0, 0, 0) { return }
            levels = (0, 0, 0)
        }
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
