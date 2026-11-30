import Foundation

/// Settings that can change without a new release, from Firebase Remote Config. Same parameters as src/config.ts.
/// Every value has a safe default here, so the app behaves the same with no fetch, offline, or with no project.
/// Nothing about the household is sent: Remote Config only reads these values down.
struct Config: Equatable, Sendable {
    /// Cloud Gemini model for identify, search shops, the letter, the line fallback and the cloud scan.
    var cloudModel = "gemini-3.5-flash-lite"
    /// Kill switch: off, iPhones with no on-device model are never offered the cloud scan.
    var cloudScan = true
    /// Thought summaries on identify and search shops ("How it matched").
    var identifyThinking = true
    /// California SB 495: share of the contents limit paid without a list, and its cap.
    var noListShare = 0.6
    var noListCap: Double = 350_000

    static let defaults = Config()

    /// Remote Config parameter names, as set in the console.
    enum Key {
        static let cloudModel = "cloud_model", cloudScan = "cloud_scan_enabled", identifyThinking = "identify_thinking"
        static let noListShare = "ca_no_list_share", noListCap = "ca_no_list_cap"
        static let all = [cloudModel, cloudScan, identifyThinking, noListShare, noListCap]
    }

    /// Reads raw strings (missing = nil) into a config; anything malformed keeps its default.
    static func read(_ raw: (String) -> String?, base: Config = .defaults) -> Config {
        func trimmed(_ k: String) -> String? { raw(k)?.trimmingCharacters(in: .whitespacesAndNewlines) }
        func str(_ k: String, _ d: String) -> String {
            guard let v = trimmed(k), v.wholeMatch(of: /gemini-[a-z0-9.\-]+/) != nil else { return d }
            return v
        }
        func bool(_ k: String, _ d: Bool) -> Bool {
            switch trimmed(k)?.lowercased() { case "true": true; case "false": false; default: d }
        }
        func num(_ k: String, _ d: Double, _ lo: Double, _ hi: Double) -> Double {
            guard let v = trimmed(k).flatMap(Double.init), v.isFinite, v >= lo, v <= hi else { return d }
            return v
        }
        return Config(
            cloudModel: str(Key.cloudModel, base.cloudModel),
            cloudScan: bool(Key.cloudScan, base.cloudScan),
            identifyThinking: bool(Key.identifyThinking, base.identifyThinking),
            noListShare: num(Key.noListShare, base.noListShare, 0, 1),
            noListCap: num(Key.noListCap, base.noListCap, 0, 10_000_000))
    }

    /// Gemini 3 and later take a thinking level; 2.x and older reject it. Same rule as the web's takesThinkingLevel.
    static func takesThinkingLevel(_ model: String) -> Bool { model.firstMatch(of: /^gemini-[0-2][.\-]/) == nil }

    /// Remote Config's defaults map, as strings.
    var strings: [String: String] {
        [Key.cloudModel: cloudModel, Key.cloudScan: String(cloudScan), Key.identifyThinking: String(identifyThinking),
         Key.noListShare: String(noListShare), Key.noListCap: String(noListCap)]
    }
}

/// Every model call, by where it ran (the "AI runs on this device" count). Saved with the rest of the state.
struct Runs: Codable, Equatable, Sendable {
    var onDevice = 0
    var inCloud = 0
    mutating func add(_ s: Source) { if s == .onDevice { onDevice += 1 } else { inCloud += 1 } }
    /// "75% · 3 of 4", or "—" before any run.
    var summary: String {
        let all = onDevice + inCloud
        return all == 0 ? "—" : "\(Int((100 * Double(onDevice) / Double(all)).rounded()))% · \(onDevice) of \(all)"
    }
}
