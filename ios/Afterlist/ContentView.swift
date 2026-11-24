import SwiftUI
import PhotosUI

let deviceGreen = Color(red: 0.08, green: 0.42, blue: 0.26)
let cloudBlue = Color(red: 0.04, green: 0.34, blue: 0.82)

struct SourceTag: View {
    let source: Source
    var ms: Int? = nil
    var body: some View {
        Text(source == .onDevice ? "On this device\(ms.map { String(format: " · %.1f s", Double($0) / 1000) } ?? "")" : "Cloud")
            .font(.caption.bold())
            .padding(.horizontal, 6).padding(.vertical, 2)
            .foregroundStyle(source == .onDevice ? deviceGreen : cloudBlue)
            .background((source == .onDevice ? deviceGreen : cloudBlue).opacity(0.12), in: .rect(cornerRadius: 6))
    }
}

struct ContentView: View {
    @Environment(AppModel.self) private var model
    @State private var picks: [PhotosPickerItem] = []
    @State private var line = ""
    @State private var lineError: String?
    @State private var pricing: Item?
    @State private var confirmWipe = false

    var body: some View {
        @Bindable var model = model
        NavigationStack {
            List {
                Section {
                    HStack(spacing: 8) {
                        Circle().fill(model.deviceReady ? deviceGreen : .orange).frame(width: 8, height: 8)
                        Text(model.modelState).font(.subheadline).foregroundStyle(.secondary)
                    }
                    let addTitle = model.photos.isEmpty ? "Add photos and videos of your home" : "Add more"
                    PhotosPicker(selection: $picks, matching: .any(of: [.images, .videos]), photoLibrary: .shared()) {
                        Label(addTitle, systemImage: "photo.on.rectangle.angled")
                            .font(.headline)
                    }
                    .onChange(of: picks) { _, new in
                        guard !new.isEmpty else { return }
                        Task { await model.add(new); picks = [] }
                    }
                    if model.busy { ProgressView() }
                }

                if !model.photos.isEmpty {
                    Section("Photos · \(model.photos.filter { $0.status == .done }.count) of \(model.photos.count) read on this iPhone") {
                        ScrollView(.horizontal, showsIndicators: false) {
                            LazyHStack(alignment: .top, spacing: 12) {
                                ForEach(model.photos) { p in PhotoCard(photo: p) }
                            }
                        }
                        .listRowInsets(EdgeInsets(top: 8, leading: 16, bottom: 8, trailing: 16))
                    }
                }

                Section("What you owned") {
                    HStack {
                        TextField("Mum’s Yamaha upright piano, living room", text: $line)
                            .submitLabel(.done)
                            .onSubmit(addLine)
                        Button("Add", action: addLine).disabled(line.trimmingCharacters(in: .whitespaces).isEmpty || !model.deviceReady)
                    }
                    if let lineError { Text(lineError).font(.footnote).foregroundStyle(.red) }
                }

                ForEach(Room.allCases, id: \.self) { room in
                    let its = model.items.filter { $0.room == room }
                    if !its.isEmpty {
                        Section {
                            ForEach(its) { it in ItemRow(item: it) { pricing = it } }
                        } header: {
                            HStack {
                                Text(room.rawValue.capitalized)
                                Spacer()
                                if its.contains(where: { $0.decision == .pending }) {
                                    Button("Keep all") { for it in its where it.decision == .pending { model.update(it.key) { $0.decision = .keep } } }
                                        .font(.caption.bold()).textCase(nil)
                                }
                            }
                        }
                    }
                }

                Section("Claim") {
                    let pr = model.policyResult
                    LabeledContent("Contents limit") {
                        TextField("USD", value: $model.limit, format: .currency(code: "USD").precision(.fractionLength(0)))
                            .multilineTextAlignment(.trailing).keyboardType(.numberPad)
                            .onSubmit { model.save() }
                    }
                    Toggle("California total loss", isOn: $model.californiaTotalLoss).onChange(of: model.californiaTotalLoss) { model.save() }
                    LabeledContent("Listed", value: pr.listed, format: .currency(code: "USD").precision(.fractionLength(0)))
                    if model.californiaTotalLoss { LabeledContent("Paid without a list", value: pr.advance, format: .currency(code: "USD").precision(.fractionLength(0))) }
                    LabeledContent("Your list unlocks") { Text(pr.unlocks, format: .currency(code: "USD").precision(.fractionLength(0))).font(.title3.bold()) }
                    if pr.unpriced > 0 { Text("\(pr.unpriced) kept item\(pr.unpriced > 1 ? "s" : "") without a price").font(.footnote).foregroundStyle(.secondary) }
                    ShareLink(item: model.exportURL()) { Label("Export list", systemImage: "square.and.arrow.up") }
                }

                Section("Where your data went") {
                    LabeledContent("Read on this iPhone", value: "\(model.photos.filter { $0.status == .done }.count) photos")
                    LabeledContent("Sent to cloud", value: ByteCountFormatter.string(fromByteCount: Int64(model.sent.reduce(0) { $0 + $1.bytes }), countStyle: .file))
                    if model.sent.isEmpty { Text("No photo has left this iPhone").font(.footnote).foregroundStyle(.secondary) }
                    ForEach(model.sent) { s in Text("\(s.what) · \(ByteCountFormatter.string(fromByteCount: Int64(s.bytes), countStyle: .file))").font(.footnote) }
                    ShareLink(item: model.sharedURL()) { Label("Share list to another device", systemImage: "iphone.and.arrow.forward") }
                    Button("Delete everything from this iPhone", role: .destructive) { confirmWipe = true }
                }
            }
            .navigationTitle("Afterlist")
            .confirmationDialog("Delete every photo, item and price from this iPhone?", isPresented: $confirmWipe, titleVisibility: .visible) {
                Button("Delete everything", role: .destructive) { model.wipe() }
            }
            .sheet(item: $pricing) { it in PriceSheet(item: it) }
        }
    }

    private func addLine() {
        let l = line.trimmingCharacters(in: .whitespaces)
        guard !l.isEmpty else { return }
        lineError = nil
        Task {
            do { try await model.addSpoken(l); line = "" } catch { lineError = error.localizedDescription }
        }
    }
}

struct PhotoCard: View {
    @Environment(AppModel.self) private var model
    let photo: Photo
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let img = model.image(photo.id) {
                Image(uiImage: img).resizable().scaledToFill().frame(width: 180, height: 135).clipShape(.rect(cornerRadius: 8))
                    .opacity(photo.status == .waiting ? 0.5 : 1)
                    .overlay { if photo.status == .scanning { RoundedRectangle(cornerRadius: 8).stroke(deviceGreen, lineWidth: 3) } }
                    .accessibilityHidden(true)
            }
            switch photo.status {
            case .done: SourceTag(source: .onDevice, ms: photo.ms)
            case .scanning: Text("Reading…").font(.caption.bold())
            case .waiting: Text(model.deviceReady ? "Waiting" : "Needs on-device model").font(.caption).foregroundStyle(.secondary)
            case .failed: Text("Not read: \(photo.error ?? "")").font(.caption).foregroundStyle(.red).lineLimit(2)
            }
            Menu(photo.room.rawValue.capitalized) {
                ForEach(Room.allCases, id: \.self) { r in Button(r.rawValue.capitalized) { model.setRoom(photo.id, r) } }
            }.font(.caption)
            Text(photo.found.map { $0.count > 1 ? "\($0.kind) ×\($0.count)" : $0.kind }.joined(separator: ", "))
                .font(.caption2).foregroundStyle(.secondary).lineLimit(4)
        }
        .frame(width: 180)
    }
}

struct ItemRow: View {
    @Environment(AppModel.self) private var model
    let item: Item
    let onPrice: () -> Void
    @State private var manual = ""
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                Text(item.count > 1 ? "\(item.name.capitalized) ×\(item.count)" : item.name.capitalized).font(.body.bold())
                Text(item.origin == .spoken ? "From memory" : "\(item.photoIds.count) photo\(item.photoIds.count > 1 ? "s" : "")\(item.devices.count > 1 ? " · \(item.devices.count) devices" : "")")
                    .font(.caption).foregroundStyle(.secondary)
                Spacer()
                if item.unitPrice != nil { Text(item.lineTotal, format: .currency(code: "USD").precision(.fractionLength(0))).bold().monospacedDigit() }
            }
            HStack {
                Button("Keep") { model.update(item.key) { $0.decision = $0.decision == .keep ? .pending : .keep } }
                    .buttonStyle(.borderedProminent).tint(item.decision == .keep ? .primary : .gray.opacity(0.3))
                Button("Not ours") { model.update(item.key) { $0.decision = $0.decision == .reject ? .pending : .reject } }
                    .buttonStyle(.bordered).tint(item.decision == .reject ? .red : .gray)
                Spacer()
                if item.decision == .keep {
                    TextField("$", text: $manual).keyboardType(.decimalPad).frame(width: 70).textFieldStyle(.roundedBorder)
                        .onSubmit { model.update(item.key) { $0.manualUsd = Double(manual) } }
                    if !item.photoIds.isEmpty && Cloud.configured { Button(item.price == nil ? "Find model" : "Change", action: onPrice).buttonStyle(.bordered) }
                }
            }
            .font(.subheadline)
            if let p = item.price {
                HStack(spacing: 6) {
                    SourceTag(source: p.source)
                    if let m = p.match { MatchTag(match: m) }
                    let name = [p.make, p.model].filter { !$0.isEmpty }.joined(separator: " ")
                    if let u = URL(string: p.url ?? p.sources.first?.uri ?? "") {
                        Link(name.isEmpty ? item.name : name, destination: u).font(.caption.bold()).lineLimit(1)
                    } else {
                        Text(name.isEmpty ? item.name : name).font(.caption.bold()).lineLimit(1)
                    }
                    Text(p.usd, format: .currency(code: "USD").precision(.fractionLength(0))).font(.caption).foregroundStyle(.secondary)
                }
            }
            if let objects = item.objects, objects.count > 1 || !(item.unsure ?? []).isEmpty {
                HStack(spacing: 8) {
                    ForEach(Array(objects.enumerated()), id: \.offset) { n, o in
                        VStack(spacing: 2) {
                            SeenThumb(seen: o[0], label: "\(item.name) \(n + 1)")
                            Text(o.count > 1 ? "in \(o.count) photos" : "1 photo").font(.caption2).foregroundStyle(.secondary)
                        }
                    }
                }
            }
            if let u = item.unsure?.first {
                VStack(alignment: .leading, spacing: 6) {
                    Text("Same \(item.name)?").font(.subheadline.bold())
                    HStack(spacing: 8) {
                        SeenThumb(seen: u.a, label: item.name)
                        SeenThumb(seen: u.b, label: item.name)
                        Button("Same") { model.answer(u.a.id, u.b.id, same: true) }.buttonStyle(.bordered)
                        Button("Different") { model.answer(u.a.id, u.b.id, same: false) }.buttonStyle(.bordered)
                    }
                }
                .padding(8)
                .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.4), style: StrokeStyle(lineWidth: 1, dash: [4])))
            }
        }
        .opacity(item.decision == .reject ? 0.5 : 1)
        .buttonStyle(.borderless)
        .onAppear { manual = item.manualUsd.map { String(Int($0)) } ?? "" }
    }
}

/// A crop of where something was seen, cut on the iPhone.
struct SeenThumb: View {
    @Environment(AppModel.self) private var model
    let seen: Seen
    let label: String
    var body: some View {
        Group {
            if let crop = crop() { Image(uiImage: crop).resizable().scaledToFill() } else { Color.secondary.opacity(0.2) }
        }
        .frame(width: 56, height: 56)
        .clipShape(RoundedRectangle(cornerRadius: 6))
        .overlay(RoundedRectangle(cornerRadius: 6).stroke(Color.secondary.opacity(0.4)))
        .accessibilityLabel(label)
    }
    private func crop() -> UIImage? {
        guard let cg = model.image(seen.photoId)?.cgImage else { return nil }
        let W = Double(cg.width), H = Double(cg.height), b = seen.box
        return cg.cropping(to: CGRect(x: b.x * W, y: b.y * H, width: b.w * W, height: b.h * H)).map(UIImage.init(cgImage:))
    }
}

struct MatchTag: View {
    let match: Price.Match
    var body: some View {
        Text(match == .exact ? "Exact" : "Comparable")
            .font(.caption2.bold())
            .padding(.horizontal, 6).padding(.vertical, 1)
            .overlay(RoundedRectangle(cornerRadius: 6).stroke(match == .exact ? Color.primary : Color.secondary.opacity(0.5)))
            .foregroundStyle(match == .exact ? .primary : .secondary)
    }
}

/// The owner drags a box around one item. Printed text is read on the iPhone; only the crop and that text are sent.
/// The cloud returns up to three products and the owner says which one it is, or that it is only close.
struct PriceSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let item: Item
    @State private var rect = CGRect(x: 0.25, y: 0.25, width: 0.5, height: 0.5)
    @State private var status = ""
    @State private var sending = false
    @State private var printed = ""
    @State private var readSeq = 0
    @State private var result: Cloud.Identified?

    var image: UIImage? { item.photoIds.first.flatMap { model.image($0) } }

    var crop: UIImage? {
        guard let img = image, let cg = img.cgImage else { return nil }
        let r = CGRect(x: rect.minX * CGFloat(cg.width), y: rect.minY * CGFloat(cg.height), width: rect.width * CGFloat(cg.width), height: rect.height * CGFloat(cg.height)).integral
        return cg.cropping(to: r).map { UIImage(cgImage: $0) }
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    if let img = image {
                        Image(uiImage: img).resizable().scaledToFit()
                            .overlay {
                                GeometryReader { g in
                                    let s = g.size
                                    Path { p in
                                        p.addRect(CGRect(origin: .zero, size: s))
                                        p.addRect(CGRect(x: rect.minX * s.width, y: rect.minY * s.height, width: rect.width * s.width, height: rect.height * s.height))
                                    }
                                    .fill(.black.opacity(0.55), style: FillStyle(eoFill: true))
                                    Rectangle().stroke(cloudBlue, lineWidth: 2)
                                        .frame(width: rect.width * s.width, height: rect.height * s.height)
                                        .position(x: rect.midX * s.width, y: rect.midY * s.height)
                                    Color.clear.contentShape(Rectangle()).gesture(DragGesture(minimumDistance: 2)
                                        .onChanged { v in
                                            let a = CGPoint(x: v.startLocation.x / s.width, y: v.startLocation.y / s.height)
                                            let b = CGPoint(x: min(max(v.location.x / s.width, 0), 1), y: min(max(v.location.y / s.height, 0), 1))
                                            rect = CGRect(x: min(a.x, b.x), y: min(a.y, b.y), width: abs(b.x - a.x), height: abs(b.y - a.y))
                                        }
                                        .onEnded { _ in readPrinted() })
                                }
                            }
                    }
                    HStack(alignment: .top, spacing: 16) {
                        VStack(spacing: 4) {
                            if let c = crop { Image(uiImage: c).resizable().scaledToFit().frame(width: 110, height: 110).background(.quaternary) }
                            Text("Only this leaves your iPhone").font(.caption.bold()).foregroundStyle(cloudBlue)
                        }
                        VStack(alignment: .leading, spacing: 8) {
                            if !printed.isEmpty {
                                HStack(spacing: 6) { SourceTag(source: .onDevice); Text("“\(printed)”").font(.subheadline) }
                            }
                            Button(sending ? "Searching shops…" : "Find it") { send() }
                                .buttonStyle(.borderedProminent).disabled(sending || rect.width < 0.05)
                            if !status.isEmpty { Text(status).font(.subheadline.bold()) }
                        }
                    }
                    if let r = result {
                        ForEach(r.candidates) { c in
                            VStack(alignment: .leading, spacing: 8) {
                                HStack(alignment: .firstTextBaseline) {
                                    if let u = URL(string: c.url), !c.url.isEmpty {
                                        Link(c.name.isEmpty ? item.name : c.name, destination: u).font(.body.bold())
                                    } else {
                                        Text(c.name.isEmpty ? item.name : c.name).font(.body.bold())
                                    }
                                    Spacer()
                                    Text(c.usd, format: .currency(code: "USD").precision(.fractionLength(0))).bold().monospacedDigit()
                                }
                                if !c.why.isEmpty { Text(c.why).font(.subheadline).foregroundStyle(.secondary) }
                                HStack {
                                    Button("This one") { choose(c, .exact, r) }.buttonStyle(.borderedProminent)
                                    Button("Close enough") { choose(c, .close, r) }.buttonStyle(.bordered)
                                }
                            }
                            .padding(12)
                            .background(.background.secondary, in: .rect(cornerRadius: 10))
                        }
                        HStack { Spacer(); Button("None of these") { dismiss() }.foregroundStyle(.secondary) }
                    }
                }
                .padding()
            }
            .navigationTitle(item.name.capitalized)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { Button("Close") { dismiss() } }
            .task { readPrinted() }
        }
    }

    private func readPrinted() {
        guard let c = crop else { return }
        printed = ""
        readSeq += 1
        let seq = readSeq
        Task {
            let text = await LabelReader.read(c)
            if seq == readSeq { printed = text }
        }
    }

    private func choose(_ c: Candidate, _ match: Price.Match, _ r: Cloud.Identified) {
        model.choose(item.key, c, match, from: r)
        dismiss()
    }

    private func send() {
        guard let c = crop else { return }
        sending = true
        status = ""
        result = nil
        Task {
            defer { sending = false }
            do { result = try await model.identify(item.key, crop: c, printed: printed) }
            catch { status = "Nothing found: \(error.localizedDescription)" }
        }
    }
}
