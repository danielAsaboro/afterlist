import SwiftUI

/// The words a shop search is for; the sheet opens for them.
struct ShopWords: Identifiable, Hashable { var words: String; var id: String { words } }

/// "3 items match “piano”" under the field and for VoiceOver.
func matchText(_ n: Int, _ query: String) -> String {
    let q = query.trimmingCharacters(in: .whitespacesAndNewlines)
    if q.isEmpty { return "" }
    return n > 0 ? "\(plural(n, "item")) match “\(q)”" : "Nothing on your list matches “\(q)”"
}

/// Search your items: typed, or spoken and turned into words on this iPhone. Matching is on this iPhone too.
struct SearchField: View {
    @Environment(AppModel.self) private var model
    @Environment(Listener.self) private var listener
    /// How many items match now, for the line under the field and the announcement.
    let count: Int
    @FocusState private var focused: Bool
    @State private var announced = ""

    var body: some View {
        @Bindable var model = model
        VStack(alignment: .leading, spacing: 8) {
            HStack(spacing: 10) {
                HStack(spacing: 10) {
                    Image(systemName: "magnifyingglass").foregroundStyle(Pal.ink2).accessibilityHidden(true)
                    TextField("Search your items", text: $model.query)
                        .focused($focused)
                        .submitLabel(.search)
                        .autocorrectionDisabled()
                        .textInputAutocapitalization(.never)
                        .onSubmit { focused = false }
                        .accessibilityLabel("Search your items")
                    if !model.query.isEmpty {
                        Button { model.query = "" } label: { Image(systemName: "xmark.circle.fill").foregroundStyle(Pal.ink2) }
                            .buttonStyle(.plain).accessibilityLabel("Clear search")
                    }
                }
                .padding(.horizontal, 16).frame(minHeight: 52)
                .background(Pal.card, in: .rect(cornerRadius: 16))
                .overlay(RoundedRectangle(cornerRadius: 16).stroke(focused ? Pal.ink : Pal.rule))
                if listener.available {
                    Button {
                        listener.toggle { text in model.query = text }
                    } label: {
                        Image(systemName: listener.listening ? "mic.fill" : "mic").font(.title3)
                            .foregroundStyle(listener.listening ? Pal.page : Pal.ink)
                            .frame(width: 52, height: 52)
                            .background(listener.listening ? Pal.ink : Pal.card, in: .circle)
                            .overlay(Circle().stroke(listener.listening ? Pal.ink : Pal.rule))
                    }
                    .buttonStyle(.plain)
                    .accessibilityLabel("Speak to search")
                    .accessibilityValue(listener.listening ? "Listening" : "")
                }
            }
            let line = matchText(count, model.query)
            if !line.isEmpty { Text(line).font(.footnote).foregroundStyle(Pal.ink2).accessibilityHidden(true) }
            if let p = listener.problem { Text(p).font(.footnote).foregroundStyle(Pal.ink2) }
        }
        // Announced after a pause in typing, not on every key.
        .task(id: "\(model.query)|\(count)") {
            try? await Task.sleep(for: .milliseconds(700))
            guard !Task.isCancelled else { return }
            let t = matchText(count, model.query)
            if !t.isEmpty && t != announced { announced = t; AccessibilityNotification.Announcement(t).post() }
        }
    }
}

/// Home's search: up to five matches from the list, then See all, then search shops.
struct HomeSearch: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        let hits = model.query.trimmingCharacters(in: .whitespaces).isEmpty ? [] : Search.searchItems(model.query, model.view)
        VStack(alignment: .leading, spacing: 12) {
            SearchField(count: hits.count)
            ForEach(Array(hits.prefix(5)), id: \.item.key) { h in HitRow(item: h.item) }
            if hits.count > 5 {
                NavigationLink(value: Route.items(nil)) { Text("See all \(hits.count) matches").font(.subheadline.weight(.semibold)).foregroundStyle(Pal.ink) }
            }
            ShopsButton()
        }
    }
}

/// One search result: where it is, and a link to the photo it was seen in (or its room).
struct HitRow: View {
    @Environment(AppModel.self) private var model
    let item: Item
    var body: some View {
        let photo = model.photos.first { item.photoIds.contains($0.id) }
        let whereText = photo != nil ? plural(item.photoIds.count, "photo")
            : item.origin == .spoken ? "from memory" : item.origin == .shared ? "from \(item.devices.joined(separator: ", "))" : "no photo here"
        NavigationLink(value: photo.map { Route.photo($0.id) } ?? Route.items(item.room)) {
            HStack(spacing: 14) {
                if let photo { Thumb(id: photo.id, size: 56, radius: 14) } else {
                    Image(systemName: item.origin == .spoken ? "pencil" : "list.bullet").font(.title3).foregroundStyle(Pal.ink2)
                        .frame(width: 56, height: 56).background(Pal.soft, in: .rect(cornerRadius: 14))
                }
                VStack(alignment: .leading, spacing: 6) {
                    Text(item.count > 1 ? "\(cap(item.name)) ×\(item.count)" : cap(item.name)).font(.headline).foregroundStyle(Pal.ink).lineLimit(1)
                    HStack(spacing: 6) {
                        Tag(text: item.room.title)
                        Text(item.decision == .reject ? "Not ours" : whereText).font(.footnote).foregroundStyle(Pal.ink2).lineLimit(1)
                    }
                }
                Spacer(minLength: 0)
                Image(systemName: "chevron.right").foregroundStyle(Pal.ink2).padding(.trailing, 8)
            }
            .padding(8).card(22)
        }
        .buttonStyle(.plain)
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("\(item.name), \(item.room.title) · \(whereText)\(item.decision == .reject ? ", marked not ours" : ""). Open \(photo != nil ? "photo" : "room")")
        .accessibilityAddTraits(.isButton)
    }
}

/// Search shops for the owner's words: opens a sheet that shows the words before anything is sent.
struct ShopsButton: View {
    @Environment(AppModel.self) private var model
    @Environment(Nav.self) private var nav
    var body: some View {
        let words = Search.shopWords(model.query)
        if words.isEmpty {
            EmptyView()
        } else if !Cloud.configured {
            Text("Cloud not configured: searching shops is off.").font(.footnote).foregroundStyle(Pal.ink2)
        } else {
            Button { nav.shopping = ShopWords(words: words) } label: {
                HStack(spacing: 14) {
                    Image(systemName: "cloud").foregroundStyle(Pal.ink2)
                    Text("Search shops for “\(words)”…").font(.body.weight(.medium)).foregroundStyle(Pal.ink).lineLimit(2).multilineTextAlignment(.leading)
                    Spacer(minLength: 0)
                    Image(systemName: "chevron.right").foregroundStyle(Pal.ink2)
                }
                .padding(16).card(24)
            }
            .buttonStyle(.plain)
        }
    }
}

/// Shows exactly what leaves (the words), who it goes to, and which item the price is for; sends only on Search shops.
struct ShopSheet: View {
    @Environment(AppModel.self) private var model
    @Environment(\.dismiss) private var dismiss
    let words: String
    @State private var targets: [Item] = []
    /// Index into `targets`; -1 is a new item.
    @State private var pick = -1
    @State private var status = ""
    @State private var sending = false
    @State private var live = ""
    @State private var result: Cloud.Identified?

    var body: some View {
        let pq = Search.parseQuery(words)
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("Only these words leave your device, to Google Search (Firebase AI Logic, Gemini):").font(.subheadline).foregroundStyle(Pal.ink2)
                        Text("“\(words)”").font(.title3.weight(.semibold)).foregroundStyle(Pal.ink)
                    }
                    .padding(16).frame(maxWidth: .infinity, alignment: .leading).background(Pal.soft, in: .rect(cornerRadius: 18))
                    HStack {
                        Text("Price for").font(.subheadline).foregroundStyle(Pal.ink2)
                        Spacer()
                        Picker("Price for", selection: $pick) {
                            ForEach(Array(targets.enumerated()), id: \.offset) { n, t in Text("\(cap(t.name)) · \(t.room.title)").tag(n) }
                            Text("New item: \(Search.labelFrom(words)) · \((pq.room ?? .other).title)").tag(-1)
                        }
                        .pickerStyle(.menu).tint(Pal.ink)
                    }
                    if result == nil {
                        Button(sending ? "Searching shops…" : "Search shops") { send() }
                            .buttonStyle(DarkPill(wide: true)).disabled(sending)
                    }
                    if !status.isEmpty { Text(status).font(.subheadline.bold()).foregroundStyle(Pal.ink) }
                    if sending { HowMatchedLive(text: live) }
                    if let r = result {
                        HowMatched(thinking: r.thinking)
                        ForEach(r.candidates) { c in candidate(c, r) }
                        SearchSuggestion(html: r.searchHtml)
                        HStack { Spacer(); Button("None of these") { dismiss() }.foregroundStyle(Pal.ink2) }
                    }
                }
                .padding(20)
            }
            .sheetChrome("Search shops") { dismiss() }
        }
        .onAppear {
            targets = Array(Search.searchItems(words, model.view).filter { $0.item.decision != .reject }.prefix(5).map(\.item))
            pick = targets.isEmpty ? -1 : 0
        }
    }

    @ViewBuilder private func candidate(_ c: Candidate, _ r: Cloud.Identified) -> some View {
        let name = c.name.isEmpty ? words : c.name
        VStack(alignment: .leading, spacing: 8) {
            HStack(alignment: .firstTextBaseline) {
                if let u = URL(string: c.url), !c.url.isEmpty {
                    Link(name, destination: u).font(.body.bold()).foregroundStyle(Pal.ink).underline(color: Pal.cloud)
                } else {
                    Text(name).font(.body.bold())
                }
                Spacer()
                Text(usd(c.usd)).bold().monospacedDigit()
            }
            HStack(spacing: 6) { SourceTag(source: r.source); if r.pageRead(c) { Tag(text: "Shop page read") } }
            if !c.why.isEmpty { Text(c.why).font(.subheadline).foregroundStyle(Pal.ink2) }
            HStack {
                Button("This one") { choose(c, .exact, r) }.buttonStyle(SoftPill(selected: true))
                    .accessibilityLabel("This one: \(name), \(usd(c.usd))")
                Button("Close enough") { choose(c, .close, r) }.buttonStyle(SoftPill())
                    .accessibilityLabel("Close enough: \(name), \(usd(c.usd))")
            }
        }
        .padding(12)
        .background(Pal.soft, in: .rect(cornerRadius: 18))
    }

    private func send() {
        guard !sending else { return }
        sending = true
        status = "Searching shops…"
        live = ""
        Task {
            defer { sending = false }
            do {
                let r = try await model.searchShops(words) { live = $0 }
                result = r
                status = "\(r.candidates.count) \(r.candidates.count == 1 ? "match" : "matches") found in the cloud."
            } catch {
                status = "Nothing found: \(error.localizedDescription)"
            }
        }
    }

    private func choose(_ c: Candidate, _ match: Price.Match, _ r: Cloud.Identified) {
        let key = targets.indices.contains(pick) ? targets[pick].key : nil
        let name = model.chooseShop(key, words: words, c, match, from: r)
        AccessibilityNotification.Announcement("\(cap(name)): \(c.name.isEmpty ? name : c.name) at \(usd(c.usd))").post()
        dismiss()
    }
}
