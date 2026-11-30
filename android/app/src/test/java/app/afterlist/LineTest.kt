package app.afterlist

import org.junit.Assert.assertEquals
import org.junit.Test

/** Same cases as the web (`src/line.test.ts`) and iOS (`LineTests.swift`). */
class LineTest {
    private fun p(s: String) = parseLineOnDevice(s)

    @Test fun greySofa() = assertEquals(Fields("living room", "sofa", "Grey sofa", 1), p("grey sofa, living room"))
    @Test fun fourChairs() = assertEquals(Fields("dining room", "chair", "Red dining chairs", 4), p("four red dining chairs in the dining room"))
    @Test fun piano() = assertEquals(Fields("other", "piano", "Mum's Yamaha upright piano", 1), p("Mum's Yamaha upright piano"))
    @Test fun lampsWithPrice() = assertEquals(Fields("bedroom", "table lamp", "Lamps", 2, 45.0), p("2 lamps bedroom \$45"))
    @Test fun unknown() = assertEquals(Fields("other", "other", "Something unknown", 1), p("something unknown"))
    @Test fun pianoInRoom() = assertEquals(Fields("living room", "piano", "Mum's Yamaha piano", 1), p("Mum's Yamaha piano, living room"))
    @Test fun sizeIsNotCount() = assertEquals(Fields("living room", "television", "65 inch Samsung TV", 1), p("65 inch Samsung TV in the lounge"))
    @Test fun modelNumberIsNotCount() = assertEquals(Fields("other", "phone", "iPhone 13", 1), p("iPhone 13"))
    @Test fun pairOf() = assertEquals(Fields("office", "floor lamp", "Floor lamps", 2), p("a pair of floor lamps, office"))
    @Test fun roomWordInName() = assertEquals(Fields("office", "chair", "Office chair", 1), p("office chair"))
    @Test fun kindBeatsRoomWord() = assertEquals(Fields("other", "dining table", "Oak dining table", 1), p("oak dining table"))
    @Test fun everydayWords() = assertEquals(Fields("bedroom", "television", "Sony telly", 1), p("Sony telly in my bedroom"))
    @Test fun totalSplitPerPiece() = assertEquals(Fields("kitchen", "stool", "Stools", 3, 50.0), p("3 stools kitchen \$150 for all"))
    @Test fun priceInWords() = assertEquals(Fields("kitchen", "dishwasher", "Bosch dishwasher", 1, 1200.0), p("Kitchen: Bosch dishwasher, 1,200 dollars"))
    @Test fun timesSign() = assertEquals(Fields("dining room", "chair", "Dining chairs", 6), p("dining chairs x6"))
    @Test fun leadIn() = assertEquals(Fields("other", "vacuum cleaner", "Dyson vacuum", 1), p("we had a Dyson vacuum"))
    @Test fun roomAlone() = assertEquals(Fields("living room", "other", "Living room", 1), p("living room"))
}
