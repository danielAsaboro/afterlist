import XCTest

final class CopyTests: XCTestCase {
    func testMoney() { XCTAssertEqual(usd(1299), "$1,299"); XCTAssertEqual(usd(150_000), "$150,000") }
    func testPlural() { XCTAssertEqual(plural(1, "item"), "1 item"); XCTAssertEqual(plural(1200, "photo"), "1,200 photos") }
    func testDigits() { XCTAssertEqual(groupDigits("150000"), "150,000"); XCTAssertEqual(groupDigits("$1,2a3"), "123"); XCTAssertEqual(groupDigits(""), "") }
    func testSummary() {
        XCTAssertEqual(listSummary(5, 1, 6588), "5 items · 1 to review · $6,588 listed")
        XCTAssertEqual(listSummary(1, 0, 0), "1 item · $0 listed")
    }
}

final class PhotoNameTests: XCTestCase {
    func testLibraryIDsReadAsPhoto() {
        XCTAssertEqual(photoName("9F983DBA-EC35-42B8-8773-B597CF782EDD/L0/001"), "Photo")
        XCTAssertEqual(photoName("IMG_2041.jpg"), "IMG_2041.jpg")
        XCTAssertEqual(photoName("Photo 3"), "Photo 3")
        XCTAssertEqual(withoutLibraryIDs("Photo “99D53A1F-FEEF-40E1-8BB3-7DD55A43C8B7/L0/001”, smaller copy, to scan"), "Photo, smaller copy, to scan")
        XCTAssertEqual(withoutLibraryIDs("Photo “Photo 3”, smaller copy, to scan"), "Photo “Photo 3”, smaller copy, to scan")
    }
}
