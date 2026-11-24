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

    static func price(crop: UIImage, kind: String, label: String?) async throws -> Price {
        guard configured else { throw CloudError.notConfigured }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let gm = ai.generativeModel(modelName: model, tools: [.googleSearch()])
        let prompt = """
        This cropped photo shows one household item (\(label ?? kind)) that was lost and must be listed on a home insurance contents claim.
        Identify its make and model if you can tell, otherwise describe it in a few words. Then search for what it costs to buy a comparable new one today in the United States.
        Reply with only this JSON, no prose: {"make": string, "model": string, "usd": number}
        Use "" for make or model you cannot tell. usd is one typical new replacement price in US dollars.
        """
        let jpeg = crop.jpegData(compressionQuality: 0.85) ?? Data()
        let r = try await gm.generateContent(crop, prompt)
        let text = r.text ?? ""
        guard let a = text.firstIndex(of: "{"), let b = text.lastIndex(of: "}"),
              let obj = try JSONSerialization.jsonObject(with: Data(text[a...b].utf8)) as? [String: Any],
              let usd = (obj["usd"] as? NSNumber)?.doubleValue, usd > 0 else { throw CloudError.noPrice }
        let links = (r.candidates.first?.groundingMetadata?.groundingChunks ?? []).compactMap { c -> Price.Link? in
            guard let uri = c.web?.uri else { return nil }
            return Price.Link(title: c.web?.title ?? uri, uri: uri)
        }
        return Price(make: obj["make"] as? String ?? "", model: obj["model"] as? String ?? "", usd: usd.rounded(), sources: Array(links.prefix(3)), source: .inCloud, bytesSent: jpeg.count)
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
        case notConfigured, noPrice
        var errorDescription: String? { self == .notConfigured ? "Cloud is not configured on this build" : "No price found" }
    }
}

private final class AppAttestFactory: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? { AppAttestProvider(app: app) }
}
