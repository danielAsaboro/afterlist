@preconcurrency import WebRTC
import Foundation

/// Same Wi-Fi link, native side: a WebRTC data channel set up from QR codes only, wire-compatible with the web
/// app's src/link.ts. No ICE servers, so the devices can only reach each other directly on this network:
/// nothing is relayed and no server is asked for anything.
final class LinkPeer: NSObject, @unchecked Sendable {
    /// No STUN (would tell a server our public IP), no TURN (would relay every byte). Checked before every connection.
    static func config() -> RTCConfiguration {
        let c = RTCConfiguration()
        c.iceServers = []
        c.sdpSemantics = .unifiedPlan
        c.bundlePolicy = .maxBundle
        c.rtcpMuxPolicy = .require
        c.tcpCandidatePolicy = .disabled
        c.continualGatheringPolicy = .gatherOnce
        return c
    }

    nonisolated(unsafe) private static let factory: RTCPeerConnectionFactory = {
        RTCInitializeSSL()
        let f = RTCPeerConnectionFactory()
        // Wi-Fi only: a cellular or VPN address would never reach the other device and would crowd the code.
        let o = RTCPeerConnectionFactoryOptions()
        o.ignoreCellularNetworkAdapter = true
        o.ignoreVPNNetworkAdapter = true
        f.setOptions(o)
        return f
    }()

    let pc: RTCPeerConnection
    let dc: RTCDataChannel
    /// This side's code, to show as a QR code and as text.
    private(set) var code = ""

    // Called on the main queue, in the order WebRTC delivered them.
    var onOpen: (@MainActor () -> Void)?
    var onState: (@MainActor (RTCPeerConnectionState) -> Void)?
    var onText: (@MainActor (String) -> Void)?
    var onBinary: (@MainActor (Data) -> Void)?

    private override init() {
        let cfg = Self.config()
        precondition(cfg.iceServers.isEmpty, "The same Wi-Fi link never uses STUN or TURN")
        pc = Self.factory.peerConnection(with: cfg, constraints: RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil), delegate: nil)!
        // Negotiated on both sides with the same id: no in-band announcement, opens as soon as DTLS is up.
        let dcc = RTCDataChannelConfiguration()
        dcc.isNegotiated = true
        dcc.channelId = 0
        dcc.isOrdered = true
        dc = pc.dataChannel(forLabel: "afterlist", configuration: dcc)!
        super.init()
        pc.delegate = self
        dc.delegate = self
    }

    /// The device that starts shows its code first.
    static func offer() async throws -> LinkPeer {
        let p = LinkPeer()
        let sdp = try await p.describe(offer: true)
        try await p.set(local: true, type: .offer, sdp: sdp)
        await p.gathered()
        p.code = try p.localCode(.offer)
        return p
    }

    func accept(_ answerCode: String) async throws {
        let s = try Signal.decode(answerCode)
        guard s.kind == .answer else { throw Signal.Failure(message: "That’s a starting code. On the other device, choose Scan a code.") }
        try await set(local: false, type: .answer, sdp: Signal.toSdp(s))
    }

    /// The other device scans the first code and answers with its own.
    static func answer(_ offerCode: String) async throws -> LinkPeer {
        let s = try Signal.decode(offerCode)
        guard s.kind == .offer else { throw Signal.Failure(message: "That’s a reply code. Scan the code shown by the device you started on.") }
        let p = LinkPeer()
        try await p.set(local: false, type: .offer, sdp: Signal.toSdp(s))
        let sdp = try await p.describe(offer: false)
        try await p.set(local: true, type: .answer, sdp: sdp)
        await p.gathered()
        p.code = try p.localCode(.answer)
        return p
    }

    /// Three words from both certificates: the same on both screens when nothing sits in between.
    func words() -> [String] {
        guard let l = pc.localDescription?.sdp, let r = pc.remoteDescription?.sdp,
              let a = try? Signal.fromSdp(l, .offer).fp, let b = try? Signal.fromSdp(r, .offer).fp else { return [] }
        return Signal.checkWords(a, b)
    }

    func send(_ text: String) { dc.sendData(RTCDataBuffer(data: Data(text.utf8), isBinary: false)) }
    func send(_ data: Data) { dc.sendData(RTCDataBuffer(data: data, isBinary: true)) }
    var isOpen: Bool { dc.readyState == .open }
    var buffered: UInt64 { dc.bufferedAmount }

    func close() { onOpen = nil; onState = nil; onText = nil; onBinary = nil; dc.close(); pc.close() }

    // MARK: setup helpers

    private func localCode(_ kind: Signal.Kind) throws -> String {
        let s = try Signal.fromSdp(pc.localDescription?.sdp ?? "", kind)
        guard !s.cands.isEmpty else { throw Signal.Failure(message: "This iPhone isn’t on a Wi-Fi network the other device can reach") }
        return try Signal.encode(s)
    }

    private func describe(offer: Bool) async throws -> String {
        let k = RTCMediaConstraints(mandatoryConstraints: nil, optionalConstraints: nil)
        return try await withCheckedThrowingContinuation { (c: CheckedContinuation<String, Error>) in
            let done: (RTCSessionDescription?, Error?) -> Void = { d, e in
                if let sdp = d?.sdp { c.resume(returning: sdp) } else { c.resume(throwing: e ?? Signal.Failure(message: "Couldn’t make a code")) }
            }
            if offer { pc.offer(for: k, completionHandler: done) } else { pc.answer(for: k, completionHandler: done) }
        }
    }

    private func set(local: Bool, type: RTCSdpType, sdp: String) async throws {
        let d = RTCSessionDescription(type: type, sdp: sdp)
        try await withCheckedThrowingContinuation { (c: CheckedContinuation<Void, Error>) in
            let done: (Error?) -> Void = { e in if let e { c.resume(throwing: e) } else { c.resume() } }
            if local { pc.setLocalDescription(d, completionHandler: done) } else { pc.setRemoteDescription(d, completionHandler: done) }
        }
    }

    /// With no ICE servers gathering only lists this device's own addresses, so it finishes quickly.
    private func gathered() async {
        for _ in 0..<60 where pc.iceGatheringState != .complete { try? await Task.sleep(for: .milliseconds(50)) }
    }

    private func onMain(_ f: @escaping @MainActor () -> Void) { DispatchQueue.main.async { MainActor.assumeIsolated(f) } }
}

extension LinkPeer: RTCPeerConnectionDelegate, RTCDataChannelDelegate {
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange stateChanged: RTCSignalingState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didAdd stream: RTCMediaStream) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove stream: RTCMediaStream) {}
    func peerConnectionShouldNegotiate(_ peerConnection: RTCPeerConnection) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceConnectionState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCIceGatheringState) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didGenerate candidate: RTCIceCandidate) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didRemove candidates: [RTCIceCandidate]) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didOpen dataChannel: RTCDataChannel) {}
    func peerConnection(_ peerConnection: RTCPeerConnection, didChange newState: RTCPeerConnectionState) {
        onMain { [weak self] in self?.onState?(newState) }
    }
    func dataChannelDidChangeState(_ dataChannel: RTCDataChannel) {
        guard dataChannel.readyState == .open else { return }
        onMain { [weak self] in self?.onOpen?() }
    }
    func dataChannel(_ dataChannel: RTCDataChannel, didReceiveMessageWith buffer: RTCDataBuffer) {
        let data = buffer.data, binary = buffer.isBinary
        onMain { [weak self] in
            if binary { self?.onBinary?(data) } else { self?.onText?(String(decoding: data, as: UTF8.self)) }
        }
    }
}
