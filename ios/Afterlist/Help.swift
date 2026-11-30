import Foundation

/// The words behind each ⓘ, in one place. Mirrors src/help.ts and android/…/Help.kt word for word.
/// Facts, not advice: no valuations, no legal advice. California numbers come from Remote Config, never hard-coded here.
enum HelpKey: CaseIterable { case unlocks, limit, california, match, suggestion, data, model }

/// `topic` is announced as "About <topic>".
struct Help: Equatable { let topic: String; let text: String }

enum HelpText {
    private static func usd(_ v: Double) -> String { v.formatted(.currency(code: "USD").precision(.fractionLength(0)).locale(Locale(identifier: "en_US"))) }
    private static func pct(_ share: Double) -> String { "\(Int((share * 100).rounded()))%" }

    static func of(_ key: HelpKey, share: Double, cap: Double) -> Help {
        switch key {
        case .unlocks: Help(topic: "what your list unlocks", text: "The total of the prices you’ve kept, up to your contents limit, minus anything paid without a list. It’s worked out from your own prices, not an offer from your insurer.")
        case .limit: Help(topic: "contents limit", text: "The most your policy pays for your belongings, often called contents or personal property coverage. Check your policy documents for your exact limit.")
        case .california: Help(topic: "California total loss", text: "If your California home is a total loss in a declared state of emergency, state law (SB 495) has insurers pay at least \(pct(share)) of your contents limit, up to \(usd(cap)), without a list. Your list covers the rest. Ask your insurer whether this applies to your claim.")
        case .match: Help(topic: "Exact and Comparable", text: "Exact: the same make and model you had. Comparable: a similar item at today’s price, when yours isn’t sold any more or you’re not sure of the model. Your exported list shows which is which.")
        case .suggestion: Help(topic: "suggested prices", text: "A price found on the web from the item’s name and room only. It doesn’t count in your totals until you tap Accept or Edit.")
        case .data: Help(topic: "where your data went", text: "“On this device” means the AI ran here and nothing left. “Cloud” means it ran on Google’s servers. Every byte sent is counted below, one line per request.")
        case .model: Help(topic: "the on-device model", text: "A small AI model on this device that reads your photos without uploading them. Without it you can still type or speak your items.")
        }
    }
}
