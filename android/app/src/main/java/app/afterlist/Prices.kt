package app.afterlist

// Price suggestions for kept items: words only (what the item is and which room), never a photo.
// Pure, same rules as the web's src/prices.ts and iOS Prices.swift. The cloud call is Ai.suggestPrices.

/** At most this many items per call; a room with more is split. Keeps replies short and quota low. */
const val PER_CALL = 8

/** What the owner sees and what is sent for one item: its name (the owner's label, or the scan's kind) and its room. */
fun priceWords(it: Item) = "${(it.label ?: it.kind).replace(Regex("\\s+"), " ").trim().take(60)} (${it.room})"

/** Kept, no price yet (from the web or the owner), no suggestion waiting for the owner. */
fun needsPrice(it: Item) = it.decision == "keep" && it.unitPrice == null && it.suggested == null

/** One call: items of one room, in list order. */
data class PriceBatch(val room: String, val items: List<Item>)

/** Items that need a price, one batch per room (rooms in their usual order), split at [max]. Duplicate keys go once. */
fun priceBatches(items: List<Item>, max: Int = PER_CALL): List<PriceBatch> {
    val todo = items.filter(::needsPrice).distinctBy { it.key }
    return ROOMS.flatMap { room -> todo.filter { it.room == room }.chunked(max).map { PriceBatch(room, it) } }
}

/** The exact words that leave the phone for one batch, one line per item. Their UTF-8 size is what the ledger counts. */
fun batchWords(b: PriceBatch) = b.items.joinToString("\n", transform = ::priceWords)

/** Fixed instructions first, the item lines last, so every batch shares its opening text. Same as the web's PRICE_PROMPT. */
fun pricePrompt(lines: List<String>) = """The owner of a home lost in a fire, flood or burglary must list belongings on a home insurance contents claim. Each numbered line at the end is one item and the room it was in.
For each item, find a typical new replacement product for sale today. Search shops and makers' catalogues.
Reply with only this JSON, no prose:
{"items":[{"n":number,"make":string,"model":string,"usd":number,"url":string,"why":string}]}
One entry per item, n is the item's line number. usd is the price of a new one today in the United States. url is the product page you found. why says in under 12 words why it is a fair replacement. Leave an item out if you found nothing.

Items:
""" + lines.mapIndexed { n, l -> "${n + 1}. $l" }.joinToString("\n")

/** The reply in line order: a candidate per item, or null where the model found nothing usable. */
fun parseSuggestions(text: String, count: Int): List<Candidate?> {
    val out = MutableList<Candidate?>(count) { null }
    val a = text.indexOf('{'); val b = text.lastIndexOf('}')
    if (a < 0 || b < a) return out
    val list = runCatching { org.json.JSONObject(text.substring(a, b + 1)).optJSONArray("items") }.getOrNull() ?: return out
    for (i in 0 until list.length()) {
        val o = list.optJSONObject(i) ?: continue
        val n = o.opt("n").let { if (it is Number && it.toDouble() == Math.floor(it.toDouble())) it.toInt() else null } ?: continue
        if (n < 1 || n > count || out[n - 1] != null) continue
        out[n - 1] = cleanCandidate(o)
    }
    return out
}

/** A cloud failure in words the owner can act on (same wording as the web's cloudError); the SDK's own message is long. */
fun cloudError(e: Throwable): String {
    val m = listOfNotNull(e::class.simpleName, e.message, e.cause?.message).joinToString(" ")
    return when {
        Regex("429|quota|RESOURCE_EXHAUSTED", RegexOption.IGNORE_CASE).containsMatchIn(m) -> "The cloud is over its limit right now. Try again later."
        m.contains("appcheck", ignoreCase = true) -> "This app couldn’t prove it is genuine (App Check). Nothing was sent."
        Regex("UnknownHost|network|timeout|connect", RegexOption.IGNORE_CASE).containsMatchIn(m) -> "Couldn’t reach the cloud. Check the connection and try again."
        else -> (e.message ?: m).let { if (it.length > 140) it.take(140) + "…" else it }
    }
}
