package app.afterlist

import java.text.NumberFormat
import java.util.Locale

/**
 * The words and number formats every screen shares, in one place, so the same thing is called the same everywhere.
 * Mirrors src/copy.ts (web) and Copy.swift (iOS). The ⓘ texts live in Help.kt.
 */

/** Money is always US dollars in US format, whatever the phone's region: "$1,299". */
fun usd(v: Double): String = NumberFormat.getCurrencyInstance(Locale.US).apply { maximumFractionDigits = 0 }.format(v)

/** "1 item", "3 items". */
fun plural(n: Int, one: String, many: String = one + "s") = "${String.format(Locale.US, "%,d", n)} ${if (n == 1) one else many}"

/** Digits only, with thousands separators, for a money field: "150000" → "150,000". */
fun groupDigits(s: String): String = s.filter(Char::isDigit).trimStart('0').let { d -> if (d.isEmpty()) (if (s.any(Char::isDigit)) "0" else "") else String.format(Locale.US, "%,d", d.toBigInteger()) }

object Terms {
    const val CONTENTS_LIMIT = "Contents limit"
    const val LISTED = "Listed"
    const val TO_REVIEW = "to review"
    const val KEEP = "Keep"
    const val NOT_OURS = "Not ours"
    const val FROM_MEMORY = "From memory"
    const val KEPT_ON_DEVICE = "Kept on this device only"
}

/** The summary line under a list page's title: "5 items · 1 to review · $6,588 listed". */
fun listSummary(items: Int, toReview: Int, listedUsd: Double) =
    listOfNotNull(plural(items, "item"), if (toReview > 0) "$toReview ${Terms.TO_REVIEW}" else null, "${usd(listedUsd)} ${Terms.LISTED.lowercase()}").joinToString(" · ")
