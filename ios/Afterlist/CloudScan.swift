import Foundation
import CoreGraphics

/// The stored photo: the image for Apple's on-device model, its JPEG bytes for the cloud (so the ledger counts exactly what is sent).
struct ScanImage: @unchecked Sendable { let cg: CGImage; let jpeg: Data }

/// First pass: room and kinds, where it really ran, and the bytes it sent off the iPhone.
struct ListPass: Sendable { var room: String; var kinds: [String]; var source: Source; var bytesSent: Int }
/// Second pass: how many of each kind.
struct CountPass: Sendable { var counts: [String: Int]; var source: Source; var bytesSent: Int }

/// Runs the two scan passes in one place: on this iPhone, or in the cloud. Same as src/cloudscan.ts and CloudScan.kt.
@MainActor protocol ScanRunner {
    var runsOn: Source { get }
    func list(_ image: ScanImage) async throws -> ListPass
    func count(_ image: ScanImage, kinds: [String]) async throws -> CountPass
}

struct ScanResult: Sendable { var room: Room; var found: [Found]; var ms: Int; var source: Source; var bytesSent: Int }

enum ScanError: LocalizedError {
    case ranElsewhere(Source), needsConsent
    var errorDescription: String? {
        switch self {
        case .ranElsewhere(let s): s == .onDevice ? "Scan did not run on this device" : "Scan did not run in the cloud"
        case .needsConsent: "No on-device model, and no yes to scan in the cloud"
        }
    }
}

/// List kinds from the closed vocabulary, then count each one (0 drops it). A pass that ran elsewhere is an error.
@MainActor func twoPass(_ runner: ScanRunner, _ image: ScanImage) async throws -> ScanResult {
    let t0 = Date()
    let ms = { Int(Date().timeIntervalSince(t0) * 1000) }
    let first = try await runner.list(image)
    guard first.source == runner.runsOn else { throw ScanError.ranElsewhere(runner.runsOn) }
    let room = Room(rawValue: first.room) ?? .other
    var kinds: [String] = []
    for k in first.kinds where Kind(rawValue: k) != nil && !kinds.contains(k) && kinds.count < 25 { kinds.append(k) }
    guard !kinds.isEmpty else { return ScanResult(room: room, found: [], ms: ms(), source: runner.runsOn, bytesSent: first.bytesSent) }
    let second = try await runner.count(image, kinds: kinds)
    guard second.source == runner.runsOn else { throw ScanError.ranElsewhere(runner.runsOn) }
    let found = kinds.compactMap { k -> Found? in
        let n = second.counts[k] ?? 0
        return n > 0 ? Found(kind: k, count: min(n, 20)) : nil  // the cloud schema has no bounds
    }
    return ScanResult(room: room, found: found, ms: ms(), source: runner.runsOn, bytesSent: first.bytesSent + second.bytesSent)
}

/// The owner's yes to scanning one batch of photos in the cloud. In memory only: never saved,
/// never carried to the next batch, and each photo's yes is used up by its one scan.
@MainActor final class CloudConsent {
    private var ids: Set<String> = []
    func grant(_ batch: [String]) { ids.formUnion(batch) }
    func has(_ id: String) -> Bool { ids.contains(id) }
    /// Spends the yes for this photo; true only if there was one.
    func take(_ id: String) -> Bool { ids.remove(id) != nil }
    func clear() { ids.removeAll() }
}

/// On this iPhone whenever a model is ready; in the cloud only with no on-device model at all and a yes for this photo.
@MainActor func scanGated(_ id: String, _ image: ScanImage, deviceReady: Bool, noDeviceModel: Bool, consent: CloudConsent, device: ScanRunner, cloud: ScanRunner) async throws -> ScanResult {
    if deviceReady { return try await twoPass(device, image) }
    if noDeviceModel && consent.take(id) { return try await twoPass(cloud, image) }
    throw ScanError.needsConsent
}
