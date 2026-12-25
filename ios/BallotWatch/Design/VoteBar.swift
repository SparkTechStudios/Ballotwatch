import SwiftUI

/// Use the official outcome. A simple majority does not settle every vote.
struct VoteBar: View {
    let yes: Int
    let no: Int
    let result: String?
    let date: String
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            VoteFill(yes: yes, no: no, solid: theme.ink, pale: theme.noFill)
                .frame(height: 14)
            AdaptivePair {
                HStack(alignment: .firstTextBaseline, spacing: 4) {
                    if let result { StatusWord(result) }
                    Text("\(Text(String(yes)).font(Typo.figureMono(16, relativeTo: .callout))) to \(Text(String(no)).font(Typo.figureMono(16, relativeTo: .callout)))")
                }
            } trailing: {
                Text(date).font(Typo.meta).foregroundStyle(theme.ink3)
            }
        }
        .font(Typo.secondary)
        .foregroundStyle(theme.ink)
        .accessibilityElement(children: .combine)
    }
}

struct VoteFill: View {
    let yes: Int
    let no: Int
    let solid: Color
    let pale: Color
    @Environment(\.theme) private var theme

    var body: some View {
        GeometryReader { geometry in
            let total = max(yes, 0) + max(no, 0)
            let gap: CGFloat = yes > 0 && no > 0 ? 2 : 0
            HStack(spacing: gap) {
                solid.frame(width: total > 0 ? max(0, geometry.size.width - gap) * CGFloat(max(0, yes)) / CGFloat(total) : 0)
                if no > 0 { pale }
            }
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(theme.dim)
            .clipShape(Capsule())
        }
        .accessibilityHidden(true)
    }
}
