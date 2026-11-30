package app.afterlist

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNull
import org.junit.Test

/** The same cases as src/prices.test.ts on the web. */
class PricesTest {
    private fun item(room: String, kind: String, label: String? = null, decision: String = "keep", price: Price? = null, manualUsd: Double? = null, suggested: Suggested? = null, photoIds: List<String> = listOf("p1"), count: Int = 1) =
        Item(key = "$room|$kind|${label ?: ""}", room = room, kind = kind, label = label, count = count, photoIds = photoIds, devices = listOf("This phone"), decision = decision, price = price, manualUsd = manualUsd, suggested = suggested)
    private val sug = Suggested("IKEA", "KIVIK", 899.0, "https://ikea.example/kivik", "Three-seat fabric sofa", emptyList(), Source.IN_CLOUD, 20)

    @Test fun sendsKindAndRoom() = assertEquals("sofa (living room)", priceWords(item("living room", "sofa")))
    @Test fun prefersOwnersLabel() = assertEquals("Yamaha upright piano (living room)", priceWords(item("living room", "piano", label = "Yamaha  upright piano")))
    @Test fun neverCarriesPhotosDevicesOrCounts() {
        val w = batchWords(PriceBatch("kitchen", listOf(item("kitchen", "kettle", photoIds = listOf("IMG_0042.jpg"), count = 3))))
        assertEquals("kettle (kitchen)", w)
        assertFalse(Regex("IMG|phone|3").containsMatchIn(w))
    }

    private val list = listOf(
        item("kitchen", "kettle"),
        item("living room", "sofa"),
        item("living room", "lamp", decision = "pending"),
        item("living room", "rug", decision = "reject"),
        item("living room", "television", price = Price("S", "Q", 900.0, emptyList(), Source.IN_CLOUD, 0)),
        item("living room", "armchair", manualUsd = 300.0),
        item("living room", "bookcase", suggested = sug),
        item("bedroom", "bed"),
    )
    @Test fun onlyKeptUnpricedUnsuggested() = assertEquals(listOf("kettle", "sofa", "bed"), list.filter(::needsPrice).map { it.kind })
    @Test fun oneBatchPerRoomInRoomOrder() =
        assertEquals(listOf("living room" to listOf("sofa"), "bedroom" to listOf("bed"), "kitchen" to listOf("kettle")), priceBatches(list).map { it.room to it.items.map { i -> i.kind } })
    @Test fun splitsBigRoomAndDropsDuplicates() {
        val many = (0 until 10).map { item("office", "thing $it") }
        assertEquals(listOf(4, 4, 2), priceBatches(many + many[0], 4).map { it.items.size })
    }
    @Test fun nothingToDoNoCalls() = assertEquals(emptyList<PriceBatch>(), priceBatches(listOf(item("kitchen", "kettle", manualUsd = 20.0))))

    @Test fun promptNumbersLinesAndAsksSharedFields() {
        val p = pricePrompt(listOf("sofa (living room)", "lamp (living room)"))
        assert(p.contains("1. sofa (living room)\n2. lamp (living room)"))
        assert(p.contains("\"n\":number,\"make\":string,\"model\":string,\"usd\":number,\"url\":string,\"why\":string"))
        // Same prompt text as the web.
        assert(p.startsWith("The owner of a home lost in a fire, flood or burglary must list belongings"))
    }

    @Test fun instructionsAreIdenticalAcrossBatchesAndItemsComeLast() {
        val a = pricePrompt(listOf("sofa (living room)"))
        val b = pricePrompt(listOf("kettle (kitchen)", "toaster (kitchen)"))
        assert(b.startsWith(a.substring(0, a.indexOf("Items:"))))
        assert(a.endsWith("1. sofa (living room)"))
    }

    @Test fun mapsEntriesToLinesAroundProse() {
        val r = parseSuggestions("Here:\n```json\n{\"items\":[{\"n\":2,\"make\":\"IKEA\",\"model\":\"HEKTAR\",\"usd\":49.6,\"url\":\"https://ikea.example/h\",\"why\":\"Floor lamp\"},{\"n\":1,\"make\":\"IKEA\",\"model\":\"KIVIK\",\"usd\":899,\"url\":\"https://ikea.example/k\",\"why\":\"Sofa\"}]}\n```", 2)
        assertEquals(listOf("KIVIK", "HEKTAR"), r.map { it?.model })
        assertEquals(50.0, r[1]!!.usd, 0.0)
    }
    @Test fun gapsForMissingBadDuplicateOrOutOfRange() {
        val r = parseSuggestions("{\"items\":[{\"n\":1,\"usd\":0},{\"n\":3,\"usd\":10},{\"n\":2,\"usd\":20,\"url\":\"javascript:alert(1)\"},{\"n\":2,\"usd\":99},{\"n\":\"x\",\"usd\":5}]}", 3)
        assertNull(r[0])
        assertEquals(Candidate("", "", 20.0, "", ""), r[1])
        assertEquals(10.0, r[2]!!.usd, 0.0)
    }
    @Test fun garbageGivesGaps() {
        assertEquals(listOf<Candidate?>(null, null), parseSuggestions("no json", 2))
        assertEquals(listOf<Candidate?>(null), parseSuggestions("{bad", 1))
    }

    @Test fun suggestionCountsOnlyOnceAccepted() {
        val s = item("living room", "sofa", suggested = sug)
        assertEquals(0.0, policy(listOf(s), 100000.0, false).listed, 0.0)
        val accepted = s.copy(suggested = null, price = sug.accepted())
        assertEquals(899.0, policy(listOf(accepted), 100000.0, false).listed, 0.0)
        assertEquals("close", accepted.price!!.match)
        assertEquals("https://ikea.example/kivik", accepted.price!!.url)
    }
    @Test fun survivesRemergeNotShared() {
        val photo = Photo("p1", "a.jpg", "This phone", room = "living room", status = "done", found = listOf(Found("sofa", 1)))
        val prev = listOf(item("living room", "sofa", suggested = sug))
        assertEquals(sug, mergeItems(listOf(photo), prev)[0].suggested)
        assertNull(toShared(prev, "Phone").items[0].suggested)
    }
}
