import XCTest
@testable import BallotWatch

/// Names as people type them, by the rules of the website (shared/memberNames.js).
final class MemberNamesTests: XCTestCase {
    func testHasTheListsOfTheWebsite() throws {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../shared/memberNames.js").standardized
        let file = try String(contentsOf: url, encoding: .utf8)
        func block(_ start: String, _ end: String) throws -> String {
            let from = try XCTUnwrap(file.range(of: start)), to = try XCTUnwrap(file[from.upperBound...].range(of: end))
            return String(file[from.upperBound..<to.lowerBound])
        }
        func names(_ text: some StringProtocol) -> [String] { String(text).matches(of: #/'([a-z]+)'/#).map { String($0.1) } }
        XCTAssertEqual(MemberNames.titles, Set(names(try block("const TITLES = new Set([", "])"))))
        XCTAssertEqual(MemberNames.suffixes, Set(names(try block("const SUFFIXES = new Set([", "])"))))
        let chambers = try block("const TITLE_CHAMBER = {", "\n}").matches(of: #/([a-z]+): '(house|senate)'/#).map { (String($0.1), Chamber(rawValue: String($0.2))!) }
        XCTAssertEqual(MemberNames.chambers, Dictionary(uniqueKeysWithValues: chambers))
        let groups = try block("const NICKNAME_GROUPS = [", "\n]").matches(of: #/\[[^\]]+\]/#).map { names($0.0) }
        XCTAssertEqual(MemberNames.nicknames, groups)
        XCTAssertGreaterThan(groups.count, 80)
    }

    func testReadsANameAsItIsTyped() {
        XCTAssertEqual(MemberNames.words(" Nydia M. Velázquez"), ["nydia", "m", "velazquez"])
        XCTAssertEqual(MemberNames.words("O’Connor-Smith, Jr."), ["oconnor", "smith", "jr"])
        XCTAssertEqual(MemberNames.last("Hank O'Connor-Smith Jr."), "smith")
        XCTAssertNil(MemberNames.last("—"))
    }

    func testReadsTheSeatAfterAName() {
        for (text, bracket, rest) in [("Warren (D-MA)", "[D-MA", "Warren"), ("Rep. Hageman, Harriet M. [R-WY-At Large]", "[R-WY", "Rep. Hageman, Harriet M."), ("green d-tx-09", "[d-tx-9]", "green"), ("Cruz [R-TX15]", "[R-TX-15]", "Cruz")] {
            XCTAssertEqual(MemberNames.seat(in: text).bracket, bracket, text)
            XCTAssertEqual(MemberNames.words(MemberNames.seat(in: text).rest), MemberNames.words(rest), text)
        }
        for text in ["Red-Tape Act", "RED-MA", "D-Day", "I-95 bridges", "Warren"] {
            XCTAssertNil(MemberNames.seat(in: text).bracket, text)
            XCTAssertEqual(MemberNames.seat(in: text).rest, text)
        }
    }

    func testFindsAMemberByAnyFormOfTheName() {
        for (name, typed) in [("Nydia M. Velázquez", "velazquez"), ("Nydia M. Velázquez", "Velázquez nyd"), ("Charles E. Schumer", "chuck schumer"), ("Bernie Sanders", "bernard"),
                              ("Alexandria Ocasio-Cortez", "Ocasio-Cortez"), ("Alexandria Ocasio-Cortez", "cort"), ("Ben Ray Luján", "lujan ben"), ("Anybody", "")] {
            XCTAssertTrue(MemberNames.fits(name, MemberNames.words(typed)), "\(typed) is \(name)")
        }
        for (name, word, isOne) in [("John Kennedy", "ed", false), ("John Kennedy", "ken", true), ("Brian Fitzpatrick", "patrick", false), ("Charles E. Schumer", "chuck", true), ("Nydia M. Velázquez", "velaz", true)] {
            XCTAssertEqual(MemberNames.begins(name, with: word), isOne, "\(word), \(name)")
        }
        for (name, typed) in [("Charles E. Schumer", "chuck grassley"), ("Mark Warner", "warren"), ("Kim Schrier", "andy kim")] {
            XCTAssertFalse(MemberNames.fits(name, MemberNames.words(typed)), "\(typed) is not \(name)")
        }
    }
}
