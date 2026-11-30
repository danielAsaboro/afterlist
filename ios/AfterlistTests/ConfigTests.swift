import Testing

/// Every case in src/config.test.ts, plus the policy case added to src/inventory.test.ts and the runs count.
@Suite struct ConfigRead {
    @Test func keepsEveryDefaultWhenNothingCameDown() {
        #expect(Config.read { _ in nil } == .defaults)
    }

    @Test func takesValidValues() {
        let raw = ["cloud_model": "gemini-3.5-flash", "cloud_scan_enabled": "false", "identify_thinking": "false", "ca_no_list_share": "0.5", "ca_no_list_cap": "250000"]
        #expect(Config.read { raw[$0] } == Config(cloudModel: "gemini-3.5-flash", cloudScan: false, identifyThinking: false, noListShare: 0.5, noListCap: 250_000))
    }

    @Test func ignoresMalformedValuesInsteadOfBreakingTheApp() {
        let raw = ["cloud_model": "gpt-5", "cloud_scan_enabled": "maybe", "ca_no_list_share": "1.5", "ca_no_list_cap": ""]
        #expect(Config.read { raw[$0] } == .defaults)
    }

    @Test func roundTripsTheDefaultsThroughRemoteConfigStrings() {
        let s = Config.defaults.strings
        #expect(Config.read { s[$0] } == .defaults)
    }
}

@Suite struct NoListPolicy {
    private func kept(_ usd: Double) -> Item { Item(key: "sofa", room: .livingRoom, kind: "sofa", count: 1, decision: .keep, manualUsd: usd) }

    @Test func usesTheSharesAndCapGiven() {
        #expect(policy([kept(50_000)], limit: 1_000_000, californiaTotalLoss: true).advance == 350_000)
        #expect(policy([kept(50_000)], limit: 100_000, californiaTotalLoss: true, noList: (0.5, 40_000)).advance == 40_000)
    }
}

@Suite struct RunsCount {
    @Test func showsShareOnDevice() {
        var r = Runs()
        #expect(r.summary == "—")
        r.add(.onDevice); r.add(.onDevice); r.add(.onDevice); r.add(.inCloud)
        #expect(r.summary == "75% · 3 of 4")
    }
}

@Test func gemini3AndLaterTakeAThinkingLevel() {
    #expect(Config.takesThinkingLevel("gemini-3.5-flash-lite"))
    #expect(Config.takesThinkingLevel("gemini-3-flash-preview"))
    #expect(!Config.takesThinkingLevel("gemini-2.5-flash"))
    #expect(!Config.takesThinkingLevel("gemini-1.5-pro"))
}
