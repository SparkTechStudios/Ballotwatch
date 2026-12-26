import SwiftUI

/// Every term the app marks with an ⓘ, in plain English, for a reader with no
/// background in politics or government. The app's copy of the website's
/// /glossary page: "Congress in one minute", then the terms by group.
struct GlossaryScreen: View {
    @Environment(\.theme) private var theme

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 48) {
                VStack(alignment: .leading, spacing: 14) {
                    Text("Congress, In Plain English").plainType(.title).accessibilityAddTraits(.isHeader)
                    Text("Anywhere you see an \u{24D8}, tap it for the same explanation.").plainType(.body).foregroundStyle(theme.ink2)
                }
                section("Congress In One Minute", Glossary.primer.map { ($0.title, $0.body) })
                ForEach(Glossary.groups) { group in
                    section(group.title.capitalized, Glossary.entries(in: group.id).map { ($0.entry.term, $0.entry.def) })
                }
            }
            .frame(maxWidth: 760, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Space.lg)
            .padding(.bottom, Space.xl)
        }
        .foregroundStyle(theme.ink)
        .background(theme.surface)
        .navigationBarTitleDisplayMode(.inline)
    }

    private func section(_ title: String, _ entries: [(name: String, text: String)]) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            SectionTitle(title)
            ForEach(entries, id: \.name) { entry in
                VStack(alignment: .leading, spacing: 4) {
                    Text(entry.name).plainType(.row)
                    Text(entry.text).plainType(.body).foregroundStyle(theme.ink2)
                }
                .accessibilityElement(children: .combine)
            }
        }
    }
}
