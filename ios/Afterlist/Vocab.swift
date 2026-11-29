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
    // Personal belongings, then household, hobby and outdoor (same order as web)
    case jewelry, watch, phone, tablet, glassesOrSunglasses = "glasses or sunglasses"
    case perfumeOrCosmetics = "perfume or cosmetics", hairDryerOrStraightener = "hair dryer or straightener", luggage
    case vacuumCleaner = "vacuum cleaner", iron, sewingMachine = "sewing machine", cookware
    case dishesOrGlassware = "dishes or glassware", cutlery, tools, lawnMower = "lawn mower"
    case barbecueGrill = "barbecue grill", sportsEquipment = "sports equipment"
    case musicalInstrument = "musical instrument", strollerOrPram = "stroller or pram"
    case ornamentsOrCollectibles = "ornaments or collectibles"
}

/// Everyday words for a kind, for search. Same table as the web (`src/vocab.ts`) and Android (`Vocab.kt`).
let kindAliases: [String: [Kind]] = [
    "couch": [.sofa], "settee": [.sofa], "loveseat": [.sofa], "recliner": [.armchair],
    "table": [.coffeeTable, .sideTable, .diningTable], "bedside": [.nightstand],
    "closet": [.wardrobe], "armoire": [.wardrobe], "drawers": [.dresser], "bookcase": [.bookshelf], "shelf": [.bookshelf], "shelves": [.bookshelf],
    "tv": [.television], "telly": [.television], "monitor": [.computerMonitor], "screen": [.computerMonitor, .television],
    "computer": [.desktopComputer, .laptop], "pc": [.desktopComputer], "macbook": [.laptop], "notebook": [.laptop],
    "playstation": [.gameConsole], "xbox": [.gameConsole], "nintendo": [.gameConsole], "console": [.gameConsole],
    "headset": [.headphones], "earphones": [.headphones], "earbuds": [.headphones], "airpods": [.headphones],
    "fridge": [.refrigerator], "freezer": [.refrigerator], "stove": [.ovenOrStove], "oven": [.ovenOrStove], "cooker": [.ovenOrStove], "range": [.ovenOrStove],
    "washer": [.washingMachine], "espresso": [.coffeeMachine],
    "lamp": [.tableLamp, .floorLamp], "light": [.ceilingOrWallLight, .tableLamp, .floorLamp], "chandelier": [.ceilingOrWallLight],
    "carpet": [.rug], "drapes": [.curtains], "blinds": [.curtains],
    "painting": [.framedArt], "picture": [.framedArt], "print": [.framedArt], "poster": [.framedArt], "art": [.framedArt],
    "plant": [.pottedPlant], "book": [.books], "bike": [.bicycle],
    "cushion": [.cushionsOrThrows], "throw": [.cushionsOrThrows], "pillow": [.cushionsOrThrows, .bedding],
    "duvet": [.bedding], "sheets": [.bedding], "blanket": [.bedding], "quilt": [.bedding],
    "sneakers": [.shoes], "boots": [.shoes], "trainers": [.shoes],
    "clothes": [.clothesOrBags], "shirt": [.clothesOrBags], "jacket": [.clothesOrBags], "coat": [.clothesOrBags], "dress": [.clothesOrBags], "bag": [.clothesOrBags], "handbag": [.clothesOrBags],
    "heater": [.airConditionerOrHeater], "ac": [.airConditionerOrHeater], "fan": [.airConditionerOrHeater],
    // Keys are stems (Search.swift `stem`): "earrings" → "earring", "glasses" → "glass", "knives" → "knive".
    "jewellery": [.jewelry], "ring": [.jewelry], "necklace": [.jewelry], "bracelet": [.jewelry],
    "earring": [.jewelry], "pendant": [.jewelry], "brooch": [.jewelry], "diamond": [.jewelry],
    "wristwatch": [.watch], "smartwatch": [.watch], "rolex": [.watch], "iphone": [.phone], "smartphone": [.phone],
    "mobile": [.phone], "cellphone": [.phone], "ipad": [.tablet], "kindle": [.tablet], "ereader": [.tablet],
    "glass": [.glassesOrSunglasses, .dishesOrGlassware], "spectacle": [.glassesOrSunglasses],
    "sunglass": [.glassesOrSunglasses], "eyeglass": [.glassesOrSunglasses], "perfume": [.perfumeOrCosmetics],
    "cologne": [.perfumeOrCosmetics], "fragrance": [.perfumeOrCosmetics], "makeup": [.perfumeOrCosmetics],
    "cosmetic": [.perfumeOrCosmetics], "skincare": [.perfumeOrCosmetics], "hairdryer": [.hairDryerOrStraightener],
    "straightener": [.hairDryerOrStraightener], "curler": [.hairDryerOrStraightener], "dryer": [.washingMachine,
    .hairDryerOrStraightener], "suitcase": [.luggage], "backpack": [.clothesOrBags], "vacuum": [.vacuumCleaner],
    "hoover": [.vacuumCleaner], "sewing": [.sewingMachine], "pot": [.cookware], "pan": [.cookware],
    "saucepan": [.cookware], "wok": [.cookware], "skillet": [.cookware], "plate": [.dishesOrGlassware],
    "bowl": [.dishesOrGlassware], "mug": [.dishesOrGlassware], "crockery": [.dishesOrGlassware],
    "china": [.dishesOrGlassware], "dish": [.dishesOrGlassware], "glassware": [.dishesOrGlassware],
    "dinnerware": [.dishesOrGlassware], "knife": [.cutlery], "knive": [.cutlery], "fork": [.cutlery],
    "spoon": [.cutlery], "silverware": [.cutlery], "flatware": [.cutlery], "tool": [.tools], "drill": [.tools],
    "saw": [.tools], "toolbox": [.tools], "mower": [.lawnMower], "bbq": [.barbecueGrill],
    "barbecue": [.barbecueGrill], "grill": [.barbecueGrill], "golf": [.sportsEquipment],
    "racket": [.sportsEquipment], "racquet": [.sportsEquipment], "weight": [.sportsEquipment],
    "dumbbell": [.sportsEquipment], "treadmill": [.sportsEquipment], "ski": [.sportsEquipment],
    "surfboard": [.sportsEquipment], "skateboard": [.sportsEquipment], "violin": [.musicalInstrument],
    "drum": [.musicalInstrument], "trumpet": [.musicalInstrument], "saxophone": [.musicalInstrument],
    "flute": [.musicalInstrument], "cello": [.musicalInstrument], "ukulele": [.musicalInstrument],
    "instrument": [.musicalInstrument], "stroller": [.strollerOrPram], "pram": [.strollerOrPram],
    "buggy": [.strollerOrPram], "pushchair": [.strollerOrPram], "ornament": [.ornamentsOrCollectibles],
    "figurine": [.ornamentsOrCollectibles], "collectible": [.ornamentsOrCollectibles],
    "sculpture": [.ornamentsOrCollectibles], "statue": [.ornamentsOrCollectibles],
    "trophy": [.ornamentsOrCollectibles],
]

/// Everyday words for a room, for search. In the web table's order (search tries longer names first, then this order).
let roomAliases: [(String, Room)] = [
    ("lounge", .livingRoom), ("sitting room", .livingRoom), ("family room", .livingRoom), ("den", .livingRoom),
    ("study", .office), ("bath", .bathroom), ("restroom", .bathroom), ("hall", .hallway), ("entryway", .hallway),
    ("garden", .outdoor), ("yard", .outdoor), ("patio", .outdoor), ("porch", .outdoor), ("balcony", .outdoor), ("dining", .diningRoom),
]
