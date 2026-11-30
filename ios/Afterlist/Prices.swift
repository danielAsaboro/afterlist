import Foundation

// Price suggestions for kept items: words only (what the item is and which room), never a photo.
// Pure, same rules as the web's src/prices.ts and Android Prices.kt. The cloud call is Cloud.suggestPrices.
enum Prices {
    /// At most this many items per call; a room with more is split. Keeps replies short and quota low.
    static let perCall = 8

    /// What the owner sees and what is sent for one item: its name (the owner's label, or the scan's kind) and its room.
    static func words(_ it: Item) -> String {
        let name = (it.label ?? it.kind).split(whereSeparator: \.isWhitespace).joined(separator: " ")
        return "\(name.prefix(60)) (\(it.room.rawValue))"
    }

    /// Kept, no price yet (from the web or the owner), no suggestion waiting for the owner.
    static func needsPrice(_ it: Item) -> Bool { it.decision == .keep && it.unitPrice == nil && it.suggested == nil }

    /// One call: items of one room, in list order.
    struct Batch: Sendable { var room: Room; var items: [Item] }

    /// Items that need a price, one batch per room (rooms in their usual order), split at [max]. Duplicate keys go once.
    static func batches(_ items: [Item], max: Int = perCall) -> [Batch] {
        var seen = Set<String>()
        let todo = items.filter { needsPrice($0) && seen.insert($0.key).inserted }
        return Room.allCases.flatMap { room -> [Batch] in
            let inRoom = todo.filter { $0.room == room }
            return stride(from: 0, to: inRoom.count, by: max).map { Batch(room: room, items: Array(inRoom[$0..<min($0 + max, inRoom.count)])) }
        }
    }

    /// The exact words that leave the iPhone for one batch, one line per item. Their UTF-8 size is what the ledger counts.
    static func batchWords(_ b: Batch) -> String { b.items.map(words).joined(separator: "\n") }

    /// Same prompt as the web's PRICE_PROMPT (src/prices.ts).
    /// Fixed instructions first, the item lines last, so every batch shares its opening text. Same as the web's PRICE_PROMPT.
    static func prompt(_ lines: [String]) -> String {
        """
        The owner of a home lost in a fire, flood or burglary must list belongings on a home insurance contents claim. Each numbered line at the end is one item and the room it was in.
        For each item, find a typical new replacement product for sale today. Search shops and makers' catalogues.
        Reply with only this JSON, no prose:
        {"items":[{"n":number,"make":string,"model":string,"usd":number,"url":string,"why":string}]}
        One entry per item, n is the item's line number. usd is the price of a new one today in the United States. url is the product page you found. why says in under 12 words why it is a fair replacement. Leave an item out if you found nothing.

        Items:

        """ + lines.enumerated().map { "\($0.offset + 1). \($0.element)" }.joined(separator: "\n")
    }

    /// The reply in line order: a candidate per item, or nil where the model found nothing usable.
    static func parse(_ text: String, count: Int) -> [Candidate?] {
        var out = [Candidate?](repeating: nil, count: count)
        guard let a = text.firstIndex(of: "{"), let b = text.lastIndex(of: "}"), a < b,
              let obj = try? JSONSerialization.jsonObject(with: Data(text[a...b].utf8)) as? [String: Any],
              let list = obj["items"] as? [[String: Any]] else { return out }
        for o in list {
            // A JSON number that is a whole number; "x" or 1.5 is not a line.
            guard let num = o["n"] as? NSNumber, CFGetTypeID(num) != CFBooleanGetTypeID(), num.doubleValue == num.doubleValue.rounded() else { continue }
            let n = num.intValue
            guard n >= 1, n <= count, out[n - 1] == nil else { continue }
            out[n - 1] = cleanCandidate(o)
        }
        return out
    }
}
