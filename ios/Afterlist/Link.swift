import SwiftUI
import AVFoundation
import CoreImage.CIFilterBuiltins
@preconcurrency import WebRTC

/// The "Connect a device on this Wi-Fi" flow, the same steps and words as the web app's src/linkui.ts:
/// two QR codes (each also as text that can be typed or read aloud), three check words, then an explicit Send.
@MainActor @Observable
final class LinkSession {
    enum Step: Equatable { case start, making, showOffer(String), readAnswer, readOffer, showAnswer(String), connecting, connected, failed(String) }
    var step: Step = .start
    var other = "the other device"
    var words: [String] = []
    var status = ""
    var progress: (done: Int, total: Int)?
    var sending = false
    var disconnected = false
    private let model: AppModel
    private var peer: LinkPeer?
    private var watchdog: Task<Void, Never>?
    // What is arriving: photo headers, their bytes, the list, done.
    private var inPhotos: [(photo: Handoff.PhotoIn, jpeg: Data)] = []
    private var inList: Handoff.ListIn?
    private var cur: (photo: Handoff.PhotoIn, size: Int, data: Data)?
    private var expect = 0

    static let apart = "They can’t reach each other on this Wi-Fi. Some networks keep devices apart: try a phone’s hotspot, or Share list to another device as a file."

    init(model: AppModel) { self.model = model }

    func cleanup() {
        watchdog?.cancel(); watchdog = nil
        peer?.close(); peer = nil
        inPhotos = []; inList = nil; cur = nil; progress = nil; status = ""; sending = false; disconnected = false
        other = "the other device"
    }

    func restart() { cleanup(); step = .start }

    func fail(_ why: String) { cleanup(); step = .failed(why); UIAccessibility.post(notification: .announcement, argument: "Not connected. \(why)") }

    func showCode() {
        cleanup()
        step = .making
        Task {
            do { let p = try await LinkPeer.offer(); peer = p; wire(p); step = .showOffer(p.code) } catch { fail(error.localizedDescription) }
        }
    }

    func scanCode() { cleanup(); step = .readOffer }
    func readAnswer() { step = .readAnswer }

    /// A code read by the camera or typed: the answer to our code, or the other device's starting code.
    func use(_ code: String) async throws {
        switch step {
        case .readAnswer:
            guard let p = peer else { return }
            try await p.accept(code)
            step = .connecting
            arm(p)
        case .readOffer:
            let p = try await LinkPeer.answer(code)
            peer = p; wire(p); arm(p)
            step = .showAnswer(p.code)
            UIAccessibility.post(notification: .announcement, argument: "Code read. Now show this screen to the other device.")
        default: break
        }
    }

    /// Waits for the channel; on a network that keeps devices apart this never opens, so say so plainly.
    private func arm(_ p: LinkPeer) {
        watchdog?.cancel()
        watchdog = Task { [weak self] in
            try? await Task.sleep(for: .seconds(30))
            guard let self, !Task.isCancelled, self.peer === p, !p.isOpen else { return }
            self.fail(Self.apart)
        }
    }

    private func wire(_ p: LinkPeer) {
        p.onOpen = { [weak self] in self?.connected() }
        p.onState = { [weak self] s in
            guard let self else { return }
            if self.step == .connected, s == .failed || s == .closed || s == .disconnected {
                self.disconnected = true; self.status = "\(self.other) disconnected."; self.announce(self.status)
            } else if s == .failed, self.step != .connected { self.fail(Self.apart) }
        }
        p.onText = { [weak self] t in self?.text(t) }
        p.onBinary = { [weak self] d in self?.binary(d) }
    }

    private func connected() {
        guard let p = peer else { return }
        watchdog?.cancel()
        words = p.words()
        step = .connected
        announce("Connected to \(other).")
        sayHi()
    }

    // MARK: transfer

    private func outgoing() -> Handoff.Outgoing { model.outgoing(to: other == "the other device" ? nil : other) }
    var sendLabel: String? {
        let x = outgoing()
        guard !x.photos.isEmpty || !x.list.items.isEmpty else { return nil }
        return "Send \(plural(x.photos.count, "photo")) and \(plural(x.list.items.count, "item")) to \(other)"
    }

    private func sayHi() {
        let x = outgoing()
        if let d = try? JSONEncoder().encode(Handoff.Hi(name: model.myName, photos: x.photos.count, items: x.list.items.count)) { peer?.send(String(decoding: d, as: UTF8.self)) }
    }

    private func room() async throws {
        while let p = peer, p.buffered > 1 << 20 {
            guard p.isOpen else { throw Signal.Failure(message: "The other device disconnected") }
            try await Task.sleep(for: .milliseconds(20))
        }
        guard peer?.isOpen == true else { throw Signal.Failure(message: "The other device disconnected") }
    }

    func send() {
        guard !sending, let p = peer else { return }
        sending = true
        let x = outgoing()
        progress = (0, x.photos.count)
        Task {
            defer { sending = false }
            do {
                sayHi()
                var bytes = 0
                let enc = JSONEncoder()
                func msg<T: Encodable>(_ m: T) throws { let s = String(decoding: try enc.encode(m), as: UTF8.self); p.send(s); bytes += s.utf8.count }
                for (n, ph) in x.photos.enumerated() {
                    try await room()
                    try msg(Handoff.PhotoHead(photo: ph.photo, size: ph.jpeg.count))
                    var i = 0
                    while i < ph.jpeg.count {
                        try await room()
                        p.send(ph.jpeg.subdata(in: i..<min(i + Handoff.chunk, ph.jpeg.count)))
                        i += Handoff.chunk
                    }
                    bytes += ph.jpeg.count
                    progress = (n + 1, x.photos.count)
                    status = "Sending \(n + 1) of \(plural(x.photos.count, "photo")) to \(other)"
                    if n + 1 == x.photos.count || (n + 1) % 5 == 0 { announce(status) }
                }
                try await room()
                try msg(Handoff.ListMsg(list: x.list))
                try msg(Handoff.Counts(t: "done", photos: x.photos.count, items: x.list.items.count))
                model.recordHanded(to: other, bytes: bytes)
                status = "Sent. Waiting for \(other) to confirm…"
            } catch {
                status = error.localizedDescription
                announce(status)
            }
        }
    }

    private func text(_ t: String) {
        guard let m = Handoff.In(t) else { return }
        switch m {
        case .hi(let h):
            other = Handoff.cleanName(h.name).isEmpty ? "the other device" : Handoff.cleanName(h.name)
            expect = h.photos
            announce("Connected to \(other).")
        case .photo(let ph, let size):
            cur = (ph, size, Data())
        case .list(let l):
            inList = l
        case .got(let c):
            status = "\(other) has them: \(plural(c.photos, "new photo")) and \(plural(c.items, "item"))."
            announce(status)
        case .done:
            guard let l = inList else { return }
            let added = model.take(Handoff.Bundle(photos: inPhotos, list: l))
            status = "Added \(plural(added, "photo")) and \(plural(l.items.count, "item")) from \(other)."
            announce(status)
            if let d = try? JSONEncoder().encode(Handoff.Counts(t: "got", photos: added, items: l.items.count)) { peer?.send(String(decoding: d, as: UTF8.self)) }
            inPhotos = []; inList = nil
        }
    }

    private func binary(_ d: Data) {
        guard var c = cur else { return }
        c.data.append(d)
        if c.data.count >= c.size {
            inPhotos.append((c.photo, c.data))
            cur = nil
            progress = (inPhotos.count, max(expect, inPhotos.count))
            status = "Receiving \(inPhotos.count) of \(plural(max(expect, inPhotos.count), "photo")) from \(other)"
            if inPhotos.count == expect || inPhotos.count % 5 == 0 { announce(status) }
        } else { cur = c }
    }

    private func announce(_ s: String) { UIAccessibility.post(notification: .announcement, argument: s) }
}

func plural(_ n: Int, _ w: String) -> String { "\(n) \(w)\(n == 1 ? "" : "s")" }

// MARK: - screen

struct LinkView: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var session: LinkSession?

    var body: some View {
        NavigationStack {
            ScrollView {
                if let s = session { content(s).padding(20) }
            }
            .scrollDismissesKeyboard(.interactively)
            .background(Pal.page)
            .navigationTitle("Connect a device on this Wi-Fi")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Close") { session?.cleanup(); dismiss() } } }
        }
        .onAppear { if session == nil { session = LinkSession(model: model) } }
        .onDisappear { session?.cleanup() }
    }

    @ViewBuilder private func content(_ s: LinkSession) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            switch s.step {
            case .start: StartStep(session: s)
            case .making: StepTitle("Making a code…"); ProgressView()
            case .showOffer(let code):
                StepTitle("On the other device, choose Scan a code and point it here")
                CodeView(code: code, label: "Pairing code for Afterlist on \(model.myName)")
                Button("Next: read the other device’s code") { s.readAnswer() }.buttonStyle(DarkPill(wide: true))
            case .readAnswer:
                StepTitle("Now read the code on the other device")
                Reader(session: s)
            case .readOffer:
                StepTitle("Point this iPhone at the code on the other screen")
                Reader(session: s)
            case .showAnswer(let code):
                StepTitle("Now show this code to the other device")
                CodeView(code: code, label: "Reply code for Afterlist on \(model.myName)")
                Text("Waiting for the other device…").font(.subheadline).foregroundStyle(Pal.ink2)
            case .connecting: StepTitle("Connecting…"); ProgressView()
            case .connected: Connected(session: s)
            case .failed(let why):
                StepTitle("These devices didn’t connect")
                Text(why)
                Button("Start again") { s.restart() }.buttonStyle(DarkPill(wide: true))
            }
        }
    }
}

private struct StepTitle: View {
    let text: String
    init(_ text: String) { self.text = text }
    var body: some View { Text(text).font(.title3.weight(.semibold)).accessibilityAddTraits(.isHeader) }
}

private struct StartStep: View {
    @Environment(AppModel.self) private var model
    let session: LinkSession
    @State private var name = ""
    var body: some View {
        StepTitle("Both devices need Afterlist open and the same Wi-Fi")
        Text("Nothing goes through the internet.").font(.subheadline).foregroundStyle(Pal.ink2)
        Field(label: "Name of this device", text: $name)
            .onSubmit(commit)
            .onAppear { name = model.myName }
        HStack(spacing: 12) {
            Button("Show a code") { commit(); session.showCode() }.buttonStyle(DarkPill(wide: true))
            Button("Scan a code") { commit(); session.scanCode() }.buttonStyle(SoftPill(wide: true))
        }
    }
    private func commit() { let n = Handoff.cleanName(name); if !n.isEmpty { model.myName = n; model.save() }; name = model.myName }
}

/// A code as a QR code (dark on white whatever the theme, with a quiet zone) and as text that can be copied.
private struct CodeView: View {
    let code: String
    let label: String
    @State private var showText = false
    @State private var copied = false
    var body: some View {
        VStack(spacing: 14) {
            if let img = qrImage(code) {
                Image(uiImage: img).interpolation(.none).resizable().scaledToFit()
                    .padding(16).background(.white, in: .rect(cornerRadius: 16))
                    .frame(maxWidth: 320)
                    .accessibilityLabel(label)
            }
            DisclosureGroup("Show the code as text", isExpanded: $showText) {
                VStack(alignment: .leading, spacing: 10) {
                    Text(Signal.grouped(code)).font(.system(.body, design: .monospaced)).textSelection(.enabled)
                    Button(copied ? "Copied" : "Copy") { UIPasteboard.general.string = code; copied = true }.buttonStyle(SoftPill())
                }
                .padding(.top, 8)
            }
            .tint(Pal.ink)
        }
        .frame(maxWidth: .infinity)
    }
}

func qrImage(_ text: String) -> UIImage? {
    let f = CIFilter.qrCodeGenerator()
    f.message = Data(text.utf8)
    f.correctionLevel = "M"
    guard let out = f.outputImage?.transformed(by: CGAffineTransform(scaleX: 10, y: 10)),
          let cg = CIContext().createCGImage(out, from: out.extent) else { return nil }
    return UIImage(cgImage: cg)
}

/// Camera plus a typed (or pasted) fallback; either way ends in `session.use(code)`.
private struct Reader: View {
    let session: LinkSession
    @State private var typed = ""
    @State private var message = "Point the camera at the code on the other screen."
    @State private var busy = false
    @State private var camera = true
    @FocusState private var focused: Bool
    var body: some View {
        if camera {
            QRScanner(found: { run($0) }, unavailable: { why in camera = false; message = why })
                .frame(height: 300).clipShape(.rect(cornerRadius: 20))
                .accessibilityHidden(true)
        }
        Text(message).font(.subheadline).foregroundStyle(Pal.ink2)
        VStack(alignment: .leading, spacing: 8) {
            Text("Or type the code").font(.subheadline).foregroundStyle(Pal.ink2)
            TextField("", text: $typed, axis: .vertical)
                .lineLimit(3...5).font(.system(.body, design: .monospaced))
                .textInputAutocapitalization(.characters).autocorrectionDisabled()
                .focused($focused)
                .frame(maxWidth: .infinity, minHeight: 80, alignment: .topLeading)
                .padding(12).background(Pal.soft, in: .rect(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(focused ? Pal.ink : Pal.rule))
                .contentShape(.rect).onTapGesture { focused = true } // the whole box, not just the first line
                .onChange(of: typed) { _, t in
                    // Codes have no line breaks, so Return means "connect" (and puts the keyboard away).
                    guard t.contains("\n") else { return }
                    typed = t.replacingOccurrences(of: "\n", with: ""); focused = false
                    if !typed.isEmpty { run(typed) }
                }
                .accessibilityLabel("Code from the other device")
            HStack(spacing: 12) {
                PasteButton(payloadType: String.self) { s in if let t = s.first { typed = t } }
                    .labelStyle(.titleOnly).buttonBorderShape(.capsule).tint(Pal.ink)
                Button(busy ? "Connecting…" : "Connect") { run(typed) }.buttonStyle(DarkPill(wide: true))
                    .disabled(busy || typed.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty)
            }
        }
    }
    private func run(_ code: String) {
        guard !busy else { return }
        busy = true
        Task {
            defer { busy = false }
            do { try await session.use(code) } catch { message = error.localizedDescription; UIAccessibility.post(notification: .announcement, argument: message) }
        }
    }
}

private struct Connected: View {
    let session: LinkSession
    var body: some View {
        StepTitle("Connected to \(session.other)")
        Text("Both screens should show the same three words:")
        Text(session.words.joined(separator: " · ")).font(.title.bold())
        Text("If they don’t, close this and start again.").font(.subheadline).foregroundStyle(Pal.ink2)
        if let label = session.sendLabel {
            Button(label) { session.send() }.buttonStyle(DarkPill(wide: true)).disabled(session.sending || session.disconnected)
        }
        if let p = session.progress { ProgressView(value: Double(p.done), total: Double(max(p.total, 1))).tint(Pal.ink) }
        if !session.status.isEmpty { Text(session.status).font(.subheadline).foregroundStyle(Pal.ink2) }
    }
}

/// Reads QR codes with the back camera, on this iPhone. Only Afterlist codes (Base32, 40+ characters) are taken.
struct QRScanner: UIViewControllerRepresentable {
    let found: (String) -> Void
    let unavailable: (String) -> Void

    func makeUIViewController(context: Context) -> ScannerController {
        let c = ScannerController()
        c.found = found; c.unavailable = unavailable
        return c
    }
    func updateUIViewController(_ vc: ScannerController, context: Context) {}

    final class ScannerController: UIViewController, AVCaptureMetadataOutputObjectsDelegate {
        var found: ((String) -> Void)?
        var unavailable: ((String) -> Void)?
        private let session = AVCaptureSession()
        private var done = false

        override func viewDidLoad() {
            super.viewDidLoad()
            view.backgroundColor = .black
            switch AVCaptureDevice.authorizationStatus(for: .video) {
            case .authorized: setUp()
            case .notDetermined:
                AVCaptureDevice.requestAccess(for: .video) { ok in
                    DispatchQueue.main.async { [weak self] in if ok { self?.setUp() } else { self?.unavailable?("No camera access. Type the code instead.") } }
                }
            default: unavailable?("No camera access. Type the code instead.")
            }
        }

        private func setUp() {
            guard let cam = AVCaptureDevice.default(.builtInWideAngleCamera, for: .video, position: .back),
                  let input = try? AVCaptureDeviceInput(device: cam), session.canAddInput(input) else {
                unavailable?("The camera isn’t available here. Type the code instead."); return
            }
            session.addInput(input)
            let out = AVCaptureMetadataOutput()
            guard session.canAddOutput(out) else { unavailable?("The camera isn’t available here. Type the code instead."); return }
            session.addOutput(out)
            out.setMetadataObjectsDelegate(self, queue: .main)
            out.metadataObjectTypes = [.qr]
            let layer = AVCaptureVideoPreviewLayer(session: session)
            layer.videoGravity = .resizeAspectFill
            layer.frame = view.bounds
            view.layer.addSublayer(layer)
            nonisolated(unsafe) let s = session
            DispatchQueue.global(qos: .userInitiated).async { s.startRunning() }
        }

        override func viewDidLayoutSubviews() {
            super.viewDidLayoutSubviews()
            view.layer.sublayers?.forEach { $0.frame = view.bounds }
        }

        override func viewWillDisappear(_ animated: Bool) {
            super.viewWillDisappear(animated)
            nonisolated(unsafe) let s = session
            DispatchQueue.global(qos: .userInitiated).async { s.stopRunning() }
        }

        nonisolated func metadataOutput(_ output: AVCaptureMetadataOutput, didOutput metadataObjects: [AVMetadataObject], from connection: AVCaptureConnection) {
            let text = metadataObjects.compactMap { ($0 as? AVMetadataMachineReadableCodeObject)?.stringValue }.first
            MainActor.assumeIsolated {
                guard !done, let text, text.range(of: "^[0-9A-Z]{40,}$", options: .regularExpression) != nil else { return }
                done = true
                UINotificationFeedbackGenerator().notificationOccurred(.success)
                UIAccessibility.post(notification: .announcement, argument: "Code read.")
                nonisolated(unsafe) let s = session
                DispatchQueue.global(qos: .userInitiated).async { s.stopRunning() }
                found?(text)
            }
        }
    }
}
