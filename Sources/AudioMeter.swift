import AVFoundation
import ScreenCaptureKit

// Captures whatever the Mac is playing (system audio, not the mic) and reports
// overall loudness, bass loudness and treble loudness for each chunk of samples.
final class AudioMeter: NSObject, SCStreamOutput, SCStreamDelegate {
    private static let sampleRate = 48_000.0
    private static let bassCutoff = 150.0
    private static let trebleCutoff = 3_000.0

    private let queue = DispatchQueue(label: "audio-meter")
    private var stream: SCStream?
    private var bassLowpass: Float = 0
    private var trebleLowpass: Float = 0
    private let onLevels: (Float, Float, Float) -> Void

    init(onLevels: @escaping (Float, Float, Float) -> Void) {
        self.onLevels = onLevels
    }

    func start() async throws {
        let content = try await SCShareableContent.excludingDesktopWindows(false, onScreenWindowsOnly: true)
        guard let display = content.displays.first else { return }

        let config = SCStreamConfiguration()
        config.capturesAudio = true
        config.excludesCurrentProcessAudio = true
        config.sampleRate = Int(Self.sampleRate)
        config.channelCount = 1
        config.width = 2
        config.height = 2
        config.minimumFrameInterval = CMTime(value: 1, timescale: 1)

        let filter = SCContentFilter(display: display, excludingWindows: [])
        let stream = SCStream(filter: filter, configuration: config, delegate: self)
        try stream.addStreamOutput(self, type: .audio, sampleHandlerQueue: queue)
        try stream.addStreamOutput(self, type: .screen, sampleHandlerQueue: queue)
        try await stream.startCapture()
        self.stream = stream
    }

    func stream(_ stream: SCStream, didStopWithError error: Error) {
        NSLog("Audio capture stopped: \(error.localizedDescription). Restarting in 3s.")
        DispatchQueue.main.asyncAfter(deadline: .now() + 3) {
            Task { try? await self.start() }
        }
    }

    func stream(_ stream: SCStream, didOutputSampleBuffer buffer: CMSampleBuffer, of type: SCStreamOutputType) {
        guard type == .audio else { return }
        try? buffer.withAudioBufferList { buffers, _ in
            guard let first = buffers.first, let data = first.mData else { return }
            let count = Int(first.mDataByteSize) / MemoryLayout<Float>.size
            analyze(UnsafeBufferPointer(start: data.assumingMemoryBound(to: Float.self), count: count))
        }
    }

    // One-pole low-pass filters split the signal into bands without needing an FFT:
    // the low-passed signal is the bass, and (signal - low-passed signal) is the treble.
    private func analyze(_ samples: UnsafeBufferPointer<Float>) {
        guard !samples.isEmpty else { return }
        let bassAlpha = Float(1 - exp(-2 * .pi * Self.bassCutoff / Self.sampleRate))
        let trebleAlpha = Float(1 - exp(-2 * .pi * Self.trebleCutoff / Self.sampleRate))

        var levelSum: Float = 0, bassSum: Float = 0, trebleSum: Float = 0
        for x in samples {
            bassLowpass += bassAlpha * (x - bassLowpass)
            trebleLowpass += trebleAlpha * (x - trebleLowpass)
            let treble = x - trebleLowpass
            levelSum += x * x
            bassSum += bassLowpass * bassLowpass
            trebleSum += treble * treble
        }
        let n = Float(samples.count)
        onLevels(sqrt(levelSum / n), sqrt(bassSum / n), sqrt(trebleSum / n))
    }
}
