import Testing

/// Every case in src/search.test.ts, on the same list.
private func item(_ room: Room, _ kind: String, label: String? = nil, origin: Item.Origin = .photo, photoIds: [String] = ["p1"], decision: Item.Decision = .pending, price: Price? = nil) -> Item {
    Item(key: "\(room.rawValue)|\(kind)|\(label ?? "")", room: room, kind: kind, label: label, count: 1, photoIds: photoIds, devices: ["This laptop"], decision: decision, price: price, origin: origin)
}

private let list = [
    item(.livingRoom, "piano", label: "Yamaha upright piano", origin: .spoken, photoIds: []),
    item(.livingRoom, "sofa"),
    item(.livingRoom, "coffee table"),
    item(.kitchen, "coffee machine"),
    item(.bedroom, "television"),
    item(.livingRoom, "television", price: Price(make: "Samsung", model: "QN65", usd: 900, sources: [], source: .inCloud, bytesSent: 0)),
    item(.office, "desk"),
    item(.bedroom, "chair", decision: .reject),
    item(.diningRoom, "chair"),
]
private func names(_ q: String) -> [String] { Search.searchItems(q, list).map { "\($0.item.room.rawValue)/\($0.item.label ?? $0.item.kind)" } }

@Suite struct NormAndStem {
    @Test func dropsCaseAccentsAndPunctuation() { #expect(Search.norm("  Mum’s Café-TABLE!! ") == "mum s cafe table") }
    @Test func makesSimplePluralsSingular() {
        #expect(["chairs", "dresses", "boxes", "batteries", "glass", "tv"].map(Search.stem) == ["chair", "dress", "box", "battery", "glass", "tv"])
    }
}

@Suite struct Near {
    @Test func allowsOneLetterAddedDroppedOrChanged() {
        #expect(Search.near("piano", "pianos"))
        #expect(Search.near("sofa", "sopa"))
        #expect(Search.near("guitar", "gitar"))
        #expect(Search.near("sofa", "soft"))
        #expect(!Search.near("piano", "patio"))
    }
}

@Suite struct ParseQuery {
    @Test func findsANamedRoomAndDropsFillerWords() {
        #expect(Search.parseQuery("Where is my TV in the lounge?") == Search.Query(room: .livingRoom, kinds: ["television"], terms: ["tv"]))
    }
    @Test func keepsAKindThatContainsARoomWord() {
        let q = Search.parseQuery("dining table")
        #expect(q.room == nil)
        #expect(q.kinds.first == "dining table")
        #expect(q.terms == ["dining", "table"])
    }
    @Test func mapsEverydayWordsToKinds() {
        #expect(Search.parseQuery("couch").kinds == ["sofa"])
        #expect(Search.parseQuery("lamps").kinds == ["table lamp", "floor lamp"])
    }
}

@Suite struct SearchItems {
    @Test func findsAnItemByItsOwnName() { #expect(names("piano") == ["living room/Yamaha upright piano"]) }
    @Test func matchesBrandWordsInASpokenName() { #expect(names("the yamaha") == ["living room/Yamaha upright piano"]) }
    @Test func matchesEverydayWordsForAKind() { #expect(names("couch") == ["living room/sofa"]) }
    @Test func narrowsToANamedRoom() { #expect(names("tv in the bedroom") == ["bedroom/television"]) }
    @Test func matchesMakeAndModelFromAPrice() { #expect(names("samsung") == ["living room/television"]) }
    @Test func ranksTheItemThatMatchesEveryWordFirst() { #expect(names("coffee table").first == "living room/coffee table") }
    @Test func listsARoomWhenOnlyARoomIsNamed() { #expect(names("kitchen") == ["kitchen/coffee machine"]) }
    @Test func forgivesATypoOrMisheardWord() { #expect(names("pianno") == ["living room/Yamaha upright piano"]) }
    @Test func putsItemsMarkedNotOursLast() { #expect(names("chairs") == ["dining room/chair", "bedroom/chair"]) }
    @Test func treatsARoomWordAsAPlainWordWhenThatRoomHasNoMatch() { #expect(names("office chair") == ["dining room/chair", "bedroom/chair"]) }
    @Test func returnsNothingForFillerOrUnknownWords() {
        #expect(names("where is my") == [])
        #expect(names("trampoline") == [])
    }
}

@Suite struct ShopWordsAndLabels {
    @Test func sendsTheOwnersWordsTrimmedAndCapped() {
        #expect(Search.shopWords("  Yamaha   U1 piano ") == "Yamaha U1 piano")
        #expect(Search.shopWords(String(repeating: "x", count: 200)).count == 120)
    }
    @Test func namesANewItemWithoutFillerInFront() { #expect(Search.labelFrom("find my Yamaha U1 piano?") == "Yamaha U1 piano") }
}
