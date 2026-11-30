import Foundation

/// The words and number formats every screen shares, in one place, so the same thing is called the same everywhere.
/// Mirrors src/copy.ts (web) and Copy.kt (Android). The ⓘ texts live in Help.swift.

/// Money is always US dollars in US format, whatever the iPhone's region: "$1,299".
func usd(_ v: Double) -> String { v.formatted(.currency(code: "USD").precision(.fractionLength(0)).locale(Locale(identifier: "en_US"))) }

/// "1 item", "3 items".
func plural(_ n: Int, _ w: String) -> String { "\(n.formatted(.number.locale(Locale(identifier: "en_US")))) \(w)\(n == 1 ? "" : "s")" }

/// Digits only, with thousands separators, for a money field: "150000" → "150,000".
func groupDigits(_ s: String) -> String {
    let d = s.filter(\.isNumber)
    guard let n = Int(d.prefix(15)) else { return "" }
    return n.formatted(.number.locale(Locale(identifier: "en_US")))
}

enum Terms {
    static let contentsLimit = "Contents limit"
    static let listed = "Listed"
    static let toReview = "to review"
    static let keep = "Keep"
    static let notOurs = "Not ours"
    static let fromMemory = "From memory"
    static let keptOnDevice = "Kept on this device only"
}

/// The summary line under a list page's title: "5 items · 1 to review · $6,588 listed".
func listSummary(_ items: Int, _ toReview: Int, _ listedUsd: Double) -> String {
    [plural(items, "item"), toReview > 0 ? "\(toReview) \(Terms.toReview)" : nil, "\(usd(listedUsd)) \(Terms.listed.lowercased())"].compactMap { $0 }.joined(separator: " · ")
}

/// The photo picker gives no file names, only a library ID ("9F983DBA-EC35-…/L0/001"). That means nothing to the owner,
/// so a name that is only an ID is shown as "Photo", here and in the Where your data went lines saved before.
private let libraryID = #"[0-9A-Fa-f]{8}(-[0-9A-Fa-f]{4}){3}-[0-9A-Fa-f]{12}(/L\d+/\d+)?"#
func photoName(_ name: String) -> String { name.range(of: "^\(libraryID)$", options: .regularExpression) != nil ? "Photo" : name }
func withoutLibraryIDs(_ s: String) -> String { s.replacingOccurrences(of: "Photo “\(libraryID)”", with: "Photo", options: .regularExpression) }
