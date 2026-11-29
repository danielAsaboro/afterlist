package app.afterlist

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The same cases as src/search.test.ts on the web. */
class SearchTest {
    private fun item(room: String, kind: String, label: String? = null, origin: String = "photo", photoIds: List<String> = listOf("p1"), decision: String = "pending", price: Price? = null) =
        Item(key = "$room|$kind|${label ?: ""}", room = room, kind = kind, label = label, count = 1, photoIds = photoIds, devices = listOf("This phone"), decision = decision, origin = origin, price = price)

    private val list = listOf(
        item("living room", "piano", label = "Yamaha upright piano", origin = "spoken", photoIds = emptyList()),
        item("living room", "sofa"),
        item("living room", "coffee table"),
        item("kitchen", "coffee machine"),
        item("bedroom", "television"),
        item("living room", "television", price = Price("Samsung", "QN65", 900.0, emptyList(), Source.IN_CLOUD, 0)),
        item("office", "desk"),
        item("bedroom", "chair", decision = "reject"),
        item("dining room", "chair"),
    )
    private fun names(q: String) = searchItems(q, list).map { "${it.item.room}/${it.item.label ?: it.item.kind}" }

    // norm and stem
    @Test fun dropsCaseAccentsAndPunctuation() = assertEquals("mum s cafe table", norm("  Mum’s Café-TABLE!! "))
    @Test fun makesSimplePluralsSingular() =
        assertEquals(listOf("chair", "dress", "box", "battery", "glass", "tv"), listOf("chairs", "dresses", "boxes", "batteries", "glass", "tv").map(::stem))

    // near
    @Test fun allowsOneLetterAddedDroppedOrChanged() {
        assertEquals(true, near("piano", "pianos"))
        assertEquals(true, near("sofa", "sopa"))
        assertEquals(true, near("guitar", "gitar"))
        assertEquals(true, near("sofa", "soft"))
        assertEquals(false, near("piano", "patio"))
    }

    // parseQuery
    @Test fun findsANamedRoomAndDropsFillerWords() =
        assertEquals(Query("living room", listOf("television"), listOf("tv")), parseQuery("Where is my TV in the lounge?"))
    @Test fun keepsAKindThatContainsARoomWord() {
        val q = parseQuery("dining table")
        assertNull(q.room)
        assertEquals("dining table", q.kinds[0])
        assertEquals(listOf("dining", "table"), q.terms)
    }
    @Test fun mapsEverydayWordsToKinds() {
        assertEquals(listOf("sofa"), parseQuery("couch").kinds)
        assertEquals(listOf("table lamp", "floor lamp"), parseQuery("lamps").kinds)
    }

    // searchItems
    @Test fun findsAnItemByItsOwnNameWhereverItIs() = assertEquals(listOf("living room/Yamaha upright piano"), names("piano"))
    @Test fun matchesBrandWordsInASpokenName() = assertEquals(listOf("living room/Yamaha upright piano"), names("the yamaha"))
    @Test fun matchesEverydayWordsForAKind() = assertEquals(listOf("living room/sofa"), names("couch"))
    @Test fun narrowsToANamedRoom() = assertEquals(listOf("bedroom/television"), names("tv in the bedroom"))
    @Test fun matchesMakeAndModelFromAPrice() = assertEquals(listOf("living room/television"), names("samsung"))
    @Test fun ranksTheItemThatMatchesEveryWordFirst() = assertEquals("living room/coffee table", names("coffee table")[0])
    @Test fun listsARoomWhenOnlyARoomIsNamed() = assertEquals(listOf("kitchen/coffee machine"), names("kitchen"))
    @Test fun forgivesATypoOrMisheardWord() = assertEquals(listOf("living room/Yamaha upright piano"), names("pianno"))
    @Test fun putsItemsMarkedNotOursLast() = assertEquals(listOf("dining room/chair", "bedroom/chair"), names("chairs"))
    @Test fun treatsARoomWordAsAPlainWordWhenThatRoomHasNoMatch() = assertEquals(listOf("dining room/chair", "bedroom/chair"), names("office chair"))
    @Test fun returnsNothingForFillerOrUnknownWords() {
        assertEquals(emptyList<String>(), names("where is my"))
        assertEquals(emptyList<String>(), names("trampoline"))
    }

    // shop words and labels
    @Test fun sendsTheOwnersWordsTrimmedAndCapped() {
        assertEquals("Yamaha U1 piano", shopWords("  Yamaha   U1 piano "))
        assertEquals(120, shopWords("x".repeat(200)).length)
    }
    @Test fun namesANewItemWithoutFillerInFront() = assertEquals("Yamaha U1 piano", labelFrom("find my Yamaha U1 piano?"))
}
