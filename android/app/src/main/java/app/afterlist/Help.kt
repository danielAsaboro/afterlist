package app.afterlist

import java.text.NumberFormat
import java.util.Locale
import kotlin.math.roundToInt

/**
 * The words behind each ⓘ, in one place. Mirrors src/help.ts and ios/Afterlist/Help.swift word for word.
 * Facts, not advice: no valuations, no legal advice. California numbers come from Remote Config, never hard-coded here.
 */
enum class HelpKey { UNLOCKS, LIMIT, CALIFORNIA, MATCH, SUGGESTION, DATA, MODEL }

/** [topic] is announced as "About <topic>". */
data class Help(val topic: String, val text: String)

object HelpText {
    private fun usd(v: Double) = NumberFormat.getCurrencyInstance(Locale.US).apply { maximumFractionDigits = 0 }.format(v)
    private fun pct(share: Double) = "${(share * 100).roundToInt()}%"

    fun of(key: HelpKey, share: Double, cap: Double): Help = when (key) {
        HelpKey.UNLOCKS -> Help("what your list unlocks", "The total of the prices you’ve kept, up to your contents limit, minus anything paid without a list. It’s worked out from your own prices, not an offer from your insurer.")
        HelpKey.LIMIT -> Help("contents limit", "The most your policy pays for your belongings, often called contents or personal property coverage. Check your policy documents for your exact limit.")
        HelpKey.CALIFORNIA -> Help("California total loss", "If your California home is a total loss in a declared state of emergency, state law (SB 495) has insurers pay at least ${pct(share)} of your contents limit, up to ${usd(cap)}, without a list. Your list covers the rest. Ask your insurer whether this applies to your claim.")
        HelpKey.MATCH -> Help("Exact and Comparable", "Exact: the same make and model you had. Comparable: a similar item at today’s price, when yours isn’t sold any more or you’re not sure of the model. Your exported list shows which is which.")
        HelpKey.SUGGESTION -> Help("suggested prices", "A price found on the web from the item’s name and room only. It doesn’t count in your totals until you tap Accept or Edit.")
        HelpKey.DATA -> Help("where your data went", "“On this device” means the AI ran here and nothing left. “Cloud” means it ran on Google’s servers. Every byte sent is counted below, one line per request.")
        HelpKey.MODEL -> Help("the on-device model", "A small AI model on this device that reads your photos without uploading them. Without it you can still type or speak your items.")
    }
}
