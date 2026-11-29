import Foundation

/// Same Wi-Fi link: the connection setup travels only as a QR code (or the same code typed), so no signalling
/// server, no STUN and no TURN ever see a byte. A byte-for-byte port of the web app's src/signal.ts:
/// same binary packing, same Crockford Base32, same check words. Pure; checked against the web code.
enum Signal {
    struct Cand: Equatable, Sendable { var addr: String; var port: Int }
    enum Kind: String, Sendable { case offer, answer }
    struct Code: Equatable, Sendable {
        var kind: Kind
        var setup: String // actpass | active | passive
        var ufrag: String
        var pwd: String
        /// SHA-256 certificate fingerprint, 32 bytes.
        var fp: [UInt8]
        var cands: [Cand]
    }
    struct Failure: LocalizedError { let message: String; var errorDescription: String? { message } }

    static let version: UInt8 = 1
    static let setups = ["actpass", "active", "passive"]
    /// Candidates kept per code: enough for one or two network interfaces, short enough to type.
    static let maxCands = 2

    static func isMDNS(_ a: String) -> Bool { a.range(of: #"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}\.local$"#, options: .regularExpression) != nil }
    static func ipv4(_ a: String) -> [UInt8]? {
        let parts = a.split(separator: ".", omittingEmptySubsequences: false)
        guard parts.count == 4, parts.allSatisfy({ (1...3).contains($0.count) && $0.allSatisfy(\.isNumber) }) else { return nil }
        let n = parts.compactMap { Int($0) }
        guard n.count == 4, n.allSatisfy({ $0 <= 255 }) else { return nil }
        return n.map(UInt8.init)
    }
    /// Addresses on this network (10/8, 172.16/12, 192.168/16, 169.254/16) before anything else.
    private static func isPrivate(_ a: String) -> Bool {
        guard let b = ipv4(a) else { return false }
        return b[0] == 10 || (b[0] == 172 && (16...31).contains(b[1])) || (b[0] == 192 && b[1] == 168) || (b[0] == 169 && b[1] == 254)
    }

    /// Only UDP host candidates on this network: a relayed or server-reflexive one would mean a server was asked.
    static func hostCandidates(_ sdp: String) -> [Cand] {
        var out: [Cand] = []
        for line in sdp.components(separatedBy: .newlines) {
            let f = line.split(separator: " ").map(String.init)
            // a=candidate:<foundation> <component> <udp|tcp> <priority> <addr> <port> typ <type>
            guard f.count >= 8, f[0].hasPrefix("a=candidate:"), f[2].lowercased() == "udp", f[6] == "typ", f[7] == "host", let port = Int(f[5]) else { continue }
            let addr = f[4]
            guard isMDNS(addr) || ipv4(addr) != nil else { continue } // IPv6 left out to keep the code short.
            if !out.contains(Cand(addr: addr, port: port)) { out.append(Cand(addr: addr, port: port)) }
        }
        // mDNS names first (what browsers hand out), then this network's own addresses.
        func rank(_ c: Cand) -> Int { isMDNS(c.addr) ? 0 : isPrivate(c.addr) ? 1 : 2 }
        return Array(out.enumerated().sorted { (rank($0.element), $0.offset) < (rank($1.element), $1.offset) }.map(\.element).prefix(maxCands))
    }

    static func fromSdp(_ sdp: String, _ kind: Kind) throws -> Code {
        func get(_ prefix: String) -> String? {
            sdp.components(separatedBy: .newlines).first { $0.lowercased().hasPrefix(prefix.lowercased()) }.map { String($0.dropFirst(prefix.count)).trimmingCharacters(in: .whitespaces) }
        }
        guard let ufrag = get("a=ice-ufrag:"), let pwd = get("a=ice-pwd:"), let fpHex = get("a=fingerprint:sha-256 ") else { throw Failure(message: "This device’s connection details are incomplete") }
        let fp = fpHex.split(separator: ":").compactMap { UInt8($0, radix: 16) }
        guard fp.count == 32 else { throw Failure(message: "Unexpected certificate fingerprint") }
        let setup = get("a=setup:") ?? (kind == .offer ? "actpass" : "active")
        return Code(kind: kind, setup: setups.contains(setup) ? setup : "active", ufrag: ufrag, pwd: pwd, fp: fp, cands: hostCandidates(sdp))
    }

    /// A minimal data-channel-only SDP for the other side, rebuilt from a code. Same lines as the web.
    static func toSdp(_ s: Code) -> String {
        let fp = s.fp.map { String(format: "%02X", $0) }.joined(separator: ":")
        var lines = [
            "v=0", "o=- 1 2 IN IP4 127.0.0.1", "s=-", "t=0 0", "a=group:BUNDLE 0",
            "m=application 9 UDP/DTLS/SCTP webrtc-datachannel", "c=IN IP4 0.0.0.0",
            "a=ice-ufrag:\(s.ufrag)", "a=ice-pwd:\(s.pwd)", "a=fingerprint:sha-256 \(fp)", "a=setup:\(s.setup)",
            "a=mid:0", "a=sctp-port:5000", "a=max-message-size:262144",
        ]
        for (i, c) in s.cands.enumerated() { lines.append("a=candidate:\(i + 1) 1 udp \(2113937151 - i) \(c.addr) \(c.port) typ host generation 0") }
        lines += ["a=end-of-candidates", ""]
        return lines.joined(separator: "\r\n")
    }

    // MARK: binary packing

    private static func ascii(_ s: String) throws -> [UInt8] {
        let b = Array(s.utf8)
        guard (1...255).contains(b.count), b.allSatisfy({ (0x21...0x7e).contains($0) }) else { throw Failure(message: "Unexpected characters in connection details") }
        return [UInt8(b.count)] + b
    }

    static func pack(_ s: Code) throws -> [UInt8] {
        let flags = UInt8((s.kind == .answer ? 1 : 0) | ((setups.firstIndex(of: s.setup) ?? 1) << 1))
        var out: [UInt8] = [version, flags] + (try ascii(s.ufrag)) + (try ascii(s.pwd)) + s.fp + [UInt8(s.cands.count)]
        for c in s.cands {
            if isMDNS(c.addr) {
                let hex = c.addr.dropLast(".local".count).replacingOccurrences(of: "-", with: "")
                out.append(0)
                var i = hex.startIndex
                while i < hex.endIndex { let j = hex.index(i, offsetBy: 2); out.append(UInt8(hex[i..<j], radix: 16)!); i = j }
            } else if let v4 = ipv4(c.addr) {
                out.append(1); out += v4
            } else { throw Failure(message: "Unsupported address") }
            out += [UInt8(c.port >> 8), UInt8(c.port & 255)]
        }
        return out
    }

    static func unpack(_ b: [UInt8]) throws -> Code {
        var i = 0
        func need(_ n: Int) throws { if i + n > b.count { throw Failure(message: "That code is too short. Check it and try again.") } }
        func byte() throws -> UInt8 { try need(1); defer { i += 1 }; return b[i] }
        func take(_ n: Int) throws -> [UInt8] { try need(n); defer { i += n }; return Array(b[i..<i + n]) }
        func str() throws -> String { String(decoding: try take(Int(try byte())), as: UTF8.self) }
        guard try byte() == version else { throw Failure(message: "That code is from a different version of Afterlist") }
        let flags = try byte()
        let kind: Kind = flags & 1 == 1 ? .answer : .offer
        let si = Int((flags >> 1) & 3)
        guard si < setups.count else { throw Failure(message: "That code is damaged") }
        let ufrag = try str(), pwd = try str(), fp = try take(32)
        let n = Int(try byte())
        var cands: [Cand] = []
        for _ in 0..<n {
            let t = try byte()
            let addr: String
            if t == 0 {
                let h = try take(16).map { String(format: "%02x", $0) }.joined()
                let c = Array(h)
                addr = "\(String(c[0..<8]))-\(String(c[8..<12]))-\(String(c[12..<16]))-\(String(c[16..<20]))-\(String(c[20...])).local"
            } else if t == 1 {
                addr = try take(4).map(String.init).joined(separator: ".")
            } else { throw Failure(message: "That code is damaged") }
            let p = try take(2)
            cands.append(Cand(addr: addr, port: Int(p[0]) << 8 | Int(p[1])))
        }
        guard i == b.count else { throw Failure(message: "That code is damaged") }
        return Code(kind: kind, setup: setups[si], ufrag: ufrag, pwd: pwd, fp: fp, cands: cands)
    }

    // MARK: human text: Crockford Base32 (no I, L, O, U; look-alikes accepted when typed)

    static let b32 = Array("0123456789ABCDEFGHJKMNPQRSTVWXYZ")

    static func toBase32(_ b: [UInt8]) -> String {
        var bits = 0, acc = 0, out = ""
        for x in b {
            acc = (acc << 8) | Int(x); bits += 8
            while bits >= 5 { out.append(b32[(acc >> (bits - 5)) & 31]); bits -= 5 }
            acc &= (1 << bits) - 1
        }
        if bits > 0 { out.append(b32[(acc << (5 - bits)) & 31]) }
        return out
    }

    static func fromBase32(_ text: String) throws -> [UInt8] {
        let clean = text.uppercased().filter { !" \t\n\r-_.".contains($0) }
            .map { $0 == "O" ? "0" : ($0 == "I" || $0 == "L") ? "1" : $0 == "U" ? "V" : $0 }
        var bits = 0, acc = 0
        var out: [UInt8] = []
        for ch in clean {
            guard let v = b32.firstIndex(of: ch) else { throw Failure(message: "“\(ch)” isn’t part of a code. Check it and try again.") }
            acc = (acc << 5) | v; bits += 5
            if bits >= 8 { out.append(UInt8((acc >> (bits - 8)) & 255)); bits -= 8; acc &= (1 << bits) - 1 }
        }
        return out
    }

    /// Code as shown: groups of four, easier to read aloud and to type.
    static func grouped(_ code: String) -> String {
        stride(from: 0, to: code.count, by: 4).map { i in String(Array(code)[i..<min(i + 4, code.count)]) }.joined(separator: " ")
    }

    static func encode(_ s: Code) throws -> String { toBase32(try pack(s)) }
    static func decode(_ text: String) throws -> Code { try unpack(try fromBase32(text)) }

    // MARK: check words

    /// Short, distinct, easy to say. Both screens show the same three when they are talking to each other.
    static let words = [
        "apple", "anchor", "banjo", "basket", "beach", "bird", "blanket", "boat",
        "bread", "bridge", "candle", "carrot", "castle", "cherry", "cloud", "comet",
        "cookie", "daisy", "desert", "dragon", "drum", "eagle", "engine", "feather",
        "forest", "garden", "ginger", "guitar", "hammer", "harbor", "honey", "island",
        "jacket", "kettle", "ladder", "lemon", "lion", "magnet", "melon", "mirror",
        "monkey", "needle", "ocean", "orange", "panda", "pencil", "pepper", "piano",
        "pillow", "planet", "pocket", "rabbit", "river", "rocket", "saddle", "shell",
        "silver", "spoon", "tiger", "tomato", "tunnel", "violin", "window", "zebra",
    ]

    /// The same words on both devices: FNV-1a over both fingerprints in byte order, then three 6-bit words.
    static func checkWords(_ a: [UInt8], _ b: [UInt8]) -> [String] {
        let (x, y) = a.lexicographicallyPrecedes(b) ? (a, b) : (b, a)
        var h: UInt32 = 0x811c9dc5
        for v in x + y { h ^= UInt32(v); h = h &* 0x01000193 }
        return [0, 6, 12].map { words[Int((h >> UInt32($0)) & 63)] }
    }
}
