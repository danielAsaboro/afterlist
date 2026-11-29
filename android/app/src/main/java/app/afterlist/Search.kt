package app.afterlist

import java.text.Normalizer

/**
 * Search the household's own list, on this phone: no model, no network.
 * Same rules as the web (`src/search.ts`) and iOS (`Search.swift`).
 */

/** Filler words people type or say around what they are looking for. */
val STOP = setOf("where", "is", "are", "was", "were", "my", "mine", "our", "the", "a", "an", "find", "show", "me", "search", "look", "looking", "for", "in", "on", "at", "of", "i", "we", "had", "have", "has", "did", "do", "what", "which", "any", "all", "with", "and", "to", "it", "that", "this", "its", "some", "price", "room", "please")

private val MARKS = Regex("[\\u0300-\\u036f]")
private val NON_WORD = Regex("[^a-z0-9]+")

/** Lowercase, no accents, letters and digits only, single spaces. */
fun norm(s: String): String = Normalizer.normalize(s, Normalizer.Form.NFKD).replace(MARKS, "").lowercase().replace(NON_WORD, " ").trim()

private val ES_PLURAL = Regex("(s|x|ch|sh)es$")

/** Crude English singular, good enough to match "chairs" to "chair" and "shelves" to "shelve". */
fun stem(w: String): String = when {
    w.length <= 3 -> w
    w.endsWith("ies") -> w.dropLast(3) + "y"
    ES_PLURAL.containsMatchIn(w) -> w.dropLast(2)
    w.endsWith("s") && !w.endsWith("ss") -> w.dropLast(1)
    else -> w
}

data class Query(val room: String?, val kinds: List<String>, val terms: List<String>)

private fun words(s: String) = norm(s).split(' ').filter(String::isNotEmpty)

/** Room names and kind names longest first, so "dining table" wins over "dining". */
private val ROOM_NAMES: List<Pair<String, String>> = (ROOMS.filter { it != "other" }.map { it to it } + ROOM_ALIASES.toList()).sortedByDescending { it.first.length }
private val KIND_NAMES = KINDS.sortedByDescending { it.length }

/** What the owner typed or said, split into a room (if they named one), kinds it points at, and words to match. */
fun parseQuery(q: String): Query {
    var rest = " ${norm(q)} "
    val kinds = mutableListOf<String>()
    // Whole kind names first ("coffee table"), so a room alias inside one ("dining" in "dining table") stays a kind.
    for (k in KIND_NAMES) if (rest.contains(" $k ")) kinds += k
    var room: String? = null
    for ((name, r) in ROOM_NAMES) {
        if (kinds.any { it.contains(name) }) continue
        if (rest.contains(" $name ")) { room = r; rest = rest.replaceFirst(" $name ", " "); break }
    }
    val terms = rest.split(' ').filter { it.isNotEmpty() && it !in STOP }.map(::stem).distinct()
    for (t in terms) for (k in KIND_ALIASES[t].orEmpty()) if (k !in kinds) kinds += k
    return Query(room, kinds, terms)
}

/** At most one letter added, dropped or changed: catches typos and misheard speech. */
fun near(a: String, b: String): Boolean {
    if (kotlin.math.abs(a.length - b.length) > 1) return false
    var i = 0; var j = 0; var edits = 0
    while (i < a.length && j < b.length) {
        if (a[i] == b[j]) { i++; j++; continue }
        if (++edits > 1) return false
        when {
            a.length > b.length -> i++
            b.length > a.length -> j++
            else -> { i++; j++ }
        }
    }
    return edits + (a.length - i) + (b.length - j) <= 1
}

/** How well one query word fits an item's words: 2 exact, 1.5 start of a word, 1 one letter off, 0 none. */
private fun fit(term: String, hay: List<String>): Double = when {
    term in hay -> 2.0
    term.length >= 3 && hay.any { it.startsWith(term) } -> 1.5
    term.length >= 4 && hay.any { it.length >= 4 && near(term, it) } -> 1.0
    else -> 0.0
}

data class Hit(val item: Item, val score: Double, val matched: Int)

/**
 * Items that fit the query, best first. A named room narrows to that room; a room alone lists it.
 * An item fits when at least one word matches its name, kind or make and model, or a word means its kind ("couch" → sofa).
 */
fun searchItems(q: String, items: List<Item>): List<Hit> {
    val pq = parseQuery(q)
    if (pq.terms.isEmpty() && pq.kinds.isEmpty() && pq.room == null) return emptyList()
    val hits = rank(pq, items)
    // "Office chair" may mean a chair anywhere: with nothing in that room, the room's words become words to match.
    if (hits.isEmpty() && pq.room != null && pq.terms.isNotEmpty()) return rank(pq.copy(room = null, terms = words(q).filter { it !in STOP }.map(::stem).distinct()), items)
    return hits
}

private fun rank(pq: Query, items: List<Item>): List<Hit> {
    val hits = mutableListOf<Hit>()
    for (item in items) {
        if (pq.room != null && item.room != pq.room) continue
        val hay = words(listOf(item.label ?: "", item.kind, item.price?.make ?: "", item.price?.model ?: "").joinToString(" ")).map(::stem)
        var score = 0.0; var matched = 0
        for (t in pq.terms) {
            val f = maxOf(fit(t, hay), if (item.kind in KIND_ALIASES[t].orEmpty()) 2.0 else 0.0)
            if (f > 0) { score += f; matched++ }
        }
        if (pq.terms.isEmpty() && matched == 0) { hits += Hit(item, 1.0, 0); continue } // room alone
        if (matched > 0) hits += Hit(item, score, matched)
    }
    return hits.sortedWith(
        compareBy<Hit> { if (it.item.decision == "reject") 1 else 0 }
            .thenByDescending { it.matched }
            .thenByDescending { it.score }
            .thenBy(String.CASE_INSENSITIVE_ORDER) { it.item.room }
            .thenBy(String.CASE_INSENSITIVE_ORDER) { it.item.label ?: it.item.kind }
    )
}

private val SPACES = Regex("\\s+")

/** The words sent to search shops: the owner's own, trimmed, at most 120 characters. Shown before sending. */
fun shopWords(q: String): String = q.replace(SPACES, " ").trim().take(120)

/** A name for a new item from the owner's words, without "find my" and the like in front. */
fun labelFrom(q: String): String {
    val ws = shopWords(q).split(' ').toMutableList()
    while (ws.size > 1 && norm(ws[0]) in STOP) ws.removeAt(0)
    val s = ws.joinToString(" ").replace(Regex("[?.!]+$"), "").take(60)
    return s.replaceFirstChar(Char::uppercase)
}
