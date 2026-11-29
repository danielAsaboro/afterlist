import Foundation
import UIKit
import FirebaseCore
import FirebaseAppCheck
import FirebaseAILogic

/// The cloud half. An owner-drawn crop of one item, plus its name; and, only on an iPhone with no on-device model and
/// only for a batch the owner said yes to, the downscaled photo for the scan.
enum Cloud {
    static let model = "gemini-3.5-flash-lite"
    nonisolated(unsafe) private(set) static var configured = false

    /// Firebase is configured only when GoogleService-Info.plist is bundled; otherwise the app is on-device only.
    static func configure() {
        guard Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist") != nil else { return }
        #if DEBUG
        // A debug token passed at launch (FIRAAppCheckDebugToken, e.g. via `devicectl --environment-variables`) is kept
        // where the debug provider looks next time, so launches from the home screen use the same registered token.
        if let t = ProcessInfo.processInfo.environment["FIRAAppCheckDebugToken"], !t.isEmpty { UserDefaults.standard.set(t, forKey: "GACAppCheckDebugToken") }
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
        /// `generativeModel` only calls the cloud, so every reply here really ran there.
        var source: Source = .inCloud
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
    /// [onSend] hears the bytes once the crop has gone out: on a reply, or on a failure after sending (not an App Check refusal).
    @MainActor static func identify(crop: UIImage, kind: String, label: String?, printed: String, onSend: @MainActor (Int) -> Void) async throws -> Identified {
        guard configured else { throw CloudError.notConfigured }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let gm = ai.generativeModel(modelName: model, tools: [.googleSearch(), .urlContext()])
        let jpeg = crop.jpegData(compressionQuality: 0.85) ?? Data()
        let bytes = jpeg.count + printed.utf8.count
        let r: GenerateContentResponse
        do { r = try await gm.generateContent(crop, identifyPrompt(kind: kind, label: label, printed: printed)) } catch {
            if String(describing: error).range(of: "app ?check", options: [.regularExpression, .caseInsensitive]) == nil { onSend(bytes) }
            throw error
        }
        onSend(bytes)
        let candidates = parseCandidates(r.text ?? "")
        guard !candidates.isEmpty else { throw CloudError.noMatch }
        let links = (r.candidates.first?.groundingMetadata?.groundingChunks ?? []).compactMap { c -> Price.Link? in
            guard let uri = c.web?.uri else { return nil }
            return Price.Link(title: c.web?.title ?? uri, uri: uri)
        }
        return Identified(candidates: candidates, sources: Array(links.prefix(3)), bytesSent: bytes)
    }

    /// Same prompt as the web's SHOP_PROMPT (src/firebase.ts).
    static func shopPrompt(_ words: String) -> String {
        """
        The owner of a home lost in a fire, flood or burglary must list one belonging on a home insurance contents claim. In their own words it was: "\(words)".
        Find that product, or if it is not specific enough, the closest comparable new products. Search shops and the maker's catalogue.
        Reply with only this JSON, no prose:
        {"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
        Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words.
        """
    }

    /// Only the owner's own words (shown to them first) go to Google Search; no photo, no audio.
    /// [onSend] hears the bytes once the words have gone out: on a reply, or on a failure after sending (not an App Check refusal),
    /// the same rule as the cloud scan.
    @MainActor static func searchShops(words: String, onSend: @MainActor (Int) -> Void) async throws -> Identified {
        guard configured else { throw CloudError.notConfigured }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let gm = ai.generativeModel(modelName: model, tools: [.googleSearch(), .urlContext()])
        let bytes = words.utf8.count
        let r: GenerateContentResponse
        do { r = try await gm.generateContent(shopPrompt(words)) } catch {
            if String(describing: error).range(of: "app ?check", options: [.regularExpression, .caseInsensitive]) == nil { onSend(bytes) }
            throw error
        }
        onSend(bytes)
        let candidates = parseCandidates(r.text ?? "")
        guard !candidates.isEmpty else { throw CloudError.noMatch }
        let links = (r.candidates.first?.groundingMetadata?.groundingChunks ?? []).compactMap { c -> Price.Link? in
            guard let uri = c.web?.uri else { return nil }
            return Price.Link(title: c.web?.title ?? uri, uri: uri)
        }
        return Identified(candidates: candidates, sources: Array(links.prefix(3)), bytesSent: bytes)
    }

    /// One reply for a room batch: a candidate per item (nil where nothing was found).
    struct Suggestions: Sendable {
        var perItem: [Candidate?]
        var sources: [Price.Link]
        var bytesSent: Int
        /// This SDK class only calls the cloud, so every reply really ran there.
        var source: Source = .inCloud
    }

    /// Suggest prices for kept items: cloud with Google Search. Only each item's name and room leave (Prices.batchWords), shown first; no photo.
    /// [onSend] hears the bytes once the words have gone out: on a reply, or on a failure after sending (not an App Check refusal).
    @MainActor static func suggestPrices(_ batch: Prices.Batch, onSend: @MainActor (Int) -> Void) async throws -> Suggestions {
        guard configured else { throw CloudError.notConfigured }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let gm = ai.generativeModel(modelName: model, tools: [.googleSearch(), .urlContext()])
        let bytes = Prices.batchWords(batch).utf8.count
        let r: GenerateContentResponse
        do { r = try await gm.generateContent(Prices.prompt(batch.items.map(Prices.words))) } catch {
            if String(describing: error).range(of: "app ?check", options: [.regularExpression, .caseInsensitive]) == nil { onSend(bytes) }
            throw error
        }
        onSend(bytes)
        let links = (r.candidates.first?.groundingMetadata?.groundingChunks ?? []).compactMap { c -> Price.Link? in
            guard let uri = c.web?.uri else { return nil }
            return Price.Link(title: c.web?.title ?? uri, uri: uri)
        }
        return Suggestions(perItem: Prices.parse(r.text ?? "", count: batch.items.count), sources: Array(links.prefix(3)), bytesSent: bytes)
    }

    /// A cloud failure in words the owner can act on (same wording as the web's cloudError).
    static func friendly(_ error: Error) -> String {
        let m = String(describing: error)
        if m.range(of: "429|quota|RESOURCE_EXHAUSTED", options: [.regularExpression, .caseInsensitive]) != nil { return "The cloud is over its limit right now. Try again later." }
        if m.range(of: "app ?check", options: [.regularExpression, .caseInsensitive]) != nil { return "This app couldn’t prove it is genuine (App Check). Nothing was sent." }
        if m.range(of: "offline|network|timed out|NSURLErrorDomain", options: [.regularExpression, .caseInsensitive]) != nil { return "Couldn’t reach the cloud. Check the connection and try again." }
        let d = error.localizedDescription
        return d.count > 140 ? String(d.prefix(140)) + "…" : d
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

    /// Same prompts and schemas as the on-device scan, cloud only. [onSend] hears each request that went out,
    /// on a reply or on a failure after sending; an App Check refusal comes before the request and counts nothing.
    @MainActor static func scanner(onSend: @escaping @MainActor (Int) -> Void) -> ScanRunner { CloudScan(onSend: onSend) }

    enum CloudError: LocalizedError {
        case notConfigured, noMatch
        var errorDescription: String? { self == .notConfigured ? "Cloud is not configured on this build" : "No match found" }
    }
}

/// This SDK class only calls the cloud, so every reply really ran there.
@MainActor private struct CloudScan: ScanRunner {
    let runsOn = Source.inCloud
    let onSend: @MainActor (Int) -> Void

    private func send(_ schema: Schema, _ prompt: String, _ image: ScanImage) async throws -> String {
        guard Cloud.configured else { throw Cloud.CloudError.notConfigured }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let gm = ai.generativeModel(modelName: Cloud.model, generationConfig: GenerationConfig(temperature: 0, responseMIMEType: "application/json", responseSchema: schema))
        let bytes = image.jpeg.count + prompt.utf8.count
        let r: GenerateContentResponse
        do { r = try await gm.generateContent(InlineDataPart(data: image.jpeg, mimeType: "image/jpeg"), prompt) } catch {
            if String(describing: error).range(of: "app ?check", options: [.regularExpression, .caseInsensitive]) == nil { onSend(bytes) }
            throw error
        }
        onSend(bytes)
        return r.text ?? "{}"
    }

    func list(_ image: ScanImage) async throws -> ListPass {
        let schema = Schema.object(properties: ["room": .enumeration(values: Room.allCases.map(\.rawValue)), "kinds": .array(items: .enumeration(values: Kind.allCases.map(\.rawValue)))])  // no maxItems: the cloud calls it "too many states"; twoPass caps at 25
        let text = try await send(schema, Scanner.scanPrompt, image)
        let o = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:]
        return ListPass(room: o["room"] as? String ?? "other", kinds: o["kinds"] as? [String] ?? [], source: .inCloud, bytesSent: image.jpeg.count + Scanner.scanPrompt.utf8.count)
    }

    func count(_ image: ScanImage, kinds: [String]) async throws -> CountPass {
        let schema = Schema.object(properties: Dictionary(uniqueKeysWithValues: kinds.map { ($0, Schema.integer()) }))
        let text = try await send(schema, Scanner.countPrompt, image)
        let o = (try? JSONSerialization.jsonObject(with: Data(text.utf8))) as? [String: Any] ?? [:]
        return CountPass(counts: Dictionary(uniqueKeysWithValues: kinds.map { ($0, (o[$0] as? NSNumber)?.intValue ?? 0) }), source: .inCloud, bytesSent: image.jpeg.count + Scanner.countPrompt.utf8.count)
    }
}

private final class AppAttestFactory: NSObject, AppCheckProviderFactory {
    func createProvider(with app: FirebaseApp) -> AppCheckProvider? { AppAttestProvider(app: app) }
}
