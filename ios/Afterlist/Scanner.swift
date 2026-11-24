import Foundation
import FoundationModels
import CoreGraphics
import UIKit
import Vision

@Generable
struct Scan {
    var room: Room
    @Guide(.maximumCount(25)) var kinds: [Kind]
}

@Generable
struct SpokenItem {
    var room: Room
    @Guide(description: "The item as the owner described it, short, with brand or model if they said one") var name: String
    var kind: Kind
    @Guide(.range(1...50)) var count: Int
}

/// Everything here runs on Apple's on-device model. Photos never leave the iPhone.
enum Scanner {
    static let scanPrompt = "This is a photo of a room in someone's home. List each kind of belonging you can clearly see, from the list. Only things a home insurance contents claim would include; not walls, windows, floors or built-in fixtures such as sinks, toilets, bathtubs or fitted cabinets. Do not guess at things you cannot see. Also say which room it is."
    static let countPrompt = "For each kind of thing, how many can you clearly see in this photo? Use 0 if it is not clearly visible."

    static var availability: SystemLanguageModel.Availability { SystemLanguageModel.default.availability }

    /// Two passes, as on the web: list kinds from the closed vocabulary (fast), then count each listed kind;
    /// 0 drops kinds listed only because they were in the vocabulary, and the rest get real counts.
    static func scan(_ image: CGImage) async throws -> (room: Room, found: [Found], ms: Int) {
        let t0 = Date()
        let first = try await LanguageModelSession().respond(generating: Scan.self) {
            scanPrompt
            Attachment(image)
        }.content
        let ms = { Int(Date().timeIntervalSince(t0) * 1000) }
        let kinds = Array(Set(first.kinds.map(\.rawValue))).sorted()
        guard !kinds.isEmpty else { return (first.room, [], ms()) }

        let root = DynamicGenerationSchema(name: "Counts", properties: kinds.map {
            DynamicGenerationSchema.Property(name: $0, schema: DynamicGenerationSchema(type: Int.self))
        })
        let schema = try GenerationSchema(root: root, dependencies: [])
        let counted = try await LanguageModelSession().respond(schema: schema) {
            countPrompt
            Attachment(image)
        }.content
        let found = kinds.compactMap { k -> Found? in
            let n = (try? counted.value(Int.self, forProperty: k)) ?? 0
            return n > 0 ? Found(kind: k, count: min(n, 20)) : nil
        }
        return (first.room, found, ms())
    }

    static func linePrompt(_ line: String) -> String {
        "The owner of a home that was lost is describing one belonging from memory. Turn it into fields. Use room \"other\" if they did not say a room. Do not add anything they did not say.\n\nOwner: \"\(line)\""
    }

    static func parse(_ line: String) async throws -> SpokenItem {
        try await LanguageModelSession().respond(to: linePrompt(line), generating: SpokenItem.self).content
    }
}

/// Printed text on an item (brand, model, a label) turns a lookalike hunt into a text search.
/// Read with Apple's on-device text recogniser; nothing leaves the iPhone here.
enum LabelReader {
    static func read(_ image: UIImage) async -> String {
        guard let cg = image.cgImage else { return "" }
        var req = RecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.usesLanguageCorrection = false
        guard let found = try? await req.perform(on: cg) else { return "" }
        let lines = found.compactMap { $0.topCandidates(1).first }.filter { $0.confidence >= 0.5 }.map(\.string)
        let t = String(lines.joined(separator: " ").prefix(80)).trimmingCharacters(in: CharacterSet.whitespaces.union(CharacterSet(charactersIn: "\"'“”‘’")))
        return t.filter { $0.isLetter || $0.isNumber }.count >= 2 ? t : ""
    }
}
