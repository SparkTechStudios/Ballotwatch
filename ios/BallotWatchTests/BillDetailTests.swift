import XCTest
@testable import BallotWatch

/// The bill page shows what the database has once Congress.gov runs past
/// its budget, and fills in Congress.gov's sections as they arrive. It used
/// to wait for every Congress.gov read, 15 seconds or more when uncached.
@MainActor
final class BillDetailModelTests: XCTestCase {

    private final class Calls {
        var bill = 0
        var detail = 0
    }

    private func decode<T: Decodable>(_ type: T.Type, _ json: String) throws -> T {
        try JSONDecoder().decode(T.self, from: Data(json.utf8))
    }

    private func dbBill(
        stage: String? = "referred",
        crsSummary: String? = "<p>Restores protections for wetlands and streams.</p>"
    ) -> Bill {
        Bill(
            id: "119-hr-5", title: "Clean Water Restoration Act", introducedAt: "2026-12-03",
            crsSummary: crsSummary,
            policyArea: "Environmental Protection", sourceURL: nil,
            sponsorBioguideID: "P000197", sponsorName: "Rep. Pelosi, Nancy [D-CA-11]",
            sponsorParty: "D", sponsorState: "CA", legislativeStage: stage
        )
    }

    private func detail() throws -> BillsCongressGov.Detail {
        try decode(BillsCongressGov.Detail.self, """
        {"title": "Clean Water Restoration Act", "introducedDate": "2026-12-03",
         "latestAction": {"actionDate": "2026-12-04", "text": "Passed House by voice vote."},
         "policyArea": {"name": "Environmental Protection"},
         "legislationUrl": "https://www.congress.gov/bill/119th-congress/house-bill/5"}
        """)
    }

    private func actions() throws -> [BillsCongressGov.Action] {
        try decode([BillsCongressGov.Action].self, """
        [{"actionDate": "2026-12-04", "text": "Passed House by voice vote.", "actionCode": "H38310"}]
        """)
    }

    /// Congress.gov answers after `delay`; the database answers at once.
    private func sources(
        calls: Calls = Calls(),
        congressGovDelay: Duration,
        db: Bill? = nil,
        rollCalls: [RollCall] = [],
        stats: [RollCallStats] = []
    ) throws -> BillDetailSources {
        let detail = try detail()
        let actions = try actions()
        let db = db ?? dbBill()
        func slow<T>(_ value: T) async throws -> T {
            try await Task.sleep(for: congressGovDelay)
            return value
        }
        return BillDetailSources(
            bill: { _ in calls.bill += 1; return db },
            detail: { _ in calls.detail += 1; return try await slow(detail) },
            summaries: { _ in try await slow([]) },
            actions: { _ in try await slow(.init(rows: actions)) },
            cosponsors: { _ in try await slow(.init(rows: [])) },
            committees: { _ in try await slow([]) },
            textVersions: { _ in try await slow([]) },
            rollCalls: { _ in rollCalls },
            routings: { _ in [] },
            rollCallStats: { _ in stats },
            plainEnglish: { _ in .unavailable }
        )
    }

    private func waitForPage(_ model: BillDetailModel) async {
        for _ in 0..<300 where model.page == nil { try? await Task.sleep(for: .milliseconds(10)) }
    }

    /// Congress.gov is slow: the database copy shows within the budget, with
    /// the stage the ETL stored, and Congress.gov's sections arrive after.
    func testSlowCongressGovShowsTheDatabaseCopyFirst() async throws {
        let model = BillDetailModel(
            billID: "119-hr-5",
            sources: try sources(congressGovDelay: .milliseconds(600)),
            budget: .milliseconds(50)
        )

        let visit = Task { await model.loadIfNeeded() }
        await waitForPage(model)

        let first = try XCTUnwrap(model.page, "The page shows before Congress.gov answers")
        XCTAssertFalse(model.isLoading)
        XCTAssertTrue(first.isFallback)
        XCTAssertEqual(first.title, "Clean Water Restoration Act")
        XCTAssertEqual(first.status, .committee, "The database's stage, not \"In Progress\"")
        XCTAssertEqual(first.summaryParagraphs.first, "Restores protections for wetlands and streams.")
        XCTAssertTrue(first.actions.isEmpty)

        await visit.value

        let full = try XCTUnwrap(model.page)
        XCTAssertFalse(full.isFallback)
        XCTAssertEqual(full.status, .passedHouse)
        XCTAssertEqual(full.actions.count, 1)
        XCTAssertNil(model.errorMessage)
    }

    /// When Congress.gov is quick, the page waits for it and shows it whole.
    func testFastCongressGovShowsTheWholePageAtOnce() async throws {
        let model = BillDetailModel(
            billID: "119-hr-5",
            sources: try sources(congressGovDelay: .zero),
            budget: .seconds(30)
        )

        await model.loadIfNeeded()

        let page = try XCTUnwrap(model.page)
        XCTAssertFalse(page.isFallback)
        XCTAssertEqual(page.actions.count, 1)
        XCTAssertFalse(model.isLoading)
    }

    /// The roll-call tallies are in the first page shown, so a link from a
    /// vote can scroll to its tally when the spinner goes away.
    func testTalliesArriveWithTheFirstPage() async throws {
        let call = try decode(RollCall.self, """
        {"id": "house-119-1-145", "bill_id": "119-hr-5", "question": "On Passage", "voted_at": "2026-12-04"}
        """)
        let stats = try decode(RollCallStats.self, """
        {"roll_call_id": "house-119-1-145", "dem_yea": 200, "dem_nay": 10, "rep_yea": 20, "rep_nay": 190, "ind_yea": 0, "ind_nay": 0}
        """)
        let model = BillDetailModel(
            billID: "119-hr-5",
            sources: try sources(congressGovDelay: .milliseconds(600), rollCalls: [call], stats: [stats]),
            budget: .milliseconds(50)
        )

        let visit = Task { await model.loadIfNeeded() }
        await waitForPage(model)

        XCTAssertNotNil(model.page)
        XCTAssertEqual(model.tallies.map(\.id), ["house-119-1-145"])
        visit.cancel()
        await visit.value
    }

    /// Leaving the page mid-load (or opening the sponsor over it) is not a
    /// failure: no error, and the page loads again when it reappears.
    func testLeavingMidLoadLoadsAgainOnReturn() async throws {
        let calls = Calls()
        let model = BillDetailModel(
            billID: "119-hr-5",
            sources: try sources(calls: calls, congressGovDelay: .milliseconds(200)),
            budget: .seconds(30)
        )

        let visit = Task { await model.loadIfNeeded() }
        for _ in 0..<1000 where calls.detail == 0 { await Task.yield() }
        visit.cancel()
        await visit.value

        XCTAssertNil(model.errorMessage, "A cancelled visit must not show \"Failed to load bill details\"")
        XCTAssertNil(model.page)
        XCTAssertTrue(model.isLoading)

        await model.loadIfNeeded()

        XCTAssertEqual(calls.detail, 2)
        XCTAssertNotNil(model.page)
        XCTAssertEqual(model.page?.actions.count, 1, "A cancelled read is asked again, not kept as an empty timeline")
        XCTAssertFalse(model.isLoading)
        XCTAssertNil(model.errorMessage)
    }

    /// Back from the sponsor before the left visit has wound down (one of
    /// its reads ignores cancellation): the return visit still loads.
    func testAQuickReturnLoadsWhileTheLeftVisitWindsDown() async throws {
        let calls = Calls()
        var stubs = try self.sources(calls: calls, congressGovDelay: .zero)
        let detail = try detail()
        stubs.detail = { _ in
            calls.detail += 1
            if calls.detail == 1 {
                await withCheckedContinuation { done in
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.3) { done.resume() }
                }
            }
            return detail
        }
        let model = BillDetailModel(billID: "119-hr-5", sources: stubs, budget: .seconds(30))

        let left = Task { await model.loadIfNeeded() }
        for _ in 0..<1000 where calls.detail == 0 { await Task.yield() }
        left.cancel()

        await model.loadIfNeeded()

        XCTAssertEqual(calls.detail, 2)
        XCTAssertFalse(try XCTUnwrap(model.page).isFallback)
        XCTAssertFalse(model.isLoading)

        await left.value
        XCTAssertNotNil(model.page, "The left visit, winding down, must not clear the page")
        XCTAssertNil(model.errorMessage)
        XCTAssertFalse(model.isLoading)
    }

    /// The timeline showed, then the sponsor opened over the page. The
    /// return visit keeps it, and does not ask Congress.gov for it again
    /// (here that second read would have failed).
    func testAReturnVisitKeepsTheSectionsAlreadyShown() async throws {
        final class Count { var actions = 0; var cosponsors = 0 }
        let count = Count()
        var stubs = try self.sources(congressGovDelay: .zero)
        let actions = try actions()
        stubs.actions = { _ in
            count.actions += 1
            if count.actions > 1 { throw URLError(.timedOut) }
            return .init(rows: actions)
        }
        stubs.cosponsors = { _ in
            count.cosponsors += 1
            if count.cosponsors == 1 { try await Task.sleep(for: .seconds(30)) }
            return .init(rows: [])
        }
        let model = BillDetailModel(billID: "119-hr-5", sources: stubs, budget: .milliseconds(50))

        let left = Task { await model.loadIfNeeded() }
        await waitForPage(model)
        XCTAssertEqual(model.page?.actions.count, 1)
        left.cancel()
        await left.value

        await model.loadIfNeeded()

        XCTAssertEqual(model.page?.actions.count, 1, "The timeline already shown stays")
        XCTAssertEqual(count.actions, 1, "What arrived is not asked for again")
        XCTAssertEqual(count.cosponsors, 2)
        XCTAssertFalse(model.isLoading)
        XCTAssertNil(model.errorMessage)
    }

    /// No summary in the database, and Congress.gov's still on its way: the
    /// page says it is loading, not that Congress.gov never published one.
    func testThePartialPageSaysTheSummaryIsStillLoading() async throws {
        let model = BillDetailModel(
            billID: "119-hr-5",
            sources: try sources(congressGovDelay: .milliseconds(600), db: dbBill(crsSummary: nil)),
            budget: .milliseconds(50)
        )

        let visit = Task { await model.loadIfNeeded() }
        await waitForPage(model)

        let first = try XCTUnwrap(model.page)
        XCTAssertTrue(first.summaryPending)
        XCTAssertTrue(first.summaryParagraphs.isEmpty)

        await visit.value

        let full = try XCTUnwrap(model.page)
        XCTAssertFalse(full.summaryPending)
        XCTAssertTrue(full.summaryParagraphs.isEmpty)
    }

    /// One of the requests fails, or is older than the rest. The page keeps what is certain and says nothing about who is
    /// next: H. Con. Res. 9 waited for the House, which had agreed, and H.R. 2400, a law, for the President.
    func testAPageThatIsNotCompleteNamesNobodyNext() async throws {
        typealias Step = BillsCongressGov.Action
        let house = Step(actionDate: nil, text: "Passed/agreed to in House: On motion to suspend the rules and agree to the resolution Agreed to by voice vote.", actionCode: "8000")
        let senate = Step(actionDate: nil, text: "Passed/agreed to in Senate: Resolution agreed to in Senate without amendment by Voice Vote.", actionCode: "17000")
        let message = Step(actionDate: nil, text: "Message on Senate action sent to the House.", actionCode: nil)
        let law = Step(actionDate: nil, text: "Became Public Law No: 119-151.", actionCode: "36000")
        func standing(_ number: String, latest: Step?, count: Int? = nil, steps: [Step]?, isCut: Bool = false, enrolled: Bool?) async throws -> String? {
            var stubs = try self.sources(congressGovDelay: .zero, db: dbBill(stage: "unknown"))
            let detail = try latest.map {
                try decode(BillsCongressGov.Detail.self, #"{"title": "Clean Water Restoration Act", "latestAction": {"text": "\#($0.text!)"}, "actions": {"count": \#(count ?? steps?.count ?? 3)}}"#)
            }
            let texts = try decode([BillsCongressGov.TextVersion].self, enrolled == true ? #"[{"type": "Enrolled Bill"}]"# : #"[{"type": "Introduced in House"}]"#)
            stubs.detail = { _ in
                guard let detail else { throw URLError(.timedOut) }
                return detail
            }
            stubs.actions = { _ in
                guard let steps else { throw URLError(.timedOut) }
                return .init(rows: steps, hasMore: isCut)
            }
            stubs.textVersions = { _ in
                guard enrolled != nil else { throw URLError(.timedOut) }
                return texts
            }
            let model = BillDetailModel(billID: "\(FloorWeb.currentCongress())-\(number)", sources: stubs)
            await model.loadIfNeeded()
            return model.page?.standing()
        }

        let both = [message, senate, house]
        var said = try await standing("hconres-9", latest: message, steps: both, enrolled: nil)
        XCTAssertEqual(said, "Passed the Senate")
        said = try await standing("hconres-9", latest: message, steps: both, enrolled: true)
        XCTAssertEqual(said, "Passed both chambers")

        said = try await standing("hr-2400", latest: message, steps: nil, enrolled: true)
        XCTAssertEqual(said, "Passed both chambers")
        said = try await standing("hr-2400", latest: message, steps: both, enrolled: true)
        XCTAssertEqual(said, "Passed both chambers. The President is next.")
        said = try await standing("hr-2400", latest: message, steps: [message, law] + both, enrolled: true)
        XCTAssertEqual(said, "Became law")

        said = try await standing("hr-26", latest: house, steps: [house], enrolled: nil)
        XCTAssertEqual(said, "Passed the House. Senate is next.")
        said = try await standing("hr-26", latest: house, steps: [house], isCut: true, enrolled: false)
        XCTAssertEqual(said, "Passed the House")
        // The Senate has just voted, and the step is still to come.
        said = try await standing("hr-26", latest: message, count: 1, steps: [house], enrolled: false)
        XCTAssertEqual(said, "Passed the House")
        // S. 4668: these words stand at October 5 and at December 21. The House passed it, and the Senate agreed, between them.
        said = try await standing("s-4668", latest: message, count: 9, steps: [message, senate], enrolled: false)
        XCTAssertEqual(said, "Passed the Senate")
        // Congress.gov's own answer for the bill never comes, so nobody knows whether these are all its steps.
        said = try await standing("s-4668", latest: nil, steps: [message, senate], enrolled: false)
        XCTAssertEqual(said, "Passed the Senate")
    }

    /// Neither source has the bill: the error shows.
    func testNoSourceShowsTheError() async throws {
        var stubs = try self.sources(congressGovDelay: .zero)
        stubs.bill = { _ in nil }
        stubs.detail = { _ in throw URLError(.timedOut) }
        let model = BillDetailModel(billID: "119-hr-5", sources: stubs, budget: .milliseconds(50))

        await model.loadIfNeeded()

        XCTAssertNil(model.page)
        XCTAssertEqual(model.errorMessage, "Failed to load bill details. Please try again.")
        XCTAssertFalse(model.isLoading)
    }
}

/// The database copy keeps a stage, not Congress.gov's latest-action text.
final class BillsStageStatusTests: XCTestCase {

    private func bill(_ id: String, stage: String?) -> Bill {
        Bill(
            id: id, title: "Clean Water Restoration Act", introducedAt: "2026-12-03",
            crsSummary: nil, policyArea: nil, sourceURL: nil,
            sponsorBioguideID: nil, sponsorName: nil, sponsorParty: nil,
            sponsorState: nil, legislativeStage: stage
        )
    }

    func testDatabaseRowsShowTheirStoredStage() {
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: "referred")).status.listLabel, "In Committee")
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: "subcommittee")).status, .committee)
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: "introduced")).status, .introduced)
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: "enacted")).status, .law)
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: "passed_both")).status, .both)
        // The stage says one chamber passed it, not which: the Senate
        // passing an amended House bill is "passed_one" too.
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: "passed_one")).status.listLabel, "Passed One Chamber")
        XCTAssertEqual(BillsListItem(bill: bill("119-s-12", stage: "passed_one")).status, .passedOne)
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: "floor")).status.listLabel, "In Progress")
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: "dead")).status.listLabel, "Failed / Vetoed")
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: "unknown")).status, .progress)
        XCTAssertEqual(BillsListItem(bill: bill("119-hr-5", stage: nil)).status, .progress)
    }

    func testCongressGovRowsStillReadTheLatestAction() throws {
        let live = try JSONDecoder().decode(BillsCongressGov.ListBill.self, from: Data("""
        {"congress": 119, "type": "HR", "number": "5", "title": "Clean Water Restoration Act",
         "latestAction": {"actionDate": "2026-12-04", "text": "Became Public Law No: 119-60."}}
        """.utf8))
        XCTAssertEqual(try XCTUnwrap(BillsListItem(live: live, sponsor: nil)).status, .law)
        // H.R. 1043 is a law. A committee filed its report after that.
        let filed = try JSONDecoder().decode(BillsCongressGov.ListBill.self, from: Data("""
        {"congress": 119, "type": "HR", "number": "1043", "title": "La Paz County Solar Energy and Job Creation Act",
         "latestAction": {"actionDate": "2026-02-11", "text": "By Senator Lee from Committee on Energy and Natural Resources filed written report."}}
        """.utf8))
        XCTAssertEqual(BillsListItem(live: filed, sponsor: bill("119-hr-1043", stage: "enacted"))?.status, .law)
        XCTAssertEqual(BillsListItem(live: filed, sponsor: bill("119-hr-1043", stage: "unknown"))?.status, .progress)
        // As on the website: 196 bills of December 2026.
        XCTAssertEqual(BillsStatus(latestAction: "Presented to President."), .both)
    }
}

/// A new Congress convenes at noon on January 3 of odd years.
final class CurrentCongressTests: XCTestCase {

    private func date(_ iso: String) -> Date {
        ISO8601DateFormatter().date(from: iso)!
    }

    func testTheCongressNumberTurnsOverAtNoonOnJanuaryThird() {
        for (moment, congress) in [("2026-12-06T12:00:00Z", 119), ("2027-01-03T16:59:59Z", 119), ("2027-01-03T17:00:00Z", 120),
                                   ("2028-01-03T18:00:00Z", 120), ("2029-01-03T16:59:59Z", 120), ("2029-01-03T17:00:00Z", 121)] {
            XCTAssertEqual(FloorWeb.currentCongress(date(moment)), congress, moment)
            XCTAssertEqual(CongressAPI.sitting(at: date(moment)), congress, moment)
        }
    }

    /// The Bills tab's default and the House lookup follow the date, not a
    /// number fixed in the code.
    func testBillsAndMemberLookupUseTodaysCongress() {
        let today = FloorWeb.currentCongress()
        XCTAssertEqual(BillsFormat.congressMax, today)
        XCTAssertEqual(MembersCongress.current, today)
        XCTAssertEqual(CongressAPI.currentCongress, CongressAPI.sitting(at: Date()))
    }
}

final class BillDetailPresentationTests: XCTestCase {
    private func page(_ status: BillsStatus, id: String = "119-hr-9612", title: String = "American Enrichment Deployment Act",
                      actions: [BillsCongressGov.Action] = []) -> BillPage {
        BillPage(key: BillKey(id: id)!, title: title, status: status,
                 sponsor: nil, summaryParagraphs: [], summaryPending: false,
                 actionsPartial: false, hasAllActions: true, cosponsorsPartial: false, actions: actions, cosponsors: [], committees: [],
                 committeeCount: 0, textVersions: [], congressGovURL: nil, isFallback: false)
    }

    private func step(_ text: String, _ code: String? = nil) -> BillsCongressGov.Action { .init(actionDate: nil, text: text, actionCode: code) }

    func testStatusLineAndFourStopTrack() {
        let inHouse = step("Passed/agreed to in House: On passage Passed by the Yeas and Nays: 226 - 188 (Roll no. 35).", "8000")
        let inSenate = step("Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.", "17000")
        let house = page(.passedHouse, id: "\(FloorWeb.currentCongress())-hr-9612", actions: [inHouse])
        XCTAssertEqual(house.statusWord, "Passed the House")
        XCTAssertEqual(house.standing(), "Passed the House. Senate is next.")
        XCTAssertEqual(house.stops.map(\.label), ["Introduced", "House", "Senate", "President"])
        XCTAssertEqual(house.stops.map(\.reached), [true, true, false, false])
        XCTAssertTrue(page(.law).stops.allSatisfy(\.reached))
        XCTAssertEqual(page(.committee).stops.map(\.reached), [true, false, false, false])
        XCTAssertEqual(page(.passedSenate, id: "\(FloorWeb.currentCongress())-s-5", actions: [inSenate]).standing(), "Passed the Senate. House is next.")
        // Nothing is next for a bill of a Congress that is over, or for one stop only.
        XCTAssertEqual(page(.passedHouse, id: "118-hr-9612", actions: [inHouse]).standing(), "Passed the House")
        XCTAssertEqual(house.standing(in: FloorWeb.currentCongress() + 1), "Passed the House")
        XCTAssertEqual(page(.passedOne).standing(), page(.passedOne).statusWord)
        XCTAssertEqual(page(.passedSenate, id: "119-s-5").stops.map(\.label), ["Introduced", "Senate", "House", "President"])
        XCTAssertEqual(page(.introduced, id: "119-sres-984").stops.map(\.label), ["Introduced", "Senate"])
    }

    /// Real steps of December 2026. Of some 1,260 bills one chamber had passed, the page said that neither had.
    func testWhereABillStandsComesFromTheCodesOfItsSteps() {
        let house = step("Passed/agreed to in House: On passage Passed by the Yeas and Nays: 226 - 188 (Roll no. 35).", "8000")
        let senate = step("Passed/agreed to in Senate: Passed Senate with an amendment by Unanimous Consent.", "17000")
        let rule = step("Rule H. Res. 988 passed House.", "H1L220")

        // H.R. 26 waits in a committee of the Senate.
        let inSenate = "Received in the Senate and Read twice and referred to the Committee on Energy and Natural Resources."
        XCTAssertEqual(BillPage.status(latestAction: inSenate, stage: "referred", actions: [step(inSenate), house, step("Introduced in House", "Intro-H")]), .passedHouse)
        // H.R. 9600 came back from the Senate with changes. S. 162 passed both chambers in the same words.
        XCTAssertEqual(BillPage.status(latestAction: "Message on Senate action sent to the House.", stage: "unknown", actions: [senate, house]), .passedSenate)
        XCTAssertEqual(BillPage.status(latestAction: "Motion to reconsider laid on the table Agreed to without objection.", stage: "unknown", actions: [house, senate], enrolled: true), .both)
        // The House agreed to the rule for H.R. 4366, not to the bill, and the Senate rejected H. Con. Res. 89.
        XCTAssertEqual(BillPage.status(latestAction: rule.text, stage: "floor", actions: [rule, step("Placed on the Union Calendar, Calendar No. 385.")]), .progress)
        XCTAssertEqual(BillPage.status(latestAction: "Failed of passage in Senate by Yea-Nay Vote. 49 - 50.", stage: "dead", actions: [house]), .failed)

        let stops = { (actions: [BillsCongressGov.Action], id: String) in self.page(.committee, id: id, actions: actions).stops.map(\.reached) }
        XCTAssertEqual(stops([house], "119-hr-26"), [true, true, false, false])
        XCTAssertEqual(stops([senate, house], "119-hr-9600"), [true, true, true, false])
        XCTAssertEqual(stops([rule], "119-hr-4366"), [true, false, false, false])
        XCTAssertEqual(stops([senate], "119-sres-120"), [true, true])
    }

    /// The House failed to override the veto of H.R. 131 on January 8, 2026. H.R. 185 was passed again by both chambers.
    func testAVetoStandsUntilTheBillIsALaw() {
        let vetoed = [step("The Chair directed the Clerk to notify the Senate of the action of the House.", "H8D000"),
                      step("Failed of passage in House over veto On passage, the objections of the President to the contrary notwithstanding Failed.", "33000"),
                      step("Vetoed by President.", "31000"), step("Presented to President.", "28000"),
                      step("Passed/agreed to in Senate: Passed Senate without amendment by Voice Vote.", "17000"),
                      step("Passed House: On motion to suspend the rules and pass the bill Agreed to by voice vote.", "8000")]
        let id = "\(FloorWeb.currentCongress())-hr-131"
        let now = page(BillPage.status(latestAction: vetoed[0].text, stage: "unknown", actions: vetoed, enrolled: true), id: id, actions: vetoed)
        XCTAssertEqual(now.standing(), "Vetoed by the President")
        XCTAssertEqual(now.standingTerm, "veto")
        XCTAssertTrue(now.stops.allSatisfy(\.reached))

        let again = [step("Became Public Law No: 119-164.", "36000"), step("Passed Senate over veto: Passed Senate over veto by Yea-Nay Vote. 98 - 1.", "34000"),
                     step("Passed House over veto Two-thirds of the Members present having voted in the affirmative the bill is passed.", "32000")]
        XCTAssertEqual(BillPage.status(latestAction: again[0].text, stage: "enacted", actions: again + vetoed.dropFirst(2), enrolled: true), .law)
        // On the day between the two votes it is still vetoed.
        XCTAssertEqual(BillPage.status(latestAction: again[2].text, stage: "unknown", actions: [again[2]] + vetoed.dropFirst(2), enrolled: true), .vetoed)
    }

    /// Real last steps of December 2026. A committee that has reported a bill no longer has it, and the Rules Committee's
    /// resolution is about the debate.
    func testABillIsInCommitteeUntilTheCommitteeIsDoneWithIt() {
        let referred = step("Referred to the House Committee on Appropriations.", "H11100")
        for (id, latest, expected) in [
            ("119-hr-9022", "Rules Committee Resolution H. Res. 1377 Reported to House. Rule provides for consideration of H.R. 1181 and H.R. 9022.", BillsStatus.progress),
            ("119-s-2342", "By Senator Cotton from Select Committee on Intelligence filed written report. Report No. 119-51. Minority views filed.", .progress),
            ("119-hr-744", "Reported by the Committee on Transportation and Infrastructure. H. Rept. 119-320.", .progress),
            ("119-hr-5498", "Supplemental report filed by the Committee on Small Business, H. Rept. 119-716, Part II.", .progress),
            ("119-hr-3426", "Senate Committee on Environment and Public Works discharged by Unanimous Consent.", .progress),
            // The thirty days were over in June, and no step says so.
            ("119-s-1602", "Referred sequentially to the Committee on Commerce, Science, and Transportation, for 30 calendar days, and if not reported by that day, the Committee be discharged from further consideration thereof, and the bill be placed on the calendar.", .progress),
            ("119-hr-3168", "Ordered to be Reported in the Nature of a Substitute (Amended) by Voice Vote.", .committee),
            ("119-s-1", "Committee on the Judiciary. Ordered to be reported without amendment favorably.", .committee),
            ("119-hr-1110", "Subcommittee on Energy and Mineral Resources Discharged", .committee),
            ("119-sjres-59", "Motion to discharge Senate Committee on Foreign Relations rejected by Yea-Nay Vote. 47 - 53.", .committee)
        ] {
            XCTAssertEqual(BillsStatus(latestAction: latest), expected, id)
            XCTAssertEqual(BillPage.status(latestAction: latest, stage: "referred", actions: []), expected, id)
            XCTAssertEqual(BillPage.status(latestAction: latest, stage: "referred", actions: [step(latest), referred]), expected, id)
        }
        // S. 1555 is on the calendar, and its committee held another hearing. S. Res. 65 was written by one committee and sent to another.
        let hearing = "Committee on Small Business and Entrepreneurship. Hearings held."
        let reported = step("Committee on the Judiciary. Original measure reported to Senate by Senator Grassley.", "14000")
        XCTAssertEqual(BillPage.status(latestAction: hearing, stage: "unknown", actions: [step(hearing), reported, referred]), .progress)
        XCTAssertEqual(BillPage.status(latestAction: referred.text, stage: "referred", actions: [referred, reported]), .committee)
        // One committee has reported H.R. 3168, and in July another one ordered it to be reported.
        let ordered = step("Ordered to be Reported in the Nature of a Substitute (Amended) by Voice Vote.")
        XCTAssertEqual(BillPage.status(latestAction: ordered.text, stage: "committee", actions: [ordered, reported, ordered, referred]), .committee)
        // The House debates it today, and the stored stage is from last night.
        XCTAssertEqual(BillPage.status(latestAction: "DEBATE - The House proceeded with forty minutes of debate.", stage: "referred", actions: []), .progress)
        // H.R. 744 has this stage and was reported, H.R. 3168 has it and was not.
        XCTAssertEqual(BillPage.status(latestAction: nil, stage: "committee", actions: []), .progress)
        XCTAssertEqual(BillPage.status(latestAction: nil, stage: "referred", actions: []), .committee)
    }

    /// Real votes of 2025 and 2026. "Is next" is only for somebody who has not voted yet, or has to vote again.
    func testNobodyIsNextWhoHasVotedAlready() {
        let house = step("Passed/agreed to in House: On motion to suspend the rules and pass the bill, as amended Agreed to by voice vote.", "8000")
        let senate = step("Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.", "17000")
        let changed = step("Passed/agreed to in Senate: Passed Senate with an amendment by Unanimous Consent.", "17000")
        let no = step("Failed of passage/not agreed to in House: On motion to suspend the rules and pass the bill Failed by the Yeas and Nays.", "9000")
        let disagreed = step("Resolving differences -- House actions: On motion that the House suspend the rules and agree to the Senate amendment Failed.", "19500")
        for (number, actions, expected) in [
            ("hr-9600", [changed, house], "Passed the Senate. House is next."), // the Senate has changed it
            ("hr-4931", [disagreed, changed, house], "Passed the Senate"), // and the House has not agreed to that
            ("hconres-9", [senate, house], "Passed the Senate"), // both, before the text of both is there
            ("s-162", [house, senate], "Passed the House. Senate is next."),
            ("s-1383", [step("Passed/agreed to in House: On passage Passed by the Yeas and Nays: 218 - 213 (Roll no. 69).", "8000"), senate], "Passed the House"),
            ("s-2503", [no, senate], "Passed the Senate"),
            ("hr-26", [house], "Passed the House. Senate is next."), // the House has changed its own bill
            ("sres-120", [senate], "Passed the Senate"),
            ("sjres-3", [step("Message received in Senate: Returned to the Senate pursuant to the provisions of H.Res. 212."), senate], "Passed the Senate"),
            ("sjres-3", [step("Papers returned to Senate pursuant to H. Res. 212", "H1B000"), senate], "Passed the Senate"), // the day before
            ("hr-3426", [step("Senate returned papers to the House.", "H1B000"), house], "Passed the House. Senate is next."), // the House had asked for them
            // The record had this step for some days, by mistake. The bill never left its committee.
            ("hr-2280", [step("Presented to President.", "28000"), step("Referred to the Committee on Science, Space, and Technology.", "H11100")], "Passed both chambers")
        ] {
            let id = "\(FloorWeb.currentCongress())-\(number)"
            let status = BillPage.status(latestAction: actions[0].text, stage: "unknown", actions: actions)
            XCTAssertEqual(page(status, id: id, actions: actions).standing(), expected, number)
        }
    }

    /// The states vote on an amendment to the Constitution. No proposal of the 119th Congress has passed a chamber.
    func testAnAmendmentToTheConstitutionDoesNotGoToThePresident() {
        let votes = [step("Passed/agreed to in Senate: Passed Senate without amendment by Unanimous Consent.", "17000"),
                     step("Passed/agreed to in House: On passage Passed by the Yeas and Nays: 226 - 188 (Roll no. 35).", "8000")]
        for title in ["A joint resolution proposing amendments to the Constitution of the United States relative to the line item veto.",
                      "Proposing a balanced budget amendment to the Constitution of the United States."] {
            let amendment = page(.both, id: "\(FloorWeb.currentCongress())-hjres-2", title: title, actions: votes)
            XCTAssertEqual(amendment.standing(), "Passed both chambers")
            XCTAssertEqual(amendment.standingTerm, "resolution")
            XCTAssertEqual(amendment.stops.map(\.label), ["Introduced", "House", "Senate"])
            // A bill can only ask for one, as H.R. 37.
            XCTAssertEqual(page(.both, id: "\(FloorWeb.currentCongress())-hr-37", title: title, actions: votes).standing(), "Passed both chambers. The President is next.")
        }
    }

    /// The ⓘ has to be true of this very bill. In December 2026, H.R. 5362 had passed both chambers, and 106
    /// resolutions were agreed to by the one chamber they need, or by one of the two without the President.
    func testTheStatusIsExplainedByTheKindOfMeasure() {
        XCTAssertEqual(page(.passedHouse).standingTerm, "passed")
        XCTAssertEqual(page(.both, id: "119-hr-5362").standingTerm, "passedBoth")
        for id in ["119-sres-120", "119-hres-293", "119-sconres-7"] {
            for status in [BillsStatus.passedHouse, .passedSenate, .passedOne, .both] {
                XCTAssertEqual(page(status, id: id).standingTerm, "resolution", id)
            }
        }
        XCTAssertEqual(page(.passedOne, id: "119-sjres-98").standingTerm, "passed")
        for status in [BillsStatus.law, .both, .passedHouse, .passedSenate, .passedOne, .committee, .introduced, .progress, .vetoed, .failed] {
            XCTAssertNotNil(Glossary.entry(page(status).standingTerm), "\(status)")
        }
    }

    func testTimelineDeduplicatesDateAndTextAndRetainsSeparateActions() {
        let items: [BillsCongressGov.Action] = [
            .init(actionDate: "2026-11-09", text: "Passed House.", actionCode: "1"),
            .init(actionDate: "2026-11-09", text: " passed  house. ", actionCode: "2"),
            .init(actionDate: "2026-11-09", text: "Sent to Senate.", actionCode: "3"),
            .init(actionDate: "2026-11-08", text: "Passed House.", actionCode: "1"),
            .init(actionDate: "2026-11-08", text: nil, actionCode: "4")
        ]
        XCTAssertEqual(BillPage.timeline(items), [items[0], items[2], items[3]])
        XCTAssertEqual(BillPage.status(latestAction: "Referred to Senate committee.", stage: "passed_one", actions: items), .passedHouse)
        XCTAssertEqual(BillPage.readableName("Rep. Bishop, Sanford D., Jr. [D-GA-2]"), "Sanford D. Bishop Jr.")
    }

    /// The four titles a sponsor has in our database, and what follows the name.
    func testAStoredSponsorKeepsTheNameAndTheSeat() {
        for (stored, state, name, place) in [
            ("Rep. De La Cruz, Monica [R-TX-15]", "TX", "Monica De La Cruz", "Texas 15"),
            ("Sen. Alsobrooks, Angela D. [D-MD]", "MD", "Angela D. Alsobrooks", "Maryland"),
            ("Rescom. Hernández, Pablo Jose [D-PR-At Large]", "PR", "Pablo Jose Hernández", "Puerto Rico"),
            ("Del. King-Hinds, Kimberlyn [R-MP-At Large]", "MP", "Kimberlyn King-Hinds", "Northern Mariana Islands"),
        ] {
            let sponsor = BillPage.Sponsor.stored(stored, bioguideID: nil, party: nil, state: state)
            XCTAssertEqual([sponsor.name, sponsor.place], [name, place])
        }
    }

    /// Somebody who took their name back is no cosponsor.
    func testWithdrawnCosponsorsAreLeftOut() async throws {
        let key = try XCTUnwrap(BillKey(id: "119-hr-9612"))
        let found = try await Stub.serving({ request in
            guard request.url?.path.hasSuffix("/bill/119/hr/9612/cosponsors") == true else { return nil }
            return .init(body: """
            {"cosponsors": [{"bioguideId": "A1", "party": "D", "firstName": "Ann", "lastName": "One"},
                            {"bioguideId": "A2", "party": "R", "firstName": "Bob", "lastName": "Two", "sponsorshipWithdrawnDate": "2026-05-01"}],
             "pagination": {"count": 2}}
            """)
        }) { try await BillsCongressGov.cosponsors(key) }
        XCTAssertEqual(found.rows.map(\.bioguideId), ["A1"])
        let page = BillPage(key: key, title: "American Enrichment Deployment Act", status: .introduced,
                            sponsor: nil, summaryParagraphs: [], summaryPending: false,
                            actionsPartial: false, hasAllActions: true, cosponsorsPartial: found.hasMore, actions: [], cosponsors: found.rows, committees: [],
                            committeeCount: 0, textVersions: [], congressGovURL: nil, isFallback: false)
        XCTAssertEqual(page.cosponsorSummary, "1 cosponsor: 1 Democrat")
    }

    func testBillTextVersionNamesAndSourceDates() throws {
        for (label, wording) in [
            ("Enrolled Bill", "the final text passed by Congress"),
            ("Public Law", "the text signed into law"),
            ("Introduced in House", "the text as introduced"),
            ("Introduced in Senate", "the text as introduced"),
            ("Engrossed in House", "the text passed by the House"),
            ("Engrossed in Senate", "the text passed by the Senate"),
            ("Reported in House", "the text reported by committee"),
            ("Reported in Senate", "the text reported by committee"),
            ("Referred in Senate", "Referred in Senate")
        ] {
            let json = #"{"summary":"Example","source":{"kind":"bill-text","label":"\#(label)","date":"2025-01-30"}}"#
            let explanation = try JSONDecoder().decode(PlainEnglishExplanation.self, from: Data(json.utf8))
            XCTAssertEqual(explanation.billSourceDescription, "\(wording), Jan 30, 2025", label)
        }
    }

    func testSecondaryVoteRowsWithAndWithoutAQuestion() {
        for question in ["On the Cloture Motion", nil] {
            let tally = BillDetailModel.Tally(id: "senate-119-1-5", chamber: .senate, date: "2025-01-17",
                                              question: question, result: "Cloture invoked", parties: [], yea: 61, nay: 35)
            let outcome = "Cloture invoked 61 to 35 · Jan 17"
            XCTAssertEqual(tally.linkLabel, question.map { "\($0) · \(outcome)" } ?? outcome)
        }
        // A new vote whose count settles nothing shows the count alone.
        let open = BillDetailModel.Tally(id: "senate-119-2-4999", chamber: .senate, date: "2026-12-20",
                                         question: "On Passage of the Bill", result: nil, parties: [], yea: 55, nay: 45)
        XCTAssertEqual(open.linkLabel, "On Passage of the Bill · 55 to 45 · Dec 20")
    }

    func testExplanationResponseMapping() {
        typealias Result = BallotWatchAPI.PlainEnglishResult
        func decode(_ json: String) -> Result { Result(data: Data(json.utf8)) }
        let ready = decode(#"{"status":"ok","explanation":{"summary":"Changes eligibility."}}"#)
        guard case .ready(let explanation) = ready else { return XCTFail("Missing explanation") }
        XCTAssertEqual(explanation.summary, "Changes eligibility.")
        XCTAssertEqual(decode(#"{"status":"no_source"}"#), .noSource)
        XCTAssertEqual(decode(#"{"status":"unavailable"}"#), .unavailable)
        XCTAssertEqual(decode(#"{"status":"ok","explanation":{"summary":""}}"#), .failed)
        XCTAssertEqual(decode(#"{"status":"failed"}"#), .failed)
        XCTAssertEqual(decode("invalid"), .failed)
    }

    func testPaginationFollowsOffsetAndKeepsRecordsAtCapOrLaterFailure() async throws {
        struct Page: Decodable {
            let items: [Int]
            let pagination: Pagination
            struct Pagination: Decodable { let next: String? }
        }
        func collect(_ pages: [Data]) async throws -> BillsCongressGov.Records<Int> {
            try await BillsCongressGov.collectPages { offset in
                let page = try JSONDecoder().decode(Page.self, from: pages[offset / 250])
                return (page.items, page.pagination.next)
            }
        }
        let pages = (0..<4).map { n in
            Data(#"{"items":[\#(n)],"pagination":{"next":"https://api.congress.gov/page?limit=250&offset=\#((n+1)*250)"}}"#.utf8)
        }
        let capped = try await collect(pages)
        XCTAssertTrue(capped.hasMore)
        XCTAssertEqual(capped.rows, [0,1,2,3])
        let complete = try await collect([pages[0], Data(#"{"items":[5],"pagination":{}}"#.utf8)])
        XCTAssertEqual(complete.rows, [0,5])
        XCTAssertFalse(complete.hasMore)
        let partial = try await collect([pages[0], Data()])
        XCTAssertEqual(partial.rows, [0])
        XCTAssertTrue(partial.hasMore)
    }
}
