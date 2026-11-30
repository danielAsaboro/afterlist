import SwiftUI

/// The household and policy the list is for. No account: it lives in this iPhone's saved state only.
struct ProfileView: View {
    @Environment(AppModel.self) private var model
    @State private var limitText = ""

    var body: some View {
        @Bindable var model = model
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Label(Terms.keptOnDevice, systemImage: "iphone").font(.subheadline).foregroundStyle(Pal.ink2)
                PolicyCard()
                SectionLabel(text: "Household").padding(.top, 12)
                VStack(spacing: 12) {
                    Field(label: "Household name", text: $model.household)
                    Field(label: "Insurer", text: $model.insurer)
                    Field(label: "Policy number", text: $model.policyNumber)
                }
                .padding(16).card()
                SectionLabel(text: "Policy").padding(.top, 12)
                VStack(alignment: .leading, spacing: 12) {
                    HStack(alignment: .bottom, spacing: 8) { Field(label: "\(Terms.contentsLimit) ($)", text: $limitText, numeric: true); InfoButton(key: .limit).foregroundStyle(Pal.ink2).padding(.bottom, 12) }
                    // The ⓘ sits beside the switch, not in its label, so VoiceOver reaches it as its own button.
                    HStack(spacing: 6) {
                        Text("California total loss").accessibilityHidden(true)
                        InfoButton(key: .california).foregroundStyle(Pal.ink2)
                        Spacer()
                        Toggle("California total loss", isOn: $model.californiaTotalLoss).labelsHidden().tint(Pal.ink)
                    }
                    .frame(minHeight: 44)
                    if model.californiaTotalLoss {
                        HStack { Text("Paid without a list").foregroundStyle(Pal.ink2); Spacer(); Text(usd(model.policyResult.advance)).fontWeight(.semibold) }
                    }
                }
                .padding(16).card()
            }
            .padding(20)
        }
        .background(Pal.page)
        .navigationTitle("Profile")
        .scrollDismissesKeyboard(.interactively)
        .onAppear { limitText = groupDigits(String(Int(model.limit))) }
        .onChange(of: limitText) { _, v in
            let g = groupDigits(v)
            if g != v { limitText = g; return }
            model.limit = Double(v.filter(\.isNumber)) ?? 0; model.save()
        }
        .onChange(of: model.household) { model.save() }
        .onChange(of: model.insurer) { model.save() }
        .onChange(of: model.policyNumber) { model.save() }
        .onChange(of: model.californiaTotalLoss) { model.save() }
    }
}

/// The policy as a card: number, limit, household and insurer.
private struct PolicyCard: View {
    @Environment(AppModel.self) private var model
    var body: some View {
        let initials = model.household.split(separator: " ").filter { $0.first?.isLetter == true }.prefix(2).map { String($0.prefix(1)).uppercased() }.joined()
        VStack(alignment: .leading) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 2) {
                    Text("Policy").font(.footnote).opacity(0.85)
                    Text(model.policyNumber.isEmpty ? "—" : model.policyNumber).font(.title3.bold()).lineLimit(1)
                }
                Spacer()
                VStack(alignment: .trailing, spacing: 2) {
                    Text(Terms.contentsLimit).font(.footnote).opacity(0.85)
                    Text(usd(model.limit)).font(.headline)
                }
            }
            Spacer()
            HStack(spacing: 14) {
                Group {
                    if initials.isEmpty { Image(systemName: "person") } else { Text(initials) }
                }
                .font(.headline).frame(width: 52, height: 52)
                .background(.white.opacity(0.25), in: .circle).overlay(Circle().stroke(.white.opacity(0.6), lineWidth: 1.5))
                VStack(alignment: .leading, spacing: 2) {
                    Text(model.household.isEmpty ? "Your household" : model.household).font(.headline).lineLimit(1)
                    if !model.insurer.isEmpty { Text(model.insurer).font(.footnote).opacity(0.9).lineLimit(1) }
                }
            }
        }
        .foregroundStyle(.white)
        .padding(20)
        .frame(height: 196)
        .background { Warm() }
        .clipShape(.rect(cornerRadius: 28))
        .shadow(color: Color(Pal.hex(0xD04A18)).opacity(0.28), radius: 16, y: 10)
        .accessibilityElement(children: .combine)
    }
}
