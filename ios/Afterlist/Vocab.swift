import FoundationModels

/// Closed vocabularies. The on-device model picks from these; it cannot invent new kinds.
@Generable
enum Room: String, CaseIterable, Codable, Sendable {
    case livingRoom = "living room", bedroom, kitchen, diningRoom = "dining room", bathroom, office, hallway, garage, outdoor, other
}

@Generable
enum Kind: String, CaseIterable, Codable, Sendable {
    case sofa, armchair, chair, stool, bench, ottoman
    case coffeeTable = "coffee table", sideTable = "side table", diningTable = "dining table", desk, bed, nightstand, wardrobe, dresser, bookshelf, cabinet
    case television, computerMonitor = "computer monitor", laptop, desktopComputer = "desktop computer", printer, speaker, headphones, gameConsole = "game console", camera
    case refrigerator, ovenOrStove = "oven or stove", microwave, dishwasher, washingMachine = "washing machine", toaster, kettle, coffeeMachine = "coffee machine", blender
    case tableLamp = "table lamp", floorLamp = "floor lamp", ceilingOrWallLight = "ceiling or wall light", rug, curtains, framedArt = "framed art", mirror, vase, pottedPlant = "potted plant", books, clock
    case piano, guitar, bicycle, cushionsOrThrows = "cushions or throws", bedding, towels, shoes, clothesOrBags = "clothes or bags", toys, airConditionerOrHeater = "air conditioner or heater"
}
