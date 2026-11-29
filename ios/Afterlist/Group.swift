import Foundation
import CoreGraphics
import Vision

/// Same object across photos. Same rules as the web and Android apps (src/group.ts):
/// boxes of one kind in one room join when they look alike, never two boxes from one photo,
/// and the owner's "Same one?" answer always wins.
struct Box: Codable, Hashable, Sendable { var x, y, w, h: Double }
struct Sighting: Codable, Hashable, Sendable { var id: String; var photoId: String; var kinds: [String]; var score: Double; var box: Box; var emb: [Float] }
struct Seen: Codable, Hashable, Sendable { var id: String; var photoId: String; var box: Box }
struct Unsure: Codable, Hashable, Sendable { var a: Seen; var b: Seen; var sim: Double }

/// Cosine on Vision feature prints, calibrated on 30 home photos:
/// at 0.8, 0.2% of pairs from different photos joined and 65% of re-shot objects did.
enum Grouping {
    static let same = 0.8, unsure = 0.65, sure = 0.3

    static func cosine(_ a: [Float], _ b: [Float]) -> Double {
        var d: Float = 0, x: Float = 0, y: Float = 0
        for i in a.indices { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i] }
        return x > 0 && y > 0 ? Double(d / (x.squareRoot() * y.squareRoot())) : 0
    }

    static func pairKey(_ a: String, _ b: String) -> String { a < b ? "\(a)~\(b)" : "\(b)~\(a)" }

    static func group(_ s: [Sighting], answers: [String: Bool] = [:]) -> (groups: [[Sighting]], unsure: [(Sighting, Sighting, Double)]) {
        let n = s.count
        var parent = Array(0..<n)
        func find(_ i: Int) -> Int { var i = i; while parent[i] != i { parent[i] = parent[parent[i]]; i = parent[i] }; return i }
        var photosOf = s.map { Set([$0.photoId]) }
        struct P { let i, j: Int; let sim: Double; let said: Bool? }
        var sims: [P] = []
        for i in 0..<n { for j in (i + 1)..<max(n, i + 1) where s[i].photoId != s[j].photoId {
            sims.append(P(i: i, j: j, sim: cosine(s[i].emb, s[j].emb), said: answers[pairKey(s[i].id, s[j].id)]))
        } }
        let apart = Set(sims.filter { $0.said == false }.map { pairKey(s[$0.i].id, s[$0.j].id) })
        func blocked(_ ri: Int, _ rj: Int) -> Bool {
            (0..<n).contains { a in find(a) == ri && (0..<n).contains { b in find(b) == rj && apart.contains(pairKey(s[a].id, s[b].id)) } }
        }
        func overlap(_ ri: Int, _ rj: Int) -> Bool { !photosOf[ri].isDisjoint(with: photosOf[rj]) }
        for p in sims.sorted(by: { ($0.said == true ? 1 : 0, $0.sim) > ($1.said == true ? 1 : 0, $1.sim) })
        where p.said == true || (p.said == nil && p.sim >= same) {
            let ri = find(p.i), rj = find(p.j)
            if ri == rj || overlap(ri, rj) || blocked(ri, rj) { continue }
            parent[rj] = ri; photosOf[ri].formUnion(photosOf[rj])
        }
        let weight = { (x: Sighting) in x.box.w * x.box.h * x.score }
        let groups = Dictionary(grouping: 0..<n, by: find).values.sorted { $0.min()! < $1.min()! }
            .map { $0.map { s[$0] }.sorted { weight($0) > weight($1) } }
        var asked = Set<String>(), out: [(Sighting, Sighting, Double)] = []
        for p in sims.filter({ $0.said == nil && $0.sim >= unsure && $0.sim < same }).sorted(by: { $0.sim > $1.sim }) {
            let ri = find(p.i), rj = find(p.j), k = "\(min(ri, rj))~\(max(ri, rj))"
            if ri == rj || asked.contains(k) || overlap(ri, rj) || blocked(ri, rj) { continue }
            asked.insert(k); out.append((s[p.i], s[p.j], p.sim))
        }
        return (groups, out)
    }
}

/// Apple's classifier labels → our kinds.
let VISION_KINDS: [String: [String]] = [
    "sofa": ["sofa"], "armchair": ["armchair"], "chair": ["chair", "armchair"], "swivel_chair": ["chair"], "folding_chair": ["chair"], "stool": ["stool"], "bench": ["bench"],
    "table": ["dining table", "coffee table", "side table"], "desk": ["desk"], "bed": ["bed"], "bookshelf": ["bookshelf"], "cabinet": ["cabinet"],
    "television": ["television"], "computer_monitor": ["computer monitor"], "laptop": ["laptop"], "computer": ["desktop computer", "laptop", "computer monitor"], "computer_tower": ["desktop computer"],
    "printer": ["printer"], "speakers_music": ["speaker"], "headphones": ["headphones"], "camera": ["camera"],
    "refrigerator": ["refrigerator"], "oven": ["oven or stove"], "kitchen_oven": ["oven or stove"], "stove": ["oven or stove"], "microwave": ["microwave"], "dishwasher": ["dishwasher"],
    "toaster": ["toaster"], "toaster_oven": ["toaster"], "kettle": ["kettle"], "blender": ["blender"],
    "lamp": ["table lamp", "floor lamp"], "curtain": ["curtains"], "painting": ["framed art"], "art": ["framed art"], "frame": ["framed art"],
    "vase": ["vase"], "plant": ["potted plant"], "decorative_plant": ["potted plant"], "clock": ["clock"], "piano": ["piano"], "guitar": ["guitar"],
    "bicycle": ["bicycle"], "pillow": ["cushions or throws"], "bedding": ["bedding"], "shoes": ["shoes"], "bag": ["clothes or bags"], "toy": ["toys"], "electric_fan": ["air conditioner or heater"],
    // Labels checked against VNClassifyImageRequest.supportedIdentifiers(). Dishes and cutlery are left out: too many to count.
    "jewelry": ["jewelry"], "watch": ["watch"], "phone": ["phone"], "eyeglasses": ["glasses or sunglasses"], "sunglasses": ["glasses or sunglasses"],
    "cosmetic_tool": ["perfume or cosmetics"], "luggage": ["luggage"], "suitcase": ["luggage"], "vacuum": ["vacuum cleaner"], "iron_clothing": ["iron"],
    "sewing": ["sewing machine"], "cookware": ["cookware"], "pan": ["cookware"], "steamer_cookware": ["cookware"], "tool": ["tools"], "toolbox": ["tools"],
    "mower": ["lawn mower"], "grill": ["barbecue grill"], "sports_equipment": ["sports equipment"], "ski_equipment": ["sports equipment"],
    "golf_club": ["sports equipment"], "baseball_bat": ["sports equipment"], "surfboard": ["sports equipment"],
    "musical_instrument": ["musical instrument"], "string_instrument": ["musical instrument"], "violin": ["musical instrument"], "cello": ["musical instrument"],
    "drum": ["musical instrument"], "saxophone": ["musical instrument"], "trumpet": ["musical instrument"], "flute": ["musical instrument"],
    "stroller": ["stroller or pram"], "figurine": ["ornaments or collectibles"], "statue": ["ornaments or collectibles"], "trophy": ["ornaments or collectibles"],
]

/// Boxes, kinds and an embedding per box, on this iPhone (Vision). Vision has no general object detector,
/// so boxes are its prominent objects (about one or two per photo); the web and Android apps find more.
enum Objects {
    static func find(_ photoId: String, _ image: CGImage) async -> [Sighting] {
        guard let saliency = try? await GenerateObjectnessBasedSaliencyImageRequest().perform(on: image) else { return [] }
        var out: [Sighting] = []
        for o in saliency.salientObjects {
            let b = o.boundingBox.cgRect // Vision's origin is bottom-left
            let box = Box(x: b.minX, y: 1 - b.maxY, w: b.width, h: b.height)
            guard box.w * box.h >= 0.004 else { continue }
            var classify = ClassifyImageRequest(); classify.regionOfInterest = o.boundingBox
            let labels = ((try? await classify.perform(on: image)) ?? []).filter { $0.confidence > 0.1 }.prefix(5)
            let matched = labels.compactMap { l in VISION_KINDS[l.identifier].map { ($0, Double(l.confidence)) } }
            guard let score = matched.first?.1 else { continue }
            var fp = GenerateImageFeaturePrintRequest(); fp.regionOfInterest = o.boundingBox
            guard let print = try? await fp.perform(on: image) else { continue }
            let emb = print.data.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
            out.append(Sighting(id: "\(photoId)#\(out.count)", photoId: photoId, kinds: matched.flatMap(\.0), score: score, box: box, emb: emb))
        }
        return out
    }
}
