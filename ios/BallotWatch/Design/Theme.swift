import SwiftUI

enum AppAppearance: String, CaseIterable {
    case light, dark
    static let key = "appAppearance"
    var scheme: ColorScheme { self == .dark ? .dark : .light }
}

/// The website's colours (DESIGN.md, "Tokens"), light and dark. White ground,
/// one accent: the photograph's own sky at the horizon.
struct Theme {
    var scheme: ColorScheme

    private func color(_ light: UInt32, _ dark: UInt32) -> Color {
        Color(hex: scheme == .dark ? dark : light)
    }

    var bg: Color { color(0xFFFFFF, 0x0B1119) }
    /// Sheets and popovers.
    var surface: Color { color(0xFFFFFF, 0x131C27) }
    /// Quiet fill: fields, a chosen row, a portrait that is still loading. In
    /// the dark a step lighter than the website's, because here fields stand on
    /// sheets.
    var dim: Color { color(0xF2F5F8, 0x1E2A37) }
    var ink: Color { color(0x10161F, 0xEAF0F6) }
    var ink2: Color { color(0x48515E, 0xA9B4C1) }
    var ink3: Color { color(0x5F6875, 0x909CAA) }
    /// The outline of a secondary button.
    var outline: Color { scheme == .dark ? Color(hex: 0xE2EBF5).opacity(0.3) : Color(hex: 0x10161F).opacity(0.22) }
    var accent: Color { color(0x0155AE, 0x74B3FF) }
    var accentHover: Color { color(0x01458F, 0x9AC8FF) }
    var onAccent: Color { color(0xFFFFFF, 0x0B1119) }
    var ok: Color { color(0x137A45, 0x45C486) }
    var bad: Color { color(0xBC2A2A, 0xF27C7C) }

    /// Party colours, only for the bars that show who holds the seats. Beside a
    /// name the party is a plain word (`PartyWord`).
    func party(_ party: Party) -> Color {
        switch party {
        case .democrat: color(0x2563EB, 0x6AAEFF)
        case .republican: color(0xC92A2A, 0xF48080)
        case .independent: color(0x48515E, 0xB4BEC9)
        case .unknown: ink3
        }
    }
}

private struct ThemeKey: EnvironmentKey {
    static let defaultValue = Theme(scheme: .light)
}

private struct OnSkyKey: EnvironmentKey {
    static let defaultValue = false
}

extension EnvironmentValues {
    var theme: Theme {
        get { self[ThemeKey.self] }
        set { self[ThemeKey.self] = newValue }
    }

    /// True for what stands on the sky (`Sky.swift`): buttons, links and ⓘ
    /// turn white there, in both appearances.
    var onSky: Bool {
        get { self[OnSkyKey.self] }
        set { self[OnSkyKey.self] = newValue }
    }
}

// MARK: - Spacing

/// Four-point grid. `gutter` at the screen edges, `section` between sections.
enum Space {
    static let xxs: CGFloat = 4
    static let xs: CGFloat = 8
    static let sm: CGFloat = 12
    static let md: CGFloat = 16
    static let gutter: CGFloat = 20
    static let lg: CGFloat = 24
    static let xl: CGFloat = 32
    static let xxl: CGFloat = 48
    static let section: CGFloat = 56
}

// MARK: - Radius

/// Buttons and the pick-one control are full pills; nothing else is.
enum Radius {
    static let input: CGFloat = 14
    static let card: CGFloat = 24
    static let sheet: CGFloat = 32
}

// MARK: - Motion

/// Calm: 150 to 250 ms, no springs, no bounce.
enum Motion {
    static let micro = Animation.easeOut(duration: 0.08)
    static let short = Animation.easeOut(duration: 0.15)
    static let medium = Animation.easeInOut(duration: 0.25)
}

// MARK: - Color hex helper

extension Color {
    init(hex: UInt32) {
        self.init(
            .sRGB,
            red: Double((hex >> 16) & 0xFF) / 255,
            green: Double((hex >> 8) & 0xFF) / 255,
            blue: Double(hex & 0xFF) / 255,
            opacity: 1
        )
    }
}
