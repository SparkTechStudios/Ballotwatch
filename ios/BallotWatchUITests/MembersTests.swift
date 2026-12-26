import XCTest

final class MembersTests: SmokeTestCase {
    func test04_membersAndDetail() throws {
        tapTab("Members")

        // The system search bar under the large title.
        let search = app.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 25), "Members screen never loaded")
        capture("09-members-list")
        app.swipeUp()
        capture("09b-members-cards")
        app.swipeDown()
        app.swipeDown()

        search.tap()
        search.typeText("Ocasio-Cortez")
        let member = app.buttons.matching(
            NSPredicate(format: "label CONTAINS[c] 'Ocasio-Cortez'")
        ).firstMatch
        XCTAssertTrue(
            member.waitForExistence(timeout: 15),
            "Member search did not return Alexandria Ocasio-Cortez"
        )
        capture("10-members-search")
        XCTAssertTrue(member.label.contains("Representative"), "Nothing says in which chamber: \(member.label)")

        member.tap()

        let first = app.buttons.matching(identifier: "profileVote").firstMatch
        XCTAssertTrue(first.waitForExistence(timeout: 45), "Recent votes did not load")
        XCTAssertTrue(app.staticTexts["Recent Votes"].exists)
        capture("11-politician-detail")
        scrollTo(first)
        XCTAssertTrue(first.isHittable)
        app.buttons["Against their party"].tap()
        XCTAssertTrue(first.exists)
        app.buttons["All"].tap()

        XCTAssertTrue(app.staticTexts["Liberal-aligned voting record"].waitForExistence(timeout: 30))
        XCTAssertTrue(app.staticTexts["Close Votes With Their Party"].exists)
        XCTAssertTrue(app.staticTexts["Close Votes Against Their Party"].exists)
        // The FEC has no total for some members in some weeks; then the section goes.
        let finance = app.buttons["profileFinance"]
        for _ in 0..<60 where !finance.exists && app.staticTexts["Money"].exists { RunLoop.current.run(until: Date().addingTimeInterval(1)) }
        if finance.exists { XCTAssertTrue(finance.label.contains("$")) } else { XCTAssertFalse(app.staticTexts["Money"].exists, "Campaign money never loaded") }
        first.tap()
        XCTAssertTrue(app.staticTexts["How It Split"].waitForExistence(timeout: 15))
        capture("12-vote-sheet")
        let openBill = app.buttons["Open the bill"]
        if openBill.exists {
            openBill.tap()
            XCTAssertTrue(app.descendants(matching: .any).matching(
                NSPredicate(format: "identifier IN %@", ["billExplanation", "billExplanationLoading"])
            ).firstMatch.waitForExistence(timeout: 20))
            app.navigationBars.buttons.firstMatch.tap()
            XCTAssertTrue(first.waitForExistence(timeout: 15))
            first.tap()
            XCTAssertTrue(app.staticTexts["How It Split"].waitForExistence(timeout: 15))
        }
        let roll = app.buttons["See every vote"]
        XCTAssertTrue(roll.exists)
        roll.tap()
        XCTAssertTrue(app.staticTexts["How Each Member Voted"].waitForExistence(timeout: 20))
    }

    func testDelegateProfileShowsOnlyAvailableFiguresAndSections() {
        tapTab("Members")
        let search = app.searchFields.firstMatch
        XCTAssertTrue(search.waitForExistence(timeout: 25))
        search.tap()
        search.typeText("Radewagen")
        let member = app.buttons.containing(NSPredicate(format: "label CONTAINS[c] 'Radewagen'")).firstMatch
        XCTAssertTrue(member.waitForExistence(timeout: 20))
        member.tap()
        XCTAssertTrue(app.buttons.matching(identifier: "profileVote").firstMatch.waitForExistence(timeout: 60))

        func figure(_ label: String) -> XCUIElement {
            app.buttons.matching(NSPredicate(format: "label CONTAINS %@", label)).firstMatch
        }
        XCTAssertTrue(figure("votes with their party").exists)
        XCTAssertTrue(figure("votes this Congress").exists)
        XCTAssertFalse(figure("of votes attended").exists)
        XCTAssertTrue(app.staticTexts["Close Votes With Their Party"].exists)
        XCTAssertFalse(app.staticTexts["Close Votes Against Their Party"].exists)
        XCTAssertFalse(app.staticTexts["Current term"].exists)
        let money = app.staticTexts["Money"]
        let hidden = XCTNSPredicateExpectation(predicate: NSPredicate(format: "exists == false"), object: money)
        XCTAssertEqual(XCTWaiter.wait(for: [hidden], timeout: 60), .completed)

        // The second July 22 amendment has a different tally from the first.
        let tally = "Amendment passed 232 to 199"
        let amendment = app.buttons.matching(identifier: "profileVote")
            .matching(NSPredicate(format: "label CONTAINS %@", tally)).firstMatch
        XCTAssertTrue(amendment.exists)
        XCTAssertTrue(amendment.label.contains("National Defense Authorization Act"))
        amendment.tap()
        XCTAssertTrue(app.staticTexts["How It Split"].waitForExistence(timeout: 10))
        XCTAssertTrue(app.staticTexts[tally + "."].exists)
    }
}
