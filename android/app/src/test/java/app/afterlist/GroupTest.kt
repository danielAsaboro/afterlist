package app.afterlist

import org.junit.Assert.assertEquals
import org.junit.Test
import kotlin.math.sqrt

/** The same cases as src/group.test.ts on the web. */
class GroupTest {
    private val box = Box(0.1f, 0.1f, 0.3f, 0.3f)
    private fun s(id: String, photo: String, emb: List<Float>, label: String = "chair", score: Float = 0.8f) = Sighting(id, photo, label, score, box, emb)
    private fun at(c: Float) = listOf(c, sqrt(1 - c * c))
    private fun photo(id: String, vararg seen: Sighting) = Photo(id, id, "Phone", "living room", status = "done", found = listOf(Found("chair", 1)), sightings = seen.toList())

    @Test fun joinsTheSameObjectInTwoPhotos() = assertEquals(1, group(listOf(s("a1", "a", listOf(1f, 0f)), s("b1", "b", at(0.95f)))).groups.size)
    @Test fun neverJoinsTwoBoxesFromOnePhoto() = assertEquals(2, group(listOf(s("a1", "a", listOf(1f, 0f)), s("a2", "a", listOf(1f, 0f)))).groups.size)
    @Test fun twinChairsStayTwo() = assertEquals(2, group(listOf(s("a1", "a", listOf(1f, 0f)), s("a2", "a", listOf(0f, 1f)), s("b1", "b", at(0.97f)), s("b2", "b", listOf(0.1f, 0.995f)))).groups.size)
    @Test fun asksAboutACloseCall() = assertEquals(1, group(listOf(s("a1", "a", listOf(1f, 0f)), s("b1", "b", at(0.5f)))).unsure.size)
    @Test fun ownerJoins() = assertEquals(1, group(listOf(s("a1", "a", listOf(1f, 0f)), s("b1", "b", at(0.5f))), mapOf(pairKey("a1", "b1") to true)).groups.size)
    @Test fun ownerSplitsAcrossAChain() = assertEquals(2, group(listOf(s("a1", "a", listOf(1f, 0f)), s("b1", "b", listOf(1f, 0f)), s("c1", "c", listOf(1f, 0f))), mapOf(pairKey("a1", "b1") to false)).groups.size)
    @Test fun twoDifferentChairsCountTwo() = assertEquals(2, mergeItems(listOf(photo("a", s("a1", "a", listOf(1f, 0f))), photo("b", s("b1", "b", listOf(0f, 1f)))), emptyList()).single().count)
    @Test fun faintSingleBoxDoesNotCount() = assertEquals(1, mergeItems(listOf(photo("a", s("a1", "a", listOf(1f, 0f))), photo("b", s("b1", "b", listOf(0f, 1f), score = 0.4f))), emptyList()).single().count)
}
