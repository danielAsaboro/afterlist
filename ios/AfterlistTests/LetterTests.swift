import Testing

/// Every case in src/letter.test.ts.
private func item(_ kind: String = "sofa", room: Room = .livingRoom, label: String? = nil, count: Int = 1, decision: Item.Decision = .keep, price: Price? = nil, manualUsd: Double? = nil) -> Item {
    Item(key: kind, room: room, kind: kind, label: label, count: count, decision: decision, price: price, manualUsd: manualUsd)
}

@Suite struct LetterLines {
    @Test func groupsKeptItemsByRoomWithTotalsAndSkipsRejected() {
        let lines = Letter.lines([
            item("sofa", price: Price(make: "IKEA", model: "KIVIK", usd: 899, sources: [], source: .inCloud, bytesSent: 0)),
            item("chair", count: 4, manualUsd: 50),
            item("lamp", room: .bedroom),
            item("vase", decision: .reject),
        ])
        #expect(lines == ["Living room:", "- IKEA KIVIK x1, $899", "- chair x4, $200", "Bedroom:", "- lamp x1, not priced yet"])
    }
}

@Suite struct LetterPrompt {
    @Test func carriesListAndPlaceholdersNeverOwnerDetails() {
        let p = Letter.prompt([item(label: "Mum's Yamaha piano", manualUsd: 4000)], listed: 4000)
        #expect(p.contains("Mum's Yamaha piano"))
        #expect(p.contains(Letter.policy))
        #expect(p.contains("$4,000"))
    }

    @Test func statesCountsSoTheModelNeverAdds() {
        #expect(Letter.counts([item(count: 2, manualUsd: 10), item("lamp")], listed: 20) == "Lines on the list: 2 (3 pieces in all)\nLines priced: 1 of 2\nTotal of the priced lines: $20")
        #expect(Letter.counts([item()], listed: 0) == "Lines on the list: 1 (1 pieces in all)\nPrices: not added yet, to follow")
    }
}

@Suite struct FillLetter {
    @Test func fillsOwnerDetailsAndKeepsPlaceholderForBlank() {
        let t = "Dear \(Letter.insurer), policy \(Letter.policy). \(Letter.name)"
        #expect(Letter.fill(t, name: "Ada Obi", insurer: "Acme Mutual", policy: "") == "Dear Acme Mutual, policy \(Letter.policy). Ada Obi")
    }
}
