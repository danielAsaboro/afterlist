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

struct SentEntry: Codable, Identifiable, Sendable { var id = UUID(); var what: String; var bytes: Int }

@MainActor @Observable
final class AppModel {
    var photos: [Photo] = []
    var items: [Item] = []
    var sent: [SentEntry] = []
    var limit: Double = 150_000
    var californiaTotalLoss = false
    var modelState = ""
    var deviceReady = false
    var busy = false
    let device = "This iPhone"
    private var seq = 0
    /// The owner's answers to "Same one?", by pair of sightings.
    private var answers: [String: Bool] = [:]
    private func remerge(_ base: [Item]? = nil) { items = mergeItems(photos, base ?? items, answers: answers) }
    func answer(_ a: String, _ b: String, same: Bool) { answers[Grouping.pairKey(a, b)] = same; remerge(); save() }
    private var scanning = false

    private let dir: URL = {
        let d = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0].appendingPathComponent("afterlist", isDirectory: true)
        try? FileManager.default.createDirectory(at: d.appendingPathComponent("photos"), withIntermediateDirectories: true)
        return d
    }()

    init() { restore(); refreshModel() }

    // MARK: on-device model
    func refreshModel() {
        switch Scanner.availability {
        case .available: modelState = "On-device model ready"; deviceReady = true
        case .unavailable(.appleIntelligenceNotEnabled): modelState = "Turn on Apple Intelligence to read photos"; deviceReady = false
        case .unavailable(.modelNotReady): modelState = "On-device model downloading…"; deviceReady = false
        case .unavailable(.deviceNotEligible): modelState = "This iPhone can’t run the on-device model"; deviceReady = false
        default: modelState = "On-device model unavailable"; deviceReady = false
        }
        if deviceReady { pump() }
    }

    // MARK: photos
    func imageURL(_ id: String) -> URL { dir.appendingPathComponent("photos/\(id).jpg") }
    func image(_ id: String) -> UIImage? { UIImage(contentsOfFile: imageURL(id).path) }

    func add(_ picks: [PhotosPickerItem]) async {
        busy = true
        defer { busy = false }
        for pick in picks {
            if pick.supportedContentTypes.contains(where: { $0.conforms(to: .movie) }), let movie = try? await pick.loadTransferable(type: Movie.self) {
                for (i, frame) in await frames(movie.url).enumerated() { store(frame, name: "Video frame \(i + 1)") }
                try? FileManager.default.removeItem(at: movie.url)
            } else if let data = try? await pick.loadTransferable(type: Data.self), let img = UIImage(data: data) {
                store(img, name: pick.itemIdentifier ?? "Photo")
            }
        }
        save()
        pump()
    }

    private func store(_ img: UIImage, name: String) {
        seq += 1
        let id = "p\(seq)"
        let small = img.scaledToFit(768)
        try? small.jpegData(compressionQuality: 0.85)?.write(to: imageURL(id))
        photos.append(Photo(id: id, name: name, device: device))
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

    /// One photo at a time, on this iPhone only. A failure is shown, never retried in the cloud.
    func pump() {
        guard !scanning, deviceReady else { return }
        scanning = true
        Task {
            defer { scanning = false }
            while let i = photos.firstIndex(where: { $0.status == .waiting }) {
                photos[i].status = .scanning
                let id = photos[i].id
                guard let cg = image(id)?.cgImage else { photos[i].status = .failed; photos[i].error = "Can’t read image"; continue }
                do {
                    let r = try await Scanner.scan(cg)
                    guard let j = photos.firstIndex(where: { $0.id == id }) else { continue }
                    photos[j].status = .done; photos[j].ms = r.ms; photos[j].source = .onDevice; photos[j].found = r.found
                    if !photos[j].roomSetByUser { photos[j].room = r.room }
                    // Boxes and embeddings to tell objects apart across photos; a failure only loses the grouping.
                    let seen = await Objects.find(id, cg)
                    if let k = photos.firstIndex(where: { $0.id == id }) { photos[k].sightings = seen }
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
    func addSpoken(_ line: String) async throws {
        let (r, source) = try await Cloud.parse(line)
        if source == .inCloud { sent.append(SentEntry(what: "Your words: “\(line)”", bytes: line.utf8.count)) }
        let key = itemKey(r.room, r.kind.rawValue, r.name)
        items.removeAll { $0.key == key }
        remerge(items + [Item(key: key, room: r.room, kind: r.kind.rawValue, label: r.name, count: r.count, devices: [device], decision: .keep, origin: .spoken)])
        save()
    }

    func update(_ key: String, _ change: (inout Item) -> Void) {
        guard let i = items.firstIndex(where: { $0.key == key }) else { return }
        change(&items[i]); save()
    }

    func identify(_ key: String, crop: UIImage, printed: String) async throws -> Cloud.Identified {
        guard let it = items.first(where: { $0.key == key }) else { throw Cloud.CloudError.noMatch }
        let r = try await Cloud.identify(crop: crop, kind: it.kind, label: it.label, printed: printed)
        sent.append(SentEntry(what: "Crop of \(it.name)\(printed.isEmpty ? "" : " + printed text")", bytes: r.bytesSent))
        return r
    }

    /// The owner picked a candidate: this exact product, or a comparable one.
    func choose(_ key: String, _ c: Candidate, _ match: Price.Match, from r: Cloud.Identified) {
        let p = Price(make: c.make, model: c.model, usd: c.usd, sources: r.sources, source: .inCloud, bytesSent: r.bytesSent, match: match, url: c.url.isEmpty ? nil : c.url, why: c.why.isEmpty ? nil : c.why)
        update(key) { $0.price = p; if $0.decision == .pending { $0.decision = .keep } }
    }

    var policyResult: Policy { policy(items, limit: limit, californiaTotalLoss: californiaTotalLoss) }

    func sharedURL() -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("afterlist-items.json")
        try? JSONEncoder().encode(sharedList(items, device: device)).write(to: url)
        return url
    }

    func exportURL() -> URL {
        let url = FileManager.default.temporaryDirectory.appendingPathComponent("contents-list.csv")
        try? csv(items, photos: photos).write(to: url, atomically: true, encoding: .utf8)
        return url
    }

    func wipe() {
        try? FileManager.default.removeItem(at: dir)
        try? FileManager.default.createDirectory(at: dir.appendingPathComponent("photos"), withIntermediateDirectories: true)
        photos = []; items = []; sent = []; seq = 0; answers = [:]
    }

    // MARK: persistence (this iPhone only)
    private struct Saved: Codable { var seq: Int; var photos: [Photo]; var items: [Item]; var sent: [SentEntry]; var limit: Double; var ca: Bool; var answers: [String: Bool]? }
    func save() {
        let s = Saved(seq: seq, photos: photos.map { var p = $0; if p.status == .scanning { p.status = .waiting }; return p }, items: items, sent: sent, limit: limit, ca: californiaTotalLoss, answers: answers)
        try? JSONEncoder().encode(s).write(to: dir.appendingPathComponent("state.json"))
    }
    private func restore() {
        guard let d = try? Data(contentsOf: dir.appendingPathComponent("state.json")), let s = try? JSONDecoder().decode(Saved.self, from: d) else { return }
        seq = s.seq; photos = s.photos; sent = s.sent; limit = s.limit; californiaTotalLoss = s.ca
        answers = s.answers ?? [:]
        remerge(s.items)
    }
}

extension UIImage {
    func scaledToFit(_ side: CGFloat) -> UIImage {
        let k = min(1, side / max(size.width, size.height))
        guard k < 1 else { return self }
        let fmt = UIGraphicsImageRendererFormat(); fmt.scale = 1
        return UIGraphicsImageRenderer(size: CGSize(width: size.width * k, height: size.height * k), format: fmt).image { _ in draw(in: CGRect(origin: .zero, size: CGSize(width: size.width * k, height: size.height * k))) }
    }
}
