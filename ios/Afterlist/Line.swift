import Foundation

/// A spoken or typed line → fields, on this iPhone, with no model at all.
/// Used when there is no on-device model, so adding what the owner said never fails.
/// Same rules as the web (`src/line.ts`) and Android (`Line.kt`), tested in `LineTests.swift`.
struct LineFields: Equatable, Sendable {
    var room: Room
    var kind: String
    var name: String
    var count: Int
    var usd: Double? = nil
}

enum Line {
    private static let numberWords: [String: Int] = ["one": 1, "two": 2, "three": 3, "four": 4, "five": 5, "six": 6, "seven": 7, "eight": 8, "nine": 9, "ten": 10, "eleven": 11, "twelve": 12, "fifteen": 15, "twenty": 20, "dozen": 12]
    /// Words after a number that make it a size, not how many ("65 inch TV", "3 seater sofa").
    private static let units: Set<String> = ["inch", "inches", "in", "cm", "mm", "ft", "foot", "feet", "m", "l", "litre", "liter", "kg", "lb", "lbs", "gb", "tb", "w", "watt", "watts", "seater", "seat", "piece", "pc", "year", "years", "yr", "speed", "burner", "door", "drawer", "k"]
    private static let preps: Set<String> = ["in", "from", "at", "on"]
    private static let dets: Set<String> = ["the", "my", "our", "their", "his", "her", "a"]
    private static let lead: [[String]] = [["i", "had"], ["we", "had"], ["i", "have"], ["we", "have"], ["there", "was"], ["there", "were"], ["add"], ["a"], ["an"], ["the"], ["some"]]

    private static let roomNames: [([String], Room)] = (Room.allCases.filter { $0 != .other }.map { ($0.rawValue, $0) } + roomAliases)
        .map { ($0.0.split(separator: " ").map(String.init), $0.1) }
        .enumerated()
        .sorted { a, b in
            let (x, y) = (a.element.0, b.element.0)
            if x.count != y.count { return x.count > y.count }
            let (lx, ly) = (x.joined(separator: " ").count, y.joined(separator: " ").count)
            return lx != ly ? lx > ly : a.offset < b.offset
        }.map(\.element)
    /// Kind names, and each half of an "x or y" kind ("hair dryer", "straightener"), as stemmed words.
    private static let kindPhrases: [([String], String)] = Kind.allCases.flatMap { k -> [([String], String)] in
        let name = k.rawValue
        let halves = name.contains(" or ") ? name.components(separatedBy: " or ").filter { $0 != "ceiling" } : []
        return ([name] + halves).map { ($0.split(separator: " ").map { Search.stem(String($0)) }, name) }
    }

    private static func at(_ hay: [String], _ needle: [String], from: Int = 0) -> Int {
        var i = from
        while i + needle.count <= hay.count {
            if needle.indices.allSatisfy({ hay[i + $0] == needle[$0] }) { return i }
            i += 1
        }
        return -1
    }
    private static func matches(_ s: String, _ pattern: String) -> Bool { s.range(of: pattern, options: .regularExpression) != nil }
    private static func endsPunct(_ s: String) -> Bool { matches(s, "[,;:]$") }

    private struct Tok { var raw: String; var w: String; var gone = false }

    private static let price = try! NSRegularExpression(pattern: #"(?:\b(?:for|cost|costs|paid|worth|at|about|around)\s+)?(?:\$\s?(\d[\d,]*(?:\.\d{1,2})?)|\b(\d[\d,]*(?:\.\d{1,2})?)\s?(?:dollars|usd|bucks)\b|\busd\s?(\d[\d,]*(?:\.\d{1,2})?))(\s+(?:each|apiece|a piece|total|in total|altogether|for (?:both|all|the lot|all of them)))?"#, options: [.caseInsensitive])

    static func parse(_ line: String) -> LineFields {
        var text = line.replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        // 1. Price: "$900", "$1,200.50", "900 dollars", "for $45 each", "$90 for both".
        var usd: Double?
        var total = false
        let ns = text as NSString
        if let m = price.firstMatch(in: text, range: NSRange(location: 0, length: ns.length)) {
            let g = [1, 2, 3].map { m.range(at: $0) }.first { $0.location != NSNotFound }!
            if let n = Double(ns.substring(with: g).replacingOccurrences(of: ",", with: "")), n > 0 { usd = n }
            if m.range(at: 4).location != NSNotFound { total = !matches(ns.substring(with: m.range(at: 4)).lowercased(), "each|apiece|piece") }
            text = (ns.substring(to: m.range.location) + " " + ns.substring(from: m.range.location + m.range.length))
                .replacingOccurrences(of: #"\s+"#, with: " ", options: .regularExpression).trimmingCharacters(in: .whitespaces)
        }
        var toks = text.split(separator: " ").map { raw in
            Tok(raw: String(raw), w: Search.norm(raw.replacingOccurrences(of: #"['’]"#, with: "", options: .regularExpression)).replacingOccurrences(of: " ", with: ""))
        }
        let ws = toks.map(\.w)
        let stems = ws.map(Search.stem)
        func w(_ i: Int) -> String? { i >= 0 && i < ws.count ? ws[i] : nil }

        // 2. Kind: the longest kind name; else an everyday word for one, the last one said (the head noun).
        var kind = "other", kindAt = -1, kindLen = 0
        for (p, k) in kindPhrases {
            let i = at(stems, p)
            if i >= 0 && (p.count > kindLen || (p.count == kindLen && i > kindAt)) { kind = k; kindAt = i; kindLen = p.count }
        }
        if kind == "other" {
            for i in ws.indices {
                if let k = (kindAliases[ws[i]] ?? kindAliases[stems[i]])?.first { kind = k.rawValue; kindAt = i; kindLen = 1 }
            }
        }

        // 3. Room: a room name or everyday word, longest first, not inside the kind ("dining" in "dining table").
        var room = Room.other
        for (n, r) in roomNames {
            var i = at(ws, n)
            while i >= 0 && kindAt >= 0 && i < kindAt + kindLen && i + n.count > kindAt { i = at(ws, n, from: i + 1) }
            if i < 0 { continue }
            room = r
            // Drop it from the name when it reads as a place: after "in (the)", or set off at the start or end.
            var s = i
            while s > 0 && dets.contains(ws[s - 1]) { s -= 1 }
            let prep = s > 0 && preps.contains(ws[s - 1])
            let end = i + n.count
            let atEnd = end == toks.count || endsPunct(toks[end - 1].raw) || (end < toks.count && matches(toks[end].raw, "^[-–—(]"))
            let atStart = (i == 0 || endsPunct(toks[i - 1].raw)) && (endsPunct(toks[end - 1].raw) || end == toks.count)
            if prep || atEnd || atStart { for j in (prep ? s - 1 : i)..<end { toks[j].gone = true } }
            break
        }

        // 4. Count: a number before the item ("four chairs", "2 lamps"), "a pair of", "x3"; never a size or a model number.
        var count = 1
        let limit = kindAt >= 0 ? kindAt : min(1, toks.count)
        for i in toks.indices where !toks[i].gone {
            if let m = toks[i].w.firstMatch(of: /^x(\d{1,2})$|^(\d{1,2})x$/) {
                count = Int(m.output.1 ?? m.output.2 ?? "1") ?? 1; toks[i].gone = true; break
            }
            if i > limit { continue }
            if (ws[i] == "pair" || ws[i] == "couple") && w(i + 1) == "of" {
                count = 2; toks[i].gone = true; toks[i + 1].gone = true
                if i > 0 && ws[i - 1] == "a" { toks[i - 1].gone = true }
                break
            }
            if ws[i] == "half" && w(i + 1) == "a" && w(i + 2) == "dozen" { count = 6; toks[i].gone = true; toks[i + 1].gone = true; toks[i + 2].gone = true; break }
            let n = matches(ws[i], #"^\d{1,2}$"#) && matches(toks[i].raw, #"^\d+[,;:]?$"#) ? Int(ws[i]) : numberWords[ws[i]]
            if let n, (1...50).contains(n), !units.contains(w(i + 1) ?? "") {
                count = n; toks[i].gone = true
                if w(i + 1) == "of" && n == 12 { toks[i + 1].gone = true }
                if i > 0 && ws[i - 1] == "a" && n == 12 { toks[i - 1].gone = true }
                if i > 1 && ws[i - 1] == "of" && ["set", "pack", "box"].contains(ws[i - 2]) { toks[i - 1].gone = true; toks[i - 2].gone = true }
                break
            }
        }
        if let u = usd, total, count > 1 { usd = (u / Double(count) * 100).rounded() / 100 }

        // 5. Name: the owner's own words, without what became the room, the count and the price.
        var kept = toks.filter { !$0.gone }.map(\.raw)
        while kept.count > 1, let l = lead.first(where: { l in kept.count > l.count && l.indices.allSatisfy { Search.norm(kept[$0]) == l[$0] } }) {
            kept.removeFirst(l.count)
        }
        var name = kept.joined(separator: " ")
            .replacingOccurrences(of: #"\s+([,;:.!?])"#, with: "$1", options: .regularExpression)
            .replacingOccurrences(of: #"^[\s,;:.\-–—]+|[\s,;:.!?\-–—(]+$"#, with: "", options: .regularExpression)
        name = String(name.replacingOccurrences(of: #"\s+(?:in|from|at|on|and|with)$"#, with: "", options: [.regularExpression, .caseInsensitive])
            .trimmingCharacters(in: .whitespaces).prefix(60))
        if Search.norm(name).isEmpty { name = kind == "other" ? String(line.trimmingCharacters(in: .whitespaces).prefix(60)) : kind }
        // Capital first letter, but leave words like "iPhone" as said.
        if !matches(name, "^[a-z]+[A-Z]") { name = name.prefix(1).uppercased() + name.dropFirst() }
        return LineFields(room: room, kind: kind, name: name, count: count, usd: usd)
    }
}
