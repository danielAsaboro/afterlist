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
    // Personal belongings, then household, hobby and outdoor (same order as web)
    "jewelry", "watch", "phone", "tablet", "glasses or sunglasses", "perfume or cosmetics",
    "hair dryer or straightener", "luggage", "vacuum cleaner", "iron", "sewing machine", "cookware",
    "dishes or glassware", "cutlery", "tools", "lawn mower", "barbecue grill", "sports equipment",
    "musical instrument", "stroller or pram", "ornaments or collectibles",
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
    // Keys are stems (Search.kt `stem`): "earrings" → "earring", "glasses" → "glass", "knives" → "knive".
    "jewellery" to listOf("jewelry"), "ring" to listOf("jewelry"), "necklace" to listOf("jewelry"),
    "bracelet" to listOf("jewelry"), "earring" to listOf("jewelry"), "pendant" to listOf("jewelry"),
    "brooch" to listOf("jewelry"), "diamond" to listOf("jewelry"), "wristwatch" to listOf("watch"),
    "smartwatch" to listOf("watch"), "rolex" to listOf("watch"), "iphone" to listOf("phone"),
    "smartphone" to listOf("phone"), "mobile" to listOf("phone"), "cellphone" to listOf("phone"),
    "ipad" to listOf("tablet"), "kindle" to listOf("tablet"), "ereader" to listOf("tablet"),
    "glass" to listOf("glasses or sunglasses", "dishes or glassware"),
    "spectacle" to listOf("glasses or sunglasses"), "sunglass" to listOf("glasses or sunglasses"),
    "eyeglass" to listOf("glasses or sunglasses"), "perfume" to listOf("perfume or cosmetics"),
    "cologne" to listOf("perfume or cosmetics"), "fragrance" to listOf("perfume or cosmetics"),
    "makeup" to listOf("perfume or cosmetics"), "cosmetic" to listOf("perfume or cosmetics"),
    "skincare" to listOf("perfume or cosmetics"), "hairdryer" to listOf("hair dryer or straightener"),
    "straightener" to listOf("hair dryer or straightener"), "curler" to listOf("hair dryer or straightener"),
    "dryer" to listOf("washing machine", "hair dryer or straightener"), "suitcase" to listOf("luggage"),
    "backpack" to listOf("clothes or bags"), "vacuum" to listOf("vacuum cleaner"),
    "hoover" to listOf("vacuum cleaner"), "sewing" to listOf("sewing machine"), "pot" to listOf("cookware"),
    "pan" to listOf("cookware"), "saucepan" to listOf("cookware"), "wok" to listOf("cookware"),
    "skillet" to listOf("cookware"), "plate" to listOf("dishes or glassware"),
    "bowl" to listOf("dishes or glassware"), "mug" to listOf("dishes or glassware"),
    "crockery" to listOf("dishes or glassware"), "china" to listOf("dishes or glassware"),
    "dish" to listOf("dishes or glassware"), "glassware" to listOf("dishes or glassware"),
    "dinnerware" to listOf("dishes or glassware"), "knife" to listOf("cutlery"), "knive" to listOf("cutlery"),
    "fork" to listOf("cutlery"), "spoon" to listOf("cutlery"), "silverware" to listOf("cutlery"),
    "flatware" to listOf("cutlery"), "tool" to listOf("tools"), "drill" to listOf("tools"),
    "saw" to listOf("tools"), "toolbox" to listOf("tools"), "mower" to listOf("lawn mower"),
    "bbq" to listOf("barbecue grill"), "barbecue" to listOf("barbecue grill"), "grill" to listOf("barbecue grill"),
    "golf" to listOf("sports equipment"), "racket" to listOf("sports equipment"),
    "racquet" to listOf("sports equipment"), "weight" to listOf("sports equipment"),
    "dumbbell" to listOf("sports equipment"), "treadmill" to listOf("sports equipment"),
    "ski" to listOf("sports equipment"), "surfboard" to listOf("sports equipment"),
    "skateboard" to listOf("sports equipment"), "violin" to listOf("musical instrument"),
    "drum" to listOf("musical instrument"), "trumpet" to listOf("musical instrument"),
    "saxophone" to listOf("musical instrument"), "flute" to listOf("musical instrument"),
    "cello" to listOf("musical instrument"), "ukulele" to listOf("musical instrument"),
    "instrument" to listOf("musical instrument"), "stroller" to listOf("stroller or pram"),
    "pram" to listOf("stroller or pram"), "buggy" to listOf("stroller or pram"),
    "pushchair" to listOf("stroller or pram"), "ornament" to listOf("ornaments or collectibles"),
    "figurine" to listOf("ornaments or collectibles"), "collectible" to listOf("ornaments or collectibles"),
    "sculpture" to listOf("ornaments or collectibles"), "statue" to listOf("ornaments or collectibles"),
    "trophy" to listOf("ornaments or collectibles"),
)

/** Everyday words for a room, for search. Same table as web and iOS. */
val ROOM_ALIASES: Map<String, String> = mapOf(
    "lounge" to "living room", "sitting room" to "living room", "family room" to "living room", "den" to "living room",
    "study" to "office", "bath" to "bathroom", "restroom" to "bathroom", "hall" to "hallway", "entryway" to "hallway",
    "garden" to "outdoor", "yard" to "outdoor", "patio" to "outdoor", "porch" to "outdoor", "balcony" to "outdoor", "dining" to "dining room",
)
