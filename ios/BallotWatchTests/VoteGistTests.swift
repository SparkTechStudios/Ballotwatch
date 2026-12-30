import XCTest
@testable import BallotWatch

@MainActor
final class VoteGistTests: XCTestCase {
    private let reporting = BillGist(text: "Changes supply chain reporting.", byAI: true)
    private func row(_ billID: String?) -> ProfileVote {
        let vote = BallotWatchAPI.VoteWithBill(politicianID: "B000490", billID: billID, rollCallID: "house-119-2-339",
                                               positionRaw: "Nay", votedAt: "2026-12-03", sourceURL: nil, bill: nil)
        let call = RollCall(id: "house-119-2-339", billID: "119-hr-3495", question: "On Passage",
                            description: nil, votedAt: nil, createdAt: nil)
        return ProfileVote(vote: vote, call: call, stats: nil, fallbackTitle: "Supply Chain Act")
    }
    func testBillAndGistFollowTheRollCallWhenVoteHasNoBill() {
        XCTAssertEqual(row(nil).billID, "119-hr-3495")
        XCTAssertEqual(row(nil).title, "Supply Chain Act")
        XCTAssertEqual(row(nil).gist(cached: ["119-hr-3495": reporting]), reporting)
        XCTAssertEqual(row("119-hr-2").billID, "119-hr-2")
    }
    func testMissingExplanationLeavesGistEmpty() {
        XCTAssertNil(row(nil).gist(cached: [:]))
    }
    func testMotionUsesItsSubjectAndGlossaryWithoutABill() {
        let call = RollCall(id: "senate-119-2-293", billID: nil, question: "On the Cloture Motion",
                            description: "Motion to Invoke Cloture: S. Res. 979; An executive resolution on nominations.",
                            votedAt: nil, createdAt: nil)
        let vote = ProfileVote(vote: row(nil).vote, call: call, stats: nil, fallbackTitle: nil)
        XCTAssertNil(vote.billID)
        XCTAssertEqual(vote.title, "Motion to Invoke Cloture: S. Res. 979")
        XCTAssertEqual(vote.gist(cached: [:]), BillGist(text: Glossary.entry("cloture")!.def + " An executive resolution on nominations."))
        XCTAssertEqual(vote.rowGist(cached: [:]), "An executive resolution on nominations.", "a list says only what is special about this vote")
    }

    private func titledVote(_ raw: String, _ billID: String = "119-hres-1679") -> ProfileVote {
        let source = row(billID)
        return ProfileVote(vote: source.vote, call: source.call, stats: nil, fallbackTitle: raw)
    }

    func testSenateDisapprovalResolutionPreservesQuotedSubject() {
        let title = "A joint resolution providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Environmental Protection Agency relating to “California State Nonroad Engine Pollution Control Standards; Commercial Harbor Craft”."
        let expected = "Overturning the EPA rule on “California State Nonroad Engine Pollution Control Standards; Commercial Harbor Craft”"
        XCTAssertEqual(titledVote(title, "119-sjres-210").title, expected)
        // The stored Senate title omits “to” before the opening quote.
        XCTAssertEqual(titledVote(title.replacingOccurrences(of: "relating to", with: "relating"), "119-sjres-210").title, expected)
    }

    func testHouseDisapprovalResolutionNamesAgencyAndSubject() {
        let title = "Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the FINAL RULE submitted by Treasury with respect to Capital Standards."
        XCTAssertEqual(titledVote(title, "119-hjres-12").title, "Overturning the Treasury rule on Capital Standards")
    }

    func testDisapprovalResolutionEntitledAndAgencyOnly() {
        let base = "Congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Department of Labor"
        XCTAssertEqual(titledVote(base + " entitled \"Retirement Security\".").title,
                       "Overturning the Department of Labor rule on \"Retirement Security\"")
        XCTAssertEqual(titledVote(base + ".").title, "Overturning a rule from the Department of Labor")
    }

    func testCRAOnlyDropsTrailingDocumentTypesAndKeepsTheClosingQuote() {
        let base = "Congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Environmental Protection Agency"
        let subject = "“California standards; Final Rule; Commercial Harbor Craft Regulations"
        let suffix = "; Notice of Decision; FINAL RULE.; Interim Final Rule; Direct Final Rule; Request for Authorization; Opportunity for Public Hearing and Comment!”"
        XCTAssertEqual(titledVote(base + " entitled " + subject + suffix).title, "Overturning the EPA rule on " + subject + "”")
        XCTAssertEqual(titledVote(base).title, "Overturning a rule from the EPA")
    }

    func testCRAKeepsSingleSegmentAndRequiresExactDocumentType() {
        let base = "Congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Department of Labor entitled "
        for subject in ["\"Final Rule\"", "Benefits; Proposed Final Rule", "Benefits; Notice of Decision Regarding Pensions"] {
            XCTAssertEqual(titledVote(base + subject).title, "Overturning the Department of Labor rule on " + subject)
        }
        XCTAssertEqual(titledVote(base + "\"Final Rule; Notice of Decision\"").title,
                       "Overturning the Department of Labor rule on \"Final Rule\"")
    }

    func testHouseRulesListOneThreeOrFiveDistinctMeasuresInOrder() {
        let base = "Providing for consideration of the bill (H.R. 11142)"
        XCTAssertEqual(titledVote(base).title, "House rules for debating H.R. 11142")
        let three = base + ", the resolution (H.J. Res. 12), and the bill (S. 500)"
        XCTAssertEqual(titledVote(three).title, "House rules for debating H.R. 11142, H.J.Res. 12 and S. 500")
        let five = three + ", the bill (H.R. 3495), and the bill (H.R. 5012), including debate on (H.R. 11142)."
        XCTAssertEqual(titledVote(five).title, "House rules for debating H.R. 11142, H.J.Res. 12, S. 500 and 2 more")
    }

    func testOtherTitlesUseTidyAndPlaceholdersKeepBillDisplay() {
        let noNumbers = "Providing for consideration of a question of privilege."
        XCTAssertEqual(titledVote(noNumbers).title, BillsFormat.tidy(noNumbers))
        XCTAssertEqual(titledVote("American Franchise Act").title, "American Franchise Act")
        XCTAssertEqual(titledVote("To improve retirement security.").title, "Improve retirement security")
        XCTAssertEqual(titledVote("SJRES 210", "119-sjres-210").title, "S.J.Res. 210")
    }

    private func groupedVote(_ roll: String, _ bill: String?, _ day: String) -> ProfileVote {
        let vote = BallotWatchAPI.VoteWithBill(politicianID: "B000490", billID: nil, rollCallID: roll,
                                               positionRaw: "Yea", votedAt: day, sourceURL: nil, bill: nil)
        let call = RollCall(id: roll, billID: bill, question: nil, description: nil, votedAt: day, createdAt: nil)
        return ProfileVote(vote: vote, call: call, stats: nil, fallbackTitle: nil)
    }

    func testVoteBlocksPreserveDayBillAndRollCallFeedOrder() {
        let a = groupedVote("first", "119-hr-1", "2026-12-01")
        let b = groupedVote("second", "119-hr-2", "2026-12-01")
        let c = groupedVote("third", "119-hr-1", "2026-12-03")
        let d = groupedVote("fourth", "119-hr-1", "2026-12-01T22:00:00Z")
        let groups = PoliticianDetailModel.dayGroups([a, b, c, d], calendar: PoliticianDetailModel.voteCalendar)
        XCTAssertEqual(groups.map(\.date), [a.vote.date, c.vote.date])
        XCTAssertEqual(groups.map { $0.blocks.map(\.id) }, [[a.id, b.id], [c.id]])
        XCTAssertEqual(groups.first?.blocks.first?.additional.map(\.id), [d.id])
        XCTAssertTrue(groups.last?.blocks.first?.additional.isEmpty == true)
    }

    func testBilllessVotesRemainSeparateOnTheSameDay() {
        let a = groupedVote("cloture", nil, "2026-12-03")
        let b = groupedVote("nomination", nil, "2026-12-03")
        let groups = PoliticianDetailModel.dayGroups([a, b], calendar: PoliticianDetailModel.voteCalendar)
        XCTAssertEqual(groups.map { $0.blocks.map(\.id) }, [[a.id, b.id]])
    }

    func testVoteDateLabelAddsYearOutsideCurrentCalendarYear() throws {
        let calendar = PoliticianDetailModel.voteCalendar
        let now = try XCTUnwrap(DateParsing.date(from: "2026-01-01"))
        let past = try XCTUnwrap(DateParsing.date(from: "2025-12-03"))
        let day = try XCTUnwrap(DateParsing.date(from: "2026-12-03"))
        XCTAssertEqual(PoliticianDetailModel.voteDateLabel(day, weekday: true, now: now, calendar: calendar), "Thu, Dec 3")
        XCTAssertEqual(PoliticianDetailModel.voteDateLabel(past, weekday: true, now: now, calendar: calendar), "Wed, Dec 3, 2025")
        XCTAssertEqual(PoliticianDetailModel.voteDateLabel(day, weekday: false, now: now, calendar: calendar), "Dec 3")
    }

    private func resultVote(_ question: String?, _ yes: Int, _ no: Int, senate: Bool = false) -> ProfileVote {
        // The Senate id is newer than the Senate's lists, so only the count speaks.
        let id = senate ? "senate-119-2-4999" : "house-119-2-339"
        let call = RollCall(id: id, billID: "119-hr-3495", question: question, description: nil, votedAt: nil, createdAt: nil)
        let stats = RollCallStats(rollCallID: id, demYea: yes, demNay: no, repYea: nil, repNay: nil, indYea: nil, indNay: nil)
        return ProfileVote(vote: row(nil).vote, call: call, stats: stats, fallbackTitle: nil)
    }

    func testFinalPassageAndResolutionNameTheMeasureInTheSheet() {
        for question in ["On Passage", "On Motion to Suspend the Rules and Pass, as Amended", "On the Conference Report"] {
            let item = resultVote(question, 300, 120)
            XCTAssertEqual(item.result, "Passed 300 to 120.", question)
            XCTAssertTrue(item.sheetSummary(member: "Bishop", party: .democrat).hasSuffix("The bill passed 300 to 120."), question)
        }
        let resolution = resultVote("On Agreeing to the Resolution", 237, 180)
        XCTAssertEqual(resolution.result, "Passed 237 to 180.")
        XCTAssertTrue(resolution.sheetSummary(member: "Bishop", party: .democrat).hasSuffix("The resolution passed 237 to 180."))
        XCTAssertEqual(resultVote("On Motion to Suspend the Rules and Pass", 237, 180).result, "Failed 237 to 180.")
        XCTAssertEqual(resultVote("Passage, Objections of the President To The Contrary Notwithstanding", 237, 180).result,
                       "Veto sustained 237 to 180.")
    }
    func testAmendmentResultNamesTheAmendmentInBothPlaces() {
        let item = resultVote("On Agreeing to the Amendment", 76, 350)
        XCTAssertEqual(item.result, "Amendment failed 76 to 350.")
        XCTAssertEqual(item.sheetSummary(member: "Bishop", party: .democrat), "Bishop voted against the amendment. It failed 76 to 350.")
    }
    func testSenateAmendmentStoredWithoutAQuestionIsNamed() {
        let call = RollCall(id: "senate-119-1-564", billID: "119-s-2296", question: nil,
                            description: "Curtis Amdt. No. 3697; To require a review of the methodologies.", votedAt: nil, createdAt: nil, officialResult: "Rejected")
        let stats = RollCallStats(rollCallID: call.id, demYea: 1, demNay: 46, repYea: 50, repNay: nil, indYea: nil, indNay: nil)
        let item = ProfileVote(vote: row(nil).vote, call: call, stats: stats, fallbackTitle: nil)
        XCTAssertEqual(item.result, "Amendment failed 51 to 46.")   // it needed 60
    }
    func testRecommitResultNamesTheMotion() {
        let item = resultVote("On Motion to Recommit", 205, 218)
        XCTAssertEqual(item.result, "Motion to recommit failed 205 to 218.")
        XCTAssertEqual(item.sheetSummary(member: "Bishop", party: .democrat),
                       "Bishop voted against the motion to recommit. It failed 205 to 218.")
    }
    func testMotionToTableAnOverrideIsNotAVetoOverride() {
        let item = resultVote("On the Motion to Table the Veto Override", 220, 200)
        XCTAssertEqual(item.result, "Motion to table the veto override passed 220 to 200.")
    }
    func testClotureOnAnotherMotionStillNamesCloture() {
        let item = resultVote("On Cloture on the Motion to Proceed", 61, 35, senate: true)
        XCTAssertEqual(item.result, "Cloture invoked 61 to 35.")
        XCTAssertEqual(item.sheetSummary(member: "Sanders", party: .independent), "Sanders voted against ending debate. Cloture was invoked 61 to 35.")
        XCTAssertNil(resultVote("On the Cloture Motion", 55, 45, senate: true).result)
    }
    func testMissingOrUnrecognizedQuestionNeverClaimsTheBillFailed() {
        for question in [nil, "", "Unspecified question"] as [String?] {
            let item = resultVote(question, 76, 350)
            XCTAssertEqual(item.result, "This vote failed 76 to 350.")
            XCTAssertTrue(item.sheetSummary(member: "Bishop", party: .democrat).hasSuffix("This vote failed 76 to 350."))
        }
    }

    func testVisibleBillsUseOneBatchIncludingRepeatsAndMisses() async {
        var requests: [[String]] = []
        let gists = VoteGists(batch: { ids in
            requests.append(ids)
            return ["119-hr-3495": self.reporting]
        })
        await gists.loadVisible(["119-hr-3495", "119-hr-2", "119-hr-3495"])
        await gists.loadVisible(["119-hr-3495", "119-hr-2"])
        XCTAssertEqual(requests, [["119-hr-2", "119-hr-3495"]])
        XCTAssertNil(gists.summaries["119-hr-2"])
    }
    func testSheetWaitsForTheVisibleBatchBeforeCallingExplain() async {
        var finish: CheckedContinuation<[String: BillGist], Never>?
        var singles = 0
        let started = expectation(description: "Visible cache read started")
        let gists = VoteGists(batch: { _ in
            await withCheckedContinuation { finish = $0; started.fulfill() }
        },
                              explain: { _ in singles += 1; return .failed })
        let rows = Task { await gists.loadVisible(["119-hr-3495"]) }
        await fulfillment(of: [started], timeout: 5)
        let tap = Task { await gists.opened(billID: "119-hr-3495") }
        await Task.yield()
        finish?.resume(returning: ["119-hr-3495": reporting])
        await rows.value
        await tap.value
        XCTAssertEqual(singles, 0)
        XCTAssertNotNil(gists.summaries["119-hr-3495"])
    }

    /// The website's rule (api/_lib/billSummary.js).
    func testTheOfficialSummaryLeadsAndAIOnlySpeaksFromTheText() {
        func row(_ kind: String?, title: String? = "Supply Chain Act") -> BallotWatchAPI.StoredExplanation {
            .init(bill_key: "119-hr-3495", bill_title: title, explanation: reporting.text, source_kind: kind)
        }
        func gist(_ official: String?, _ row: BallotWatchAPI.StoredExplanation?) -> BillGist? {
            BallotWatchAPI.gist(title: "Supply  Chain ACT", official: official, explanation: row)
        }
        XCTAssertEqual(gist("<p>Supply Chain Act</p><p>Requires a <b>yearly</b> report.</p><p>More.</p>", row("bill-text")), BillGist(text: "Requires a yearly report."))
        XCTAssertEqual(gist(nil, row("bill-text")), reporting)
        XCTAssertEqual(gist(" ", row("bill-text-partial")), reporting)
        // Written from a title, or for another one.
        for guess in [row(nil), row("title"), row("crs-summary"), row("bill-text", title: "Another Act"), row("bill-text", title: nil), nil] {
            XCTAssertNil(gist(nil, guess), guess?.source_kind ?? "none")
        }
    }

    func testTheSheetTakesNoOtherWordsFromAIEither() async throws {
        func open(_ kind: String) async throws -> VoteGists {
            let plain = try JSONDecoder().decode(PlainEnglishExplanation.self, from: Data(#"{"summary":"\#(reporting.text)","source":{"kind":"\#(kind)"}}"#.utf8))
            let gists = VoteGists(batch: { _ in [:] }, explain: { _ in .ready(plain) })
            await gists.opened(billID: "119-hr-3495")
            return gists
        }
        let text = try await open("bill-text")
        XCTAssertEqual(text.summaries, ["119-hr-3495": reporting])
        let other = try await open("title")
        XCTAssertEqual(other.summaries, [:])
        XCTAssertEqual(other.sheetResults, ["119-hr-3495": .unavailable])
    }

    func testOnlyOpeningAnUncachedBillSheetCanRequestOneExplanation() async {
        var calls = 0
        func fetch(_ id: String) async -> BallotWatchAPI.PlainEnglishResult { calls += 1; return .noSource }
        let gists = VoteGists(batch: { _ in ["119-hr-2": BillGist(text: "A description.")] }, explain: fetch)
        await gists.loadVisible(["119-hr-3495", "119-hr-2"])
        XCTAssertEqual(calls, 0)
        await gists.opened(billID: nil)
        await gists.opened(billID: "119-hr-2")
        XCTAssertEqual(calls, 0)
        await gists.opened(billID: "119-hr-3495")
        await gists.opened(billID: "119-hr-3495")
        XCTAssertEqual(calls, 1)
        XCTAssertEqual(gists.sheetResults["119-hr-3495"], .noSource)
    }
}
