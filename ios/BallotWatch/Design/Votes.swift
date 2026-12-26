import SwiftUI

// A vote, told as the website tells it: the two counts, who stood on each
// side, and how it ended. Yes and No are ink; only the result has a colour.

extension VotePosition {
    /// What the app says (`sayPosition` in shared/voteWords.js).
    var said: String {
        switch self {
        case .yea: "Yes"
        case .nay: "No"
        case .present: "Present"
        case .notVoting: "Not voting"
        case .candidate: "By name"
        case .unknown: "Not recorded"
        }
    }
}

/// How the parties split, in words: "46 Republicans, 24 Democrats, 1 independent".
enum PartySplit {
    struct Count: Identifiable, Equatable {
        let party: Party
        let yes: Int
        let no: Int
        var id: Party { party }

        fileprivate func words(_ count: Int) -> String {
            let one: String
            switch party {
            case .republican: one = "Republican"
            case .democrat: one = "Democrat"
            case .independent: one = "independent"
            case .unknown: return "\(count) without a party on file"
            }
            return "\(count) \(one)\(count == 1 ? "" : "s")"
        }
    }

    /// One side, the largest group first.
    static func line(_ counts: [Count], _ side: KeyPath<Count, Int>) -> String {
        counts.enumerated()
            .filter { $0.element[keyPath: side] > 0 }
            .sorted { a, b in
                let (x, y) = (a.element[keyPath: side], b.element[keyPath: side])
                return x == y ? a.offset < b.offset : x > y
            }
            .map { $0.element.words($0.element[keyPath: side]) }
            .joined(separator: ", ")
    }
}

/// "71 Yes", as large as the page allows, with who they were under it.
struct VoteCount: View {
    let count: Int
    let word: String
    let term: String
    let who: String
    let size: CGFloat
    /// One of the two counts explains what a party split is.
    var explainsSplit = false
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            HStack(alignment: .lastTextBaseline, spacing: size * 0.09) {
                Text(String(count))
                    .font(Typo.count(size))
                    .tight(size * -0.07)
                    .lineLimit(1)
                    .padding(.vertical, size * -0.13)
                HStack(alignment: .firstTextBaseline, spacing: 2) {
                    Text(word).font(Typo.count(max(30, size * 0.21))).tight(-1.5)
                    InfoTerm(term)
                }
            }
            .foregroundStyle(theme.ink)
            .accessibilityElement(children: .combine)
            if !who.isEmpty {
                Group {
                    if explainsSplit { InfoPhrase(who, term: "partySplit") } else { Text(who) }
                }
                .plainType(.body)
                .foregroundStyle(theme.ink2)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// The count as one bar: yes in the accent, no in ink.
struct VoteBar: View {
    let yes: Int
    let no: Int
    var height: CGFloat = 14
    @Environment(\.theme) private var theme

    var body: some View {
        GeometryReader { geo in
            let total = CGFloat(max(yes + no, 1))
            let gap: CGFloat = yes > 0 && no > 0 ? 4 : 0
            HStack(spacing: gap) {
                if yes > 0 { Capsule().fill(theme.accent).frame(width: (geo.size.width - gap) * CGFloat(yes) / total) }
                if no > 0 { Capsule().fill(theme.ink) }
            }
        }
        .frame(height: height)
        .background(yes + no == 0 ? theme.dim : .clear, in: Capsule())
        .accessibilityHidden(true)
    }
}

/// The same facts in little room: on a bill, and on one member's vote.
struct VoteSplit: View {
    let yes: Int
    let no: Int
    let counts: [PartySplit.Count]
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        let layout = size.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 20))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 20))
        VStack(alignment: .leading, spacing: 18) {
            layout {
                side(yes, "Yes", PartySplit.line(counts, \.yes))
                side(no, "No", PartySplit.line(counts, \.no))
            }
            VoteBar(yes: yes, no: no, height: 12)
        }
        .accessibilityElement(children: .combine)
    }

    private func side(_ count: Int, _ word: String, _ who: String) -> some View {
        VStack(alignment: .leading, spacing: 6) {
            Text("\(count) \(word)").plainType(.figure).foregroundStyle(theme.ink)
            if !who.isEmpty { Text(who).plainType(.secondary).foregroundStyle(theme.ink2) }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

/// How a vote ended. The only word in a vote with a colour.
struct ResultWord: View {
    let result: String
    @Environment(\.theme) private var theme

    init(_ result: String) { self.result = result }

    var body: some View { Text(result).foregroundStyle(FloorWeb.resultColor(result, theme)) }
}

// MARK: - Crowd

/// One side of a Senate vote as a crowd (`VoteCrowd.jsx`): every senator is one
/// portrait of one size, so the group is the count. The list under it names
/// everybody, which is what VoiceOver reads.
struct VoteCrowd: View {
    let members: [Politician]
    /// Portraits in the longer and the shorter rows.
    var rows = (7, 6)
    let open: (Politician) -> Void
    @State private var width: CGFloat = 0
    @State private var risen = false
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    private var cell: CGFloat { min(width / 7, 62) }

    var body: some View {
        CrowdLayout(wide: rows.0, narrow: rows.1, cell: cell) {
            ForEach(Array(members.enumerated()), id: \.element.id) { index, member in
                Button { open(member) } label: {
                    MemberPhoto(bioguideID: member.id, name: member.name, senator: true, size: max(cell * 0.89, 1))
                        .frame(width: max(cell, 1), height: max(cell, 1))
                }
                .buttonStyle(RowButtonStyle())
                .opacity(risen ? 1 : 0)
                .offset(y: risen ? 0 : 18)
                .animation(reduceMotion ? nil : .easeOut(duration: 0.45).delay(Double(index) * 0.012), value: risen)
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        .onAppear { risen = true }
        .accessibilityHidden(true)
    }
}

/// Two alternating row lengths, the second shifted by half a portrait.
private struct CrowdLayout: Layout {
    let wide: Int
    let narrow: Int
    let cell: CGFloat

    private func seat(_ index: Int) -> (x: CGFloat, row: Int) {
        let pair = index / (wide + narrow)
        let k = index % (wide + narrow)
        return k < wide ? (CGFloat(k), pair * 2) : (CGFloat(k - wide) + 0.5, pair * 2 + 1)
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        guard !subviews.isEmpty else { return .zero }
        let last = CGFloat(seat(subviews.count - 1).row)
        return CGSize(width: proposal.width ?? cell * CGFloat(wide), height: last * cell * 0.9 + cell)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        for (index, view) in subviews.enumerated() {
            let seat = seat(index)
            view.place(at: CGPoint(x: bounds.minX + seat.x * cell, y: bounds.minY + CGFloat(seat.row) * cell * 0.9),
                       proposal: ProposedViewSize(width: cell, height: cell))
        }
    }
}
