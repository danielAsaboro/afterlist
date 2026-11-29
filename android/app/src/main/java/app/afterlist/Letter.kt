package app.afterlist

import java.util.Locale

/**
 * The cover letter that goes with the contents list. Same prompt and placeholders as the web app (src/letter.ts).
 * The model sees only the kept items (room, name, count, price): never a photo, name, address, insurer or policy number.
 * Those stay on this phone and replace the placeholders as the letter comes back.
 */
object Placeholders {
    const val NAME = "[YOUR NAME]"
    const val INSURER = "[INSURER]"
    const val POLICY = "[POLICY NUMBER]"
}

private fun money(n: Double) = "$" + String.format(Locale.US, "%,d", Math.round(n))

/** One line per kept item, grouped by room, in the order the list shows them. */
fun letterLines(items: List<Item>): List<String> {
    val kept = items.filter { it.decision == "keep" }
    return kept.map { it.room }.distinct().flatMap { room ->
        listOf("${room.replaceFirstChar { it.uppercaseChar() }}:") + kept.filter { it.room == room }.map { i ->
            val name = listOfNotNull(i.price?.make, i.price?.model).filter(String::isNotBlank).joinToString(" ").ifEmpty { i.label?.ifEmpty { null } ?: i.kind }
            "- $name x${i.count}" + if (i.unitPrice == null) ", not priced yet" else ", ${money(i.lineTotal)}"
        }
    }
}

/** The numbers stated for the model, so a small on-device model never has to count or add. */
fun counts(items: List<Item>, listed: Double): String {
    val kept = items.filter { it.decision == "keep" }
    val pieces = kept.sumOf { it.count }
    val priced = kept.count { it.unitPrice != null }
    val head = "Lines on the list: ${kept.size} ($pieces pieces in all)"
    if (priced == 0) return "$head\nPrices: not added yet, to follow"
    return "$head\nLines priced: $priced of ${kept.size}\nTotal of the priced lines: ${money(listed)}"
}

fun letterPrompt(items: List<Item>, listed: Double) = """Write a short, plain cover letter from a policyholder to their home insurer, sent with the itemised contents list for a claim after their home was lost.
Start with "Dear ${Placeholders.INSURER}," and sign off with "${Placeholders.NAME}". Mention the policy as ${Placeholders.POLICY}. Keep those placeholders exactly as written.
Say the attached list was rebuilt room by room from the family's own photos, with a photo behind each line where one exists, and that replacement prices are for new items today. Ask the insurer to confirm receipt and to say in writing if any line needs more proof.
Use the counts and total exactly as given below; do not count or add anything yourself. Name no item unless it is one of the three most expensive. No legal claims, no threats, no emotional language. Under 200 words. Plain text, no markdown.

${counts(items, listed)}
Items:
${letterLines(items).joinToString("\n")}"""

/** Puts the owner's own details in, on this phone. A blank detail keeps its placeholder, so the gap is visible. */
fun fillLetter(text: String, name: String, insurer: String, policy: String): String = text.trimEnd()
    .replace(Placeholders.NAME, name.trim().ifEmpty { Placeholders.NAME })
    .replace(Placeholders.INSURER, insurer.trim().ifEmpty { Placeholders.INSURER })
    .replace(Placeholders.POLICY, policy.trim().ifEmpty { Placeholders.POLICY })
