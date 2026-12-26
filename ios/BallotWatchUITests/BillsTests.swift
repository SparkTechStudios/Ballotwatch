import XCTest

final class BillsTests: SmokeTestCase {
    /// A row in the list: it says the bill's number.
    private var bill: XCUIElement {
        app.buttons.matching(NSPredicate(format: "label MATCHES '(?s).*(H\\\\.R\\\\.|S\\\\.|H\\\\.J\\\\.|S\\\\.J\\\\.|H\\\\.Res\\\\.|S\\\\.Res\\\\.) ?[A-Za-z.]*\\\\d+ · .*'")).firstMatch
    }

    func test03_billsSearch() throws {
        tapTab("Bills")
        XCTAssertTrue(bill.waitForExistence(timeout: 25), "Bills list stayed empty")
        capture("06-bills-list")

        // The system search bar under the large title.
        let search = app.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 5))
        search.tap()
        search.typeText("health")

        // Debounce is 350ms; give the query room on a cold connection.
        let found = app.buttons.matching(NSPredicate(format: "label CONTAINS[c] 'health' AND label CONTAINS ' · '")).firstMatch
        XCTAssertTrue(found.waitForExistence(timeout: 25), "Search returned nothing")
        capture("07-bills-search")

        found.tap()
        let explanation = app.descendants(matching: .any).matching(
            NSPredicate(format: "identifier IN %@", ["billExplanation", "billExplanationLoading"])
        ).firstMatch
        XCTAssertTrue(explanation.waitForExistence(timeout: 20), "Bill explanation or loading skeleton missing on arrival")
        XCTAssertTrue(explanation.frame.intersects(app.frame), "Explanation is below the initial viewport")
        capture("08-bill-detail")
    }

    /// The official title of this resolution names thirteen people.
    func test08_aLongTitleIsWhole() throws {
        tapTab("Bills")
        let menu = app.buttons["Choose which bills to list"]
        XCTAssertTrue(menu.waitForExistence(timeout: 15))
        menu.tap()
        app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Congress'")).firstMatch.tap()
        app.buttons["119th Congress (2025-2027)"].tap()
        let search = app.searchFields.firstMatch
        search.tap()
        search.typeText("S.J.Res. 79")
        let found = app.buttons.matching(NSPredicate(format: "label CONTAINS 'S.J.Res. 79 · ' AND label CONTAINS 'David L. Espinoza'")).firstMatch
        XCTAssertTrue(found.waitForExistence(timeout: 25), "The bill itself is missing")
        capture("19-bill-by-number")
        found.tap()
        let title = app.staticTexts.matching(NSPredicate(format: "label ENDSWITH 'Maxton W. Soviak.'")).firstMatch
        XCTAssertTrue(title.waitForExistence(timeout: 20), "The title is cut short")
        capture("20-long-title")
    }

    func test07_plainEnglishTerms() throws {
        // A reader with no political background: the Bills tab says bills are
        // explained in plain English, and an ⓘ opens a definition.
        tapTab("Bills")
        let info = app.buttons["info-bill"]
        XCTAssertTrue(info.waitForExistence(timeout: 15), "Bill ⓘ missing")
        XCTAssertTrue(info.label.contains("plain English"), "Plain-English line missing on Bills")
        info.tap()
        let def = app.staticTexts.containing(NSPredicate(format: "label CONTAINS 'A proposed law'")).firstMatch
        XCTAssertTrue(def.waitForExistence(timeout: 5), "Definition did not open")
        capture("17-info-term-bill")
        // A tap outside closes the bubble (the first tap is spent closing it).
        app.coordinate(withNormalizedOffset: CGVector(dx: 0.5, dy: 0.78)).tap()
        XCTAssertTrue(def.waitForNonExistence(timeout: 5), "Definition did not close")

        app.buttons["accountButton"].firstMatch.tap()
        scrollTo(app.buttons["moreGlossary"]).tap()
        XCTAssertTrue(app.staticTexts["Congress In One Minute"].waitForExistence(timeout: 5))
        capture("18-glossary")
    }
}
