import XCTest

final class MyRepsTests: SmokeTestCase {
    /// The app opens on one question, and a ZIP answers it.
    func test01_aZIPAnswersTheQuestion() throws {
        XCTAssertTrue(app.staticTexts["Who Speaks For You?"].waitForExistence(timeout: 10))
        capture("01-myrep-question")

        // Dover, DE is at-large, so a ZIP always names all three. (Montana is
        // not at-large: two districts since 2023.)
        lookUp(zip: "19901")
        XCTAssertTrue(app.staticTexts["Your Representatives"].waitForExistence(timeout: 25), "Representatives did not load")
        XCTAssertTrue(person("House representative").waitForExistence(timeout: 25), "House member missing")
        XCTAssertTrue(person("Senator").exists, "Senators missing")
        capture("03-myrep-loaded")
        app.swipeUp(velocity: .slow)
        capture("03-myrep-loaded-scrolled")

        // Change opens the address, and closing it keeps the people.
        app.swipeDown()
        app.buttons["myRepChangeAddress"].tap()
        XCTAssertTrue(app.textFields["myRepStreet"].waitForExistence(timeout: 5))
        capture("03b-myrep-change")
        app.swipeDown(velocity: .fast)
        XCTAssertTrue(app.staticTexts["Your Representatives"].waitForExistence(timeout: 5))
    }

    /// A ZIP can cross House districts, so in a larger state it names the two
    /// senators and asks for the street address.
    func test09_aLargerStateAsksForTheAddress() throws {
        lookUp(zip: "78701")
        XCTAssertTrue(app.staticTexts["Your Senators"].waitForExistence(timeout: 30))
        let house = app.staticTexts["Your House Member"]
        scrollTo(house)
        XCTAssertTrue(house.exists)
        scrollTo(app.buttons["Use my address"]).tap()
        let street = app.textFields["myRepStreet"]
        XCTAssertTrue(street.waitForExistence(timeout: 5))
        street.tap()
        street.typeText("1100 Congress Ave\n")
        scrollTo(app.buttons["myRepFindAddress"]).tap()
        XCTAssertTrue(person("House representative").waitForExistence(timeout: 40), "The address named no House member")
        XCTAssertTrue(app.descendants(matching: .any).matching(NSPredicate(format: "label BEGINSWITH 'Texas, District '")).firstMatch.waitForExistence(timeout: 5))
    }

    func test10_aBadZIPSaysSo() throws {
        lookUp(zip: "12")
        XCTAssertTrue(app.staticTexts["Enter the five digits of your ZIP code."].waitForExistence(timeout: 5))
    }

    private func lookUp(zip: String) {
        let field = app.textFields["myRepZip"]
        XCTAssertTrue(field.waitForExistence(timeout: 10))
        field.tap()
        field.typeText(zip)
        app.buttons["myRepFind"].tap()
    }

    /// A row that names a member with this job.
    private func person(_ job: String) -> XCUIElement {
        app.buttons.matching(NSPredicate(format: "label CONTAINS[c] %@", job)).firstMatch
    }
}
