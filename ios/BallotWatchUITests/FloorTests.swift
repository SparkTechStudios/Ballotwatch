import XCTest

final class FloorTests: SmokeTestCase {
    func test02_floorFeedLoadsRealVotes() throws {
        tapTab("Floor")

        // Each recorded vote names its roll call number.
        let firstRow = app.buttons["floorRow"].firstMatch
        XCTAssertTrue(firstRow.waitForExistence(timeout: 30), "The Floor showed no votes")
        XCTAssertTrue(firstRow.label.contains("Roll call "), "A vote without its number: \(firstRow.label)")
        capture("04-floor-feed")
        app.swipeUp()
        capture("04b-floor-feed-rows")
        app.swipeDown()

        // Opening a row reaches the vote, not a dead end.
        scrollTo(firstRow).tap()
        let heading = app.staticTexts["How Each Member Voted"]
        XCTAssertTrue(heading.waitForExistence(timeout: 25), "The vote never loaded")
        capture("05-floor-detail")
        // An election of the Speaker has no yes and no no.
        if !app.staticTexts.matching(NSPredicate(format: "label ENDSWITH ' elected'")).firstMatch.exists {
            XCTAssertTrue(app.buttons["info-partySplit"].exists, "Nothing explains how the parties split")
        }
        let filter = app.textFields["rollCallFilter"]
        scrollTo(filter)
        capture("05b-floor-detail-members")
        filter.tap()
        filter.typeText("Zzz")
        XCTAssertTrue(app.staticTexts.matching(NSPredicate(format: "label BEGINSWITH 'No member'")).firstMatch.waitForExistence(timeout: 5))
    }
}

final class AppearanceTests: SmokeTestCase {
    override var appearanceArguments: [String] { ["--appearance", "dark"] }

    func test06_darkMode() throws {
        // The full dark palette, for a look.
        tapTab("Floor")
        _ = app.buttons["floorRow"].firstMatch.waitForExistence(timeout: 25)
        capture("15-dark-floor")

        tapTab("Members")
        _ = app.buttons["Senate"].waitForExistence(timeout: 20)
        capture("16-dark-members")
    }
}
