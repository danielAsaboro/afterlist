import Foundation
import UIKit
import FirebaseCore
import FirebaseAppCheck
import FirebaseAILogic

/// The cloud half. Only an owner-drawn crop of one item, plus its name, is ever sent.
enum Cloud {
    static let model = "gemini-3.5-flash-lite"
    nonisolated(unsafe) private(set) static var configured = false

    /// Firebase is configured only when GoogleService-Info.plist is bundled; otherwise the app is on-device only.
    static func configure() {
        guard Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil else { return }
        #if DEBUG
        AppCheck.setAppCheckProviderFactory(AppCheckDebugProviderFactory())
        #else
        AppCheck.setAppCheckProviderFactory(AppAttestFactory())
        #endif
        FirebaseApp.configure()
        configured = true
    }

    struct Identified: Sendable {
        var candidates: [Candidate]
        var sources: [Price.Link]
        var bytesSent: Int
    }

    static func identifyPrompt(kind: String, label: String?, printed: String) -> String {
        """
        This cropped photo shows one household item (\(label ?? kind)) that was lost in a fire, flood or burglary. The owner must list it on a home insurance contents claim.
        \(printed.isEmpty ? "" : "Text printed on the item: \"\(printed)\". Treat it as the strongest evidence.\n")Find the exact product if you can. Search shops and the maker's catalogue, and compare shape, materials, legs, handles, seams and hardware with the photo. Lookalikes from other makers are common, so only call it exact when the details match.
        Reply with only this JSON, no prose:
        {"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
        Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words. If you cannot find the exact product, give the closest comparable new products.
        """
    }

    /// Only the owner-approved crop and the text read from it on this iPhone are sent.
    static func identify(crop: UIImage, kind: String, label: String?, printed: String) async throws -> Identified {
        guard configured else { throw CloudError.notConfigured }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let gm = ai.generativeModel(modelName: model, tools: [.googleSearch(), .urlContext()])
        let jpeg = crop.jpegData(compressionQuality: 0.85) ?? Data()
        let r = try await gm.generateContent(crop, identifyPrompt(kind: kind, label: label, printed: printed))
        let candidates = parseCandidates(r.text ?? "")
        guard !candidates.isEmpty else { throw CloudError.noMatch }
        let links = (r.candidates.first?.groundingMetadata?.groundingChunks ?? []).compactMap { c -> Price.Link? in
            guard let uri = c.web?.uri else { return nil }
            return Price.Link(title: c.web?.title ?? uri, uri: uri)
        }
        return Identified(candidates: candidates, sources: Array(links.prefix(3)), bytesSent: jpeg.count + printed.utf8.count)
    }

    /// Spoken or typed line → fields through Firebase hybrid: Apple's on-device model first, Gemini as fallback.
    /// Only the owner's own words can fall back. Without Firebase, the on-device model is used directly.
    static func parse(_ line: String) async throws -> (item: SpokenItem, source: Source) {
        guard configured else { return (try await Scanner.parse(line), .onDevice) }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let session = ai.generativeModelSession(model: .hybridModel(primary: .systemModel(), secondary: .geminiModel(name: model)))
        let r = try await session.respond(to: Scanner.linePrompt(line), generating: SpokenItem.self)
        // The SDK stamps on-device responses with this model name (FirebaseAI SystemLanguageModel+LanguageModel.swift).
        let onDevice = r.rawResponse.modelVersion.hasPrefix("apple-foundation-models")
        return (r.content, onDevice ? .onDevice : .inCloud)
    }

    enum CloudError: LocalizedError {
        case notConfigured, noMatch
        var errorDescription: String? { self == .notConfigured ? "Cloud is not configured on this build" : "No match found" }
    }
}

private final class AppAttestFactory: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? { AppAttestProvider(app: app) }
}
