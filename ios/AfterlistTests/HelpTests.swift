import Foundation
import Testing

struct HelpTests {
    @Test func californiaReadsConfig() {
        #expect(HelpText.of(.california, share: 0.6, cap: 350_000).text.contains("at least 60% of your contents limit, up to $350,000"))
        #expect(HelpText.of(.california, share: 0.5, cap: 250_000).text.contains("at least 50% of your contents limit, up to $250,000"))
    }

    @Test func shortAndFactual() {
        for k in HelpKey.allCases {
            let h = HelpText.of(k, share: 0.6, cap: 350_000)
            #expect(!h.topic.isEmpty && h.text.count <= 260)
        }
        #expect(HelpText.of(.limit, share: 0.6, cap: 1).text.contains("Check your policy documents"))
    }

    /// Same words as src/help.ts.
    @Test func matchesWeb() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../src/help.ts")
        guard let web = try? String(contentsOf: url, encoding: .utf8) else { return }
        for k in HelpKey.allCases where k != .california { #expect(web.contains(HelpText.of(k, share: 0.6, cap: 350_000).text)) }
    }
}
