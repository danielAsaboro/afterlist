import Foundation

enum Source: String, Codable, Sendable { case onDevice = "on_device", inCloud = "in_cloud" }

struct Found: Codable, Hashable, Sendable { var kind: String; var count: Int }

struct Photo: Codable, Identifiable, Sendable {
    enum Status: String, Codable, Sendable { case waiting, scanning, done, failed }
    var id: String
    var name: String
    var room: Room = .other
    var roomSetByUser = false
    var device: String
    var status: Status = .waiting
    var ms: Int?
    var source: Source?
    var error: String?
    var found: [Found] = []
    /// Object boxes with embeddings, found on this iPhone. Never leave it. Optional so older saves still load.
    var sightings: [Sighting]? = nil
    /// SHA-256 of the original file, computed on this iPhone (`Intake`); a video's frames share it.
    var hash: String? = nil
    /// Which frame of a video this is, from 0.
    var frame: Int? = nil
}

struct Price: Codable, Sendable {
    var make: String
    var model: String
    var usd: Double
    var sources: [Link]
    var source: Source
    var bytesSent: Int
    /// The owner's verdict on the cloud's candidate.
    var match: Match? = nil
    var url: String? = nil
    var why: String? = nil
    struct Link: Codable, Sendable, Hashable { var title: String; var uri: String }
    enum Match: String, Codable, Sendable { case exact, close }
}

/// One product the cloud thinks the crop shows. Same JSON as the web app.
struct Candidate: Codable, Sendable, Hashable, Identifiable {
    var make: String
    var model: String
    var usd: Double
    var url: String
    var why: String
    var id: String { "\(make)|\(model)|\(url)" }
    var name: String { [make, model].filter { !$0.isEmpty }.joined(separator: " ") }
}

/// The model replies with JSON somewhere in its text (search grounding rules out a response schema).
func parseCandidates(_ text: String) -> [Candidate] {
    guard let a = text.firstIndex(of: "{"), let b = text.lastIndex(of: "}"), a < b,
          let obj = try? JSONSerialization.jsonObject(with: Data(text[a...b].utf8)) as? [String: Any],
          let list = obj["candidates"] as? [[String: Any]] else { return [] }
    return list.compactMap(cleanCandidate).prefix(3).map { $0 }
}

/// One candidate from model JSON: a positive price, trimmed text, and a link only if it is http(s).
func cleanCandidate(_ c: [String: Any]) -> Candidate? {
    guard let usd = (c["usd"] as? NSNumber)?.doubleValue, usd > 0 else { return nil }
    let url = c["url"] as? String ?? ""
    func str(_ k: String) -> String { (c[k] as? String ?? "").trimmingCharacters(in: .whitespaces) }
    return Candidate(make: str("make"), model: str("model"), usd: usd.rounded(), url: url.hasPrefix("http://") || url.hasPrefix("https://") ? url : "", why: str("why"))
}

/// A price the web suggested from words only. Counted nowhere until the owner accepts it. Same fields as web and Android.
struct Suggested: Codable, Sendable, Equatable {
    var make: String
    var model: String
    var usd: Double
    var url: String
    var why: String
    var sources: [Price.Link]
    var source: Source
    var bytesSent: Int
    var name: String { [make, model].filter { !$0.isEmpty }.joined(separator: " ") }
    /// Accepted, it becomes a comparable price: the owner never said it is the exact product.
    var accepted: Price { Price(make: make, model: model, usd: usd, sources: sources, source: source, bytesSent: bytesSent, match: .close, url: url.isEmpty ? nil : url, why: why.isEmpty ? nil : why) }
}

struct Item: Codable, Identifiable, Sendable {
    enum Decision: String, Codable, Sendable { case pending, keep, reject }
    enum Origin: String, Codable, Sendable { case photo, spoken, shared }
    var id: String { key }
    var key: String
    var room: Room
    var kind: String
    var label: String?
    var count: Int
    var photoIds: [String] = []
    var devices: [String] = []
    var decision: Decision = .pending
    var price: Price?
    var manualUsd: Double?
    var origin: Origin = .photo
    /// A words-only web suggestion waiting for the owner to accept, edit or skip.
    var suggested: Suggested? = nil
    /// Why the last suggestion failed; the price stays blank with a retry.
    var suggestError: String? = nil
    /// One entry per real object told apart across photos, best view first.
    var objects: [[Seen]]? = nil
    var unsure: [Unsure]? = nil

    var name: String { label ?? kind }
    var unitPrice: Double? { manualUsd ?? price?.usd }
    var lineTotal: Double { (unitPrice ?? 0) * Double(count) }
}

func itemKey(_ room: Room, _ kind: String, _ label: String? = nil) -> String {
    "\(room.rawValue)|\(kind)|\(label ?? "")".lowercased()
}

/// Same rules as the web app: the same kind in the same room across photos is one item;
/// its count is the largest count in any single photo, unless objects told apart across photos are more.
/// Decisions, prices and spoken items survive.
func mergeItems(_ photos: [Photo], _ previous: [Item], answers: [String: Bool] = [:]) -> [Item] {
    var byKey: [String: Item] = [:]
    var order: [String] = []
    var sightings: [String: [Sighting]] = [:]
    for p in photos where p.status == .done {
        for f in p.found {
            let key = itemKey(p.room, f.kind)
            var it = byKey[key] ?? { order.append(key); return Item(key: key, room: p.room, kind: f.kind, count: 0) }()
            it.count = max(it.count, f.count)
            if !it.photoIds.contains(p.id) { it.photoIds.append(p.id) }
            if !it.devices.contains(p.device) { it.devices.append(p.device) }
            byKey[key] = it
        }
        let kinds = Set(p.found.map(\.kind))
        for s in p.sightings ?? [] {
            guard let kind = s.kinds.first(where: kinds.contains) else { continue }
            sightings[itemKey(p.room, kind), default: []].append(s)
        }
    }
    func seen(_ s: Sighting) -> Seen { Seen(id: s.id, photoId: s.photoId, box: s.box) }
    for (key, list) in sightings {
        let g = Grouping.group(list, answers: answers)
        let objects = g.groups.filter { $0.count > 1 || $0[0].score >= Grouping.sure }.map { $0.map(seen) }
        guard var it = byKey[key] else { continue }
        it.objects = objects
        it.unsure = g.unsure.map { Unsure(a: seen($0.0), b: seen($0.1), sim: $0.2) }
        it.count = max(it.count, objects.count)
        byKey[key] = it
    }
    for old in previous {
        if var now = byKey[old.key] {
            now.decision = old.decision; now.price = old.price; now.manualUsd = old.manualUsd
            now.suggested = old.suggested; now.suggestError = old.suggestError
            byKey[old.key] = now
        } else if old.origin == .spoken {
            byKey[old.key] = old; order.append(old.key)
        }
    }
    return order.compactMap { byKey[$0] }.sorted { ($0.room.rawValue, $0.kind) < ($1.room.rawValue, $1.kind) }
}

/// Lists from other devices folded into this one, as the web app's combine(): the same item (by key) is one row,
/// with the larger count, every device and photo, and the first decision and price that were made.
func combine(_ local: [Item], _ shared: [Item]) -> [Item] {
    var out = Dictionary(local.map { ($0.key, $0) }, uniquingKeysWith: { a, _ in a })
    for s in shared {
        guard var it = out[s.key] else { var n = s; n.origin = s.origin == .spoken ? .spoken : .shared; out[s.key] = n; continue }
        it.count = max(it.count, s.count)
        for d in s.devices where !it.devices.contains(d) { it.devices.append(d) }
        for id in s.photoIds where !it.photoIds.contains(id) { it.photoIds.append(id) }
        if it.decision == .pending { it.decision = s.decision }
        if it.price == nil { it.price = s.price }
        if it.manualUsd == nil { it.manualUsd = s.manualUsd }
        out[s.key] = it
    }
    return out.values.sorted { ($0.room.rawValue, $0.kind) < ($1.room.rawValue, $1.kind) }
}

struct Policy { var listed: Double; var unpriced: Int; var advance: Double; var unlocks: Double }

/// California SB 495 pays this share of the contents limit, up to the cap, without a list after a total loss.
/// Remote Config can update both (Config.swift).
func policy(_ items: [Item], limit: Double, californiaTotalLoss: Bool, noList: (share: Double, cap: Double) = (0.6, 350_000)) -> Policy {
    let kept = items.filter { $0.decision == .keep }
    let listed = kept.reduce(0) { $0 + $1.lineTotal }
    let advance = californiaTotalLoss ? min(noList.share * limit, noList.cap) : 0
    return Policy(listed: listed, unpriced: kept.filter { $0.unitPrice == nil }.count, advance: advance, unlocks: max(0, min(listed, limit) - advance))
}

func csv(_ items: [Item], photos: [Photo]) -> String {
    let names = Dictionary(uniqueKeysWithValues: photos.map { ($0.id, $0.name) })
    func cell(_ s: String) -> String { s.contains(where: { ",\"\n".contains($0) }) ? "\"\(s.replacingOccurrences(of: "\"", with: "\"\""))\"" : s }
    var rows = [["Room", "Item", "Make / model", "Match", "Quantity", "Unit replacement price (USD)", "Line total (USD)", "Price source", "Proof (photos)", "Found on"]]
    for it in items where it.decision == .keep {
        let mm = it.price.map { [$0.make, $0.model].filter { !$0.isEmpty }.joined(separator: " ") } ?? ""
        rows.append([
            it.room.rawValue, it.name, mm, it.price?.match == .exact ? "Exact" : it.price != nil ? "Comparable" : "", String(it.count),
            it.unitPrice.map { String(format: "%.2f", $0) } ?? "", it.lineTotal > 0 ? String(format: "%.2f", it.lineTotal) : "",
            it.manualUsd != nil ? "Entered by owner" : (it.price?.url ?? it.price?.sources.first?.uri ?? ""),
            it.origin == .spoken ? "Owner statement" : it.photoIds.compactMap { names[$0] }.joined(separator: "; "),
            it.devices.joined(separator: "; "),
        ])
    }
    return rows.map { $0.map(cell).joined(separator: ",") }.joined(separator: "\n") + "\n"
}

/// Same file format as the web app: item fields only, never photos.
struct SharedList: Codable { var app = "afterlist"; var version = 1; var device: String; var items: [Item] }

func sharedList(_ items: [Item], device: String) -> SharedList {
    SharedList(device: device, items: items.filter { $0.decision != .reject }.map {
        var i = $0
        i.photoIds = i.photoIds.map { "\(device):\($0)" }
        i.suggested = nil; i.suggestError = nil
        if i.devices.isEmpty { i.devices = [device] }
        return i
    })
}
