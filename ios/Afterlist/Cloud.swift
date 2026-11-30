import Foundation
import UIKit
import FirebaseCore
import FirebaseAppCheck
import FirebaseAILogic
import FirebaseRemoteConfig
import FoundationModels

/// The cloud half. An owner-drawn crop of one item, plus its name; and, only on an iPhone with no on-device model and
/// only for a batch the owner said yes to, the downscaled photo for the scan.
enum Cloud {
    nonisolated(unsafe) private(set) static var configured = false
    /// Live settings: code defaults, then Remote Config once fetched (`loadConfig`).
    nonisolated(unsafe) private(set) static var config = Config.defaults
    static var model: String { config.cloudModel }

    /// Reads the control plane down (never up): cloud model, cloud-scan kill switch, thinking on identify, SB 495 numbers.
    /// Only with a configured project; the defaults keep the app whole if it fails or is offline.
    @MainActor static func loadConfig() async -> Config {
        guard configured else { return config }
        let rc = RemoteConfig.remoteConfig()
        let settings = RemoteConfigSettings()
        #if DEBUG
        settings.minimumFetchInterval = 60
        #else
        settings.minimumFetchInterval = 3600
        #endif
        rc.configSettings = settings
        rc.setDefaults(Config.defaults.strings as [String: NSObject])
        _ = try? await rc.fetchAndActivate()  // offline or not set up: keep what we have
        config = Config.read({ Config.Key.all.contains($0) ? rc.configValue(forKey: $0).stringValue : nil })
        return config
    }

    /// With thinking on, Gemini also returns a short summary of how it searched and compared ("How it matched").
    private static func identifyModel() -> GenerativeModel {
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let gc = config.identifyThinking ? GenerationConfig(temperature: 0.2, thinkingConfig: ThinkingConfig(includeThoughts: true)) : GenerationConfig(temperature: 0.2)
        return ai.generativeModel(modelName: model, generationConfig: gc, tools: [.googleSearch(), .urlContext()])
    }

    /// Price lookups are simple and run in batches, so they think at the LOW level: less quota and a faster reply. No thought
    /// summary ("How it matched" is only on identify and search shops). Older models that reject a level get none.
    private static func priceModel() -> GenerativeModel {
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let gc = Config.takesThinkingLevel(model) ? GenerationConfig(temperature: 0.2, thinkingConfig: ThinkingConfig(thinkingLevel: .low)) : GenerationConfig(temperature: 0.2)
        return ai.generativeModel(modelName: model, generationConfig: gc, tools: [.googleSearch(), .urlContext()])
    }

    /// Google's Search suggestion markup, which must be shown with grounded results (rendered isolated, see SearchSuggestion).
    static func searchHtml(_ r: GenerateContentResponse) -> String? {
        guard let h = r.candidates.first?.groundingMetadata?.searchEntryPoint?.renderedContent, !h.isEmpty else { return nil }
        return h
    }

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
        var tokens: Int
        /// Shop pages URL context really read, from the first candidate's metadata.
        var read: [String]
        /// Gemini's own thought summary, when thinking is on. Plain text.
        var thinking: String? = nil
        /// `generativeModel` only calls the cloud, so every reply here really ran there.
        var source: Source = .inCloud
        /// Google Search suggestion markup to show with these results (Google requires it); nil when none came back.
        var searchHtml: String? = nil
        /// True when URL context read this candidate's page (host without www, path without trailing slash).
        func pageRead(_ c: Candidate) -> Bool { !c.url.isEmpty && read.contains { Cloud.urlKey($0) == Cloud.urlKey(c.url) } }
    }

    static func urlKey(_ u: String) -> String {
        guard let x = URL(string: u), var host = x.host() else { return u }
        if host.hasPrefix("www.") { host.removeFirst(4) }
        var path = x.path(percentEncoded: true)
        if path.hasSuffix("/") { path.removeLast() }
        return host + (x.port.map { ":\($0)" } ?? "") + path
    }

    /// Tokens the cloud billed for a reply, from its own usage metadata.
    static func tokens(_ r: GenerateContentResponse) -> Int { r.usageMetadata?.totalTokenCount ?? 0 }
    /// Prompt tokens Gemini served from its implicit cache, as the reply reports them (0 when nothing was reused).
    /// Prompts put the fixed instructions first so a hit is possible; most are below the cache's minimum size, so this is usually 0.
    static func cached(_ r: GenerateContentResponse) -> Int { r.usageMetadata?.cachedContentTokenCount ?? 0 }

    /// Candidates plus the proof: search sources and the shop pages URL context actually read.
    private static func grounded(text: String, thinking: String, meta: GroundingMetadata?, urls: URLContextMetadata?, tokens: Int, bytes: Int) throws -> Identified {
        let candidates = parseCandidates(text)
        guard !candidates.isEmpty else { throw CloudError.noMatch }
        let links = (meta?.groundingChunks ?? []).compactMap { c -> Price.Link? in
            guard let uri = c.web?.uri else { return nil }
            return Price.Link(title: c.web?.title ?? uri, uri: uri)
        }
        let read = (urls?.urlMetadata ?? []).compactMap { $0.retrievalStatus == .success ? $0.retrievedURL?.absoluteString : nil }
        let t = thinking.trimmingCharacters(in: .whitespacesAndNewlines)
        let html = meta?.searchEntryPoint?.renderedContent
        return Identified(candidates: candidates, sources: Array(links.prefix(3)), bytesSent: bytes, tokens: tokens, read: read, thinking: t.isEmpty ? nil : t, searchHtml: html?.isEmpty == false ? html : nil)
    }

    /// Streams a grounded call so "How it matched" (the model's own thought summary) appears while it searches; [onThinking]
    /// hears the summary so far, as plain text. The reply is rebuilt from the chunks: the answer text, the last non-empty
    /// grounding metadata (it carries the Search suggestion Google requires), the first URL-context metadata and the last
    /// usage metadata. Same rules as the web's ChunkFold (src/stream.ts). [onSend] hears the bytes once the request went
    /// out, on a reply or on a failure after sending (not on an App Check refusal), as before.
    @MainActor private static func streamGrounded(_ parts: [any PartsRepresentable], bytes: Int, onSend: @MainActor (Int, Int, Int) -> Void, onThinking: @MainActor (String) -> Void) async throws -> Identified {
        var text = "", thinking = ""
        var usage: GenerateContentResponse.UsageMetadata?
        var meta: GroundingMetadata?, urls: URLContextMetadata?
        do {
            for try await c in try identifyModel().generateContentStream([ModelContent(parts: parts)]) {
                text += c.text ?? ""
                if let u = c.usageMetadata { usage = u }
                let c0 = c.candidates.first
                if let g = c0?.groundingMetadata, !g.groundingChunks.isEmpty || g.searchEntryPoint != nil { meta = g }
                if urls == nil, let u = c0?.urlContextMetadata, !u.urlMetadata.isEmpty { urls = u }
                if let t = c.thoughtSummary, !t.isEmpty { thinking += t; onThinking(thinking) }
            }
        } catch {
            if String(describing: error).range(of: "app ?check", options: [.regularExpression, .caseInsensitive]) == nil { onSend(bytes, usage?.totalTokenCount ?? 0, 0) }
            throw error
        }
        onSend(bytes, usage?.totalTokenCount ?? 0, usage?.cachedContentTokenCount ?? 0)
        return try grounded(text: text, thinking: thinking, meta: meta, urls: urls, tokens: usage?.totalTokenCount ?? 0, bytes: bytes)
    }

    /// Fixed instructions first, the item last, so identify calls share their opening text (see `cached`). Same as the web's IDENTIFY_PROMPT.
    static func identifyPrompt(kind: String, label: String?, printed: String) -> String {
        """
        The owner of a home lost in a fire, flood or burglary must list one household item on a home insurance contents claim. The photo is a crop of that item.
        Find the exact product if you can. Search shops and the maker's catalogue, and compare shape, materials, legs, handles, seams and hardware with the photo. Lookalikes from other makers are common, so only call it exact when the details match. If text printed on the item is given below, treat it as the strongest evidence.
        Reply with only this JSON, no prose:
        {"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
        Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words. If you cannot find the exact product, give the closest comparable new products.

        Item: \(label ?? kind)
        """ + (printed.isEmpty ? "" : "\nText printed on the item: \"\(printed)\"")
    }

    /// Only the owner-approved crop and the text read from it on this iPhone are sent.
    /// [onSend] hears the bytes once the crop has gone out: on a reply, or on a failure after sending (not an App Check refusal).
    /// [onThinking] hears "How it matched" as it streams (only when Remote Config has thinking on).
    @MainActor static func identify(crop: UIImage, kind: String, label: String?, printed: String, onSend: @MainActor (Int, Int, Int) -> Void, onThinking: @MainActor (String) -> Void = { _ in }) async throws -> Identified {
        guard configured else { throw CloudError.notConfigured }
        let jpeg = crop.jpegData(compressionQuality: 0.85) ?? Data()
        return try await streamGrounded([identifyPrompt(kind: kind, label: label, printed: printed), crop], bytes: jpeg.count + printed.utf8.count, onSend: onSend, onThinking: onThinking)
    }

    /// Fixed instructions first, the owner's words last (see `cached`). Same as the web's SHOP_PROMPT.
    static func shopPrompt(_ words: String) -> String {
        """
        The owner of a home lost in a fire, flood or burglary must list one belonging on a home insurance contents claim. Their own words for it are at the end.
        Find that product, or if it is not specific enough, the closest comparable new products. Search shops and the maker's catalogue.
        Reply with only this JSON, no prose:
        {"candidates":[{"make":string,"model":string,"usd":number,"url":string,"why":string}]}
        Up to 3 candidates, most likely first. usd is the price of a new one today in the United States. url is the product page you found. why names the matching details in under 12 words.

        In their own words: "\(words)"
        """
    }

    /// Only the owner's own words (shown to them first) go to Google Search; no photo, no audio.
    /// [onSend] hears the bytes once the words have gone out: on a reply, or on a failure after sending (not an App Check refusal),
    /// the same rule as the cloud scan.
    @MainActor static func searchShops(words: String, onSend: @MainActor (Int, Int, Int) -> Void, onThinking: @MainActor (String) -> Void = { _ in }) async throws -> Identified {
        guard configured else { throw CloudError.notConfigured }
        return try await streamGrounded([shopPrompt(words)], bytes: words.utf8.count, onSend: onSend, onThinking: onThinking)
    }

    /// One reply for a room batch: a candidate per item (nil where nothing was found).
    struct Suggestions: Sendable {
        var perItem: [Candidate?]
        var sources: [Price.Link]
        var bytesSent: Int
        /// This SDK class only calls the cloud, so every reply really ran there.
        var source: Source = .inCloud
        var searchHtml: String? = nil
    }

    /// Suggest prices for kept items: cloud with Google Search. Only each item's name and room leave (Prices.batchWords), shown first; no photo.
    /// [onSend] hears the bytes once the words have gone out: on a reply, or on a failure after sending (not an App Check refusal).
    @MainActor static func suggestPrices(_ batch: Prices.Batch, onSend: @MainActor (Int, Int, Int) -> Void) async throws -> Suggestions {
        guard configured else { throw CloudError.notConfigured }
        let gm = priceModel()
        let bytes = Prices.batchWords(batch).utf8.count
        let r: GenerateContentResponse
        do { r = try await gm.generateContent(Prices.prompt(batch.items.map(Prices.words))) } catch {
            if String(describing: error).range(of: "app ?check", options: [.regularExpression, .caseInsensitive]) == nil { onSend(bytes, 0, 0) }
            throw error
        }
        onSend(bytes, tokens(r), cached(r))
        let links = (r.candidates.first?.groundingMetadata?.groundingChunks ?? []).compactMap { c -> Price.Link? in
            guard let uri = c.web?.uri else { return nil }
            return Price.Link(title: c.web?.title ?? uri, uri: uri)
        }
        return Suggestions(perItem: Prices.parse(r.text ?? "", count: batch.items.count), sources: Array(links.prefix(3)), bytesSent: bytes, searchHtml: searchHtml(r))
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

    /// The owner's line read into fields. [source] is where a model ran, or nil when no model ran ("As typed": fixed rules
    /// on this iPhone, `Line.swift`). [tokens] is set only for "Tidy with cloud AI".
    struct ReadLine: Sendable { var fields: LineFields; var source: Source?; var tokens: Int = 0 }

    private static func fields(_ line: String, _ r: SpokenItem) -> LineFields {
        // The model has no price slot; a price the owner said is kept from the rules.
        LineFields(room: r.room, kind: r.kind.rawValue, name: r.name.trimmingCharacters(in: .whitespaces).isEmpty ? line : r.name, count: min(50, max(1, r.count)), usd: Line.parse(line).usd)
    }

    /// Spoken or typed line → fields, never a dead end. With Apple's on-device model: that model, on this iPhone only
    /// (Firebase's `systemModel` session, no cloud model given). Without one, or if it fails: fixed rules, no model.
    /// Nothing is sent either way; the cloud reads the words only through `tidyLineInCloud`, on the owner's tap.
    static func parse(_ line: String) async -> ReadLine {
        if Scanner.availability == .available {
            do {
                if configured {
                    let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
                    let r = try await ai.generativeModelSession(model: .systemModel()).respond(to: Scanner.linePrompt(line), generating: SpokenItem.self)
                    // The SDK stamps on-device responses with this model name (FirebaseAI SystemLanguageModel+LanguageModel.swift).
                    if r.rawResponse.modelVersion.hasPrefix("apple-foundation-models") { return ReadLine(fields: fields(line, r.content), source: .onDevice) }
                } else {
                    return ReadLine(fields: fields(line, try await Scanner.parse(line)), source: .onDevice)
                }
            } catch { /* fall through to the rules */ }
        }
        return ReadLine(fields: Line.parse(line), source: nil)
    }

    /// Only on the owner's tap, after they have seen the exact words: the same prompt and fields from Gemini.
    /// [onSend] hears the bytes once the words have gone out.
    @MainActor static func tidyLineInCloud(_ line: String, onSend: @MainActor (Int, Int, Int) -> Void) async throws -> ReadLine {
        guard configured else { throw CloudError.notConfigured }
        let prompt = Scanner.linePrompt(line)
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        do {
            let r = try await ai.generativeModelSession(model: .geminiModel(name: model)).respond(to: prompt, generating: SpokenItem.self)
            let t = tokens(r.rawResponse)
            onSend(prompt.utf8.count, t, cached(r.rawResponse))
            return ReadLine(fields: fields(line, r.content), source: .inCloud, tokens: t)
        } catch {
            if String(describing: error).range(of: "app ?check", options: [.regularExpression, .caseInsensitive]) == nil { onSend(prompt.utf8.count, 0, 0) }
            throw error
        }
    }

    /// Printed text (read by Apple Vision on the crop) → make and model, through Firebase's on-device model only: no cloud
    /// model is given, so nothing here can leave the iPhone. Firebase's on-device path takes text, not images, which is why
    /// Vision reads the crop first. Returns the kept words and where the call ran (from the response, never assumed).
    static func labelFields(_ text: String) async throws -> (printed: String, source: Source) {
        guard configured else { throw CloudError.notConfigured }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let session = ai.generativeModelSession(model: .systemModel())
        let r = try await session.respond(to: PrintedLabel.prompt(text), generating: LabelFields.self)
        // The SDK stamps on-device responses with this model name (FirebaseAI SystemLanguageModel+LanguageModel.swift).
        guard r.rawResponse.modelVersion.hasPrefix("apple-foundation-models") else { throw CloudError.empty }
        return (PrintedLabel.printed(make: r.content.make, model: r.content.model, from: text), .onDevice)
    }

    /// Same prompts and schemas as the on-device scan, cloud only. [onSend] hears each request that went out,
    /// on a reply or on a failure after sending; an App Check refusal comes before the request and counts nothing.
    @MainActor static func scanner(onSend: @escaping @MainActor (Int, Int) -> Void) -> ScanRunner { CloudScan(onSend: onSend) }

    struct Written: Sendable { var text: String; var source: Source; var bytesSent: Int; var tokens: Int }

    /// Cover letter, cloud first: Gemini writes it; offline (or with the API off) the SDK falls back to Apple's on-device model.
    /// Streams the text so far into [onText]. [onSend] hears the bytes and tokens only when the reply came from the cloud.
    /// Without Firebase, the on-device model writes it directly.
    @MainActor static func writeLetter(_ prompt: String, onText: @MainActor (String) -> Void, onSend: @MainActor (Int, Int, Int) -> Void) async throws -> Written {
        guard configured else {
            var text = ""
            for try await s in LanguageModelSession().streamResponse(to: prompt) { text = s.content; onText(text) }
            return Written(text: text, source: .onDevice, bytesSent: 0, tokens: 0)
        }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let session = ai.generativeModelSession(model: .hybridModel(primary: .geminiModel(name: model), secondary: .systemModel()))
        var text = ""
        var last: GenerateContentResponse?
        for try await s in session.streamResponse(to: prompt, options: GenerationConfig(temperature: 0.3)) { text = s.content; last = s.rawResponse; onText(text) }
        guard let last, !text.isEmpty else { throw CloudError.empty }
        // The SDK stamps on-device responses with this model name (FirebaseAI SystemLanguageModel+LanguageModel.swift).
        let source: Source = last.modelVersion.hasPrefix("apple-foundation-models") ? .onDevice : .inCloud
        let bytes = source == .inCloud ? prompt.utf8.count : 0
        let t = source == .inCloud ? tokens(last) : 0
        if bytes > 0 { onSend(bytes, t, cached(last)) }
        return Written(text: text, source: source, bytesSent: bytes, tokens: t)
    }

    enum CloudError: LocalizedError {
        case notConfigured, noMatch, empty, scanOff
        var errorDescription: String? {
            switch self {
            case .notConfigured: "Cloud is not configured on this build"
            case .noMatch: "No match found"
            case .empty: "Nothing came back"
            case .scanOff: "Cloud scan is off on this build"
            }
        }
    }
}

/// This SDK class only calls the cloud, so every reply really ran there.
@MainActor private struct CloudScan: ScanRunner {
    let runsOn = Source.inCloud
    let onSend: @MainActor (Int, Int) -> Void

    private func send(_ schema: Schema, _ prompt: String, _ image: ScanImage) async throws -> String {
        guard Cloud.configured else { throw Cloud.CloudError.notConfigured }
        let ai = FirebaseAI.firebaseAI(backend: .googleAI(), useLimitedUseAppCheckTokens: true)
        let gm = ai.generativeModel(modelName: Cloud.model, generationConfig: GenerationConfig(temperature: 0, responseMIMEType: "application/json", responseSchema: schema))
        let bytes = image.jpeg.count + prompt.utf8.count
        let r: GenerateContentResponse
        do { r = try await gm.generateContent(prompt, InlineDataPart(data: image.jpeg, mimeType: "image/jpeg")) } catch {
            if String(describing: error).range(of: "app ?check", options: [.regularExpression, .caseInsensitive]) == nil { onSend(bytes, 0) }
            throw error
        }
        onSend(bytes, Cloud.tokens(r))
        return r.text ?? "{}"
    }

    func list(_ image: ScanImage) async throws -> ListPass {
        guard Cloud.config.cloudScan else { throw Cloud.CloudError.scanOff }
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
