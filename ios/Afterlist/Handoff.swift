import Foundation

/// What one device hands another over the same Wi-Fi link: its photos (the small JPEGs read here, with what was
/// found in them) and its list. The same JSON messages and 16 KB binary chunks as the web app's src/handoff.ts.
/// Ids from another device carry its name, "Mum's phone:p3", so nothing clashes and a photo sent back home is
/// recognised as already there.
///
/// Object sightings are not sent either way: the web's detector labels and embeddings (MediaPipe) and the iPhone's
/// (Vision) can't be compared, so each device works objects out from its own photos only.
enum Handoff {
    static let chunk = 16 * 1024

    /// Device names travel inside ids, so they never contain the separator.
    static func cleanName(_ s: String) -> String {
        String(s.replacingOccurrences(of: ":", with: " ").split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(40))
    }
    static func wire(_ id: String, _ me: String) -> String { id.contains(":") ? id : "\(me):\(id)" }
    static func home(_ id: String, _ me: String) -> String { id.hasPrefix("\(me):") ? String(id.dropFirst(me.count + 1)) : id }

    // MARK: what goes out (only the fields the web reads; nil fields are left out)

    struct FoundOut: Encodable { var kind: String; var count: Int; var confirmed = true }
    /// `hash` and `frame` (the original file's SHA-256, as on the web) are optional: older apps leave them out and ignore them.
    struct PhotoOut: Encodable { var id, name, room, device, status: String; var ms: Int?; var source: String?; var error: String?; var found: [FoundOut]; var hash: String?; var frame: Int? }
    struct ItemOut: Encodable {
        var key: String; var room: String; var kind: String; var label: String?; var count: Int
        var photoIds: [String]; var devices: [String]; var confirmed = true; var decision: String
        var price: Price?; var manualUsd: Double?; var origin: String
    }
    struct ListOut: Encodable { var app = "afterlist"; var version = 1; var device: String; var items: [ItemOut] }
    struct Outgoing { var photos: [(photo: PhotoOut, jpeg: Data)]; var list: ListOut }

    static func outgoing(photos: [Photo], jpeg: (String) -> Data?, items: [Item], here: String, me: String) -> Outgoing {
        func dev(_ d: String) -> String { d == here ? me : d }
        let ps: [(photo: PhotoOut, jpeg: Data)] = photos.compactMap { p in
            guard let data = jpeg(p.id) else { return nil }
            return (PhotoOut(id: wire(p.id, me), name: p.name, room: p.room.rawValue, device: dev(p.device), status: (p.status == .scanning ? Photo.Status.waiting : p.status).rawValue,
                             ms: p.ms, source: p.source?.rawValue, error: p.error, found: p.found.map { FoundOut(kind: $0.kind, count: $0.count) }, hash: p.hash, frame: p.frame), data)
        }
        let list = ListOut(device: me, items: items.filter { $0.decision != .reject }.map { i in
            ItemOut(key: i.key, room: i.room.rawValue, kind: i.kind, label: i.label, count: i.count, photoIds: i.photoIds.map { wire($0, me) },
                    devices: (i.devices.isEmpty ? [here] : i.devices).map(dev), decision: i.decision.rawValue, price: i.price, manualUsd: i.manualUsd, origin: i.origin.rawValue)
        })
        return Outgoing(photos: ps, list: list)
    }

    // MARK: what comes in (lenient: the web leaves out fields it doesn't need)

    struct FoundIn: Decodable { var kind: String; var count: Double? }
    struct PhotoIn: Decodable { var id: String; var name: String?; var room: String?; var device: String?; var status: String?; var ms: Double?; var source: String?; var error: String?; var found: [FoundIn]?; var hash: String?; var frame: Int? }
    struct ItemIn: Decodable {
        var key: String; var room: String?; var kind: String; var label: String?; var count: Double?
        var photoIds: [String]?; var devices: [String]?; var decision: String?; var price: Price?; var manualUsd: Double?; var origin: String?
        enum K: String, CodingKey { case key, room, kind, label, count, photoIds, devices, decision, price, manualUsd, origin }
        init(from d: Decoder) throws {
            let c = try d.container(keyedBy: K.self)
            key = try c.decode(String.self, forKey: .key); kind = try c.decode(String.self, forKey: .kind)
            room = try? c.decode(String.self, forKey: .room); label = try? c.decode(String.self, forKey: .label); count = try? c.decode(Double.self, forKey: .count)
            photoIds = try? c.decode([String].self, forKey: .photoIds); devices = try? c.decode([String].self, forKey: .devices)
            decision = try? c.decode(String.self, forKey: .decision); price = try? c.decode(Price.self, forKey: .price) // a malformed price drops only the price
            manualUsd = try? c.decode(Double.self, forKey: .manualUsd); origin = try? c.decode(String.self, forKey: .origin)
        }
    }
    struct ListIn: Decodable { var device: String; var items: [ItemIn] }
    struct Bundle { var photos: [(photo: PhotoIn, jpeg: Data)]; var list: ListIn }

    /// Takes in what another device sent. Our own photos coming back are skipped; their ids become ours again.
    static func incoming(_ b: Bundle, photos: [Photo], shared: [Item], here: String, me: String) -> (photos: [Photo], jpegs: [(String, Data)], shared: [Item], added: Int) {
        func dev(_ d: String) -> String { d == me ? here : d }
        // Recognised by content too: the same file (by hash, and frame for a video) already here under another id is skipped.
        let have = Dictionary(photos.compactMap { p in p.hash.map { ("\($0)@\(p.frame.map(String.init) ?? "")", p.id) } }, uniquingKeysWith: { a, _ in a })
        func dupe(_ p: PhotoIn) -> Bool { guard let h = p.hash, let at = have["\(h)@\(p.frame.map(String.init) ?? "")"] else { return false }; return at != p.id }
        let fresh = b.photos.filter { !$0.photo.id.hasPrefix("\(me):") && !dupe($0.photo) }
        let ids = Set(fresh.map(\.photo.id))
        let newPhotos: [Photo] = fresh.map { x in
            let p = x.photo
            let status = Photo.Status(rawValue: p.status ?? "") ?? .waiting
            return Photo(id: p.id, name: p.name ?? p.id, room: Room(rawValue: p.room ?? "") ?? .other, roomSetByUser: false, device: p.device ?? b.list.device,
                         status: status == .scanning ? .waiting : status, ms: p.ms.map { Int($0) }, source: p.source.flatMap(Source.init(rawValue:)), error: p.error,
                         found: (p.found ?? []).map { Found(kind: $0.kind, count: Int($0.count ?? 1)) }, sightings: nil, hash: p.hash, frame: p.frame)
        }
        let items: [Item] = b.list.items.map { i in
            Item(key: i.key, room: Room(rawValue: i.room ?? "") ?? .other, kind: i.kind, label: i.label, count: Int(i.count ?? 1),
                 photoIds: (i.photoIds ?? []).map { home($0, me) }, devices: (i.devices ?? []).map(dev),
                 decision: Item.Decision(rawValue: i.decision ?? "") ?? .pending, price: i.price, manualUsd: i.manualUsd,
                 origin: Item.Origin(rawValue: i.origin ?? "") ?? .photo, objects: nil, unsure: nil)
        }
        return (photos.filter { !ids.contains($0.id) } + newPhotos, fresh.map { ($0.photo.id, $0.jpeg) },
                shared.filter { !$0.devices.contains(b.list.device) } + items, fresh.count)
    }

    // MARK: messages: one JSON text message each; photo bytes follow their header as binary chunks

    struct Hi: Codable { var t = "hi"; var name: String; var photos: Int; var items: Int }
    struct Counts: Codable { var t: String; var photos: Int; var items: Int } // done | got
    struct PhotoHead: Encodable { var t = "photo"; var photo: PhotoOut; var size: Int }
    struct ListMsg: Encodable { var t = "list"; var list: ListOut }

    enum In {
        case hi(Hi), photo(PhotoIn, size: Int), list(ListIn), done(Counts), got(Counts)
        init?(_ text: String) {
            let d = Data(text.utf8)
            struct T: Decodable { var t: String }
            struct PH: Decodable { var photo: PhotoIn; var size: Int }
            struct L: Decodable { var list: ListIn }
            guard let t = try? JSONDecoder().decode(T.self, from: d).t else { return nil }
            switch t {
            case "hi": guard let m = try? JSONDecoder().decode(Hi.self, from: d) else { return nil }; self = .hi(m)
            case "photo": guard let m = try? JSONDecoder().decode(PH.self, from: d) else { return nil }; self = .photo(m.photo, size: m.size)
            case "list": guard let m = try? JSONDecoder().decode(L.self, from: d) else { return nil }; self = .list(m.list)
            case "done": guard let m = try? JSONDecoder().decode(Counts.self, from: d) else { return nil }; self = .done(m)
            case "got": guard let m = try? JSONDecoder().decode(Counts.self, from: d) else { return nil }; self = .got(m)
            default: return nil
            }
        }
    }
}
