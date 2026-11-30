import Foundation
import SwiftUI
import PhotosUI
import AVFoundation
import FoundationModels
import CoreTransferable
import UniformTypeIdentifiers

struct Movie: Transferable {
    let url: URL
    static var transferRepresentation: some TransferRepresentation {
        FileRepresentation(contentType: .movie) { SentTransferredFile($0.url) } importing: { received in
            let copy = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString + "." + received.file.pathExtension)
            try FileManager.default.copyItem(at: received.file, to: copy)
            return Movie(url: copy)
        }
    }
}

/// One cloud call: what went, its bytes, and the tokens the cloud reported for it. `cached` is the part of the prompt Gemini
/// says it served from its implicit cache (usageMetadata.cachedContentTokenCount); nil or 0 when none.
struct SentEntry: Codable, Identifiable, Sendable { var id = UUID(); var what: String; var bytes: Int; var tokens: Int? = nil; var cached: Int? = nil }
/// Bytes handed to one of the household's own devices over the same Wi-Fi link: never through a server.
struct HandedEntry: Codable, Identifiable, Sendable { var id = UUID(); var to: String; var bytes: Int }

@MainActor @Observable
final class AppModel {
    var photos: [Photo] = []
    var items: [Item] = []
    var sent: [SentEntry] = []
    /// Lists from other devices: item fields only. Their photos join `photos`, with ids like "Laptop:p3".
    var shared: [Item] = []
    var handed: [HandedEntry] = []
    /// What other devices call this one; the owner can change it when connecting.
    var myName = "iPhone"
    var limit: Double = 150_000
    var californiaTotalLoss = false
    /// The household and policy the list is for. Kept on this iPhone only; never exported or sent.
    var household = ""
    var insurer = ""
    var policyNumber = ""
    var modelState = ""
    var deviceReady = false
    /// True only when this iPhone can't run the on-device model at all (not merely switched off or downloading).
    var noDeviceModel = false
    /// The owner's yes to the cloud scan, per batch. In memory only: never saved, never assumed for the next batch.
    private let consent = CloudConsent()
    /// Photos the consent question is open for; empty when it isn't showing.
    var askingCloud: [String] = []
    var cloudOffer: Bool { noDeviceModel && Cloud.configured && config.cloudScan }
    /// Remote Config settings; the defaults hold until (and unless) a fetch arrives.
    var config = Config.defaults
    /// Every model call, by where it ran.
    var runs = Runs()
    private func ran(_ s: Source) { runs.add(s); save() }
    /// Photos still waiting that the owner hasn't said yes to; with no model they wait until asked again.
    var unasked: [String] { photos.filter { $0.status == .waiting && !consent.has($0.id) }.map(\.id) }
    func hasCloudYes(_ id: String) -> Bool { consent.has(id) }
    var busy = false
    /// What the last add did, in plain words ("Already added: 1 photo."); shown and announced.
    var notice = ""
    /// Earlier scans by file hash (`Intake`): a file added again gets its result back without a model call.
    private var scanCache: [String: Intake.CachedScan] = [:]
    let device = "This iPhone"
    private var seq = 0
    /// The owner's answers to "Same one?", by pair of sightings.
    private var answers: [String: Bool] = [:]
    private func remerge(_ base: [Item]? = nil) { items = mergeItems(photos, base ?? items, answers: answers) }
    /// This iPhone's items with lists from other devices folded in. What every screen, total and export shows.
    var view: [Item] { combine(items, shared) }
    func answer(_ a: String, _ b: String, same: Bool) { answers[Grouping.pairKey(a, b)] = same; remerge(); save() }
    private var scanning = false

    private let dir: URL = {
        let d = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("afterlist", isDirectory: true)
        try? FileManager.default.createDirectory(at: d.appendingPathComponent("photos"), withIntermediateDirectories: true)
        return d
    }()

    init() { restore(); refreshModel() }

    /// Remote Config, after Firebase is configured. Never blocks the UI: the defaults are already in use.
    func loadConfig() async {
        config = await Cloud.loadConfig()
        refreshModel()
    }

    // MARK: on-device model
    func refreshModel() {
        switch Scanner.availability {
        case .available: modelState = "On-device model ready"; deviceReady = true
        case .unavailable(.appleIntelligenceNotEnabled): modelState = "Turn on Apple Intelligence to read photos"; deviceReady = false
        case .unavailable(.modelNotReady): modelState = "On-device model downloading…"; deviceReady = false
        case .unavailable(.deviceNotEligible): modelState = "This iPhone can’t run the on-device model"; deviceReady = false
        default: modelState = "On-device model unavailable"; deviceReady = false
        }
        if case .unavailable(.deviceNotEligible) = Scanner.availability { noDeviceModel = true } else { noDeviceModel = false }
        #if DEBUG
        // Debug builds only: `-forceNoDeviceModel` makes the simulator act like an iPhone that can't run Apple's model,
        // so the cloud consent flow can be tried. Release builds always use the real availability.
        if ProcessInfo.processInfo.arguments.contains("-forceNoDeviceModel") { noDeviceModel = true; deviceReady = false; modelState = "This iPhone can’t run the on-device model" }
        #endif
        if cloudOffer { modelState = "This iPhone can’t run the on-device model: photos are read in the cloud only if you say yes" }
        pump()
    }

    // MARK: photos
    /// Ids from other devices ("Mum's phone:p3") are percent-encoded into a safe file name; "p3" stays "p3".
    func imageURL(_ id: String) -> URL { dir.appendingPathComponent("photos/\(id.addingPercentEncoding(withAllowedCharacters: .alphanumerics) ?? id).jpg") }
    func image(_ id: String) -> UIImage? { UIImage(contentsOfFile: imageURL(id).path) }

    func add(_ picks: [PhotosPickerItem]) async {
        busy = true
        defer { busy = false }
        let before = Set(photos.map(\.id))
        var added = 0, reused = 0, retried = 0, dupePhotos = 0, dupeVideos = 0
        var dupeHashes = Set<String>()
        /// One file at a time, so a duplicate later in the same batch is caught by the copy just added.
        func admit(_ hash: String?, video: Bool) -> Bool {
            guard let hash else { return true } // no hash only means it can't be recognised as a duplicate
            let plan = Intake.planAdd([hash], hash: { $0 }, photos: photos)
            // A file whose earlier copy only failed is read again from scratch.
            for id in plan.replace { try? FileManager.default.removeItem(at: imageURL(id)) }
            photos.removeAll { plan.replace.contains($0.id) }
            for k in photos.indices where plan.retry.contains(photos[k].id) { photos[k].status = .waiting; photos[k].error = nil }
            retried += plan.retry.count
            guard plan.add.isEmpty else { return true }
            if video { dupeVideos += 1 } else { dupePhotos += 1 }
            dupeHashes.insert(hash)
            return false
        }
        for pick in picks {
            // Each file is hashed once, from its original bytes and on this iPhone, before any downscaling.
            if pick.supportedContentTypes.contains(where: { $0.conforms(to: .movie) }), let movie = try? await pick.loadTransferable(type: Movie.self) {
                let hash = await Task.detached { Intake.sha256Hex(file: movie.url) }.value
                if admit(hash, video: true) {
                    added += 1
                    for (i, frame) in await frames(movie.url).enumerated() where store(frame, name: "Video frame \(i + 1)", hash: hash, frame: i) { reused += 1 }
                }
                try? FileManager.default.removeItem(at: movie.url)
            } else if let data = try? await pick.loadTransferable(type: Data.self), let img = UIImage(data: data) {
                let hash = Intake.sha256Hex(data)
                if admit(hash, video: false) {
                    added += 1
                    if store(img, name: "Photo \(photos.count + 1)", hash: hash, frame: nil) { reused += 1 }
                }
            }
        }
        // The photo picker gives no file names, so duplicates are counted, not named.
        let dupes = [dupePhotos > 0 ? plural(dupePhotos, "photo") : nil, dupeVideos > 0 ? plural(dupeVideos, "video") : nil].compactMap { $0 }
        notice = [
            added > 0 ? "Added \(plural(added, "file"))." : nil,
            reused > 0 ? "\(plural(reused, "photo")) already read before, not read again." : nil,
            dupes.isEmpty ? nil : "Already added: \(dupes.joined(separator: " and "))."
            , retried > 0 ? "Reading \(plural(retried, "photo")) again." : nil,
        ].compactMap { $0 }.joined(separator: " ")
        if !notice.isEmpty { AccessibilityNotification.Announcement(notice).post() }
        if reused > 0 { remerge() }
        save()
        pump()
        // This batch only, plus copies of it still unread. Earlier photos the owner said Not now to stay unread until asked from Photos.
        if cloudOffer { askCloud(photos.filter { (!before.contains($0.id) || $0.hash.map(dupeHashes.contains) == true) && $0.status == .waiting && !consent.has($0.id) }.map(\.id)) }
    }

    /// Takes one photo off the list. Its scan stays cached by hash, so adding the file again needs no model call.
    func removePhoto(_ id: String) {
        guard let p = photos.first(where: { $0.id == id }), p.status != .scanning else { return }
        photos.removeAll { $0.id == id }
        try? FileManager.default.removeItem(at: imageURL(id))
        notice = "Removed \(photoName(p.name))."
        AccessibilityNotification.Announcement(notice).post()
        remerge(); save()
    }

    /// Asks before anything leaves; the answer comes back through `answerCloud`.
    func askCloud(_ ids: [String]) { if !ids.isEmpty && cloudOffer && askingCloud.isEmpty { askingCloud = ids } }

    /// Not now (or dismissing) sends nothing.
    func answerCloud(_ yes: Bool) {
        if yes { consent.grant(askingCloud) }
        askingCloud = []
        pump()
    }

    /// Keeps a small JPEG of `img`; true when an earlier scan of the same file was restored instead of reading it again.
    private func store(_ img: UIImage, name: String, hash: String?, frame: Int?) -> Bool {
        seq += 1
        let id = "p\(seq)"
        let small = img.scaledToFit(768)
        try? small.jpegData(compressionQuality: 0.85)?.write(to: imageURL(id))
        var p = Photo(id: id, name: name, device: device)
        p.hash = hash; p.frame = frame
        let earlier = Intake.recall(scanCache, p)
        photos.append(earlier ?? p)
        return earlier != nil
    }

    private func frames(_ url: URL, every: Double = 2, max: Int = 12) async -> [UIImage] {
        let asset = AVURLAsset(url: url)
        guard let duration = try? await asset.load(.duration).seconds, duration > 0 else { return [] }
        let gen = AVAssetImageGenerator(asset: asset)
        gen.appliesPreferredTrackTransform = true
        var out: [UIImage] = []
        let step = Swift.max(every, duration / Double(max))
        var t = Swift.min(0.5, duration / 2)
        while t < duration && out.count < max {
            if let cg = try? await gen.image(at: CMTime(seconds: t, preferredTimescale: 600)).image { out.append(UIImage(cgImage: cg)) }
            t += step
        }
        return out
    }

    /// One photo at a time, on this iPhone; in the cloud only on the owner's yes. A failure is shown, never retried elsewhere.
    func pump() {
        guard !scanning else { return }
        scanning = true
        Task {
            defer { scanning = false }
            while let i = photos.firstIndex(where: { $0.status == .waiting && (deviceReady || consent.has($0.id)) }) {
                photos[i].status = .scanning
                let id = photos[i].id
                guard let cg = image(id)?.cgImage, let jpeg = try? Data(contentsOf: imageURL(id)) else { photos[i].status = .failed; photos[i].error = "Can’t read image"; continue }
                let name = photoName(photos[i].name)
                do {
                    // Every cloud byte is counted as it is sent, on one ledger line per photo.
                    var line: UUID?
                    let onSend: @MainActor (Int, Int) -> Void = { [weak self] n, t in
                        guard let self else { return }
                        if line == nil { let e = SentEntry(what: "\(name.hasPrefix("Photo") ? name : "Photo “\(name)”"), smaller copy, to scan", bytes: 0, tokens: 0); line = e.id; self.sent.append(e) }
                        if let k = self.sent.firstIndex(where: { $0.id == line }) { self.sent[k].bytes += n; self.sent[k].tokens = (self.sent[k].tokens ?? 0) + t }
                    }
                    let r = try await scanGated(id, ScanImage(cg: cg, jpeg: jpeg), deviceReady: deviceReady, noDeviceModel: noDeviceModel, consent: consent, device: Counted(inner: Scanner.device, heard: ran), cloud: Counted(inner: Cloud.scanner(onSend: onSend), heard: ran))
                    guard let j = photos.firstIndex(where: { $0.id == id }) else { continue }
                    photos[j].status = .done; photos[j].ms = r.ms; photos[j].source = r.source; photos[j].found = r.found
                    if !photos[j].roomSetByUser { photos[j].room = r.room }
                    // Boxes and embeddings to tell objects apart across photos; a failure only loses the grouping.
                    let seen = await Objects.find(id, cg)
                    if let k = photos.firstIndex(where: { $0.id == id }) { photos[k].sightings = seen; scanCache = Intake.remember(scanCache, photos[k]) }
                } catch {
                    if let j = photos.firstIndex(where: { $0.id == id }) { photos[j].status = .failed; photos[j].error = error.localizedDescription }
                }
                remerge()
                save()
            }
        }
    }

    func setRoom(_ id: String, _ room: Room) {
        guard let i = photos.firstIndex(where: { $0.id == id }) else { return }
        photos[i].room = room; photos[i].roomSetByUser = true
        remerge(); save()
    }

    // MARK: items
    /// Reads the owner's line into fields to check: Apple's on-device model if there is one, else fixed rules. Sends nothing.
    func readLine(_ line: String) async -> Cloud.ReadLine {
        let r = await Cloud.parse(line)
        if let s = r.source { ran(s) }
        return r
    }

    /// Only on the owner's tap: their words, shown first, to the cloud; counted on the ledger.
    func tidyLine(_ line: String) async throws -> Cloud.ReadLine {
        let r = try await Cloud.tidyLineInCloud(line) { [weak self] n, t, c in
            self?.sent.append(SentEntry(what: "Your words, to tidy: “\(line)”", bytes: n, tokens: t, cached: c)); self?.save()
        }
        ran(.inCloud)
        return r
    }

    /// Adds the fields the owner checked (and maybe corrected).
    func addSpoken(_ f: LineFields) {
        let kind = Kind(rawValue: f.kind)?.rawValue ?? "other"
        let key = itemKey(f.room, kind, f.name)
        items.removeAll { $0.key == key }
        var it = Item(key: key, room: f.room, kind: kind, label: f.name, count: f.count, devices: [device], decision: .keep, origin: .spoken)
        it.manualUsd = f.usd
        remerge(items + [it])
        save()
    }

    /// Decisions and prices apply to every copy of an item, here and from other devices.
    func update(_ key: String, _ change: (inout Item) -> Void) {
        for i in items.indices where items[i].key == key { change(&items[i]) }
        for i in shared.indices where shared[i].key == key { change(&shared[i]) }
        save()
    }

    func identify(_ key: String, crop: UIImage, printed: String, onThinking: @MainActor (String) -> Void = { _ in }) async throws -> Cloud.Identified {
        guard let it = view.first(where: { $0.key == key }) else { throw Cloud.CloudError.noMatch }
        let r = try await Cloud.identify(crop: crop, kind: it.kind, label: it.label, printed: printed, onSend: { [weak self] n, t, c in
            self?.sent.append(SentEntry(what: "Crop of \(it.name)\(printed.isEmpty ? "" : " + printed text")", bytes: n, tokens: t, cached: c))
            self?.save()
        }, onThinking: onThinking)
        ran(r.source)
        return r
    }

    /// Printed text on the crop: Apple Vision reads it, then Firebase's on-device model keeps only the make and model
    /// (Cloud.labelFields, text only, never the cloud). That second step is a model call, so it counts as an AI run.
    /// Without Firebase, or if the on-device model can't run, the Vision text is used as before (not a model call).
    func readLabel(_ crop: UIImage) async -> String {
        guard let text = await LabelReader.read(crop), !text.isEmpty else { return "" }
        guard Cloud.configured, Scanner.availability == .available else { return text }
        guard let r = try? await Cloud.labelFields(text) else { return text }
        ran(r.source)
        return r.printed
    }

    /// The owner picked a candidate: this exact product, or a comparable one.
    func choose(_ key: String, _ c: Candidate, _ match: Price.Match, from r: Cloud.Identified) {
        let p = Price(make: c.make, model: c.model, usd: c.usd, sources: r.sources, source: .inCloud, bytesSent: r.bytesSent, match: match, url: c.url.isEmpty ? nil : c.url, why: c.why.isEmpty ? nil : c.why)
        update(key) { $0.price = p; if $0.decision == .pending { $0.decision = .keep } }
    }

    // MARK: search (the list on this iPhone; shops in the cloud only when the owner taps Search shops)
    /// What the owner typed or said into a search field. Shared by Home and Items, in memory only.
    var query = ""

    /// Only the words shown in the sheet are sent; they are counted on the ledger once the reply comes back.
    func searchShops(_ words: String, onThinking: @MainActor (String) -> Void = { _ in }) async throws -> Cloud.Identified {
        let r = try await Cloud.searchShops(words: words, onSend: { [weak self] n, t, c in
            self?.sent.append(SentEntry(what: "Your words, to search shops: “\(words)”", bytes: n, tokens: t, cached: c))
            self?.save()
        }, onThinking: onThinking)
        ran(r.source)
        return r
    }

    /// The owner picked a shop's product for an item on the list (`key`), or for a new item from their words (`key` nil).
    /// Returns the name of the item that got the price.
    @discardableResult
    func chooseShop(_ key: String?, words: String, _ c: Candidate, _ match: Price.Match, from r: Cloud.Identified) -> String {
        let p = Price(make: c.make, model: c.model, usd: c.usd, sources: r.sources, source: r.source, bytesSent: r.bytesSent, match: match, url: c.url.isEmpty ? nil : c.url, why: c.why.isEmpty ? nil : c.why)
        if let key, let it = view.first(where: { $0.key == key }) {
            update(key) { $0.price = p; if $0.decision == .pending { $0.decision = .keep } }
            return it.name
        }
        let pq = Search.parseQuery(words)
        let kind = pq.kinds.first ?? "other"
        let room = pq.room ?? .other
        let name = Search.labelFrom(words)
        let key = itemKey(room, kind, name)
        remerge(items.filter { $0.key != key } + [Item(key: key, room: room, kind: kind, label: name, count: 1, devices: [device], decision: .keep, price: p, origin: .spoken)])
        save()
        return name
    }

    // MARK: price suggestions (words only, cloud with search; the owner accepts, edits or skips each)
    /// Items whose words are out right now.
    var priceAsking: Set<String> = []

    /// One call per batch, one after another; each item gets a suggestion, or a blank price with a retry.
    @discardableResult
    func suggest(_ batches: [Prices.Batch]) async -> (found: Int, failed: Int, error: String?) {
        var found = 0, failed = 0, error: String?
        for b in batches {
            let keys = Set(b.items.map(\.key))
            priceAsking.formUnion(keys)
            for k in keys { update(k) { $0.suggestError = nil } }
            let quoted = b.items.map(Prices.words).joined(separator: "; ")
            do {
                let r = try await Cloud.suggestPrices(b) { [weak self] n, t, c in
                    self?.sent.append(SentEntry(what: "Item words, to suggest prices: “\(quoted)”", bytes: n, tokens: t, cached: c))
                    self?.save()
                }
                ran(r.source)
                let share = r.bytesSent / max(1, b.items.count)
                for (n, it) in b.items.enumerated() {
                    if let c = r.perItem[n] {
                        found += 1
                        if let h = r.searchHtml { suggestHtml[it.key] = h }
                        update(it.key) { $0.suggested = Suggested(make: c.make, model: c.model, usd: c.usd, url: c.url, why: c.why, sources: r.sources, source: r.source, bytesSent: share) }
                    } else {
                        failed += 1
                        update(it.key) { $0.suggestError = "No price found on the web" }
                    }
                }
            } catch let e {
                let msg = Cloud.friendly(e)
                error = msg; failed += b.items.count
                for k in keys { update(k) { $0.suggestError = msg } }
            }
            priceAsking.subtract(keys)
        }
        return (found, failed, error)
    }

    /// Google Search suggestion markup per item, shown with its price suggestion (Google requires it). In memory only.
    var suggestHtml: [String: String] = [:]
    func acceptSuggestion(_ key: String) { suggestHtml[key] = nil; update(key) { if let s = $0.suggested { $0.price = s.accepted; $0.suggested = nil } } }
    /// Accept the source, and put its price in the owner's own field to change.
    func editSuggestion(_ key: String) { suggestHtml[key] = nil; update(key) { if let s = $0.suggested { $0.price = s.accepted; $0.manualUsd = s.usd; $0.suggested = nil } } }
    func skipSuggestion(_ key: String) { suggestHtml[key] = nil; update(key) { $0.suggested = nil } }

    // MARK: cover letter (only the kept list is sent; the owner's details are filled in here)
    /// The last letter as it came back, placeholders kept. In memory only.
    var letterText = ""
    var letterPrompt: String { Letter.prompt(view, listed: policyResult.listed) }
    func filled(_ text: String) -> String { Letter.fill(text, name: household, insurer: insurer, policy: policyNumber) }

    func writeLetter(_ onText: @escaping @MainActor (String) -> Void) async throws -> Cloud.Written {
        let r = try await Cloud.writeLetter(letterPrompt, onText: { [weak self] t in onText(self?.filled(t) ?? t) }) { [weak self] n, t, c in
            self?.sent.append(SentEntry(what: "Kept list, to write the cover letter", bytes: n, tokens: t, cached: c))
            self?.save()
        }
        letterText = r.text
        ran(r.source)
        return r
    }

    var policyResult: Policy { policy(view, limit: limit, californiaTotalLoss: californiaTotalLoss, noList: (config.noListShare, config.noListCap)) }

    func sharedURL() -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("afterlist-items.json")
        try? JSONEncoder().encode(sharedList(items, device: device)).write(to: url)
        return url
    }

    func exportURL() -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("contents-list.csv")
        try? csv(view, photos: photos).write(to: url, atomically: true, encoding: .utf8)
        return url
    }

    func wipe() {
        try? FileManager.default.removeItem(at: dir)
        try? FileManager.default.createDirectory(at: dir.appendingPathComponent("photos"), withIntermediateDirectories: true)
        photos = []; items = []; sent = []; runs = Runs(); seq = 0; answers = [:]; consent.clear(); scanCache = [:]; notice = ""
        shared = []; handed = []; letterText = ""; household = ""; insurer = ""; policyNumber = ""
    }

    // MARK: same Wi-Fi link

    /// Photos and list to send, leaving out photos that came from the device we're sending to.
    func outgoing(to other: String?) -> Handoff.Outgoing {
        let ps = photos.filter { p in other.map { !p.id.hasPrefix("\($0):") } ?? true }
        return Handoff.outgoing(photos: ps, jpeg: { try? Data(contentsOf: self.imageURL($0)) }, items: items, here: device, me: myName)
    }

    /// Takes in another device's photos and list; returns how many photos were new. Photos it hadn't read are read here.
    func take(_ b: Handoff.Bundle) -> Int {
        let got = Handoff.incoming(b, photos: photos, shared: shared, here: device, me: myName)
        for (id, jpeg) in got.jpegs { try? jpeg.write(to: imageURL(id)) }
        photos = got.photos; shared = got.shared
        remerge(); save(); pump()
        return got.added
    }

    func recordHanded(to: String, bytes: Int) { handed.append(HandedEntry(to: to, bytes: bytes)); save() }

    // MARK: persistence (this iPhone only)
    private struct Saved: Codable {
        var seq: Int; var photos: [Photo]; var items: [Item]; var sent: [SentEntry]; var limit: Double; var ca: Bool; var answers: [String: Bool]?
        var shared: [Item]?; var handed: [HandedEntry]?; var name: String?; var household: String?; var insurer: String?; var policyNumber: String?
        var runs: Runs?; var scans: [String: Intake.CachedScan]?
    }
    func save() {
        let s = Saved(seq: seq, photos: photos.map { var p = $0; if p.status == .scanning { p.status = .waiting }; return p }, items: items, sent: sent, limit: limit, ca: californiaTotalLoss, answers: answers,
                      shared: shared, handed: handed, name: myName, household: household, insurer: insurer, policyNumber: policyNumber, runs: runs, scans: scanCache)
        try? JSONEncoder().encode(s).write(to: dir.appendingPathComponent("state.json"))
    }
    private func restore() {
        guard let d = try? Data(contentsOf: dir.appendingPathComponent("state.json")), let s = try? JSONDecoder().decode(Saved.self, from: d) else { return }
        seq = s.seq; photos = s.photos; sent = s.sent; limit = s.limit; californiaTotalLoss = s.ca
        answers = s.answers ?? [:]
        shared = s.shared ?? []; handed = s.handed ?? []; myName = s.name ?? myName
        household = s.household ?? ""; insurer = s.insurer ?? ""; policyNumber = s.policyNumber ?? ""
        runs = s.runs ?? Runs()
        scanCache = s.scans ?? [:]
        remerge(s.items)
    }
}

/// Hears where each scan pass ran, from the pass's own reported source (never the runner's intent).
@MainActor private struct Counted: ScanRunner {
    let inner: ScanRunner
    let heard: (Source) -> Void
    var runsOn: Source { inner.runsOn }
    func list(_ image: ScanImage) async throws -> ListPass { let r = try await inner.list(image); heard(r.source); return r }
    func count(_ image: ScanImage, kinds: [String]) async throws -> CountPass { let r = try await inner.count(image, kinds: kinds); heard(r.source); return r }
}

extension UIImage {
    func scaledToFit(_ side: CGFloat) -> UIImage {
        let k = min(1, side / max(size.width, size.height))
        guard k < 1 else { return self }
        let fmt = UIGraphicsImageRendererFormat(); fmt.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: size.width * k, height: size.height * k), format: fmt).image { _ in draw(in: CGRect(origin: .zero, size: CGSize(width: size.width * k, height: size.height * k))) }
    }
}
