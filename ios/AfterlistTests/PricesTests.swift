import Foundation
import Testing

/// Every case in src/prices.test.ts.
private func item(_ room: Room, _ kind: String, label: String? = nil, decision: Item.Decision = .keep, price: Price? = nil, manualUsd: Double? = nil, suggested: Suggested? = nil, photoIds: [String] = ["p1"], count: Int = 1) -> Item {
    var i = Item(key: "\(room.rawValue)|\(kind)|\(label ?? "")", room: room, kind: kind, label: label, count: count, photoIds: photoIds, devices: ["This iPhone"], decision: decision, price: price, manualUsd: manualUsd)
    i.suggested = suggested
    return i
}
private let sug = Suggested(make: "IKEA", model: "KIVIK", usd: 899, url: "https://ikea.example/kivik", why: "Three-seat fabric sofa", sources: [], source: .inCloud, bytesSent: 20)

@Test func sendsKindAndRoom() { #expect(Prices.words(item(.livingRoom, "sofa")) == "sofa (living room)") }
@Test func prefersOwnersLabel() { #expect(Prices.words(item(.livingRoom, "piano", label: "Yamaha  upright piano")) == "Yamaha upright piano (living room)") }
@Test func neverCarriesPhotosDevicesOrCounts() {
    let w = Prices.batchWords(Prices.Batch(room: .kitchen, items: [item(.kitchen, "kettle", photoIds: ["IMG_0042.jpg"], count: 3)]))
    #expect(w == "kettle (kitchen)")
    #expect(w.range(of: "IMG|iPhone|3", options: .regularExpression) == nil)
}

private let list = [
    item(.kitchen, "kettle"),
    item(.livingRoom, "sofa"),
    item(.livingRoom, "lamp", decision: .pending),
    item(.livingRoom, "rug", decision: .reject),
    item(.livingRoom, "television", price: Price(make: "S", model: "Q", usd: 900, sources: [], source: .inCloud, bytesSent: 0)),
    item(.livingRoom, "armchair", manualUsd: 300),
    item(.livingRoom, "bookcase", suggested: sug),
    item(.bedroom, "bed"),
]
@Test func onlyKeptUnpricedUnsuggested() { #expect(list.filter(Prices.needsPrice).map(\.kind) == ["kettle", "sofa", "bed"]) }
@Test func oneBatchPerRoomInRoomOrder() {
    let b = Prices.batches(list)
    #expect(b.map(\.room) == [.livingRoom, .bedroom, .kitchen])
    #expect(b.map { $0.items.map(\.kind) } == [["sofa"], ["bed"], ["kettle"]])
}
@Test func splitsBigRoomAndDropsDuplicates() {
    let many = (0..<10).map { item(.office, "thing \($0)") }
    #expect(Prices.batches(many + [many[0]], max: 4).map(\.items.count) == [4, 4, 2])
}
@Test func nothingToDoNoCalls() { #expect(Prices.batches([item(.kitchen, "kettle", manualUsd: 20)]).isEmpty) }

@Test func promptNumbersLinesAndAsksSharedFields() {
    let p = Prices.prompt(["sofa (living room)", "lamp (living room)"])
    #expect(p.contains("1. sofa (living room)\n2. lamp (living room)"))
    #expect(p.contains(#""n":number,"make":string,"model":string,"usd":number,"url":string,"why":string"#))
    #expect(p.hasPrefix("The owner of a home lost in a fire, flood or burglary must list belongings"))
}

@Test func instructionsIdenticalAcrossBatchesItemsLast() {
    let a = Prices.prompt(["sofa (living room)"]), b = Prices.prompt(["kettle (kitchen)", "toaster (kitchen)"])
    #expect(b.hasPrefix(String(a[..<a.range(of: "Items:")!.lowerBound])))
    #expect(a.hasSuffix("1. sofa (living room)"))
    // Same text as the web and Android.
    #expect(p0 == "The owner of a home lost in a fire, flood or burglary must list belongings on a home insurance contents claim. Each numbered line at the end is one item and the room it was in.\nFor each item, find a typical new replacement product for sale today. Search shops and makers' catalogues.\nReply with only this JSON, no prose:\n{\"items\":[{\"n\":number,\"make\":string,\"model\":string,\"usd\":number,\"url\":string,\"why\":string}]}\nOne entry per item, n is the item's line number. usd is the price of a new one today in the United States. url is the product page you found. why says in under 12 words why it is a fair replacement. Leave an item out if you found nothing.\n\nItems:\n1. x")
}
private let p0 = Prices.prompt(["x"])

@Test func mapsEntriesToLinesAroundProse() {
    let r = Prices.parse("Here:\n```json\n{\"items\":[{\"n\":2,\"make\":\"IKEA\",\"model\":\"HEKTAR\",\"usd\":49.6,\"url\":\"https://ikea.example/h\",\"why\":\"Floor lamp\"},{\"n\":1,\"make\":\"IKEA\",\"model\":\"KIVIK\",\"usd\":899,\"url\":\"https://ikea.example/k\",\"why\":\"Sofa\"}]}\n```", count: 2)
    #expect(r.map { $0?.model } == ["KIVIK", "HEKTAR"])
    #expect(r[1]?.usd == 50)
}
@Test func gapsForMissingBadDuplicateOrOutOfRange() {
    let r = Prices.parse(#"{"items":[{"n":1,"usd":0},{"n":3,"usd":10},{"n":2,"usd":20,"url":"javascript:alert(1)"},{"n":2,"usd":99},{"n":"x","usd":5}]}"#, count: 3)
    #expect(r[0] == nil)
    #expect(r[1] == Candidate(make: "", model: "", usd: 20, url: "", why: ""))
    #expect(r[2]?.usd == 10)
}
@Test func garbageGivesGaps() {
    #expect(Prices.parse("no json", count: 2) == [nil, nil])
    #expect(Prices.parse("{bad", count: 1) == [nil])
}

@Test func suggestionCountsOnlyOnceAccepted() {
    var s = item(.livingRoom, "sofa", suggested: sug)
    #expect(policy([s], limit: 100000, californiaTotalLoss: false).listed == 0)
    s.price = sug.accepted; s.suggested = nil
    #expect(policy([s], limit: 100000, californiaTotalLoss: false).listed == 899)
    #expect(s.price?.match == .close)
    #expect(s.price?.url == "https://ikea.example/kivik")
}
@Test func survivesRemergeNotShared() {
    let photo = Photo(id: "p1", name: "a.jpg", room: .livingRoom, device: "This iPhone", status: .done, found: [Found(kind: "sofa", count: 1)])
    let prev = [item(.livingRoom, "sofa", suggested: sug)]
    #expect(mergeItems([photo], prev).first?.suggested == sug)
    #expect(sharedList(prev, device: "iPhone").items.first?.suggested == nil)
}
