package app.afterlist

import org.junit.Assert.assertEquals
import org.junit.Test

class CopyTest {
    @Test fun money() { assertEquals("$1,299", usd(1299.0)); assertEquals("$150,000", usd(150_000.0)) }
    @Test fun plurals() { assertEquals("1 item", plural(1, "item")); assertEquals("1,200 photos", plural(1200, "photo")) }
    @Test fun digits() { assertEquals("150,000", groupDigits("150000")); assertEquals("123", groupDigits("$1,2a3")); assertEquals("", groupDigits("")) }
    @Test fun summary() {
        assertEquals("5 items · 1 to review · $6,588 listed", listSummary(5, 1, 6588.0))
        assertEquals("1 item · $0 listed", listSummary(1, 0, 0.0))
    }
}
