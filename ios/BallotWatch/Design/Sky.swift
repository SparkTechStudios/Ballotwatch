import SwiftUI

/// The website's sky (src/styles/Sky.css): one photograph of the U.S. Capitol
/// under a deep blue sky. It opens the app (`SkyHero`, the whole building) and
/// stands above My Reps and every member, vote and bill (`SkyPage`), either with
/// the top of the dome at its foot or as the sky alone. Lists are plain white.
/// The colours come from the photograph, so a taller header continues its sky.
/// Sky.webp is public/sky/capitol-phone.webp.
enum Sky {
    static let top = Color(hex: 0x00479F)
    static let horizon = Color(hex: 0x0155AE)
    /// The same blue in shade: a button that stands on the sky.
    static let night = Color(hex: 0x01284F)

    static let photo = UIImage(named: "sky.webp") ?? UIImage()
    static let size = CGSize(width: 1400, height: 2535)
    /// The photograph's row where the statue on the dome ends.
    static let tip: CGFloat = 1328
}

/// The photograph, `width` points wide, with the statue's tip at `tip` points
/// from the top of this view.
private struct SkyPhoto: View {
    let width: CGFloat
    let tip: CGFloat

    var body: some View {
        GeometryReader { geo in
            let scale = width / Sky.size.width
            Image(uiImage: Sky.photo)
                .resizable()
                .frame(width: width, height: Sky.size.height * scale)
                .offset(x: (geo.size.width - width) / 2, y: tip - Sky.tip * scale)
        }
        .accessibilityHidden(true)
    }
}

/// What lies behind a page's header. It reaches far above the header, so the
/// bar and a page that is pulled down stay in the sky.
private struct SkyBand: View {
    /// How much of the building shows above the header's lower edge; nil for
    /// the sky alone.
    let peek: CGFloat?

    var body: some View {
        GeometryReader { geo in
            ZStack {
                if let peek {
                    // Never narrower than the page; on a phone wider, so the dome fills the middle.
                    SkyPhoto(width: max(510, geo.size.width), tip: geo.size.height - peek)
                } else {
                    LinearGradient(colors: [Sky.top, Sky.horizon], startPoint: .top, endPoint: .bottom)
                }
            }
            .frame(width: geo.size.width, height: geo.size.height)
        }
        .background(Sky.top)
        .clipped()
        .padding(.top, -900)
    }
}

/// The top of the sky again, in front of the page: what scrolls up goes out in
/// it before it reaches the clock.
private struct SkyShade: View {
    var body: some View {
        LinearGradient(stops: [.init(color: Sky.top, location: 0.45), .init(color: Sky.top.opacity(0), location: 1)], startPoint: .top, endPoint: .bottom)
            .frame(height: 76)
            .frame(maxHeight: .infinity, alignment: .top)
            .ignoresSafeArea(edges: .top)
            .allowsHitTesting(false)
            .accessibilityHidden(true)
    }
}

/// A page that opens on the sky: `header` in white on the photograph, then
/// `content` on the page's own ground. Once the header has gone, the bar shows
/// `title`.
struct SkyPage<Header: View, Content: View>: View {
    let title: String
    var dome = false
    @ViewBuilder var header: Header
    @ViewBuilder var content: Content

    @State private var past = false
    @Environment(\.theme) private var theme
    @Environment(\.horizontalSizeClass) private var width

    /// The top of the dome. On a wide page the photograph is larger, and so is
    /// the part of it that shows the same.
    private var peek: CGFloat? { dome ? (width == .regular ? 210 : 104) : nil }

    var body: some View {
        ScrollView {
            VStack(spacing: 0) {
                header
                    .multilineTextAlignment(.center)
                    .foregroundStyle(.white)
                    .environment(\.onSky, true)
                    .frame(maxWidth: 760)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, Space.gutter)
                    .padding(.top, Space.xs)
                    .padding(.bottom, peek.map { $0 + 24 } ?? 40)
                    .background { SkyBand(peek: peek) }
                    .onGeometryChange(for: Bool.self) { $0.frame(in: .global).maxY < 120 } action: { gone in
                        withAnimation(Motion.short) { past = gone }
                    }
                content
                    .frame(maxWidth: 760, alignment: .leading)
                    .frame(maxWidth: .infinity)
                    .padding(.horizontal, Space.gutter)
                    .padding(.top, 40)
                    .padding(.bottom, Space.section)
            }
        }
        .tint(theme.accent)
        .overlay(alignment: .top) { SkyShade().opacity(past ? 0 : 1) }
        .foregroundStyle(theme.ink)
        .background(theme.bg.ignoresSafeArea())
        .navigationTitle(title)
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .principal) {
                Text(title)
                    .font(Typo.label(17, relativeTo: .headline))
                    .foregroundStyle(theme.ink)
                    .lineLimit(1)
                    .opacity(past ? 1 : 0)
                    .accessibilityHidden(!past)
            }
        }
        .barOverSky(!past)
    }
}

/// The question the app opens with, over the whole building. `content` stands
/// in the upper sky; the statue's tip always stays clear below it.
struct SkyHero<Content: View>: View {
    @ViewBuilder var content: Content
    @State private var foot: CGFloat = 380

    var body: some View {
        ZStack(alignment: .top) {
            GeometryReader { geo in
                // With large text on a small phone nothing of it is left to see.
                let tip = foot + 40
                let building = (Sky.size.height - Sky.tip) / Sky.size.width
                SkyPhoto(width: max(geo.size.width * 1.12, (geo.size.height - tip) / building), tip: tip)
                    .background(Sky.top)
                    .clipped()
            }
            .ignoresSafeArea()
            // It stands still, and scrolls only when large text or the keyboard
            // leaves too little room.
            ScrollView {
                content
                    .multilineTextAlignment(.center)
                    .foregroundStyle(.white)
                    .environment(\.onSky, true)
                    .frame(maxWidth: 520)
                    .padding(.horizontal, Space.gutter)
                    .onGeometryChange(for: CGFloat.self) { $0.frame(in: .global).maxY } action: { foot = $0 }
                    .frame(maxWidth: .infinity)
            }
            .scrollBounceBehavior(.basedOnSize)
            .scrollIndicators(.hidden)
            .scrollDismissesKeyboard(.interactively)
        }
        .tint(.white)
        .solidTabBar()
        .barOverSky(true)
    }
}

extension View {
    /// The bar over the sky: clear, with a white clock and white controls. Off
    /// the sky it is the system's own bar.
    fileprivate func barOverSky(_ over: Bool) -> some View { modifier(BarOverSky(over: over)) }
}

private extension View {
    /// Before iOS 26 the tab bar is clear unless a list runs under it, and its
    /// grey words vanish in the photograph.
    @ViewBuilder func solidTabBar() -> some View {
        if #available(iOS 26.0, macCatalyst 26.0, *) { self } else { toolbarBackground(.visible, for: .tabBar) }
    }
}

private struct BarOverSky: ViewModifier {
    let over: Bool
    @Environment(\.skyClock) private var clock
    @State private var page = UUID()
    @State private var onScreen = false

    func body(content: Content) -> some View {
        bar(content)
            .onAppear { onScreen = true; clock?.page(page, overSky: over) }
            .onDisappear { onScreen = false; clock?.page(page, overSky: false) }
            .onChange(of: over) { clock?.page(page, overSky: over && onScreen) }
    }

    @ViewBuilder private func bar(_ content: Content) -> some View {
        let bar = content.toolbarColorScheme(over ? .dark : nil, for: .navigationBar)
        if #available(iOS 26.0, macCatalyst 26.0, *) {
            bar.scrollEdgeEffectHidden(over, for: .top)
        } else {
            bar.toolbarBackground(over ? .hidden : .automatic, for: .navigationBar)
        }
    }
}
