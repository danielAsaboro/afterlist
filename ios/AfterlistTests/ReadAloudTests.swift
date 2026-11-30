import Testing

/// The same cases as src/speak.test.ts on the web.
private func item(_ room: Room = .livingRoom, _ kind: String = "sofa", count: Int = 1, decision: Item.Decision = .keep, manual: Double? = nil, label: String? = nil) -> Item {
    Item(key: "\(room.rawValue)|\(kind)|\(label ?? "")|\(decision)", room: room, kind: kind, label: label, count: count, photoIds: [], devices: [], decision: decision, price: nil, manualUsd: manual)
}

@Test func readsSummaryThenRoomsWithLineTotals() {
    let s = ReadAloud.list([item(manual: 899), item(.livingRoom, "lamp", count: 2, manual: 40), item(.kitchen, "kettle"), item(.livingRoom, "tv", decision: .reject, manual: 500)])
    #expect(s == [
        "Your list has 3 lines in 2 rooms. 2 priced, $979 in all.",
        "Living room, 2 lines.", "Sofa, $899.", "Lamp, 2 of them, $80.",
        "Kitchen, 1 line.", "Kettle, not priced yet.",
    ])
}
@Test func readsOwnersWordsBeforeKind() { #expect(ReadAloud.list([item(.livingRoom, "piano", label: "Mum's piano")])[2] == "Mum's piano, not priced yet.") }
@Test func readsEmptyList() { #expect(ReadAloud.list([item(decision: .pending)]) == ["Nothing is kept on the list yet."]) }
@Test func readsLetterInSentences() {
    #expect(ReadAloud.letter("Dear Acme,\n\nPlease find the list. It has 3 lines!\nThanks") == ["Dear Acme,", "Please find the list.", "It has 3 lines!", "Thanks"])
    let parts = ReadAloud.letter(String(repeating: "word ", count: 120))
    #expect(parts.count > 1 && parts.allSatisfy { $0.count <= 220 })
}
