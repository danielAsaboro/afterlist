import SwiftUI

/// One room's items, or every item grouped by room when `room` is nil.
struct ItemsView: View {
    @Environment(AppModel.self) private var model
    @Environment(Nav.self) private var nav
    let room: Room?
    @State private var pricing: Item?
    @State private var suggesting: SuggestBatches?

    var body: some View {
        let inRoom = model.view.filter { room == nil || $0.room == room }
        let searching = !model.query.trimmingCharacters(in: .whitespaces).isEmpty
        // Search results keep their best-first order; otherwise rooms in order.
        let its = searching ? Search.searchItems(model.query, inRoom).map(\.item) : inRoom
        let pending = its.filter { $0.decision == .pending }
        ScrollView {
            LazyVStack(alignment: .leading, spacing: 12) {
                SearchField(count: its.count).padding(.bottom, 4)
                HStack {
                    Text("\(plural(its.count, "item")) · \(its.filter { $0.decision == .keep }.count) kept").font(.subheadline).foregroundStyle(Pal.ink2)
                    Spacer()
                    if !pending.isEmpty {
                        Button("Keep all") { for it in pending { model.update(it.key) { $0.decision = .keep } } }.buttonStyle(SoftPill())
                    }
                }
                let unpriced = Cloud.configured ? its.filter(Prices.needsPrice).count : 0
                if unpriced > 0 {
                    Button { suggesting = SuggestBatches(batches: Prices.batches(its)) } label: { Label("Suggest prices (\(unpriced))", systemImage: "cloud") }
                        .buttonStyle(SoftPill())
                        .accessibilityHint("Shows the words that will be sent first")
                }
                if inRoom.isEmpty {
                    VStack(spacing: 16) {
                        Text("Nothing listed yet").font(.headline)
                        Button { nav.adding = true } label: { Label("Add from memory", systemImage: "pencil") }.buttonStyle(DarkPill(wide: true))
                    }
                    .padding(24).frame(maxWidth: .infinity).card(28)
                }
                if searching {
                    ForEach(its) { it in ItemCard(item: it, showRoom: true) { pricing = it }.id("found:\(it.key)") }
                    ShopsButton()
                } else {
                    ForEach(room.map { [$0] } ?? Room.allCases, id: \.self) { r in
                        let group = its.filter { $0.room == r }
                        if !group.isEmpty {
                            if room == nil { Text(r.title).font(.subheadline.weight(.semibold)).foregroundStyle(Pal.ink2).padding(.top, 8) }
                            ForEach(group) { it in ItemCard(item: it) { pricing = it } }
                        }
                    }
                }
            }
            .padding(20)
        }
        .pushed(room?.title ?? "All items")
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                Button { nav.adding = true } label: { Image(systemName: "square.and.pencil") }.accessibilityLabel("Add from memory")
            }
        }
        .sheet(item: $pricing) { it in PriceSheet(item: it) }
        .sheet(item: $suggesting) { s in SuggestPricesSheet(batches: s.batches) }
    }
}

struct SuggestBatches: Identifiable { let id = UUID(); let batches: [Prices.Batch] }

/// One confirmation for the batch: every word that will leave, room by room, then one call per room.
struct SuggestPricesSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let batches: [Prices.Batch]
    @State private var sending = false
    @State private var done = false
    @State private var status = ""

    var body: some View {
        let n = batches.reduce(0) { $0 + $1.items.count }
        let size = batches.reduce(0) { $0 + Prices.batchWords($1).utf8.count }
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Only these words leave your iPhone, to Google Search (Firebase AI Logic, Gemini). No photos.")
                    VStack(alignment: .leading, spacing: 4) {
                        ForEach(Array(batches.enumerated()), id: \.offset) { k, b in
                            if k == 0 || batches[k - 1].room != b.room {
                                Text(b.room.title).font(.footnote).foregroundStyle(Pal.ink2).padding(.top, k == 0 ? 0 : 6)
                            }
                            ForEach(b.items) { it in Text("“\(Prices.words(it))”").bold() }
                        }
                    }
                    .padding(14).frame(maxWidth: .infinity, alignment: .leading).background(Pal.soft, in: .rect(cornerRadius: 16))
                    Text("\(plural(n, "item")) · \(plural(batches.count, "request")) (one per room) · \(size) bytes").font(.footnote).foregroundStyle(Pal.ink2)
                    if !done {
                        Button(sending ? "Asking the web…" : "Suggest prices") {
                            sending = true; status = "Asking the web for prices…"
                            Task {
                                let r = await model.suggest(batches)
                                status = "\(plural(r.found, "price")) suggested" + (r.failed > 0 ? ", \(r.failed) left blank" : "") + (r.error.map { " (\($0))" } ?? "") + (r.found > 0 ? ". Accept, edit or skip each one on its card." : ". Try again from any card.")
                                sending = false; done = true
                            }
                        }
                        .buttonStyle(DarkPill(wide: true)).disabled(sending)
                    }
                    if !status.isEmpty { Text(status).bold().accessibilityAddTraits(.updatesFrequently) }
                }
                .padding(20)
            }
            .navigationTitle("Suggest prices from the web")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button(done ? "Done" : "Close") { dismiss() }.disabled(sending) } }
        }
        .interactiveDismissDisabled(sending)
    }
}

/// Under a kept item with no price: the words and an ask, a wait, a suggestion to accept, edit or skip, or a retry.
struct SuggestStrip: View {
    @Environment(AppModel.self) private var model
    let item: Item

    var body: some View {
        let words = Prices.words(item)
        VStack(alignment: .leading, spacing: 8) {
            if model.priceAsking.contains(item.key) {
                Text("Asking the web for a price for “\(words)”…").font(.footnote).foregroundStyle(Pal.ink2)
            } else if let s = item.suggested {
                HStack(spacing: 6) {
                    SourceTag(source: s.source)
                    Text("Suggestion").font(.caption2.bold()).padding(.horizontal, 8).padding(.vertical, 2)
                        .overlay(Capsule().stroke(Pal.rule, style: StrokeStyle(lineWidth: 1, dash: [3]))).foregroundStyle(Pal.ink2)
                    let name = s.name.isEmpty ? item.name : s.name
                    if let u = URL(string: s.url), u.scheme?.hasPrefix("http") == true {
                        Link(name, destination: u).font(.footnote.bold()).underline().foregroundStyle(Pal.ink).lineLimit(1)
                    } else {
                        Text(name).font(.footnote.bold()).lineLimit(1)
                    }
                    Spacer()
                    Text(usd(s.usd)).bold().monospacedDigit()
                }
                if !s.why.isEmpty { Text(s.why).font(.footnote).foregroundStyle(Pal.ink2) }
                HStack(spacing: 8) {
                    Button("Accept") { model.acceptSuggestion(item.key) }.buttonStyle(SoftPill(selected: true))
                        .accessibilityLabel("Accept \(name(s)), \(usd(s.usd)), for \(item.name)")
                    Button("Edit") { model.editSuggestion(item.key) }.buttonStyle(SoftPill())
                        .accessibilityLabel("Edit the suggested price for \(item.name)")
                    Button("Skip") { model.skipSuggestion(item.key) }.buttonStyle(SoftPill())
                        .accessibilityLabel("Skip the suggested price for \(item.name)")
                }
            } else {
                if let e = item.suggestError { Text("No price yet: \(e)").font(.footnote).foregroundStyle(.red) }
                Text("Only these words leave your iPhone: “\(words)”").font(.footnote)
                Button {
                    Task { await model.suggest([Prices.Batch(room: item.room, items: [item])]) }
                } label: { Label(item.suggestError == nil ? "Suggest a price" : "Try again", systemImage: "cloud") }
                    .buttonStyle(SoftPill())
                    .accessibilityLabel("\(item.suggestError == nil ? "Suggest" : "Try again: suggest") a price for \(item.name). Sends only: \(words)")
            }
        }
        .padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Pal.soft, in: .rect(cornerRadius: 16))
    }

    private func name(_ s: Suggested) -> String { s.name.isEmpty ? item.name : s.name }
}

struct ItemCard: View {
    @Environment(AppModel.self) private var model
    let item: Item
    /// While searching, results from every room are mixed, so each card says its room.
    var showRoom = false
    let onPrice: () -> Void
    @State private var manual = ""

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack(alignment: .firstTextBaseline) {
                VStack(alignment: .leading, spacing: 2) {
                    Text(item.count > 1 ? "\(cap(item.name)) ×\(item.count)" : cap(item.name)).font(.headline)
                    Text(showRoom ? "\(item.room.title) · \(evidence)" : evidence).font(.footnote).foregroundStyle(Pal.ink2)
                }
                Spacer()
                if item.unitPrice != nil { Text(usd(item.lineTotal)).font(.headline).monospacedDigit() }
            }
            HStack(spacing: 8) {
                Button { model.update(item.key) { $0.decision = $0.decision == .keep ? .pending : .keep } } label: {
                    if item.decision == .keep { Label("Keep", systemImage: "checkmark") } else { Text("Keep") }
                }
                .buttonStyle(SoftPill(selected: item.decision == .keep))
                .accessibilityAddTraits(item.decision == .keep ? .isSelected : [])
                Button("Not ours") { model.update(item.key) { $0.decision = $0.decision == .reject ? .pending : .reject } }
                    .buttonStyle(SoftPill(selected: item.decision == .reject))
                    .accessibilityAddTraits(item.decision == .reject ? .isSelected : [])
            }
            if item.decision == .keep {
                HStack(spacing: 8) {
                    HStack(spacing: 2) {
                        Text("$").foregroundStyle(Pal.ink2)
                        TextField("0", text: $manual).keyboardType(.numberPad).accessibilityLabel("Your price for \(item.name)")
                    }
                    .padding(.horizontal, 14).frame(width: 130, height: 48)
                    .background(Pal.soft, in: .rect(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(Pal.rule))
                    .onChange(of: manual) { _, v in
                        let n = Double(v.filter(\.isNumber))
                        model.update(item.key) { $0.manualUsd = (n ?? 0) > 0 ? n : nil }
                    }
                    if !item.photoIds.isEmpty && Cloud.configured {
                        Button(item.price == nil ? "Find model" : "Change", action: onPrice).font(.subheadline.weight(.semibold)).foregroundStyle(Pal.ink)
                    }
                }
            }
            if item.decision == .keep && item.unitPrice == nil && Cloud.configured { SuggestStrip(item: item) }
            if let p = item.price {
                HStack(spacing: 6) {
                    SourceTag(source: p.source)
                    if let m = p.match { MatchTag(match: m) }
                    let name = [p.make, p.model].filter { !$0.isEmpty }.joined(separator: " ")
                    if let u = URL(string: p.url ?? p.sources.first?.uri ?? ""), u.scheme?.hasPrefix("http") == true {
                        Link(name.isEmpty ? item.name : name, destination: u).font(.caption.bold()).foregroundStyle(Pal.cloud).lineLimit(1)
                    } else {
                        Text(name.isEmpty ? item.name : name).font(.caption.bold()).lineLimit(1)
                    }
                    Text(usd(p.usd)).font(.caption).foregroundStyle(Pal.ink2)
                }
            }
            if let objects = item.objects, objects.count > 1 || !(item.unsure ?? []).isEmpty {
                HStack(spacing: 8) {
                    ForEach(Array(objects.enumerated()), id: \.offset) { n, o in
                        VStack(spacing: 2) {
                            SeenThumb(seen: o[0], label: "\(item.name) \(n + 1)")
                            Text(o.count > 1 ? "in \(o.count) photos" : "1 photo").font(.caption2).foregroundStyle(Pal.ink2)
                        }
                    }
                }
            }
            if let u = item.unsure?.first {
                VStack(alignment: .leading, spacing: 10) {
                    Text("Same \(item.name)?").font(.subheadline.bold())
                    HStack(spacing: 8) {
                        SeenThumb(seen: u.a, label: item.name)
                        SeenThumb(seen: u.b, label: item.name)
                        Button("Same") { model.answer(u.a.id, u.b.id, same: true) }.buttonStyle(SoftPill())
                        Button("Different") { model.answer(u.a.id, u.b.id, same: false) }.buttonStyle(SoftPill())
                    }
                }
                .padding(12).frame(maxWidth: .infinity, alignment: .leading).background(Pal.soft, in: .rect(cornerRadius: 18))
            }
        }
        .padding(16)
        .card()
        .opacity(item.decision == .reject ? 0.55 : 1)
        .onAppear { manual = item.manualUsd.map { String(Int($0)) } ?? "" }
        // Edit on a suggestion fills the owner's own field.
        .onChange(of: item.manualUsd) { _, v in let t = v.map { String(Int($0)) } ?? ""; if t != manual { manual = t } }
    }

    private var evidence: String {
        switch item.origin {
        case .spoken: return "From memory"
        case .shared: return "From \(item.devices.joined(separator: ", "))"
        case .photo: return plural(item.photoIds.count, "photo") + (item.devices.count > 1 ? " · \(item.devices.count) devices" : "")
        }
    }
}

func cap(_ s: String) -> String { s.prefix(1).uppercased() + s.dropFirst() }

/// A crop of where something was seen, cut on the iPhone.
struct SeenThumb: View {
    @Environment(AppModel.self) private var model
    let seen: Seen
    let label: String
    var body: some View {
        Group {
            if let crop = crop() { Image(uiImage: crop).resizable().scaledToFill() } else { Pal.soft }
        }
        .frame(width: 56, height: 56)
        .clipShape(.rect(cornerRadius: 14))
        .overlay(RoundedRectangle(cornerRadius: 14).stroke(Pal.rule))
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
            .padding(.horizontal, 8).padding(.vertical, 2)
            .overlay(Capsule().stroke(match == .exact ? Pal.ink : Pal.rule))
            .foregroundStyle(match == .exact ? Pal.ink : Pal.ink2)
    }
}

/// Add an item from memory: typed words become fields (on this iPhone first; only these words may go to the cloud).
struct AddLineSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    @State private var line = ""
    @State private var error: String?
    @State private var working = false
    @FocusState private var focused: Bool
    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("What you owned").font(.title2.weight(.semibold))
            TextField("Mum’s Yamaha upright piano, living room", text: $line)
                .focused($focused).submitLabel(.done).onSubmit(add)
                .padding(.horizontal, 16).frame(minHeight: 52)
                .background(Pal.soft, in: .rect(cornerRadius: 16)).overlay(RoundedRectangle(cornerRadius: 16).stroke(focused ? Pal.ink : Pal.rule))
            if let error { Text(error).font(.footnote).foregroundStyle(Pal.failed) }
            Button { add() } label: { Label(working ? "Adding…" : "Add to list", systemImage: "plus") }
                .buttonStyle(DarkPill(wide: true))
                .disabled(working || line.trimmingCharacters(in: .whitespaces).isEmpty)
        }
        .padding(20)
        .presentationDetents([.height(300)])
        .presentationBackground(Pal.card)
        .onAppear { focused = true }
    }
    private func add() {
        let l = line.trimmingCharacters(in: .whitespaces)
        guard !l.isEmpty, !working else { return }
        error = nil; working = true
        Task {
            defer { working = false }
            do { try await model.addSpoken(l); dismiss() } catch { self.error = error.localizedDescription }
        }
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

    var image: UIImage? { item.photoIds.lazy.compactMap { model.image($0) }.first }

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
                                    Rectangle().stroke(Pal.cloud, lineWidth: 2)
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
                            .clipShape(.rect(cornerRadius: 16))
                    }
                    HStack(alignment: .top, spacing: 16) {
                        VStack(spacing: 4) {
                            if let c = crop { Image(uiImage: c).resizable().scaledToFit().frame(width: 110, height: 110).background(Pal.soft).clipShape(.rect(cornerRadius: 12)) }
                            Text("Only this leaves your iPhone").font(.caption.bold()).foregroundStyle(Pal.cloud)
                        }
                        VStack(alignment: .leading, spacing: 8) {
                            if !printed.isEmpty {
                                HStack(spacing: 6) { SourceTag(source: .onDevice); Text("“\(printed)”").font(.subheadline) }
                            }
                            Button(sending ? "Searching shops…" : "Find it") { send() }
                                .buttonStyle(DarkPill()).disabled(sending || rect.width < 0.05)
                            if !status.isEmpty { Text(status).font(.subheadline.bold()) }
                        }
                    }
                    if let r = result {
                        HowMatched(thinking: r.thinking)
                        ForEach(r.candidates) { c in
                            VStack(alignment: .leading, spacing: 8) {
                                HStack(alignment: .firstTextBaseline) {
                                    if let u = URL(string: c.url), !c.url.isEmpty {
                                        Link(c.name.isEmpty ? item.name : c.name, destination: u).font(.body.bold()).foregroundStyle(Pal.ink).underline(color: Pal.cloud)
                                    } else {
                                        Text(c.name.isEmpty ? item.name : c.name).font(.body.bold())
                                    }
                                    Spacer()
                                    Text(usd(c.usd)).bold().monospacedDigit()
                                }
                                HStack(spacing: 6) { SourceTag(source: r.source); if r.pageRead(c) { Tag(text: "Shop page read") } }
                                if !c.why.isEmpty { Text(c.why).font(.subheadline).foregroundStyle(Pal.ink2) }
                                HStack {
                                    Button("This one") { choose(c, .exact, r) }.buttonStyle(SoftPill(selected: true))
                                    Button("Close enough") { choose(c, .close, r) }.buttonStyle(SoftPill())
                                }
                            }
                            .padding(12)
                            .background(Pal.soft, in: .rect(cornerRadius: 18))
                        }
                        HStack { Spacer(); Button("None of these") { dismiss() }.foregroundStyle(Pal.ink2) }
                    }
                }
                .padding()
            }
            .background(Pal.card)
            .navigationTitle(cap(item.name))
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
            let text = await model.readLabel(c)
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

/// Gemini's own thought summary: how it searched and compared. Collapsed, plain text, only when one came back.
struct HowMatched: View {
    let thinking: String?
    var body: some View {
        if let t = thinking {
            DisclosureGroup {
                Text(t).font(.subheadline).foregroundStyle(Pal.ink2).frame(maxWidth: .infinity, alignment: .leading).padding(.top, 8)
            } label: {
                Text("How it matched").font(.subheadline.bold()).foregroundStyle(Pal.ink)
            }
            .tint(Pal.ink)
        }
    }
}
