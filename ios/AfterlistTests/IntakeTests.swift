import Foundation
import Testing

/// The cases in src/intake.test.ts.
private func photo(_ id: String = "p1", hash: String? = nil, status: Photo.Status = .waiting, frame: Int? = nil) -> Photo {
    var p = Photo(id: id, name: "a.jpg", device: "This iPhone"); p.status = status; p.hash = hash; p.frame = frame; return p
}
private struct F { var name: String; var hash: String }
private func plan(_ files: [F], _ photos: [Photo]) -> Intake.Plan<F> { Intake.planAdd(files, hash: \.hash, photos: photos) }

private let done: Photo = {
    var p = photo("p3", hash: "h", status: .done)
    p.room = .kitchen; p.source = .onDevice; p.ms = 1200; p.found = [Found(kind: "chair", count: 2)]
    p.sightings = [Sighting(id: "p3#0", photoId: "p3", kinds: ["chair"], score: 0.8, box: Box(x: 0, y: 0, w: 0.5, h: 0.5), emb: [0.1]),
                   Sighting(id: "p3#1", photoId: "p3", kinds: ["chair"], score: 0.7, box: Box(x: 0.5, y: 0, w: 0.5, h: 0.5), emb: [0.3])]
    return p
}()

@Test func hashesLikeAnySha256() {
    #expect(Intake.sha256Hex(Data("abc".utf8)) == "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad")
    let url = FileManager.default.temporaryDirectory.appendingPathComponent("intake-test.bin")
    try? Data("abc".utf8).write(to: url)
    #expect(Intake.sha256Hex(file: url) == Intake.sha256Hex(Data("abc".utf8)))
}

@Test func addsOnlyFilesNotOnTheList() {
    let r = plan([F(name: "kitchen-1.jpg", hash: "h1"), F(name: "sofa.jpg", hash: "h2")], [photo(hash: "h1", status: .done)])
    #expect(r.add.map(\.name) == ["sofa.jpg"])
    #expect(r.dupes.map(\.name) == ["kitchen-1.jpg"])
    #expect(r.retry.isEmpty && r.replace.isEmpty)
}

@Test func keepsOneCopyOfAFilePickedTwiceInOneBatch() {
    let r = plan([F(name: "a.jpg", hash: "h"), F(name: "copy of a.jpg", hash: "h")], [])
    #expect(r.add.map(\.name) == ["a.jpg"])
    #expect(r.dupes.map(\.name) == ["copy of a.jpg"])
}

@Test func aFailedPhotoNeverBlocksAddingItsFileAgain() {
    let r = plan([F(name: "a.jpg", hash: "h"), F(name: "b.jpg", hash: "w")], [photo("p1", hash: "h", status: .failed), photo("p2", hash: "w")])
    #expect(r.add.map(\.name) == ["a.jpg"])
    #expect(r.replace == ["p1"])
    #expect(r.dupes.map(\.name) == ["b.jpg"])
}

@Test func aVideoAddedAgainReadsOnlyItsFailedFramesAgain() {
    let r = plan([F(name: "walk.mp4", hash: "v")], [photo("p1", hash: "v", status: .done, frame: 0), photo("p2", hash: "v", status: .failed, frame: 1)])
    #expect(r.dupes.count == 1)
    #expect(r.retry == ["p2"])
    #expect(r.replace.isEmpty)
}

@Test func photosWithoutAHashNeverMatch() {
    #expect(plan([F(name: "a.jpg", hash: "h")], [photo()]).add.count == 1)
}

@Test func restoresAFinishedScanUnderANewIdWithItsOriginalSource() throws {
    let r = try #require(Intake.recall(Intake.remember([:], done), photo("p9", hash: "h")))
    #expect(r.status == .done)
    #expect(r.room == .kitchen)
    #expect(r.source == .onDevice)
    #expect(r.found == done.found)
    #expect(r.sightings?.map(\.id) == ["p9#0", "p9#1"])
    #expect(r.sightings?.map(\.photoId) == ["p9", "p9"])
    var cloud = done; cloud.source = .inCloud
    #expect(Intake.recall(Intake.remember([:], cloud), photo("p9", hash: "h"))?.source == .inCloud)
}

@Test func neverCachesAFailureOrAnUnreadPhoto() {
    var noSource = done; noSource.source = nil
    for p in [photo(hash: "h", status: .failed), photo(hash: "h"), photo(hash: "h", status: .scanning), noSource] {
        #expect(Intake.remember([:], p).isEmpty)
    }
    let cache = Intake.remember([:], done)
    #expect(Intake.remember(cache, photo(hash: "h", status: .failed)) == cache)
}

@Test func aVideoFrameIsCachedByFileAndFrame() {
    var frame2 = done; frame2.frame = 2
    let cache = Intake.remember([:], frame2)
    #expect(Array(cache.keys) == ["h@2"])
    #expect(Intake.recall(cache, photo(hash: "h", frame: 1)) == nil)
    #expect(Intake.recall(cache, photo(hash: "h", frame: 2)) != nil)
    #expect(Intake.recall(cache, photo(hash: "h")) == nil)
}

@Test func namesDuplicatesInPlainWords() {
    #expect(Intake.alreadyAdded(["kitchen-1.jpg"]) == "Already added: kitchen-1.jpg.")
    #expect(Intake.alreadyAdded(["a", "b", "c", "d", "e"]) == "Already added: a, b, c and 2 more.")
    #expect(Intake.alreadyAdded([]) == "")
}
