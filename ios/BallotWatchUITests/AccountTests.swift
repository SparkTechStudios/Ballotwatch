import XCTest

final class AccountTests: SmokeTestCase {
    /// The account and everything about the app open from every tab.
    func test05_accountSheetAndMethodology() throws {
        for tab in ["Floor", "Bills", "Members", "My Reps"] {
            tapTab(tab)
            XCTAssertTrue(app.buttons["accountButton"].firstMatch.waitForExistence(timeout: 10), "No way to the account on \(tab)")
        }
        openAccount()
        XCTAssertTrue(app.buttons["Sign in or sign up"].exists)
        capture("13-account")

        scrollTo(app.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Methodology'")).firstMatch).tap()
        XCTAssertTrue(app.staticTexts["How Each Number Is Made"].waitForExistence(timeout: 10), "Methodology did not open")
        XCTAssertTrue(app.staticTexts["Vote Counts"].exists)
        capture("14-methodology")
    }

    func test08_signInAndSignUp() throws {
        openAccount()
        app.buttons["Sign in or sign up"].tap()
        XCTAssertTrue(app.staticTexts["Welcome Back"].waitForExistence(timeout: 5))
        XCTAssertFalse(app.buttons["Sign in"].firstMatch.isEnabled, "Nothing is filled in yet")
        capture("19-sign-in")
        app.buttons["Sign up"].tap()
        XCTAssertTrue(app.staticTexts["Create Your Account"].waitForExistence(timeout: 5))
        let create = app.buttons["Create account"]
        XCTAssertFalse(create.isEnabled)

        // Creating an account shows the terms first. This test stops there.
        app.textFields.firstMatch.tap()
        app.textFields.firstMatch.typeText("reader@example.com")
        app.secureTextFields.firstMatch.tap()
        app.secureTextFields.firstMatch.typeText("secret1\n")
        scrollTo(create).tap()
        XCTAssertTrue(app.staticTexts["Terms Of Use"].waitForExistence(timeout: 20), "The terms did not open")
        let button = app.buttons["agreeButton"]
        XCTAssertEqual(button.label, "Scroll to bottom")
        capture("20-terms")
        button.tap()
        let agree = XCTNSPredicateExpectation(predicate: NSPredicate(format: "label == 'Agree'"), object: button)
        XCTAssertEqual(XCTWaiter.wait(for: [agree], timeout: 10), .completed, "The end of the terms was not reached")
        capture("21-agree")
        app.buttons["Cancel"].tap()
        XCTAssertTrue(app.staticTexts["Create Your Account"].waitForExistence(timeout: 5))
    }

    /// How many members and bills somebody follows stands behind each heading.
    func test11_whatIsFollowedIsCounted() throws {
        app.terminate()
        app.launchArguments += ["-followedMembers", "(H001061, K000393)", "-watchedBills", "(119-hr-1)"]
        app.launch()
        openAccount()
        XCTAssertTrue(scrollTo(app.staticTexts["Members You Follow\u{00A0}2"]).exists)
        XCTAssertTrue(scrollTo(app.staticTexts["Bills You Follow\u{00A0}1"]).exists)
        capture("22-account-followed")
    }

    private func openAccount() {
        app.buttons["accountButton"].firstMatch.tap()
        XCTAssertTrue(app.staticTexts["Account"].waitForExistence(timeout: 10), "The account sheet did not open")
    }
}
