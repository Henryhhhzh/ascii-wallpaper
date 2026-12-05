import AudioToolbox
import CoreAudio
import Foundation

// Listens to whatever the Mac is playing (system audio, not the mic) through a Core Audio
// process tap, which only needs the "System Audio Recording Only" permission rather than
// screen recording. Reports overall loudness, bass loudness and treble loudness for each
// chunk of samples.
//
// While it's listening, macOS treats it like an app playing sound and won't let the Mac
// sleep, so it only listens while something else is actually playing.
//
// A tap can't be read directly: it has to be wrapped in a private "aggregate device" (a
// virtual audio device), and we read from that device like any other input.
final class AudioMeter {
    private static let bassCutoff = 150.0
    private static let trebleCutoff = 3_000.0

    private let queue = DispatchQueue(label: "audio-meter")
    private let onLevels: (Float, Float, Float) -> Void
    private var tapID = AudioObjectID(kAudioObjectUnknown)
    private var deviceID = AudioObjectID(kAudioObjectUnknown)
    private var procID: AudioDeviceIOProcID?
    private(set) var isListening = false
    private var bassLowpass: Float = 0
    private var trebleLowpass: Float = 0

    init(onLevels: @escaping (Float, Float, Float) -> Void) {
        self.onLevels = onLevels
    }

    struct CoreAudioError: Error {
        let step: String
        let status: OSStatus
    }

    private static func check(_ status: OSStatus, _ step: String) throws {
        if status != noErr { throw CoreAudioError(step: step, status: status) }
    }

    // sets everything up without starting to listen
    func prepare() throws {
        let tap = CATapDescription(stereoGlobalTapButExcludeProcesses: [])
        tap.isPrivate = true
        tap.muteBehavior = .unmuted
        try Self.check(AudioHardwareCreateProcessTap(tap, &tapID), "create tap")

        let device: [String: Any] = [
            kAudioAggregateDeviceNameKey: "ASCII Wallpaper Listener",
            kAudioAggregateDeviceUIDKey: UUID().uuidString,
            kAudioAggregateDeviceIsPrivateKey: true,
            kAudioAggregateDeviceTapAutoStartKey: true,
            kAudioAggregateDeviceTapListKey: [[kAudioSubTapUIDKey: tap.uuid.uuidString]],
        ]
        try Self.check(AudioHardwareCreateAggregateDevice(device as CFDictionary, &deviceID), "create device")

        let format = try tapFormat()
        let channels = Int(format.mChannelsPerFrame)
        let sampleRate = format.mSampleRate
        try Self.check(AudioDeviceCreateIOProcIDWithBlock(&procID, deviceID, queue) { [weak self] _, input, _, _, _ in
            self?.read(UnsafeMutableAudioBufferListPointer(UnsafeMutablePointer(mutating: input)), channels: channels, sampleRate: sampleRate)
        }, "create reader")
    }

    func setListening(_ listening: Bool) {
        guard listening != isListening, procID != nil else { return }
        let status = listening ? AudioDeviceStart(deviceID, procID) : AudioDeviceStop(deviceID, procID)
        if status == noErr { isListening = listening } else { NSLog("Audio listener \(listening ? "start" : "stop") failed: \(status)") }
    }

    // whether any app is playing sound, on any output (speakers, headphones, a monitor...)
    static func isSomethingPlaying() -> Bool {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioHardwarePropertyProcessObjectList,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        let system = AudioObjectID(kAudioObjectSystemObject)
        var size: UInt32 = 0
        guard AudioObjectGetPropertyDataSize(system, &address, 0, nil, &size) == noErr else { return false }
        var processes = [AudioObjectID](repeating: 0, count: Int(size) / MemoryLayout<AudioObjectID>.size)
        guard AudioObjectGetPropertyData(system, &address, 0, nil, &size, &processes) == noErr else { return false }

        address.mSelector = kAudioProcessPropertyIsRunningOutput
        return processes.contains { process in
            var isPlaying: UInt32 = 0
            var size = UInt32(MemoryLayout<UInt32>.size)
            return AudioObjectGetPropertyData(process, &address, 0, nil, &size, &isPlaying) == noErr && isPlaying != 0
        }
    }

    private func tapFormat() throws -> AudioStreamBasicDescription {
        var address = AudioObjectPropertyAddress(
            mSelector: kAudioTapPropertyFormat,
            mScope: kAudioObjectPropertyScopeGlobal,
            mElement: kAudioObjectPropertyElementMain)
        var format = AudioStreamBasicDescription()
        var size = UInt32(MemoryLayout<AudioStreamBasicDescription>.size)
        try Self.check(AudioObjectGetPropertyData(tapID, &address, 0, nil, &size, &format), "read format")
        return format
    }

    // the tap gives interleaved float samples (left, right, left, right...); average them to mono
    private func read(_ buffers: UnsafeMutableAudioBufferListPointer, channels: Int, sampleRate: Double) {
        guard let first = buffers.first, let data = first.mData, channels > 0 else { return }
        let samples = UnsafeBufferPointer(start: data.assumingMemoryBound(to: Float.self),
                                          count: Int(first.mDataByteSize) / MemoryLayout<Float>.size)
        let mono = stride(from: 0, to: samples.count - channels + 1, by: channels).map { frame in
            (0..<channels).reduce(Float(0)) { $0 + samples[frame + $1] } / Float(channels)
        }
        analyze(mono, sampleRate: sampleRate)
    }

    // One-pole low-pass filters split the signal into bands without needing an FFT:
    // the low-passed signal is the bass, and (signal - low-passed signal) is the treble.
    private func analyze(_ samples: [Float], sampleRate: Double) {
        guard !samples.isEmpty else { return }
        let bassAlpha = Float(1 - exp(-2 * .pi * Self.bassCutoff / sampleRate))
        let trebleAlpha = Float(1 - exp(-2 * .pi * Self.trebleCutoff / sampleRate))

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
