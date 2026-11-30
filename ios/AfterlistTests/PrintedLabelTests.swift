import Testing

/// PrintedLabel.printed keeps only words the recogniser really read.
@Test func keepsMakeAndModelFromTheText() {
    #expect(PrintedLabel.printed(make: "Dyson", model: "V11 Absolute", from: "DYSON V11 ABSOLUTE  WARNING HOT") == "Dyson V11 Absolute")
}
@Test func dropsAWordThatIsNotInTheText() {
    #expect(PrintedLabel.printed(make: "Samsung", model: "QN90B", from: "QN90B 55 in") == "QN90B")
    #expect(PrintedLabel.printed(make: "Sony", model: "", from: "WARNING HOT SURFACE") == "")
}
@Test func ignoresCaseSpacingAndQuotes() {
    #expect(PrintedLabel.keep("“KitchenAid”", in: "Kitchen Aid  Artisan") == "KitchenAid")
}
@Test func noRepeatedMake() {
    #expect(PrintedLabel.printed(make: "Bose", model: "Bose QC45", from: "Bose QC45") == "Bose QC45")
}
@Test func tooShortIsNothing() { #expect(PrintedLabel.keep("A", in: "A B C") == "") }
@Test func promptCarriesTheTextLast() { #expect(PrintedLabel.prompt("DYSON V11").hasSuffix("Text: \"DYSON V11\"")) }
