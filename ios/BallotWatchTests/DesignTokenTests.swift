import SwiftUI
import XCTest
@testable import BallotWatch

final class DesignTokenTests: XCTestCase {
    private func channels(_ color: Color) -> [Double] {
        let c = color.resolve(in: EnvironmentValues())
        return [Double(c.red), Double(c.green), Double(c.blue)]
    }

    private func luminance(_ color: Color) -> Double {
        let linear = channels(color).map { $0 <= 0.04045 ? $0 / 12.92 : pow(($0 + 0.055) / 1.055, 2.4) }
        return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722
    }

    private func contrast(_ foreground: Color, _ background: Color) -> Double {
        let a = luminance(foreground)
        let b = luminance(background)
        return (max(a, b) + 0.05) / (min(a, b) + 0.05)
    }

    func testEveryTextColourCanBeReadOnEveryGround() {
        for scheme in [ColorScheme.light, .dark] {
            let t = Theme(scheme: scheme)
            let colors: [KeyPath<Theme, Color>] = [\.ink, \.ink2, \.ink3, \.accent, \.accentHover, \.ok, \.bad]
            for path in colors {
                for background in [t.bg, t.surface, t.dim] {
                    XCTAssertGreaterThanOrEqual(contrast(t[keyPath: path], background), 4.5, "\(path) in \(scheme)")
                }
            }
            XCTAssertGreaterThanOrEqual(contrast(t.onAccent, t.accent), 4.5)
            XCTAssertGreaterThanOrEqual(contrast(t.onAccent, t.accentHover), 4.5)
        }
    }

    /// The bars that show who holds the seats.
    func testPartyColoursStandOutFromTheGround() {
        for scheme in [ColorScheme.light, .dark] {
            let t = Theme(scheme: scheme)
            for party in [Party.democrat, .republican, .independent, .unknown] {
                XCTAssertGreaterThanOrEqual(contrast(t.party(party), t.bg), 3, "\(party) in \(scheme)")
            }
        }
    }

    /// A face that is missing falls back to the system font without a word.
    func testBundledFacesResolveByPostScriptName() {
        for face in [FontFamily.regular, FontFamily.medium, FontFamily.semibold, FontFamily.display] {
            XCTAssertEqual(UIFont(name: face, size: 17)?.fontName, face)
        }
    }

    func testRunningTextIsNeverSmallerThanSixteenPoints() {
        for type in PlainType.allCases where type != .meta {
            XCTAssertGreaterThanOrEqual(type.metrics.size, 16, "\(type)")
        }
    }

    func testALongTitleIsSetSmaller() {
        XCTAssertEqual(PlainType.title(for: "Export Controls Modernization Act of 2026"), .title)
        XCTAssertEqual(PlainType.title(for: String(repeating: "x", count: 120)), .heading)
        XCTAssertEqual(PlainType.title(for: String(repeating: "x", count: 200)), .name)
    }

    func testTheSkyIsInTheApp() {
        XCTAssertNotNil(Bundle.main.url(forResource: "sky", withExtension: "webp"))
    }
}
