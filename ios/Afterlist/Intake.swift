import Foundation
import CryptoKit

/// Adding the same file twice, the same rules as the web's src/intake.ts: each photo or video is hashed (SHA-256 of
/// its original bytes, before any downscaling) on this iPhone, so a duplicate is never added or read again, and a file
/// added again after it was removed gets its earlier scan back without a model call. Pure, unit-tested. The hash
/// leaves the iPhone only to the household's own device over the same Wi-Fi link.
enum Intake {
    static func sha256Hex(_ data: Data) -> String { SHA256.hash(data: data).map { String(format: "%02x", $0) }.joined() }

    /// Hashes a file in 1 MB pieces, so a long video never sits in memory whole.
    static func sha256Hex(file url: URL) -> String? {
        guard let h = try? FileHandle(forReadingFrom: url) else { return nil }
        defer { try? h.close() }
        var sha = SHA256()
        while let chunk = try? h.read(upToCount: 1 << 20), !chunk.isEmpty { sha.update(data: chunk) }
        return sha.finalize().map { String(format: "%02x", $0) }.joined()
    }

    /// Cache key of one picture: the file's hash, plus the frame number for a video.
    static func scanKey(_ hash: String, frame: Int? = nil) -> String { frame.map { "\(hash)@\($0)" } ?? hash }
    static func key(_ p: Photo) -> String? { p.hash.map { scanKey($0, frame: p.frame) } }

    /// A sighting without its photo id; `n` is its number within the photo.
    struct CachedSighting: Codable, Hashable, Sendable { var n: Int; var kinds: [String]; var score: Double; var box: Box; var emb: [Float] }
    /// What a finished scan found, kept by hash.
    struct CachedScan: Codable, Hashable, Sendable { var room: Room; var found: [Found]; var source: Source; var ms: Int?; var sightings: [CachedSighting]? }

    /// Only a finished scan with a real source is cached: a failed, unread or waiting photo never is, so nothing stored can stand in for a retry.
    static func remember(_ cache: [String: CachedScan], _ p: Photo) -> [String: CachedScan] {
        guard let k = key(p), p.status == .done, let source = p.source else { return cache }
        var c = cache
        c[k] = CachedScan(room: p.room, found: p.found, source: source, ms: p.ms,
                          sightings: p.sightings?.map { CachedSighting(n: Int($0.id.split(separator: "#").last ?? "") ?? 0, kinds: $0.kinds, score: $0.score, box: $0.box, emb: $0.emb) })
        return c
    }

    /// The photo with its earlier scan restored under its own id, keeping where it really ran; nil when there is none.
    static func recall(_ cache: [String: CachedScan], _ p: Photo) -> Photo? {
        guard let k = key(p), let c = cache[k] else { return nil }
        var r = p
        r.status = .done; r.room = c.room; r.found = c.found; r.source = c.source; r.ms = c.ms; r.error = nil
        r.sightings = c.sightings?.map { Sighting(id: "\(p.id)#\($0.n)", photoId: p.id, kinds: $0.kinds, score: $0.score, box: $0.box, emb: $0.emb) }
        return r
    }

    struct Plan<F> { var add: [F] = []; var dupes: [F] = []; var retry: [String] = []; var replace: [String] = [] }

    /// Splits a batch of hashed files: new ones to add, duplicates (already on the list, or twice in this batch), and how
    /// adding a file again retries a failed read, which is never final. When every copy on the list failed, those copies
    /// are replaced and the file is read again from scratch (`replace`); when some frames of a video were read, it is a
    /// duplicate and only its failed frames are read again (`retry`).
    static func planAdd<F>(_ files: [F], hash: (F) -> String, photos: [Photo]) -> Plan<F> {
        let onList = Dictionary(grouping: photos.filter { $0.hash != nil }, by: { $0.hash! })
        var plan = Plan<F>()
        var batch = Set<String>()
        for f in files {
            let h = hash(f)
            let there = onList[h] ?? []
            let failed = there.filter { $0.status == .failed }.map(\.id)
            if batch.contains(h) { plan.dupes.append(f) }
            else if failed.count == there.count { plan.add.append(f); plan.replace += failed }
            else { plan.dupes.append(f); plan.retry += failed }
            batch.insert(h)
        }
        return plan
    }

    /// Plain words for the duplicates, e.g. "Already added: kitchen-1.jpg, sofa.jpg."
    static func alreadyAdded(_ names: [String]) -> String {
        guard !names.isEmpty else { return "" }
        return "Already added: \(names.prefix(3).joined(separator: ", "))\(names.count > 3 ? " and \(names.count - 3) more" : "")."
    }
}
