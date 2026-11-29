package app.afterlist

/** Closed vocabularies, the same as web and iOS. The on-device model picks from these. */
val ROOMS = listOf("living room", "bedroom", "kitchen", "dining room", "bathroom", "office", "hallway", "garage", "outdoor", "other")

val KINDS = listOf(
    "sofa", "armchair", "chair", "stool", "bench", "ottoman", "coffee table", "side table", "dining table", "desk",
    "bed", "nightstand", "wardrobe", "dresser", "bookshelf", "cabinet", "television", "computer monitor", "laptop",
    "desktop computer", "printer", "speaker", "headphones", "game console", "camera", "refrigerator", "oven or stove",
    "microwave", "dishwasher", "washing machine", "toaster", "kettle", "coffee machine", "blender", "table lamp",
    "floor lamp", "ceiling or wall light", "rug", "curtains", "framed art", "mirror", "vase", "potted plant", "books",
    "clock", "piano", "guitar", "bicycle", "cushions or throws", "bedding", "towels", "shoes", "clothes or bags",
    "toys", "air conditioner or heater",
)

/** Everyday words that point at a kind, for search. Same table as web and iOS. */
val KIND_ALIASES: Map<String, List<String>> = mapOf(
    "couch" to listOf("sofa"), "settee" to listOf("sofa"), "loveseat" to listOf("sofa"), "recliner" to listOf("armchair"),
    "table" to listOf("coffee table", "side table", "dining table"), "bedside" to listOf("nightstand"),
    "closet" to listOf("wardrobe"), "armoire" to listOf("wardrobe"), "drawers" to listOf("dresser"), "bookcase" to listOf("bookshelf"), "shelf" to listOf("bookshelf"), "shelves" to listOf("bookshelf"),
    "tv" to listOf("television"), "telly" to listOf("television"), "monitor" to listOf("computer monitor"), "screen" to listOf("computer monitor", "television"),
    "computer" to listOf("desktop computer", "laptop"), "pc" to listOf("desktop computer"), "macbook" to listOf("laptop"), "notebook" to listOf("laptop"),
    "playstation" to listOf("game console"), "xbox" to listOf("game console"), "nintendo" to listOf("game console"), "console" to listOf("game console"),
    "headset" to listOf("headphones"), "earphones" to listOf("headphones"), "earbuds" to listOf("headphones"), "airpods" to listOf("headphones"),
    "fridge" to listOf("refrigerator"), "freezer" to listOf("refrigerator"), "stove" to listOf("oven or stove"), "oven" to listOf("oven or stove"), "cooker" to listOf("oven or stove"), "range" to listOf("oven or stove"),
    "washer" to listOf("washing machine"), "espresso" to listOf("coffee machine"),
    "lamp" to listOf("table lamp", "floor lamp"), "light" to listOf("ceiling or wall light", "table lamp", "floor lamp"), "chandelier" to listOf("ceiling or wall light"),
    "carpet" to listOf("rug"), "drapes" to listOf("curtains"), "blinds" to listOf("curtains"),
    "painting" to listOf("framed art"), "picture" to listOf("framed art"), "print" to listOf("framed art"), "poster" to listOf("framed art"), "art" to listOf("framed art"),
    "plant" to listOf("potted plant"), "book" to listOf("books"), "bike" to listOf("bicycle"),
    "cushion" to listOf("cushions or throws"), "throw" to listOf("cushions or throws"), "pillow" to listOf("cushions or throws", "bedding"),
    "duvet" to listOf("bedding"), "sheets" to listOf("bedding"), "blanket" to listOf("bedding"), "quilt" to listOf("bedding"),
    "sneakers" to listOf("shoes"), "boots" to listOf("shoes"), "trainers" to listOf("shoes"),
    "clothes" to listOf("clothes or bags"), "shirt" to listOf("clothes or bags"), "jacket" to listOf("clothes or bags"), "coat" to listOf("clothes or bags"), "dress" to listOf("clothes or bags"), "bag" to listOf("clothes or bags"), "handbag" to listOf("clothes or bags"),
    "heater" to listOf("air conditioner or heater"), "ac" to listOf("air conditioner or heater"), "fan" to listOf("air conditioner or heater"),
)

/** Everyday words for a room, for search. Same table as web and iOS. */
val ROOM_ALIASES: Map<String, String> = mapOf(
    "lounge" to "living room", "sitting room" to "living room", "family room" to "living room", "den" to "living room",
    "study" to "office", "bath" to "bathroom", "restroom" to "bathroom", "hall" to "hallway", "entryway" to "hallway",
    "garden" to "outdoor", "yard" to "outdoor", "patio" to "outdoor", "porch" to "outdoor", "balcony" to "outdoor", "dining" to "dining room",
)
