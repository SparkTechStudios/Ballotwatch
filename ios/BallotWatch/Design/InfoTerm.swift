import SwiftUI

/// The ⓘ after a word a reader may not know. Tapping it opens the word's
/// plain-English definition in a small bubble (a popover, kept a popover on
/// iPhone). Definitions come from `Glossary` (the website's glossary).
///
/// Never put one inside a NavigationLink or Button label: the tap would go to
/// the link. Put it beside the link instead. After a sentence, which can break
/// into lines, use `InfoPhrase`.
struct InfoTerm: View {
    let id: String
    @Environment(\.theme) private var theme
    @Environment(\.onSky) private var onSky
    @ScaledMetric(relativeTo: .footnote) private var glyph: CGFloat = 13
    @State private var open = false

    init(_ id: String) { self.id = id }

    var body: some View {
        if let entry = Glossary.entry(id) {
            Button { open.toggle() } label: {
                Image(systemName: "info.circle")
                    .font(.system(size: glyph, weight: .regular))
                    .foregroundStyle(onSky ? .white.opacity(open ? 1 : 0.8) : open ? theme.accent : theme.ink3)
                    // 44pt to hit around a 13pt glyph, without moving the line.
                    .frame(width: glyph + 9, height: glyph + 9)
                    .contentShape(Rectangle().inset(by: -11))
            }
            .buttonStyle(.plain)
            .accessibilityLabel("What does \u{201C}\(entry.term)\u{201D} mean?")
            .accessibilityIdentifier("info-\(id)")
            .definition(entry, isPresented: $open)
        }
    }
}

/// A sentence with its ⓘ right behind the last word, however the lines break.
/// All of it opens the definition.
struct InfoPhrase: View {
    let text: String
    let term: String
    @Environment(\.theme) private var theme
    @Environment(\.onSky) private var onSky
    @State private var open = false

    init(_ text: String, term: String) {
        self.text = text
        self.term = term
    }

    var body: some View {
        if let entry = Glossary.entry(term) {
            Button { open.toggle() } label: {
                (Text(text + "\u{00A0}")
                    + Text(Image(systemName: "info.circle")).font(.footnote)
                        .foregroundColor(onSky ? .white.opacity(open ? 1 : 0.8) : open ? theme.accent : theme.ink3))
                    .contentShape(Rectangle().inset(by: -10))
            }
            .buttonStyle(.plain)
            .accessibilityLabel(text)
            .accessibilityHint("Explains \u{201C}\(entry.term)\u{201D}")
            .accessibilityIdentifier("info-\(term)")
            .definition(entry, isPresented: $open)
        } else {
            Text(text)
        }
    }
}

private extension View {
    func definition(_ entry: Glossary.Entry, isPresented: Binding<Bool>) -> some View {
        popover(isPresented: isPresented) { Definition(entry: entry) }
    }
}

private struct Definition: View {
    let entry: Glossary.Entry
    @Environment(\.theme) private var theme

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 6) {
                Text(entry.term).plainType(.row).foregroundStyle(theme.ink)
                Text(entry.def).plainType(.secondary).foregroundStyle(theme.ink2)
            }
            .multilineTextAlignment(.leading)
            .fixedSize(horizontal: false, vertical: true)
            .padding(20)
            .frame(width: 300, alignment: .leading)
            .accessibilityElement(children: .combine)
        }
        // Only the largest text is taller than the page.
        .scrollBounceBehavior(.basedOnSize)
        .environment(\.onSky, false)
        .presentationBackground(theme.surface)
        .presentationCompactAdaptation(.popover)
    }
}
