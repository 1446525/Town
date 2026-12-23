import AVFoundation
import Foundation

/// The game's sounds, made by the AVFoundation engine from generated samples —
/// no audio files to load.
final class SoundPlayer {
    static let shared = SoundPlayer()

    private let engine = AVAudioEngine()
    private let node = AVAudioPlayerNode()
    private let format = AVAudioFormat(standardFormatWithSampleRate: 44100, channels: 1)
    private var prepared = false
    private var noiseState: UInt32 = 0x51f15e
    private let lock = NSLock()

    private init() {
        engine.attach(node)
        if let format {
            engine.connect(node, to: engine.mainMixerNode, format: format)
        }
    }

    /// Opens the audio session. If it cannot start, sounds are simply skipped.
    func start() {
        guard !prepared, let format else { return }
        do {
            let session = AVAudioSession.sharedInstance()
            try session.setCategory(.ambient, options: [.mixWithOthers])
            try session.setActive(true)
            engine.prepare()
            try engine.start()
            engine.connect(node, to: engine.mainMixerNode, format: format)
            prepared = true
        } catch {
            prepared = false
        }
    }

    private func noise() -> Float {
        noiseState = noiseState &* 1664525 &+ 1013904223
        return Float(noiseState) / Float(UInt32.max) * 2 - 1
    }

    /// A soft footstep on the pavement: muffled low-passed noise that dies away.
    func footstep() {
        var smooth: Float = 0
        let sound = buffer(seconds: 0.16) { t in
            smooth = smooth * 0.88 + self.noise() * 0.12
            return smooth * Float(exp(-t * 32)) * 1.7
        }
        play(sound)
    }

    /// A whoosh: noise that swells up and fades away, like a swing flying past.
    func whoosh() {
        var smooth: Float = 0
        let sound = buffer(seconds: 0.65) { t in
            smooth = smooth * 0.7 + self.noise() * 0.3
            let shape = Float(sin(min(1, t / 0.65) * Double.pi))
            return smooth * shape * 0.45
        }
        play(sound)
    }

    /// A cheerful chime: a rising run of little bells ringing out and fading.
    func chime() {
        let notes: [Double] = [784, 1046.5, 1318.5, 1568]
        let sound = buffer(seconds: 1.2) { t in
            var value: Float = 0
            for (index, frequency) in notes.enumerated() {
                let at = Double(index) * 0.09
                guard t >= at else { continue }
                let age = t - at
                let tone = sin(2 * .pi * frequency * age) + sin(2 * .pi * frequency * 2.01 * age) * 0.35
                value += Float(tone * exp(-age * 4.2) * 0.11)
            }
            return value
        }
        play(sound)
    }

    private func buffer(seconds: Double, render: (Double) -> Float) -> AVAudioPCMBuffer? {
        guard let format else { return nil }
        let frames = AVAudioFrameCount(format.sampleRate * seconds)
        guard let buffer = AVAudioPCMBuffer(pcmFormat: format, frameCapacity: frames),
              let samples = buffer.floatChannelData?[0] else { return nil }
        buffer.frameLength = frames
        lock.lock()
        for frame in 0..<Int(frames) {
            samples[frame] = render(Double(frame) / format.sampleRate)
        }
        lock.unlock()
        return buffer
    }

    private func play(_ buffer: AVAudioPCMBuffer?) {
        guard prepared, let buffer else { return }
        node.scheduleBuffer(buffer, at: nil, options: [])
        if !node.isPlaying { node.play() }
    }
}
