import Testing

/// Every case in src/line.test.ts (and Android's LineTest.kt).
private func p(_ s: String) -> LineFields { Line.parse(s) }
private func f(_ room: Room, _ kind: String, _ name: String, _ count: Int, _ usd: Double? = nil) -> LineFields { LineFields(room: room, kind: kind, name: name, count: count, usd: usd) }

@Test func greySofa() { #expect(p("grey sofa, living room") == f(.livingRoom, "sofa", "Grey sofa", 1)) }
@Test func fourChairs() { #expect(p("four red dining chairs in the dining room") == f(.diningRoom, "chair", "Red dining chairs", 4)) }
@Test func piano() { #expect(p("Mum's Yamaha upright piano") == f(.other, "piano", "Mum's Yamaha upright piano", 1)) }
@Test func lampsWithPrice() { #expect(p("2 lamps bedroom $45") == f(.bedroom, "table lamp", "Lamps", 2, 45)) }
@Test func unknown() { #expect(p("something unknown") == f(.other, "other", "Something unknown", 1)) }
@Test func pianoInRoom() { #expect(p("Mum's Yamaha piano, living room") == f(.livingRoom, "piano", "Mum's Yamaha piano", 1)) }
@Test func sizeIsNotCount() { #expect(p("65 inch Samsung TV in the lounge") == f(.livingRoom, "television", "65 inch Samsung TV", 1)) }
@Test func modelNumberIsNotCount() { #expect(p("iPhone 13") == f(.other, "phone", "iPhone 13", 1)) }
@Test func pairOf() { #expect(p("a pair of floor lamps, office") == f(.office, "floor lamp", "Floor lamps", 2)) }
@Test func roomWordInName() { #expect(p("office chair") == f(.office, "chair", "Office chair", 1)) }
@Test func kindBeatsRoomWord() { #expect(p("oak dining table") == f(.other, "dining table", "Oak dining table", 1)) }
@Test func everydayWords() { #expect(p("Sony telly in my bedroom") == f(.bedroom, "television", "Sony telly", 1)) }
@Test func totalSplitPerPiece() { #expect(p("3 stools kitchen $150 for all") == f(.kitchen, "stool", "Stools", 3, 50)) }
@Test func priceInWords() { #expect(p("Kitchen: Bosch dishwasher, 1,200 dollars") == f(.kitchen, "dishwasher", "Bosch dishwasher", 1, 1200)) }
@Test func timesSign() { #expect(p("dining chairs x6") == f(.diningRoom, "chair", "Dining chairs", 6)) }
@Test func leadIn() { #expect(p("we had a Dyson vacuum") == f(.other, "vacuum cleaner", "Dyson vacuum", 1)) }
@Test func roomAlone() { #expect(p("living room") == f(.livingRoom, "other", "Living room", 1)) }
