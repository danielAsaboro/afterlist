package app.afterlist

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** The same cases as src/letter.test.ts on the web. */
class LetterTest {
    private fun item(kind: String = "sofa", room: String = "living room", count: Int = 1, label: String? = null, decision: String = "keep", price: Price? = null, manualUsd: Double? = null) =
        Item(key = kind, room = room, kind = kind, label = label, count = count, decision = decision, price = price, manualUsd = manualUsd)

    @Test fun groupsKeptItemsByRoomWithTotalsAndSkipsRejected() {
        val lines = letterLines(listOf(
            item("sofa", price = Price("IKEA", "KIVIK", 899.0, emptyList(), Source.IN_CLOUD, 0)),
            item("chair", count = 4, manualUsd = 50.0),
            item("lamp", room = "bedroom"),
            item("vase", decision = "reject"),
        ))
        assertEquals(listOf("Living room:", "- IKEA KIVIK x1, $899", "- chair x4, $200", "Bedroom:", "- lamp x1, not priced yet"), lines)
    }

    @Test fun promptCarriesListAndPlaceholdersNeverOwnerDetails() {
        val p = letterPrompt(listOf(item(label = "Mum's Yamaha piano", manualUsd = 4000.0)), 4000.0)
        assertTrue(p.contains("Mum's Yamaha piano"))
        assertTrue(p.contains(Placeholders.POLICY))
        assertTrue(p.contains("$4,000"))
    }

    @Test fun statesCountsSoTheModelNeverAdds() {
        assertEquals("Lines on the list: 2 (3 pieces in all)\nLines priced: 1 of 2\nTotal of the priced lines: $20", counts(listOf(item(count = 2, manualUsd = 10.0), item("lamp")), 20.0))
        assertEquals("Lines on the list: 1 (1 pieces in all)\nPrices: not added yet, to follow", counts(listOf(item()), 0.0))
    }

    @Test fun fillsOwnerDetailsAndKeepsPlaceholderForBlank() {
        val t = "Dear ${Placeholders.INSURER}, policy ${Placeholders.POLICY}. ${Placeholders.NAME}"
        assertEquals("Dear Acme Mutual, policy ${Placeholders.POLICY}. Ada Obi", fillLetter(t, "Ada Obi", "Acme Mutual", ""))
    }

    @Test fun matchesShopPageByHostAndPath() {
        assertTrue(pageRead(listOf("https://www.ikea.com/us/en/p/kivik-sofa/"), "https://ikea.com/us/en/p/kivik-sofa"))
        assertFalse(pageRead(listOf("https://ikea.com/us/en/p/other"), "https://ikea.com/us/en/p/kivik-sofa"))
        assertFalse(pageRead(listOf("https://ikea.com/"), ""))
    }
}
