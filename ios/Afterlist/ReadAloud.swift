import Foundation
import AVFoundation
import Observation

/// Read aloud with the iPhone's own speech (AVSpeechSynthesizer, which runs on the device): the list or the cover letter.
/// Nothing is sent anywhere. Same text rules as the web's src/speak.ts and Android Speak.kt.
enum ReadAloud {
    private static func money(_ n: Double) -> String { "$" + Int(n.rounded()).formatted(.number.locale(Locale(identifier: "en_US"))) }
    private static func capped(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }
    private static func n(_ k: Int, _ w: String) -> String { "\(k) \(k == 1 ? w : w + "s")" }

    /// The name a person would say: the chosen product, else the owner's words, else the kind.
    static func spokenName(_ i: Item) -> String {
        let p = [i.price?.make ?? "", i.price?.model ?? ""].filter { !$0.isEmpty }.joined(separator: " ")
        return p.isEmpty ? i.name : p
    }

    /// The kept list as short sentences, room by room: a summary first, then each room and its items. One utterance each.
    static func list(_ items: [Item]) -> [String] {
        let kept = items.filter { $0.decision == .keep }
        guard !kept.isEmpty else { return ["Nothing is kept on the list yet."] }
        var rooms: [Room] = []
        for i in kept where !rooms.contains(i.room) { rooms.append(i.room) }
        let priced = kept.filter { $0.unitPrice != nil }
        let head = "Your list has \(n(kept.count, "line")) in \(n(rooms.count, "room"))."
            + (priced.isEmpty ? " None priced yet." : " \(priced.count) priced, \(money(priced.reduce(0) { $0 + $1.lineTotal })) in all.")
        return [head] + rooms.flatMap { room -> [String] in
            let here = kept.filter { $0.room == room }
            return ["\(capped(room.rawValue)), \(n(here.count, "line"))."] + here.map { i in
                "\(capped(spokenName(i)))\(i.count > 1 ? ", \(i.count) of them" : ""), \(i.unitPrice == nil ? "not priced yet" : money(i.lineTotal))."
            }
        }
    }

    /// The letter as sentences (each at most 220 characters), blank lines dropped.
    static func letter(_ text: String) -> [String] {
        let sentence = /[^.!?]+[.!?]+["”’)]*\s*|[^.!?]+$/
        let piece = /.{1,220}(\s|$)/
        var out: [String] = []
        for line in text.split(whereSeparator: \.isNewline) {
            let p = line.trimmingCharacters(in: .whitespaces)
            if p.isEmpty { continue }
            var found: [String] = p.matches(of: sentence).map { String(p[$0.range]).trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            if found.isEmpty { found = [p] }
            for s in found {
                if s.count <= 220 { out.append(s); continue }
                out += s.matches(of: piece).map { String(s[$0.range]).trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
            }
        }
        return out
    }
}

/// The iPhone's speech engine. [playing] is the reading in progress ("list:<room or all>" or "letter"), or nil.
@MainActor @Observable final class Speaker: NSObject, AVSpeechSynthesizerDelegate {
    static let shared = Speaker()
    private(set) var playing: String?
    @ObservationIgnored private let synth = AVSpeechSynthesizer()
    @ObservationIgnored private var last: AVSpeechUtterance?

    override private init() { super.init(); synth.delegate = self }

    /// An English voice that is not a novelty voice, the best quality installed; the device's language first.
    private var voice: AVSpeechSynthesisVoice? {
        let lang = Locale.current.language.languageCode?.identifier == "en" ? AVSpeechSynthesisVoice.currentLanguageCode() : "en-US"
        let english = AVSpeechSynthesisVoice.speechVoices().filter { $0.language.hasPrefix("en") && !$0.voiceTraits.contains(.isNoveltyVoice) }
        return english.sorted { a, b in
            let ra = (a.language == lang ? 0 : 1, -a.quality.rawValue), rb = (b.language == lang ? 0 : 1, -b.quality.rawValue)
            return ra < rb
        }.first ?? AVSpeechSynthesisVoice(language: "en-US")
    }

    /// Starts [id] or, if it is the one playing, stops it.
    func toggle(_ id: String, _ parts: () -> [String]) { playing == id ? stop() : speak(id, parts()) }

    func speak(_ id: String, _ parts: [String]) {
        synth.stopSpeaking(at: .immediate)
        guard !parts.isEmpty else { return }
        let v = voice
        playing = id
        for p in parts {
            let u = AVSpeechUtterance(string: p)
            u.voice = v
            synth.speak(u)
            last = u
        }
    }

    func stop() { synth.stopSpeaking(at: .immediate); playing = nil; last = nil }

    nonisolated func speechSynthesizer(_ s: AVSpeechSynthesizer, didFinish u: AVSpeechUtterance) {
        let id = ObjectIdentifier(u)
        Task { @MainActor in if let l = self.last, ObjectIdentifier(l) == id { self.playing = nil; self.last = nil } }
    }
}
