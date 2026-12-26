import SwiftUI

/// Hanken Grotesk for everything, as on the website. The files in
/// Resources/Fonts are fixed weights of the open-licence font; the headline
/// face is weight 680 on a line of 1.0 em, the medium and semibold faces sit on
/// 1.2 em, because UIKit takes the height of a line from the face.
enum FontFamily {
    static let regular = "HankenGrotesk-Regular"
    static let medium = "HankenGrotesk-Medium"
    static let semibold = "HankenGrotesk-SemiBold"
    static let display = "HankenGrotesk-Display"
}

/// The type scale. Every style follows the reader's text size.
enum PlainType: CaseIterable {
    /// The question the app opens with.
    case hero
    /// The name of a page: "John Hoeven", "Your Representatives".
    case display
    /// A long title in a page's header, and the title of a sheet.
    case title
    /// A section: "Recent Votes".
    case heading
    /// A big answer or number inside a page: "Yes", "99%".
    case figure
    /// A person beside a large portrait.
    case name
    /// The name of a row: a bill, a member, a vote.
    case row
    /// The first sentence of an explanation.
    case lede
    case body
    /// Lines under a title, notes, fine print. The smallest running text.
    case secondary
    /// Dates and counts beside a row.
    case meta

    struct Metrics {
        let face: String
        let size: CGFloat
        /// Extra space between lines, in ems, on top of the face's own height.
        let leading: CGFloat
        /// Letter spacing in ems.
        let tracking: CGFloat
        let style: Font.TextStyle
    }

    var metrics: Metrics {
        switch self {
        case .hero: .init(face: FontFamily.display, size: 60, leading: -0.02, tracking: -0.055, style: .largeTitle)
        case .display: .init(face: FontFamily.display, size: 44, leading: 0, tracking: -0.052, style: .largeTitle)
        case .title: .init(face: FontFamily.display, size: 34, leading: 0.02, tracking: -0.047, style: .title)
        case .heading: .init(face: FontFamily.display, size: 28, leading: 0.06, tracking: -0.04, style: .title2)
        case .figure: .init(face: FontFamily.display, size: 34, leading: 0, tracking: -0.045, style: .title2)
        case .name: .init(face: FontFamily.display, size: 25, leading: 0.04, tracking: -0.038, style: .title3)
        case .row: .init(face: FontFamily.semibold, size: 19, leading: 0.02, tracking: -0.022, style: .headline)
        case .lede: .init(face: FontFamily.semibold, size: 22, leading: 0.06, tracking: -0.028, style: .title3)
        case .body: .init(face: FontFamily.regular, size: 17, leading: 0.14, tracking: -0.005, style: .body)
        case .secondary: .init(face: FontFamily.regular, size: 16, leading: 0.1, tracking: -0.005, style: .callout)
        case .meta: .init(face: FontFamily.regular, size: 15, leading: 0.08, tracking: 0, style: .subheadline)
        }
    }

    var font: Font { .custom(metrics.face, size: metrics.size, relativeTo: metrics.style) }

    /// The head of a page whose title Congress wrote. Some are a name, some a
    /// paragraph, and the page should not open with ten lines of headline.
    static func title(for text: String) -> PlainType {
        text.count <= 70 ? .title : text.count <= 130 ? .heading : .name
    }
}

private struct PlainTypeModifier: ViewModifier {
    let token: PlainType
    @ScaledMetric private var scale: CGFloat

    init(_ token: PlainType) {
        self.token = token
        _scale = ScaledMetric(wrappedValue: 1, relativeTo: token.metrics.style)
    }

    func body(content: Content) -> some View {
        let m = token.metrics
        content
            .font(token.font)
            .tight(m.tracking * m.size * scale)
            .lineSpacing(m.leading * m.size * scale)
    }
}

/// Draws text as usual, with room at its right. SwiftUI ends the picture of a
/// text where its last letter's spacing ends, so tight letters lose the edge of
/// the last one: the "2" of 182, the "s" of Representatives.
@available(iOS 18.0, macCatalyst 18.0, *)
private struct RoomForTheLastLetter: TextRenderer {
    let room: CGFloat

    var displayPadding: EdgeInsets { EdgeInsets(top: 0, leading: 0, bottom: 0, trailing: room) }

    func draw(layout: Text.Layout, in context: inout GraphicsContext) {
        for line in layout { context.draw(line) }
    }
}

extension View {
    /// The font with its letter and line spacing.
    func plainType(_ token: PlainType) -> some View { modifier(PlainTypeModifier(token)) }

    /// Letter spacing in points. Headlines and big numbers get room for their
    /// last letter; before iOS 18 a hairline of it is lost.
    @ViewBuilder func tight(_ points: CGFloat) -> some View {
        if #available(iOS 18.0, macCatalyst 18.0, *), points < -0.8 {
            tracking(points).textRenderer(RoomForTheLastLetter(room: -points))
        } else {
            tracking(points)
        }
    }
}

enum Typo {
    /// Labels on controls: buttons, fields, menus.
    static func label(_ size: CGFloat = 17, relativeTo style: Font.TextStyle = .body) -> Font {
        .custom(FontFamily.semibold, size: size, relativeTo: style)
    }

    static func text(_ size: CGFloat, relativeTo style: Font.TextStyle = .body) -> Font {
        .custom(FontFamily.regular, size: size, relativeTo: style)
    }

    /// The two counts of a vote. They fill the screen already, so they do not
    /// follow the text size.
    static func count(_ size: CGFloat) -> Font { .custom(FontFamily.display, fixedSize: size) }
}
