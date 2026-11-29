import Foundation

/// The cover letter that goes with the contents list. Same as src/letter.ts.
/// The model sees only the kept items (room, name, count, price): never a photo, name, address, insurer or policy number.
/// Those stay on this iPhone and replace the placeholders after the letter comes back.
enum Letter {
    static let name = "[YOUR NAME]", insurer = "[INSURER]", policy = "[POLICY NUMBER]"

    /// "$1,299", whatever the phone's region; same rounding as the web.
    static func money(_ n: Double) -> String {
        let f = NumberFormatter()
        f.numberStyle = .decimal
        f.locale = Locale(identifier: "en_US")
        f.maximumFractionDigits = 0
        return "$" + (f.string(from: NSNumber(value: n.rounded())) ?? "\(Int(n.rounded()))")
    }

    /// One line per kept item, grouped by room, in the order the list shows them.
    static func lines(_ items: [Item]) -> [String] {
        let kept = items.filter { $0.decision == .keep }
        var rooms: [Room] = []
        for i in kept where !rooms.contains(i.room) { rooms.append(i.room) }
        return rooms.flatMap { room in
            ["\(room.rawValue.prefix(1).uppercased())\(room.rawValue.dropFirst()):"] + kept.filter { $0.room == room }.map { i in
                let mm = [i.price?.make, i.price?.model].compactMap { $0 }.filter { !$0.isEmpty }.joined(separator: " ")
                let name = !mm.isEmpty ? mm : !(i.label ?? "").isEmpty ? i.label! : i.kind
                return "- \(name) x\(i.count)\(i.unitPrice == nil ? ", not priced yet" : ", \(money(i.lineTotal))")"
            }
        }
    }

    /// The numbers stated for the model, so a small on-device model never has to count or add.
    static func counts(_ items: [Item], listed: Double) -> String {
        let kept = items.filter { $0.decision == .keep }
        let pieces = kept.reduce(0) { $0 + $1.count }
        let priced = kept.filter { $0.unitPrice != nil }.count
        let head = "Lines on the list: \(kept.count) (\(pieces) pieces in all)"
        if priced == 0 { return "\(head)\nPrices: not added yet, to follow" }
        return "\(head)\nLines priced: \(priced) of \(kept.count)\nTotal of the priced lines: \(money(listed))"
    }

    static func prompt(_ items: [Item], listed: Double) -> String {
        """
        Write a short, plain cover letter from a policyholder to their home insurer, sent with the itemised contents list for a claim after their home was lost.
        Start with "Dear \(insurer)," and sign off with "\(name)". Mention the policy as \(policy). Keep those placeholders exactly as written.
        Say the attached list was rebuilt room by room from the family's own photos, with a photo behind each line where one exists, and that replacement prices are for new items today. Ask the insurer to confirm receipt and to say in writing if any line needs more proof.
        Use the counts and total exactly as given below; do not count or add anything yourself. Name no item unless it is one of the three most expensive. No legal claims, no threats, no emotional language. Under 200 words. Plain text, no markdown.

        \(counts(items, listed: listed))
        Items:
        \(lines(items).joined(separator: "\n"))
        """
    }

    /// Puts the owner's own details in, on this iPhone. A blank detail keeps its placeholder, so the gap is visible.
    static func fill(_ text: String, name n: String, insurer i: String, policy p: String) -> String {
        func or(_ s: String, _ ph: String) -> String { let t = s.trimmingCharacters(in: .whitespacesAndNewlines); return t.isEmpty ? ph : t }
        var t = text
        while let c = t.last, c.isWhitespace { t.removeLast() }
        return t
            .replacingOccurrences(of: name, with: or(n, name))
            .replacingOccurrences(of: insurer, with: or(i, insurer))
            .replacingOccurrences(of: policy, with: or(p, policy))
    }
}
