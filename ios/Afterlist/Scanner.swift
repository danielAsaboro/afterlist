import Foundation
import FoundationModels
import CoreGraphics

@Generable
struct ScanItem {
    var kind: Kind
    @Guide(.range(1...20)) var count: Int
}

@Generable
struct Scan {
    var room: Room
    @Guide(.maximumCount(20)) var items: [ScanItem]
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
    static let scanPrompt = "This is a photo of a room in someone's home. For each kind of belonging you can clearly see, give its kind from the list and how many. Only things a home insurance contents claim would include; not walls, windows, floors or built-in fixtures such as sinks, toilets, bathtubs or fitted cabinets. Do not guess at things you cannot see. Also say which room it is."
    static let checkPrompt = "For each kind of thing, answer true only if it is clearly visible in this photo, otherwise false."

    static var availability: SystemLanguageModel.Availability { SystemLanguageModel.default.availability }

    /// Two passes, as on the web: list kinds from the closed vocabulary, then one true/false checklist
    /// call over the listed kinds, which removes most kinds listed only because they were in the vocabulary.
    static func scan(_ image: CGImage) async throws -> (room: Room, found: [Found], ms: Int) {
        let t0 = Date()
        let first = try await LanguageModelSession().respond(generating: Scan.self) {
            scanPrompt
            Attachment(image)
        }.content
        var listed: [String: Int] = [:]
        for it in first.items { listed[it.kind.rawValue] = max(listed[it.kind.rawValue] ?? 0, it.count) }
        let ms = { Int(Date().timeIntervalSince(t0) * 1000) }
        guard !listed.isEmpty else { return (first.room, [], ms()) }

        let kinds = listed.keys.sorted()
        let root = DynamicGenerationSchema(name: "Checklist", properties: kinds.map {
            DynamicGenerationSchema.Property(name: $0, schema: DynamicGenerationSchema(type: Bool.self))
        })
        let schema = try GenerationSchema(root: root, dependencies: [])
        let checked = try await LanguageModelSession().respond(schema: schema) {
            checkPrompt
            Attachment(image)
        }.content
        let found = kinds.compactMap { k -> Found? in
            ((try? checked.value(Bool.self, forProperty: k)) ?? false) ? Found(kind: k, count: listed[k]!) : nil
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
