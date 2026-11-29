import Foundation

/// Search the household's own list, on this iPhone: no model, no network.
/// Same rules as the web (`src/search.ts`) and Android (`Search.kt`).
enum Search {
    /// Filler words people type or say around what they are looking for.
    static let stop: Set<String> = ["where", "is", "are", "was", "were", "my", "mine", "our", "the", "a", "an", "find", "show", "me", "search", "look", "looking", "for", "in", "on", "at", "of", "i", "we", "had", "have", "has", "did", "do", "what", "which", "any", "all", "with", "and", "to", "it", "that", "this", "its", "some", "price", "room", "please"]

    /// Lowercase, no accents, letters and digits only, single spaces.
    static func norm(_ s: String) -> String {
        let bare = String(String.UnicodeScalarView(s.decomposedStringWithCompatibilityMapping.unicodeScalars.filter { !(0x300...0x36F).contains($0.value) })).lowercased()
        var out = ""
        var gap = false
        for u in bare.unicodeScalars {
            if (97...122).contains(u.value) || (48...57).contains(u.value) {
                if gap && !out.isEmpty { out.append(" ") }
                gap = false
                out.unicodeScalars.append(u)
            } else { gap = true }
        }
        return out
    }

    /// Crude English singular, good enough to match "chairs" to "chair" and "shelves" to "shelve".
    static func stem(_ w: String) -> String {
        if w.count <= 3 { return w }
        if w.hasSuffix("ies") { return String(w.dropLast(3)) + "y" }
        if ["ses", "xes", "ches", "shes"].contains(where: w.hasSuffix) { return String(w.dropLast(2)) }
        if w.hasSuffix("s") && !w.hasSuffix("ss") { return String(w.dropLast()) }
        return w
    }

    struct Query: Equatable { var room: Room?; var kinds: [String]; var terms: [String] }

    static func words(_ s: String) -> [String] { norm(s).split(separator: " ").map(String.init) }
    private static func unique(_ a: [String]) -> [String] { var seen = Set<String>(); return a.filter { seen.insert($0).inserted } }
    /// Longest first, ties in table order, as the web's stable sort.
    private static func longestFirst<T>(_ a: [(String, T)]) -> [(String, T)] {
        a.enumerated().sorted { $0.element.0.count != $1.element.0.count ? $0.element.0.count > $1.element.0.count : $0.offset < $1.offset }.map(\.element)
    }
    /// Room names and kind names longest first, so "dining table" wins over "dining".
    static let roomNames: [(String, Room)] = longestFirst(Room.allCases.filter { $0 != .other }.map { ($0.rawValue, $0) } + roomAliases)
    static let kindNames: [String] = longestFirst(Kind.allCases.map { ($0.rawValue, ()) }).map(\.0)

    /// What the owner typed or said, split into a room (if they named one), kinds it points at, and words to match.
    static func parseQuery(_ q: String) -> Query {
        var rest = " \(norm(q)) "
        var kinds: [String] = []
        // Whole kind names first ("coffee table"), so a room alias inside one ("dining" in "dining table") stays a kind.
        for k in kindNames where rest.contains(" \(k) ") { kinds.append(k) }
        var room: Room?
        for (name, r) in roomNames {
            if kinds.contains(where: { $0.contains(name) }) { continue }
            if let at = rest.range(of: " \(name) ") { room = r; rest.replaceSubrange(at, with: " "); break }
        }
        let terms = unique(rest.split(separator: " ").map(String.init).filter { !stop.contains($0) }.map(stem))
        for t in terms { for k in kindAliases[t] ?? [] where !kinds.contains(k.rawValue) { kinds.append(k.rawValue) } }
        return Query(room: room, kinds: kinds, terms: terms)
    }

    /// At most one letter added, dropped or changed: catches typos and misheard speech.
    static func near(_ a: String, _ b: String) -> Bool {
        let a = Array(a.utf8), b = Array(b.utf8)
        if abs(a.count - b.count) > 1 { return false }
        var i = 0, j = 0, edits = 0
        while i < a.count && j < b.count {
            if a[i] == b[j] { i += 1; j += 1; continue }
            edits += 1
            if edits > 1 { return false }
            if a.count > b.count { i += 1 } else if b.count > a.count { j += 1 } else { i += 1; j += 1 }
        }
        return edits + (a.count - i) + (b.count - j) <= 1
    }

    /// How well one query word fits an item's words: 2 exact, 1.5 start of a word, 1 one letter off, 0 none.
    private static func fit(_ term: String, _ hay: [String]) -> Double {
        if hay.contains(term) { return 2 }
        if term.count >= 3 && hay.contains(where: { $0.hasPrefix(term) }) { return 1.5 }
        if term.count >= 4 && hay.contains(where: { $0.count >= 4 && near(term, $0) }) { return 1 }
        return 0
    }

    struct Hit { var item: Item; var score: Double; var matched: Int }

    /// Items that fit the query, best first. A named room narrows to that room; a room alone lists it.
    /// An item fits when at least one word matches its name, kind or make and model, or a word means its kind ("couch" → sofa).
    static func searchItems(_ q: String, _ items: [Item]) -> [Hit] {
        let pq = parseQuery(q)
        if pq.terms.isEmpty && pq.kinds.isEmpty && pq.room == nil { return [] }
        let hits = rank(pq, items)
        // "Office chair" may mean a chair anywhere: with nothing in that room, the room's words become words to match.
        if hits.isEmpty && pq.room != nil && !pq.terms.isEmpty {
            return rank(Query(room: nil, kinds: pq.kinds, terms: unique(words(q).filter { !stop.contains($0) }.map(stem))), items)
        }
        return hits
    }

    private static func rank(_ pq: Query, _ items: [Item]) -> [Hit] {
        var hits: [Hit] = []
        for item in items {
            if let r = pq.room, item.room != r { continue }
            let hay = words([item.label ?? "", item.kind, item.price?.make ?? "", item.price?.model ?? ""].joined(separator: " ")).map(stem)
            var score = 0.0, matched = 0
            for t in pq.terms {
                let f = max(fit(t, hay), (kindAliases[t] ?? []).contains { $0.rawValue == item.kind } ? 2 : 0)
                if f > 0 { score += f; matched += 1 }
            }
            if pq.terms.isEmpty && matched == 0 { hits.append(Hit(item: item, score: 1, matched: 0)); continue } // room alone
            if matched > 0 { hits.append(Hit(item: item, score: score, matched: matched)) }
        }
        let en = Locale(identifier: "en_US")
        func order(_ a: String, _ b: String) -> ComparisonResult { a.compare(b, locale: en) }
        func rejected(_ h: Hit) -> Int { h.item.decision == .reject ? 1 : 0 }
        return hits.enumerated().sorted { x, y in
            let a = x.element, b = y.element
            if rejected(a) != rejected(b) { return rejected(a) < rejected(b) }
            if a.matched != b.matched { return a.matched > b.matched }
            if a.score != b.score { return a.score > b.score }
            let r = order(a.item.room.rawValue, b.item.room.rawValue)
            if r != .orderedSame { return r == .orderedAscending }
            let n = order(a.item.label ?? a.item.kind, b.item.label ?? b.item.kind)
            if n != .orderedSame { return n == .orderedAscending }
            return x.offset < y.offset
        }.map(\.element)
    }

    /// The words sent to search shops: the owner's own, trimmed, at most 120 characters. Shown before sending.
    static func shopWords(_ q: String) -> String {
        String(q.split(whereSeparator: \.isWhitespace).joined(separator: " ").prefix(120))
    }

    /// A name for a new item from the owner's words, without "find my" and the like in front.
    static func labelFrom(_ q: String) -> String {
        var ws = shopWords(q).components(separatedBy: " ")
        while ws.count > 1 && stop.contains(norm(ws[0])) { ws.removeFirst() }
        var s = ws.joined(separator: " ")
        while let last = s.last, "?.!".contains(last) { s.removeLast() }
        s = String(s.prefix(60))
        return s.prefix(1).uppercased() + s.dropFirst()
    }
}
