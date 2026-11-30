import Foundation
import FoundationModels
import CoreGraphics
import UIKit
import Vision
import FirebaseAILogic

@Generable
struct Scan {
    var room: Room
    @Guide(.maximumCount(25)) var kinds: [Kind]
}

@Generable
struct LabelFields {
    @Guide(description: "The brand name exactly as written in the text, or empty") var make: String
    @Guide(description: "The model name or model number exactly as written in the text, or empty") var model: String
}

@Generable
struct SpokenItem {
    var room: Room
    @Guide(description: "The item as the owner described it, short, with brand or model if they said one") var name: String
    var kind: Kind
    @Guide(.range(1...50)) var count: Int
}

/// Everything here runs on Apple's on-device model. The cloud scan (Cloud.scanner) is a separate runner, used only
/// on an iPhone with no on-device model and only for photos the owner said yes to.
enum Scanner {
    static let scanPrompt = "This is a photo of a room in someone's home. List each kind of belonging you can clearly see, from the list. Only things a home insurance contents claim would include; not walls, windows, floors or built-in fixtures such as sinks, toilets, bathtubs or fitted cabinets. Do not guess at things you cannot see. Also say which room it is."
    static let countPrompt = "For each kind of thing, how many can you clearly see in this photo? Use 0 if it is not clearly visible."

    /// Through Firebase AI Logic's wrapper of Apple's model, so the app reads one availability for the scan and the label step.
    static var availability: FirebaseAI.SystemLanguageModel.Availability { FirebaseAI.SystemLanguageModel.default.availability }

    /// Two passes, as on the web (see `twoPass` in CloudScan.swift): list kinds from the closed vocabulary (fast),
    /// then count each listed kind; 0 drops kinds listed only because they were in the vocabulary.
    @MainActor static let device: ScanRunner = DeviceScan()

    static func linePrompt(_ line: String) -> String {
        "The owner of a home that was lost is describing one belonging from memory. Turn it into fields. Use room \"other\" if they did not say a room. Do not add anything they did not say.\n\nOwner: \"\(line)\""
    }

    static func parse(_ line: String) async throws -> SpokenItem {
        try await LanguageModelSession().respond(to: linePrompt(line), generating: SpokenItem.self).content
    }
}

/// Apple's on-device model. A failure is reported, never retried in the cloud.
private struct DeviceScan: ScanRunner {
    let runsOn = Source.onDevice
    func list(_ image: ScanImage) async throws -> ListPass {
        let first = try await LanguageModelSession().respond(generating: Scan.self) {
            Scanner.scanPrompt
            Attachment(image.cg)
        }.content
        return ListPass(room: first.room.rawValue, kinds: first.kinds.map(\.rawValue), source: .onDevice, bytesSent: 0)
    }
    func count(_ image: ScanImage, kinds: [String]) async throws -> CountPass {
        let root = DynamicGenerationSchema(name: "Counts", properties: kinds.map {
            DynamicGenerationSchema.Property(name: $0, schema: DynamicGenerationSchema(type: Int.self))
        })
        let schema = try GenerationSchema(root: root, dependencies: [])
        let counted = try await LanguageModelSession().respond(schema: schema) {
            Scanner.countPrompt
            Attachment(image.cg)
        }.content
        return CountPass(counts: Dictionary(uniqueKeysWithValues: kinds.map { ($0, (try? counted.value(Int.self, forProperty: $0)) ?? 0) }), source: .onDevice, bytesSent: 0)
    }
}

/// Printed text on an item (brand, model, a label) turns a lookalike hunt into a text search.
/// Read with Apple's on-device text recogniser; nothing leaves the iPhone here.
enum LabelReader {
    /// nil when the recogniser did not run; otherwise the text, or "" when nothing readable was found.
    static func read(_ image: UIImage) async -> String? {
        guard let cg = image.cgImage else { return nil }
        var req = RecognizeTextRequest()
        req.recognitionLevel = .accurate
        req.usesLanguageCorrection = false
        guard let found = try? await req.perform(on: cg) else { return nil }
        let lines = found.compactMap { $0.topCandidates(1).first }.filter { $0.confidence >= 0.5 }.map(\.string)
        let t = String(lines.joined(separator: " ").prefix(80)).trimmingCharacters(in: CharacterSet.whitespaces.union(CharacterSet(charactersIn: "\"'“”‘’")))
        return t.filter { $0.isLetter || $0.isNumber }.count >= 2 ? t : ""
    }
}
