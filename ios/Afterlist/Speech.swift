import Foundation
import AVFoundation
import Speech

/// Speak to search, on this iPhone only: Apple's on-device speech recognition, never a server.
/// The mic is offered only where on-device recognition is supported; typing always works.
/// Neither the audio nor the words go to Firebase.
@MainActor @Observable
final class Listener {
    private(set) var listening = false
    private(set) var problem: String?
    /// Whether this iPhone can turn speech into words without sending audio anywhere.
    var available: Bool { recognizer?.supportsOnDeviceRecognition == true }

    private let recognizer = SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
    private var engine: AVAudioEngine?
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var quiet: Task<Void, Never>?
    private var heard = false

    /// Toggles listening. Words heard so far go to `onText` as they come; it stops after a pause or on a second tap.
    func toggle(onText: @escaping @MainActor (String) -> Void) {
        if listening { stop(); return }
        Task { await start(onText) }
    }

    private func start(_ onText: @escaping @MainActor (String) -> Void) async {
        problem = nil
        guard let recognizer, recognizer.supportsOnDeviceRecognition else { problem = "Speech on this iPhone isn’t available. Type instead."; return }
        guard await Self.speechAllowed(), await AVAudioApplication.requestRecordPermission() else {
            problem = "Allow speech recognition and the microphone in Settings, or type instead."
            return
        }
        let session = AVAudioSession.sharedInstance()
        do {
            try session.setCategory(.record, mode: .measurement, options: .duckOthers)
            try session.setActive(true, options: .notifyOthersOnDeactivation)
        } catch { problem = "The microphone is busy. Type instead."; return }

        let request = SFSpeechAudioBufferRecognitionRequest()
        request.requiresOnDeviceRecognition = true   // never sent to Apple's servers either
        request.shouldReportPartialResults = true
        let engine = AVAudioEngine()
        let input = engine.inputNode
        input.installTap(onBus: 0, bufferSize: 1024, format: input.outputFormat(forBus: 0), block: Self.feeder(request))
        engine.prepare()
        do { try engine.start() } catch { input.removeTap(onBus: 0); problem = "The microphone is busy. Type instead."; return }
        self.engine = engine
        self.request = request
        listening = true
        wait(seconds: 8)
        heard = false
        task = recognizer.recognitionTask(with: request, resultHandler: Self.handler { [weak self] text, done, failed in
            Task { @MainActor in
                guard let self, self.listening else { return }
                if let text, !text.isEmpty { self.heard = true; onText(text); self.wait(seconds: 1.5) }
                if done {
                    if failed && !self.heard { self.problem = "Didn’t hear anything. Try again or type." }
                    self.stop()
                }
            }
        })
    }

    /// Results arrive on a background queue, so the handler must not be tied to the main actor either.
    nonisolated private static func handler(_ deliver: @escaping @Sendable (String?, Bool, Bool) -> Void) -> (SFSpeechRecognitionResult?, (any Error)?) -> Void {
        { result, error in
            deliver(result?.bestTranscription.formattedString, error != nil || result?.isFinal == true, error != nil)
        }
    }

    /// Stops after this long without new words.
    private func wait(seconds: Double) {
        quiet?.cancel()
        quiet = Task { [weak self] in
            try? await Task.sleep(for: .seconds(seconds))
            if !Task.isCancelled { self?.stop() }
        }
    }

    func stop() {
        guard listening else { return }
        listening = false
        quiet?.cancel()
        engine?.stop()
        engine?.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        task?.finish()
        engine = nil; request = nil; task = nil
        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)
    }

    /// The audio tap runs on the audio thread, so it must not be tied to the main actor.
    nonisolated private static func feeder(_ request: SFSpeechAudioBufferRecognitionRequest) -> AVAudioNodeTapBlock {
        { buffer, _ in request.append(buffer) }
    }

    nonisolated private static func speechAllowed() async -> Bool {
        await withCheckedContinuation { c in SFSpeechRecognizer.requestAuthorization { c.resume(returning: $0 == .authorized) } }
    }
}
