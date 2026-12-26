import SwiftUI

// What every page shares: the ground, a section's heading, the brand.

enum Brand {
    /// Mirrors `BRAND.name` in src/config/brand.js.
    static let name = "BallotWatch"
}

/// The Capitol mark, in the accent.
struct BrandMark: View {
    var width: CGFloat = 88
    @Environment(\.theme) private var theme

    var body: some View {
        Image("CapitolMark")
            .renderingMode(.template)
            .resizable()
            .aspectRatio(200 / 110, contentMode: .fit)
            .frame(width: width)
            .foregroundStyle(theme.accent)
            .accessibilityHidden(true)
    }
}

/// A section's heading, with an optional ⓘ, how many there are, and one line under it.
struct SectionTitle: View {
    let title: String
    var line: String?
    var term: String?
    var count: Int?
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var size

    init(_ title: String, line: String? = nil, term: String? = nil, count: Int? = nil) {
        self.title = title
        self.line = line
        self.term = term
        self.count = count
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            if let term, size.isAccessibilitySize {
                // Large text breaks the heading into lines.
                InfoPhrase(title, term: term).plainType(.heading).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
            } else {
                HStack(alignment: .firstTextBaseline, spacing: 2) {
                    // The number stays behind the last word, however the lines break.
                    (Text(title) + Text(count.map { "\u{00A0}\($0)" } ?? "").foregroundColor(theme.ink3))
                        .plainType(.heading).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
                    if let term { InfoTerm(term) }
                }
            }
            if let line { Text(line).plainType(.body).foregroundStyle(theme.ink2) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

extension View {
    /// Plain ground, edge to edge.
    func pageGround() -> some View { modifier(PageGround()) }

    /// On a tab's or a sheet's navigation stack: what stands in the bar, the way
    /// back included, is ink, and white over the sky. Pages and sheets set the
    /// accent for themselves.
    func inkBar() -> some View { modifier(InkBar()) }

    /// A tab's first page: a native large title that shrinks into the bar.
    func tabRoot(_ title: String) -> some View { modifier(TabRoot(title: title)) }

    /// The reading column: the page's gutter, and no wider than a book's page.
    /// On an iPad a tab's `title` stands at its head, because the system's large
    /// title would hang beside it.
    func column(_ title: String? = nil) -> some View { modifier(Column(title: title)) }

    /// Runs `act` once a new Congress has been sworn in, also when the page was
    /// in the background or under another one at that moment.
    func onNewCongress(_ act: @escaping () async -> Void) -> some View { modifier(OnNewCongress(act: act)) }

    /// How every sheet opens.
    func sheetGround(_ detents: Set<PresentationDetent> = [.medium, .large]) -> some View {
        modifier(SheetGround(detents: detents))
    }
}

private struct OnNewCongress: ViewModifier {
    let act: () async -> Void
    @State private var congress = CongressAPI.currentCongress
    @Environment(\.scenePhase) private var phase

    func body(content: Content) -> some View {
        content.task(id: phase) {
            guard phase == .active else { return }
            while !Task.isCancelled {
                if congress != CongressAPI.currentCongress {
                    congress = CongressAPI.currentCongress
                    Task { await act() } // its own, so that leaving the page does not cut it short
                }
                try? await Task.sleep(for: .seconds(max(1, CongressAPI.nextNoon(after: Date()).timeIntervalSinceNow)))
            }
        }
    }
}

private struct TabRoot: ViewModifier {
    let title: String
    @Environment(\.horizontalSizeClass) private var width

    @ViewBuilder func body(content: Content) -> some View {
        if width == .regular {
            content.navigationTitle(title).navigationBarTitleDisplayMode(.inline)
                .toolbar { ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1).accessibilityHidden(true) } }
        } else {
            content.navigationTitle(title).navigationBarTitleDisplayMode(.large)
        }
    }
}

private struct Column: ViewModifier {
    let title: String?
    @Environment(\.horizontalSizeClass) private var width

    func body(content: Content) -> some View {
        VStack(alignment: .leading, spacing: 12) {
            if let title, width == .regular { Text(title).plainType(.display).accessibilityAddTraits(.isHeader) }
            content
        }
        .frame(maxWidth: 760, alignment: .leading)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, Space.gutter)
    }
}

private struct InkBar: ViewModifier {
    @Environment(\.skyClock) private var clock

    func body(content: Content) -> some View {
        if #available(iOS 26.0, macCatalyst 26.0, *) {
            content.tint(.primary)
        } else {
            // An older bar does not turn its controls white by itself.
            content.tint(clock?.overSky == true ? .white : .primary)
        }
    }
}

private struct PageGround: ViewModifier {
    @Environment(\.theme) private var theme

    func body(content: Content) -> some View {
        content
            .foregroundStyle(theme.ink)
            .tint(theme.accent)
            .background(theme.bg.ignoresSafeArea())
            .scrollContentBackground(.hidden)
    }
}

private struct SheetGround: ViewModifier {
    let detents: Set<PresentationDetent>
    @Environment(\.theme) private var theme

    func body(content: Content) -> some View {
        content
            .foregroundStyle(theme.ink)
            .tint(theme.accent)
            .presentationDetents(detents)
            .presentationDragIndicator(.visible)
            .presentationBackground(theme.surface)
            .presentationCornerRadius(Radius.sheet)
    }
}

/// The menu that narrows a list, in the bar beside the account. What stands in a
/// bar has the bar's own colour: ink, and white over the sky.
struct FilterMenu<Content: View>: View {
    let narrowed: Bool
    @ViewBuilder var content: Content

    var body: some View {
        Menu { content } label: {
            Image(systemName: narrowed ? "line.3.horizontal.decrease.circle.fill" : "line.3.horizontal.decrease")
        }
    }
}

/// Shares a page of the website, from the bar.
struct ShareButton: View {
    let url: URL

    var body: some View {
        // Its own colour: in a sheet the sheet's ink would reach into the bar.
        ShareLink(item: url) { Image(systemName: "square.and.arrow.up").foregroundStyle(.tint) }.inkBar().accessibilityLabel("Share")
    }
}

/// A short explanation in a sheet.
struct InfoPanel<Content: View>: View {
    let title: String
    @ViewBuilder var content: Content
    @Environment(\.theme) private var theme

    init(_ title: String, @ViewBuilder content: () -> Content) {
        self.title = title
        self.content = content()
    }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 20) {
                Text(title).plainType(.title).accessibilityAddTraits(.isHeader)
                VStack(alignment: .leading, spacing: 16) { content }.plainType(.body).foregroundStyle(theme.ink2)
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Space.lg)
            .padding(.top, 40)
            .padding(.bottom, Space.lg)
        }
        .sheetGround()
    }
}

/// Two facts on one line, or under each other when the line is too short.
struct AdaptivePair<Leading: View, Trailing: View>: View {
    @ViewBuilder var leading: Leading
    @ViewBuilder var trailing: Trailing
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        ViewThatFits(in: .horizontal) {
            if !size.isAccessibilitySize {
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    leading.fixedSize()
                    Spacer(minLength: 0)
                    trailing.fixedSize()
                }
            }
            VStack(alignment: .leading, spacing: 2) {
                leading
                trailing
            }
        }
    }
}

/// Three figures side by side; each explains itself when it is tapped.
struct FactRow: View {
    struct Fact: Identifiable {
        let value: String
        let label: String
        let action: () -> Void
        var id: String { label }
    }

    let facts: [Fact]
    @Environment(\.dynamicTypeSize) private var size
    @Environment(\.theme) private var theme

    var body: some View {
        let layout = size.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 24))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 16))
        layout {
            ForEach(facts) { fact in
                Button(action: fact.action) {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(fact.value).plainType(.figure).foregroundStyle(theme.ink)
                        Text(fact.label).plainType(.secondary).foregroundStyle(theme.ink2)
                    }
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .accessibilityElement(children: .combine)
                }
                .buttonStyle(RowButtonStyle())
            }
        }
    }
}

/// A member's votes on one bill: what it was, what it does, and the answer as
/// large as the title. Several votes on a bill in one day share its title.
struct VoteBlock: View {
    struct Line: Identifiable {
        let id: String
        /// "Yes", "No", or the person named.
        let answer: String
        /// "Voted Yes", for VoiceOver.
        let spoken: String
        var date: String?
        var result: String?
        let open: () -> Void

        var detail: String { [date, result].compactMap { $0 }.joined(separator: " · ") }
    }

    let title: String
    let first: Line
    var additional: [Line] = []
    var gist: String?
    var loadingGist = false
    @Environment(\.dynamicTypeSize) private var size
    @Environment(\.theme) private var theme

    var body: some View {
        if additional.isEmpty {
            button(first) {
                let layout = size.isAccessibilitySize || first.answer.count > 7
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 8))
                    : AnyLayout(HStackLayout(alignment: .top, spacing: 20))
                layout {
                    VStack(alignment: .leading, spacing: 6) { name; detail(first); description }
                        .frame(maxWidth: .infinity, alignment: .leading)
                    answer(first)
                }
            }
        } else {
            VStack(alignment: .leading, spacing: 10) {
                // The first line supplies the equivalent VoiceOver action.
                button(first) { VStack(alignment: .leading, spacing: 6) { name; description } }.accessibilityHidden(true)
                ForEach([first] + additional) { line in
                    button(line) {
                        HStack(alignment: .firstTextBaseline, spacing: 20) {
                            detail(line).frame(maxWidth: .infinity, alignment: .leading)
                            Text(line.answer).font(Typo.label(19)).foregroundStyle(theme.ink)
                        }
                        .padding(.vertical, 6)
                    }
                }
            }
        }
    }

    private var name: some View {
        Text(title).plainType(.row).foregroundStyle(theme.ink).lineLimit(4)
    }

    @ViewBuilder private func detail(_ line: Line) -> some View {
        if !line.detail.isEmpty { Text(line.detail).plainType(.secondary).foregroundStyle(theme.ink2) }
    }

    @ViewBuilder private func answer(_ line: Line) -> some View {
        if line.answer.count <= 3 {
            Text(line.answer).plainType(.figure).foregroundStyle(theme.ink)
        } else {
            Text(line.answer).plainType(.row).foregroundStyle(theme.ink)
        }
    }

    @ViewBuilder private var description: some View {
        if let gist {
            Text(gist).plainType(.secondary).foregroundStyle(theme.ink2).lineLimit(3)
        } else if loadingGist {
            Skeleton { Text("What this bill would do").plainType(.secondary) }
        }
    }

    private func button<Content: View>(_ line: Line, @ViewBuilder label: () -> Content) -> some View {
        Button(action: line.open) {
            label().multilineTextAlignment(.leading).frame(maxWidth: .infinity, alignment: .leading)
        }
        .buttonStyle(RowButtonStyle())
        .accessibilityLabel([title, line.spoken, line.detail].filter { !$0.isEmpty }.joined(separator: ", "))
        .accessibilityValue(line.id == first.id ? gist ?? "" : "")
        .accessibilityIdentifier("profileVote")
    }
}
