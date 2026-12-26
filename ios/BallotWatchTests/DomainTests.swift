import XCTest
@testable import BallotWatch

/// Tests for the domain rules ported from the web app. These encode the
/// judgment calls — which tallies are trustworthy, what "passed" means for a
/// given motion — so a future refactor can't quietly loosen them.
final class LegalTextTests: XCTestCase {
    /// As the website answers for a page (test/ios/legalText.test.js holds it to that).
    private func answer(_ page: String, paragraphs: Int = 12) -> String {
        (["# Terms Of Use", "", "By using BallotWatch you agree.", "", "- Canonical: https://www.ballotwatch.io/\(page)", ""]
            + (1...paragraphs).flatMap { ["## Part \($0)", "", "Words.", ""] }
            + ["Record URL patterns, API and MCP: https://www.ballotwatch.io/llms.txt", ""]).joined(separator: "\n")
    }

    /// Nobody can agree to anything but the whole text of the page itself.
    func testOnlyThePageItselfAndAllOfItCounts() {
        XCTAssertEqual(LegalText(page: "terms", answer: answer("terms"))?.blocks.count, 26)
        XCTAssertNil(LegalText(page: "privacy", answer: answer("terms")), "the terms are not the privacy notice")
        XCTAssertNil(LegalText(page: "terms", answer: String(answer("terms").dropLast(90))), "cut short")
        XCTAssertNil(LegalText(page: "terms", answer: answer("terms", paragraphs: 2)), "hardly any text")
        XCTAssertNil(LegalText(page: "terms", answer: "# Welcome To Hotel Wi-Fi\n\n" + (1...10).map { "Paragraph \($0).\n\n" }.joined()))
        XCTAssertNil(LegalText(page: "terms", answer: "<html><body>Sign in</body></html>"))
        XCTAssertNil(LegalText(page: "terms", answer: ""))
    }

    /// The right address over another text: its title says so.
    func testTheTitleNamesThePage() {
        XCTAssertNil(LegalText(page: "privacy", answer: answer("privacy")), "the terms under the address of the privacy notice")
        XCTAssertNotNil(LegalText(page: "privacy", answer: answer("privacy").replacingOccurrences(of: "# Terms Of Use", with: "# Privacy Notice")))
    }

    func testReadsTheWebsitesPlainText() {
        let text = LegalText(id: "terms", markdown: """
        # Terms Of Use

        By using BallotWatch, you agree.

        - Canonical: https://www.ballotwatch.io/terms

        ## Data

        See our [corrections process](https://www.ballotwatch.io/methodology/corrections).

        - Do **not** share keys.
        """)
        func plain(_ block: LegalText.Block) -> String {
            switch block {
            case .title(let t): "title: " + String(t.characters)
            case .heading(let t): "heading: " + String(t.characters)
            case .paragraph(let t): "text: " + String(t.characters)
            case .point(let t): "point: " + String(t.characters)
            }
        }
        XCTAssertEqual(text.blocks.map(plain), ["title: Terms Of Use", "text: By using BallotWatch, you agree.", "heading: Data", "text: See our corrections process.", "point: Do not share keys."])
        guard case .paragraph(let linked) = text.blocks[3] else { return XCTFail("no paragraph") }
        XCTAssertEqual(linked.runs.compactMap(\.link).first?.absoluteString, "https://www.ballotwatch.io/methodology/corrections")
    }
}

final class FloorVoteRulesTests: XCTestCase {
    private func votes(_ answers: [String]) throws -> [Vote] {
        try answers.enumerated().map { n, answer in
            let json: [String: Any] = ["politician_id": "P\(n)", "position": answer, "voted_at": "2026-12-10"]
            return try JSONDecoder().decode(Vote.self, from: JSONSerialization.data(withJSONObject: json))
        }
    }

    /// The count comes from every vote on record, not only from those of members
    /// who are in our roster: 1 yes and 2 no must not turn into 1 to 0.
    func testTheCountDoesNotDependOnTheRoster() throws {
        let all = try votes(["Yea", "Nay", "Nay", "Present", "Not Voting"])
        let counted = RollCallData.tally(all, stored: nil, isBallot: false, chamber: .senate)
        XCTAssertEqual([counted?.yea, counted?.nay, counted?.present, counted?.notVoting], [1, 2, 1, 1])

        let stored = RollCallStats(rollCallID: "senate-119-2-1", demYea: 40, demNay: 5, repYea: 10, repNay: 42, indYea: 1, indNay: 0)
        let official = RollCallData.tally(all, stored: stored, isBallot: false, chamber: .senate)
        XCTAssertEqual([official?.yea, official?.nay, official?.notVoting], [51, 47, 1])
        XCTAssertNil(RollCallData.tally(all, stored: stored, isBallot: true, chamber: .house))
        XCTAssertNil(RollCallData.tally([], stored: nil, isBallot: false, chamber: .house))
    }

    /// The stored count can be a part of it: one yes, where one yes and two no
    /// are on record, turned a failed vote into a passed one.
    func testTheFullerCountSpeaks() throws {
        let own = try votes(["Yea", "Nay", "Nay"])
        func stored(_ yes: Int, _ no: Int) -> RollCallStats {
            RollCallStats(rollCallID: "senate-119-2-1", demYea: yes, demNay: no, repYea: 0, repNay: 0, indYea: 0, indNay: 0)
        }
        func tally(_ votes: [Vote], _ stored: RollCallStats, _ chamber: Chamber = .senate) -> RollCallData.Tally? {
            RollCallData.tally(votes, stored: stored, isBallot: false, chamber: chamber)
        }
        func count(_ tally: RollCallData.Tally?) -> [Int?] { [tally?.yea, tally?.nay] }
        XCTAssertEqual(count(tally(own, stored(1, 0))), [1, 2])
        XCTAssertEqual(count(tally(own, stored(2, 1))), [1, 2], "as many in both: the members' own")
        XCTAssertEqual(count(tally([], stored(51, 49))), [51, 49])
        XCTAssertEqual(count(tally(own, stored(102, 98))), [1, 2], "counted twice, more votes than senators")
        // One was absent, so 100 senators cannot have voted.
        let failed = try votes(Array(repeating: "Yea", count: 49) + Array(repeating: "Nay", count: 50) + ["Not Voting"])
        XCTAssertEqual(count(tally(failed, stored(51, 49))), [49, 50])
        // Delegates vote on amendments, so the House can have more than 435 answers.
        let few = try votes(["Yea", "Nay", "Not Voting", "Not Voting"])
        XCTAssertEqual(count(tally(few, stored(230, 205), .house)), [230, 205])
        XCTAssertEqual(count(tally(few, stored(233, 207), .house)), [1, 1])
        // How the parties split belongs to the count it adds up to.
        XCTAssertNil(RollCallData.party(stored(1, 0), for: tally(own, stored(1, 0))))
        XCTAssertEqual(RollCallData.party(stored(51, 49), for: tally([], stored(51, 49)))?.demYea, 51)
    }

    /// Sorted once, by surname, without a "Jr." for one.
    func testEachSideStandsBySurname() throws {
        let names = ["Zoe Adams", "Al Baker Jr.", "Ann Baker, III", "Cid Young", "Bo"]
        let members = names.map { RollCallData.MemberVote(member: Politician(id: $0, name: $0, chamberRaw: "senate", state: "TX", district: nil, partyRaw: "R", photoURL: nil),
                                                          position: $0 == "Bo" ? .nay : .yea, candidate: nil) }
        let page = RollCallData(id: "senate-119-2-1", meta: try XCTUnwrap(RollCallMeta(id: "senate-119-2-1")), question: nil, description: nil, votedAt: nil, bill: nil,
                                tally: nil, party: nil, result: nil, resultOfficial: false, ballot: nil, sourceURL: nil, votes: members.reversed())
        XCTAssertEqual(page.voters(.yea).map(\.name).first, "Zoe Adams")
        XCTAssertEqual(page.voters(.yea).map(\.name).last, "Cid Young")
        XCTAssertEqual(page.voters(.nay).map(\.name), ["Bo"])
        XCTAssertTrue(page.voters(.present).isEmpty)
    }

    /// The record keeps the day, not the hour, and gives the votes of one day in any order.
    @MainActor
    func testTheLaterVoteOfADayStandsFirst() {
        func vote(_ chamber: Chamber, _ number: Int, _ day: String) -> FloorVote {
            FloorVote(id: "\(chamber.rawValue)-119-2-\(number)", chamber: chamber, number: number, question: nil, description: nil, billID: nil,
                      billDisplay: nil, officialResult: nil, yea: 1, nay: 0, result: nil, date: DateParsing.date(from: day))
        }
        let given = [vote(.house, 382, "2026-12-21"), vote(.house, 383, "2026-12-21"), vote(.senate, 338, "2026-12-20"), vote(.house, 380, "2026-12-20"),
                     vote(.house, 381, "2026-12-21"), vote(.senate, 339, "2026-12-20")]
        XCTAssertEqual(FeedModel.newestFirst(given).map(\.number), [383, 382, 381, 339, 338, 380])
    }


    // MARK: Tally sanity

    func testRejectsTallyLargerThanChamber() {
        // The double-counting bug this guard exists for: party columns summed
        // twice produce ~870 in a 435-seat chamber.
        XCTAssertFalse(FloorVotes.isSane(yea: 500, nay: 400, chamber: .house))
        XCTAssertFalse(FloorVotes.isSane(yea: 80, nay: 60, chamber: .senate))
    }

    func testRejectsEmptyTally() {
        XCTAssertFalse(FloorVotes.isSane(yea: 0, nay: 0, chamber: .house))
    }

    func testAcceptsPlausibleTally() {
        XCTAssertTrue(FloorVotes.isSane(yea: 218, nay: 210, chamber: .house))
        XCTAssertTrue(FloorVotes.isSane(yea: 51, nay: 49, chamber: .senate))
        // Exactly full attendance is legitimate.
        XCTAssertTrue(FloorVotes.isSane(yea: 235, nay: 200, chamber: .house))
        // On amendments six delegates vote too.
        XCTAssertTrue(FloorVotes.isSane(yea: 236, nay: 205, chamber: .house))
        XCTAssertFalse(FloorVotes.isSane(yea: 236, nay: 206, chamber: .house))
    }

    func testUnknownChamberFallsBackToHouseSize() {
        XCTAssertTrue(FloorVotes.isSane(yea: 300, nay: 100, chamber: nil))
        XCTAssertFalse(FloorVotes.isSane(yea: 300, nay: 200, chamber: nil))
    }

    // MARK: Result derivation

    func testClotureNeedsSixty() {
        // A simple majority is not enough for legislative cloture — this is
        // the case a naive yea > nay check gets wrong.
        XCTAssertEqual(
            FloorVotes.deriveResult(question: "On the Cloture Motion", yea: 60, nay: 40, chamber: .senate),
            "Cloture invoked"
        )
        XCTAssertEqual(
            FloorVotes.deriveResult(question: "On the Cloture Motion", yea: 44, nay: 50, chamber: .senate),
            "Cloture rejected"
        )
        // Over half but under 60 on a bill: the count does not settle it, so
        // no result (matches the web).
        XCTAssertNil(
            FloorVotes.deriveResult(
                question: "On the Cloture Motion", yea: 53, nay: 47, chamber: .senate,
                description: "Motion to Invoke Cloture: Motion to Proceed to S. 3385; A bill to amend the Internal Revenue Code."
            )
        )
    }

    func testNominationClotureNeedsAMajority() {
        // Nominations need only a simple majority for cloture since 2013/2017.
        XCTAssertEqual(
            FloorVotes.deriveResult(
                question: "On the Cloture Motion", yea: 52, nay: 46, chamber: .senate,
                description: "Motion to Invoke Cloture: Keith Sonderling to be Secretary of Labor"
            ),
            "Cloture invoked"
        )
        XCTAssertEqual(
            FloorVotes.deriveResult(
                question: "On the Cloture Motion", yea: 51, nay: 44, chamber: .senate,
                description: "Motion to Invoke Cloture: En Bloc Nominations Provided for Under the Provisions of S.Res. 979"
            ),
            "Cloture invoked"
        )
        // A resolution about nominations is not a nomination.
        XCTAssertNil(
            FloorVotes.deriveResult(
                question: "On the Cloture Motion", yea: 52, nay: 47, chamber: .senate,
                description: "Motion to Invoke Cloture: S. Res. 377; An executive resolution authorizing the en bloc consideration of certain nominations."
            )
        )
    }

    func testHouseAsksAboutAVetoInTheConstitutionsWords() {
        let question = "Passage, Objections of the President To The Contrary Notwithstanding"
        XCTAssertEqual(FloorVotes.deriveResult(question: question, yea: 415, nay: 5, chamber: .house), "Veto overridden")
        XCTAssertEqual(FloorVotes.deriveResult(question: question, yea: 236, nay: 188, chamber: .house), "Veto sustained")
        XCTAssertEqual(Glossary.termForQuestion(question), "veto")
    }

    // MARK: The outcome is the chamber's own, once the import has read it

    private func senate(_ question: String?, _ yea: Int, _ nay: Int, _ description: String?, official: String? = nil) -> String? {
        FloorVotes.deriveResult(question: question, yea: yea, nay: nay, chamber: .senate, description: description, officialResult: official)
    }

    func testOfficialResults() {
        XCTAssertEqual(senate("On the Nomination", 50, 50, "Confirmation: Peter Hegseth, of Tennessee, to be Secretary of Defense", official: "Confirmed"), "Confirmed")
        XCTAssertEqual(senate("On Passage of the Bill", 50, 50, "H.R. 1, as Amended; A bill to provide for reconciliation.", official: "Passed"), "Passed")
        XCTAssertEqual(senate("On Passage of the Bill", 55, 45, "Upon Reconsideration, H.R. 5371; A bill making continuing appropriations.", official: "Rejected"), "Failed")
        XCTAssertEqual(senate("On the Joint Resolution", 50, 50, "S. J. Res. 82; A joint resolution.", official: "Rejected"), "Failed on a tie")
        // Stored without a question: the description says what it was.
        XCTAssertEqual(senate(nil, 50, 50, "Graham Amdt. No. 2848; To improve the bill.", official: "Agreed to"), "Amendment agreed to")
        XCTAssertEqual(senate(nil, 56, 44, "Motion to Waive Section 313(b)(1)(D) of the CBA Re: Cornyn Amdt. No. 2705; To reduce the FMAP.", official: "Rejected"), "Motion rejected")
        XCTAssertEqual(senate(nil, 53, 47, "Motion to Invoke Cloture on Husted Amdt. No. 4732; To require photo ID.", official: "Rejected"), "Cloture rejected")
        XCTAssertEqual(senate("On the Point of Order", 50, 50, "Is the Point of Order Well Taken Re: To the Privilege Status of S.J. Res. 98 ; A joint resolution.", official: "Well Taken"), "Point of order upheld")
        // The House's word wins over the count too, and the words stay ours.
        let house = { FloorVotes.deriveResult(question: $0, yea: $1, nay: $2, chamber: .house, officialResult: $3) }
        XCTAssertEqual(house("On Passage", 236, 188, "Failed"), "Failed")
        XCTAssertEqual(house("On Motion to Suspend the Rules and Pass", 280, 150, "Failed"), "Failed")
        XCTAssertEqual(house("On Agreeing to the Amendment", 215, 215, "Failed"), "Failed on a tie")
        XCTAssertEqual(house("On Motion to Recommit", 210, 212, " Failed "), "Motion rejected")
    }

    func testOnlyAWordWeKnowSettlesAVote() {
        XCTAssertEqual(FloorVotes.officialOutcome("Not Sustained"), false)
        XCTAssertEqual(FloorVotes.officialOutcome("Agreed to"), true)
        // An election of the Speaker has none of these words.
        for word in ["Elected Speaker Name", "Johnson (LA)", "", nil] { XCTAssertNil(FloorVotes.officialOutcome(word)) }
        XCTAssertNil(senate("On Passage of the Bill", 55, 45, nil, official: "Something new"))
    }

    func testNewSenateVoteSaysOnlyWhatItsCountProves() {
        XCTAssertEqual(senate("On Passage of the Bill", 40, 58, nil), "Failed")
        XCTAssertEqual(senate("On the Nomination", 51, 47, "Confirmation: Jane Doe, of Ohio, to be United States Attorney"), "Confirmed")
        XCTAssertEqual(senate("On Passage of the Bill", 60, 39, nil), "Passed")
        XCTAssertEqual(senate("On Overriding the Veto", 62, 37, nil), "Veto sustained")
        XCTAssertEqual(senate("On Overriding the Veto", 67, 33, nil), "Veto overridden")
        XCTAssertEqual(senate("On the Motion to Suspend the Rules", 61, 39, nil), "Motion rejected")
        XCTAssertEqual(senate("On the Cloture Motion", 51, 44, "Motion to Invoke Cloture: En Bloc Nominations Provided for Under the Provisions of S.Res. 979"), "Cloture invoked")
        XCTAssertNil(senate("On the Cloture Motion", 53, 47, "Motion to Invoke Cloture: S. Res. 520, a resolution authorizing en bloc consideration of nominations"))
        XCTAssertEqual(senate("On the Nomination", 50, 50, nil), FloorVotes.tied)
        XCTAssertNil(senate("On Passage of the Bill", 55, 45, nil))
        XCTAssertNil(senate("On the Motion to Proceed", 52, 48, "Motion to Proceed to S. 940; A bill."))
        XCTAssertNil(senate(nil, 53, 43, "Scott (FL) Amdt. No. 3535; To require Senate confirmation of an inspector general."))
        XCTAssertNil(senate("On the Decision of the Chair", 45, 53, nil))
    }

    func testTieLineNamesTheVicePresidentOnlyWhereTheRecordDoes() {
        let line = { FloorVotes.tieLine(chamber: $0, result: $1, yea: $2, nay: $3) }
        XCTAssertEqual(line(.senate, "Confirmed", 50, 50), "The Vice President broke the tie.")
        XCTAssertNil(line(.senate, "Failed on a tie", 50, 50))
        XCTAssertNil(line(.senate, "Cloture invoked", 61, 39))
        // A ruling of the chair stands on a tie by itself.
        XCTAssertNil(line(.senate, "Ruling upheld", 50, 50))
        XCTAssertNil(line(.house, "Failed on a tie", 215, 215))
        XCTAssertEqual(line(.senate, FloorVotes.tied, 50, 50),
                       "The official record says whether the Vice President broke the tie.")
    }

    func testResultColour() {
        XCTAssertEqual(FloorVotes.succeeded("Ruling upheld"), true)
        XCTAssertEqual(FloorVotes.succeeded("Amendment agreed to"), true)
        XCTAssertEqual(FloorVotes.succeeded("Veto sustained"), false)
        XCTAssertEqual(FloorVotes.succeeded("Ruling overturned"), false)
        XCTAssertNil(FloorVotes.succeeded(FloorVotes.tied))
        XCTAssertEqual(FloorWeb.resultKind(nil), .neutral)
    }

    /// The website's fixture: all 999 Senate votes of the 119th Congress with
    /// the Senate's own result. The app must agree with every one.
    func testAgreesWithTheSenateOnAll999Votes() throws {
        struct Fixture: Decodable { let votes: [[String]]; let storedWithoutQuestion: [[String]] }
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../test/fixtures/senateVotes119.json").standardized
        guard let data = try? Data(contentsOf: url) else { throw XCTSkip("The repository is not on this machine.") }
        let fixture = try JSONDecoder().decode(Fixture.self, from: data)
        var checked = 0
        func check(_ official: String, _ question: String?, _ vote: String, _ description: String?) {
            let numbers = vote.split(whereSeparator: { "- ".contains($0) }).compactMap { Int($0) }
            let expected = !["Rejected", "Not Sustained"].contains(official)
            let id = "senate-119-\(numbers[0])-\(numbers[1])"
            let result = senate(question, numbers[2], numbers[3], description, official: official)
            XCTAssertEqual(result.flatMap(FloorVotes.succeeded), expected, "\(id) \(official): \(result ?? "nil")")
            // Without the record, the count may say nothing but never the opposite.
            let counted = FloorVotes.deriveResult(question: question, yea: numbers[2], nay: numbers[3], chamber: .senate, description: description)
            if let word = counted, let claim = FloorVotes.succeeded(word) { XCTAssertEqual(claim, expected, "\(id) by count: \(word)") }
            checked += 1
        }
        for row in fixture.votes { for vote in row[2].components(separatedBy: ", ") { check(row[0], row[1], vote, nil) } }
        for row in fixture.storedWithoutQuestion { check(row[0], nil, row[1], row[2]) }
        XCTAssertEqual(checked, 999)
    }

    // MARK: The House schedule

    func testScheduleKeepsNoVoteApartFromNotChecked() throws {
        let json = """
        {"data":{"weeks":[{"week":"2026-12-21","status":"published","source_url":"https://docs.house.gov/floor/","items":[
          {"item_id":1,"label":"S. 2440","bill_id":"119-s-2440","recorded_vote":{"roll_call_id":"house-119-2-381","voted_at":"2026-12-21","question":"On Motion to Suspend the Rules and Pass","on_passage":true,"tally":{"yea":159,"nay":173},"result":"Failed","path":"/vote/119/house/2/381","source_url":"https://clerk.house.gov/Votes/2026381"}},
          {"item_id":"2","label":"S. 4035","bill_id":"119-s-4035","recorded_vote":null},
          {"item_id":"3","label":"S. 1262","bill_id":"119-s-1262"}
        ]}]}}
        """
        let items = try XCTUnwrap(try FloorSchedule.parse(Data(json.utf8))).weeks[0].items
        XCTAssertEqual(items.map(\.id), ["2026-12-21:1:0", "2026-12-21:2:1", "2026-12-21:3:2"])
        let vote = try XCTUnwrap(try XCTUnwrap(items[0].vote))
        XCTAssertEqual(vote.result, "Failed")
        XCTAssertEqual(vote.tally, .init(yea: 159, nay: 173))
        XCTAssertEqual(items[1].vote, .some(nil), "Null means checked, and no recorded vote yet")
        XCTAssertEqual(items[2].vote, .none, "A missing field means nobody could check")
    }

    func testSuspensionNeedsTwoThirds() {
        // 280/420 is exactly two-thirds — passes.
        XCTAssertEqual(
            FloorVotes.deriveResult(
                question: "On Motion to Suspend the Rules and Pass", yea: 280, nay: 140, chamber: .house
            ),
            "Passed"
        )
        // A clear majority that falls short of two-thirds fails.
        XCTAssertEqual(
            FloorVotes.deriveResult(
                question: "On Motion to Suspend the Rules and Pass", yea: 250, nay: 170, chamber: .house
            ),
            "Failed"
        )
    }

    func testNominationLanguage() {
        XCTAssertEqual(
            FloorVotes.deriveResult(question: "On the Nomination", yea: 51, nay: 44, chamber: .senate),
            "Confirmed"
        )
        XCTAssertEqual(
            FloorVotes.deriveResult(question: "On the Nomination", yea: 44, nay: 51, chamber: .senate),
            "Rejected"
        )
    }

    func testMotionToProceed() {
        XCTAssertEqual(
            FloorVotes.deriveResult(question: "On the Motion to Proceed", yea: 48, nay: 50, chamber: .senate),
            "Motion rejected"
        )
    }

    func testTieFails() {
        XCTAssertEqual(
            FloorVotes.deriveResult(question: "On Passage", yea: 215, nay: 215, chamber: .house),
            "Failed on a tie"
        )
    }

    func testNoResultWithoutTally() {
        XCTAssertNil(FloorVotes.deriveResult(question: "On Passage", yea: nil, nay: 10, chamber: .house))
        XCTAssertNil(FloorVotes.deriveResult(question: "On Passage", yea: 10, nay: nil, chamber: .house))
    }
}

// MARK: - Bill identity

final class BillKeyTests: XCTestCase {

    func testParsesCanonicalID() {
        let key = BillKey(id: "119-hr-1234")
        XCTAssertEqual(key?.congress, 119)
        XCTAssertEqual(key?.type, "hr")
        XCTAssertEqual(key?.number, 1234)
        XCTAssertEqual(key?.display, "H.R. 1234")
        XCTAssertEqual(key?.chamber, .house)
    }

    func testParsesCompoundTypes() {
        XCTAssertEqual(BillKey(id: "119-sjres-187")?.display, "S.J.Res. 187")
        XCTAssertEqual(BillKey(id: "119-hconres-5")?.display, "H.Con.Res. 5")
        XCTAssertEqual(BillKey(id: "119-sjres-187")?.chamber, .senate)
    }

    func testRejectsMalformedID() {
        XCTAssertNil(BillKey(id: "nonsense"))
        XCTAssertNil(BillKey(id: "119-hr"))
        XCTAssertNil(BillKey(id: ""))
    }

    /// Placeholder titles that merely repeat the bill number carry no
    /// information, and the UI shows the number alone instead.
    func testDetectsPlaceholderTitle() {
        let placeholder = Bill(
            id: "119-hr-915", title: "HR 915", introducedAt: nil,
            crsSummary: nil, policyArea: nil, sourceURL: nil, sponsorBioguideID: nil,
            sponsorName: nil, sponsorParty: nil, sponsorState: nil, legislativeStage: nil
        )
        XCTAssertFalse(placeholder.hasRealTitle)

        let real = Bill(
            id: "119-hr-915", title: "Clean Water Restoration Act", introducedAt: nil,
            crsSummary: nil, policyArea: nil, sourceURL: nil,
            sponsorBioguideID: nil, sponsorName: nil, sponsorParty: nil,
            sponsorState: nil, legislativeStage: nil
        )
        XCTAssertTrue(real.hasRealTitle)
    }

    /// Placeholder titles appear in several spellings for the same bill. A
    /// naive comparison against the display form ("S.J.Res. 82") lets the
    /// table's own spelling ("SJRES 82") through, and it renders as a title
    /// directly beneath the number it repeats.
    func testPlaceholderDetectionIgnoresPunctuationAndCase() {
        let key = BillKey(id: "119-sjres-82")
        XCTAssertFalse(BillKey.isRealTitle("SJRES 82", for: key))
        XCTAssertFalse(BillKey.isRealTitle("S.J.Res. 82", for: key))
        XCTAssertFalse(BillKey.isRealTitle("sjres-82", for: key))
        XCTAssertFalse(BillKey.isRealTitle("  SJRes 82  ", for: key))
        XCTAssertFalse(BillKey.isRealTitle("", for: key))
        XCTAssertFalse(BillKey.isRealTitle(nil, for: key))

        XCTAssertTrue(BillKey.isRealTitle("A joint resolution of disapproval", for: key))
        // A different bill's number is still information.
        XCTAssertTrue(BillKey.isRealTitle("SJRES 83", for: key))
    }

    /// `bills.summary` held summaries that AI guessed from a title.
    func testNeverLoadsTheGuessedSummaries() {
        let columns = BallotWatchAPI.billColumnsFull.components(separatedBy: ", ")
        XCTAssertTrue(columns.contains("crs_summary"))
        XCTAssertFalse(columns.contains("summary"))
    }
}

// MARK: - Roll call identity

final class RollCallMetaTests: XCTestCase {

    func testParsesRollCallID() {
        let meta = RollCallMeta(id: "house-119-2-225")
        XCTAssertEqual(meta?.chamber, .house)
        XCTAssertEqual(meta?.congress, 119)
        XCTAssertEqual(meta?.session, 2)
        XCTAssertEqual(meta?.number, 225)
    }

    func testParsesSenate() {
        XCTAssertEqual(RollCallMeta(id: "senate-119-2-222")?.chamber, .senate)
    }

    func testRejectsMalformed() {
        XCTAssertNil(RollCallMeta(id: "house-119-2"))
        XCTAssertNil(RollCallMeta(id: "unknown-119-2-1"))
    }
}

// MARK: - Voting patterns

final class VotingPatternsTests: XCTestCase {

    private func stats(
        _ id: String, demYea: Int = 0, demNay: Int = 0, repYea: Int = 0, repNay: Int = 0
    ) -> RollCallStats {
        RollCallStats(
            rollCallID: id, demYea: demYea, demNay: demNay,
            repYea: repYea, repNay: repNay, indYea: 0, indNay: 0
        )
    }

    private func vote(
        _ rollCallID: String, _ position: String, policyArea: String? = nil, billID: String = "119-hr-1"
    ) -> BallotWatchAPI.VoteWithBill {
        let json = """
        {
          "politician_id": "X000001",
          "bill_id": "\(billID)",
          "roll_call_id": "\(rollCallID)",
          "position": "\(position)",
          "voted_at": "2026-01-15",
          "source_url": "https://example.gov",
          "bills": {
            "id": "\(billID)",
            "title": "A bill",
            "policy_area": \(policyArea.map { "\"\($0)\"" } ?? "null")
          }
        }
        """
        return try! JSONDecoder().decode(
            BallotWatchAPI.VoteWithBill.self, from: Data(json.utf8)
        )
    }

    func testPartyMajorityDirection() {
        let s = stats("r1", demYea: 190, demNay: 10, repYea: 5, repNay: 200)
        XCTAssertEqual(VotingPatterns.partyMajorityDirection(stats: s, party: .democrat), .yea)
        XCTAssertEqual(VotingPatterns.partyMajorityDirection(stats: s, party: .republican), .nay)
        // No independents recorded — we can't claim a direction.
        XCTAssertNil(VotingPatterns.partyMajorityDirection(stats: s, party: .independent))
    }

    func testCrossoverCountsOnlyVotesAgainstOwnParty() {
        let statsMap = [
            "r1": stats("r1", demYea: 190, demNay: 10, repYea: 5, repNay: 200),
            "r2": stats("r2", demYea: 180, demNay: 20, repYea: 10, repNay: 195),
        ]
        // A Democrat voting Yea then Nay: the second breaks with the party.
        let votes = [vote("r1", "Yea"), vote("r2", "Nay")]
        let result = VotingPatterns.partyCrossover(
            bioguideID: "X000001", party: .democrat,
            votes: votes, statsByRollCall: statsMap
        )
        XCTAssertEqual(result.substantiveCount, 2)
        XCTAssertEqual(result.count, 1)
        XCTAssertEqual(result.rate, 50)
    }

    func testCrossoverIgnoresPresentAndNotVoting() {
        let statsMap = ["r1": stats("r1", demYea: 190, demNay: 10)]
        let result = VotingPatterns.partyCrossover(
            bioguideID: "X000001", party: .democrat,
            votes: [vote("r1", "Present"), vote("r1", "Not Voting")],
            statsByRollCall: statsMap
        )
        // Neither takes a position, so neither counts toward the denominator.
        XCTAssertEqual(result.substantiveCount, 0)
        XCTAssertEqual(result.rate, 0)
    }

    func testCrossoverSkipsRollCallsWithoutPartyBreakdown() {
        let result = VotingPatterns.partyCrossover(
            bioguideID: "X000001", party: .democrat,
            votes: [vote("r1", "Yea")], statsByRollCall: [:]
        )
        XCTAssertEqual(result.substantiveCount, 0)
    }

    func testCaucusingIndependentMeasuredAgainstCaucus() {
        // Sanders is an independent who caucuses with Democrats, so voting
        // with the Democratic majority is NOT a crossover.
        let statsMap = ["r1": stats("r1", demYea: 190, demNay: 10, repYea: 5, repNay: 200)]
        let json = """
        {"politician_id":"S000033","bill_id":null,"roll_call_id":"r1",
         "position":"Yea","voted_at":"2026-01-15","source_url":"u","bills":null}
        """
        let sandersVote = try! JSONDecoder().decode(
            BallotWatchAPI.VoteWithBill.self, from: Data(json.utf8)
        )
        let result = VotingPatterns.partyCrossover(
            bioguideID: "S000033", party: .independent,
            votes: [sandersVote], statsByRollCall: statsMap
        )
        XCTAssertEqual(result.substantiveCount, 1)
        XCTAssertEqual(result.count, 0, "Voting with the caucus is not a crossover")
    }

    func testPartyNarrationOnlyReportsAKnownComparison() {
        func line(_ position: VotePosition, _ majority: VotePosition?) -> String? {
            MembersNarration.sentence(name: "Bishop", position: position, party: .democrat, majority: majority)
        }
        XCTAssertEqual(line(.nay, .nay), "Bishop voted with most Democrats.")
        XCTAssertEqual(line(.yea, .nay), "Bishop voted against most Democrats.")
        XCTAssertNil(line(.present, .nay))
        XCTAssertNil(line(.nay, nil))
    }

    func testNotableVotesRankNarrowestMarginFirst() {
        // Both roll calls have a Democratic majority voting Yea, so a Democrat
        // voting Yea on each stays "typical" — only the margin differs.
        let statsMap = [
            // 400–0 overall.
            "wide": stats("wide", demYea: 200, demNay: 0, repYea: 200, repNay: 0),
            // 210–191 overall: a close call the member showed up for.
            "narrow": stats("narrow", demYea: 150, demNay: 50, repYea: 60, repNay: 141),
        ]
        let votes = [vote("wide", "Yea", billID: "119-hr-2"), vote("narrow", "Yea")]
        let notable = VotingPatterns.rankNotableVotes(
            bioguideID: "X000001", party: .democrat,
            votes: votes, statsByRollCall: statsMap
        )
        XCTAssertEqual(notable.typical.map(\.rollCallID), ["narrow", "wide"])
        XCTAssertTrue(notable.atypical.isEmpty)
    }

    func testCloseVotesUseClosestRollCallForRepeatedBill() {
        let counts = [
            "wide": stats("wide", demYea: 150, demNay: 20, repYea: 200, repNay: 1),
            "narrow": stats("narrow", demYea: 150, demNay: 50, repYea: 60, repNay: 141)
        ]
        let ranked = VotingPatterns.rankNotableVotes(bioguideID: "X000001", party: .democrat,
            votes: [vote("wide", "Yea"), vote("narrow", "Yea")], statsByRollCall: counts)
        XCTAssertEqual(ranked.typical.map(\.rollCallID), ["narrow"])
        XCTAssertNil(VotingPatterns.partyMajorityDirection(stats: stats("tie", demYea: 20, demNay: 20), party: .democrat))
    }

    func testNotableVotesSeparatesPartyBreaks() {
        // Democratic majority went Nay; a Yea vote breaks with the party and
        // belongs in the atypical list, not the typical one.
        let statsMap = [
            "r1": stats("r1", demYea: 20, demNay: 180, repYea: 200, repNay: 5),
            "r2": stats("r2", demYea: 190, demNay: 10, repYea: 10, repNay: 195),
        ]
        let notable = VotingPatterns.rankNotableVotes(
            bioguideID: "X000001", party: .democrat,
            votes: [vote("r1", "Yea"), vote("r2", "Yea")],
            statsByRollCall: statsMap
        )
        XCTAssertEqual(notable.atypical.map(\.rollCallID), ["r1"])
        XCTAssertEqual(notable.typical.map(\.rollCallID), ["r2"])
    }

    func testPolicyBreakdownDropsSingleVoteAreas() {
        let statsMap: [String: RollCallStats] = [:]
        _ = statsMap
        let votes = [
            vote("r1", "Yea", policyArea: "Health"),
            vote("r2", "Nay", policyArea: "Health"),
            vote("r3", "Yea", policyArea: "Taxation"),  // only one — noise
        ]
        let breakdown = VotingPatterns.policyBreakdown(votes: votes)
        XCTAssertEqual(breakdown.count, 1)
        XCTAssertEqual(breakdown.first?.area, "Health")
        XCTAssertEqual(breakdown.first?.yea, 1)
        XCTAssertEqual(breakdown.first?.nay, 1)
    }
}

// MARK: - Whole reads

/// What is counted needs every row. PostgREST gives 1,000 at most, and by itself
/// no sign that there are more.
final class WholeReadsTests: XCTestCase {
    private let database = PostgREST(protocolClasses: [Stub.self])

    override func tearDown() {
        Stub.answer = nil
        super.tearDown()
    }

    /// A table with these rows, at most `most` in one answer, and none after `last`.
    private func table(_ rows: [[String: Any]], most: Int = 1000, last: Int = .max) {
        Stub.answer = { request in
            let start = Stub.number("offset", in: request) ?? 0
            let part = Array(rows.prefix(last).dropFirst(start).prefix(min(most, Stub.number("limit", in: request) ?? most)))
            let total = request.value(forHTTPHeaderField: "Prefer") == "count=exact" ? String(rows.count) : "*"
            return Stub.Answer(body: String(decoding: try! JSONSerialization.data(withJSONObject: part), as: UTF8.self),
                               headers: ["Content-Range": "\(part.isEmpty ? "*" : "\(start)-\(start + part.count - 1)")/\(total)"])
        }
    }

    /// One vote of three must not elect anybody.
    func testABallotIsReadToItsLastVote() async throws {
        let rows = ["A", "B", "B"].enumerated().map { n, name in
            ["politician_id": "P\(n)", "roll_call_id": "house-120-1-2", "position": "Candidate", "candidate": name, "voted_at": "2027-01-03"]
        }
        table(rows, most: 1)
        let votes = try await BallotWatchAPI.votesForRollCall("house-120-1-2", from: database)
        XCTAssertEqual(NamedBallot.ballot(question: "Election of the Speaker", votes: votes)?.result, "B elected")

        table(rows, last: 1)
        do {
            let votes = try await BallotWatchAPI.votesForRollCall("house-120-1-2", from: database)
            XCTFail("\(votes.count) of 3 votes passed for all of them")
        } catch {}

        table([])
        let none = try await BallotWatchAPI.votesForRollCall("house-120-1-2", from: database)
        XCTAssertTrue(none.isEmpty)
    }

    /// The first page three times is one vote, not three.
    func testARowThatComesTwiceIsNotCountedTwice() async throws {
        let first = #"[{"politician_id":"P0","roll_call_id":"house-120-1-2","position":"Candidate","candidate":"A","voted_at":"2027-01-03"}]"#
        Stub.answer = { _ in .init(body: first, headers: ["Content-Range": "0-0/3"]) }
        do {
            let votes = try await BallotWatchAPI.votesForRollCall("house-120-1-2", from: database)
            XCTFail("\(votes.count) votes, \(NamedBallot.ballot(question: "Election of the Speaker", votes: votes)?.result ?? "")")
        } catch PostgRESTError.incomplete {}
    }

    /// The old Congress and the new one both vote on January 3, so the day does
    /// not say whose vote it is. The roll call's id does.
    func testAVoteBelongsToTheCongressInItsID() async throws {
        let votes: [(congress: String, number: String, day: String)] = [
            ("house-118", "2-517", "2025-01-03"), ("house-119", "1-2", "2025-01-03"), ("senate-119", "2-339", "2026-12-20"),
            ("house-119", "2-384", "2027-01-03"), ("house-120", "1-2", "2027-01-03"),
        ]
        // Narrows as PostgREST does, by day or by id.
        Stub.answer = { request in
            let asked: String = request.url?.query(percentEncoded: false) ?? ""
            func day(_ mark: String) -> String? { asked.components(separatedBy: mark).dropFirst().first.map { String($0.prefix(10)) } }
            let first = day("voted_at=gte.") ?? "", last = day("voted_at=lte.") ?? "9"
            var rows: [[String: String]] = []
            for vote in votes where vote.day >= first && vote.day <= last && (!asked.contains("like.") || asked.contains("like.\(vote.congress)-*")) {
                rows.append(["politician_id": "M", "roll_call_id": "\(vote.congress)-\(vote.number)", "position": "Yea", "voted_at": vote.day])
            }
            return .init(body: String(decoding: try! JSONSerialization.data(withJSONObject: rows), as: UTF8.self))
        }
        let old = try await MemberCongressVotes.read(memberID: "M", congress: 119, from: database)
        XCTAssertEqual(old.compactMap(\.rollCallID), ["house-119-1-2", "senate-119-2-339", "house-119-2-384"])
        let new = try await MemberCongressVotes.read(memberID: "M", congress: 120, from: database)
        XCTAssertEqual(new.compactMap(\.rollCallID), ["house-120-1-2"])
    }

    func testMoreThanAThousandPeopleAreAllRead() async throws {
        table((0..<1744).map { ["id": "M\($0)", "name": "M", "chamber": "house", "state": "TX", "party": "R"] })
        let people = try await BallotWatchAPI.allPoliticians(from: database)
        XCTAssertEqual(Set(people.map(\.id)).count, 1744)
    }
}

// MARK: - The Floor tab

/// The Floor tab, offline or left too early.
@MainActor
final class FeedModelTests: XCTestCase {
    private let vote = FloorVote(id: "house-119-2-1", chamber: .house, number: 1, question: "On Passage", description: nil, billID: nil,
                                 billDisplay: nil, officialResult: nil, yea: 1, nay: 0, result: nil, date: nil)

    func testAFailedLoadIsNoEmptyFloor() async {
        var isOnline = false
        let model = FeedModel(sources: .init(votes: {
            if !isOnline { throw URLError(.notConnectedToInternet) }
            return [self.vote]
        }, schedule: { FloorSchedule(weeks: []) }))
        await model.loadIfNeeded()
        XCTAssertNil(model.votes)
        XCTAssertTrue(model.votesFailed)

        // The tab is opened again.
        isOnline = true
        await model.loadIfNeeded()
        XCTAssertEqual(model.votes?.map(\.id), [vote.id])
        XCTAssertFalse(model.votesFailed)

        // A pull to refresh fails: what is on the page stays there.
        isOnline = false
        await model.load()
        XCTAssertEqual(model.votes?.map(\.id), [vote.id])
        XCTAssertTrue(model.votesFailed)
    }

    /// Switching tabs cancels the tab's task, and the reader is back before that is through.
    func testLeavingTheTabAndComingBackAtOnceEndsWithTheVotes() async {
        let gate = Gate()
        let model = FeedModel(sources: .init(votes: {
            await gate.wait()
            try Task.checkCancellation()
            return [self.vote]
        }, schedule: { FloorSchedule(weeks: []) }))
        let tab = Task { await model.loadIfNeeded() }
        while gate.asked == 0 { await Task.yield() }
        tab.cancel()
        await model.loadIfNeeded()
        gate.open()
        await tab.value
        XCTAssertEqual(model.votes?.map(\.id), [vote.id])
        XCTAssertFalse(model.votesFailed)
        XCTAssertEqual(gate.asked, 1)
    }

    /// SwiftUI cancels a pull to refresh when the page changes under it.
    func testAPullToRefreshIsNotCutShort() async {
        let gate = Gate()
        let model = FeedModel(sources: .init(votes: {
            await gate.wait()
            try Task.checkCancellation()
            return [self.vote]
        }, schedule: { FloorSchedule(weeks: []) }))
        let pull = Task { await model.refresh() }
        while gate.asked == 0 { await Task.yield() }
        pull.cancel()
        gate.open()
        await pull.value
        XCTAssertEqual(model.votes?.map(\.id), [vote.id])
    }

    /// The first load hangs, a pull to refresh works, and then the first one fails.
    func testAnOldFailureDoesNotCoverNewerVotes() async {
        let gate = Gate()
        let model = FeedModel(sources: .init(votes: {
            guard gate.asked == 0 else { return [self.vote] }
            await gate.wait()
            throw URLError(.timedOut)
        }, schedule: { FloorSchedule(weeks: []) }))
        let tab = Task { await model.loadIfNeeded() }
        while gate.asked == 0 { await Task.yield() }
        await model.refresh()
        gate.open()
        await tab.value
        XCTAssertFalse(model.votesFailed)
        XCTAssertEqual(model.votes?.map(\.id), [vote.id])
    }
}

// MARK: - District lookup

final class DistrictLookupTests: XCTestCase {

    /// Montana gained a second seat in the 2022 reapportionment. Treating it
    /// as at-large resolves every Montana ZIP to district "0", which matches
    /// no sitting member.
    func testMontanaIsNotAtLarge() {
        XCTAssertFalse(DistrictLookup.atLargeStates.contains("MT"))
    }

    func testKnownAtLargeStates() {
        for state in ["AK", "DE", "ND", "SD", "VT", "WY"] {
            XCTAssertTrue(
                DistrictLookup.atLargeStates.contains(state),
                "\(state) should be at-large in the 119th Congress"
            )
        }
    }

    /// The District of Columbia and the territories send one delegate each, so a
    /// ZIP code alone names the person.
    func testAPlaceWithADelegateNeedsNoDistrict() {
        for place in ["DC", "PR", "GU", "VI", "AS", "MP", "WY"] { XCTAssertTrue(DistrictLookup.hasOneSeat(place), place) }
        for state in ["TX", "MT", "CA"] { XCTAssertFalse(DistrictLookup.hasOneSeat(state), state) }
        XCTAssertEqual(["00601", "00725", "00901", "00802", "96799", "96910", "96950"].map { DistrictLookup.territory(zip: $0) },
                       ["PR", "PR", "PR", "VI", "AS", "GU", "MP"])
        // Armed forces abroad, Palau, Hawaii and Washington are none of them.
        for zip in ["09012", "96940", "96813", "20001", "01001", "00600"] { XCTAssertNil(DistrictLookup.territory(zip: zip), zip) }
        XCTAssertEqual(USStates.name(for: "PR"), "Puerto Rico")
        XCTAssertEqual(USStates.abbreviation(for: "Northern Mariana Islands"), "MP")
        XCTAssertEqual(USStates.abbreviation(for: "TX"), "TX")
        XCTAssertNil(USStates.abbreviation(for: "Atlantis"))
        XCTAssertNil(USStates.abbreviation(for: nil))
        // An earlier version saved DC without a district, and then found nobody.
        XCTAssertEqual(UserData.SavedPlace(state: "DC", district: nil, label: "Washington").on(congress: 119, sitting: 119).district, "0")
        XCTAssertNil(UserData.SavedPlace(state: "TX", district: nil, label: "Austin").on(congress: 119, sitting: 119).district)
        // Also when it had saved the Congress with it.
        XCTAssertEqual(UserData.SavedPlace(state: "DC", district: nil, label: "Washington", congress: 119).on(congress: 119, sitting: 119).district, "0")
    }

    func testFIPSMapping() {
        XCTAssertEqual(FIPS.state("06"), "CA")
        XCTAssertEqual(FIPS.state("30"), "MT")
        XCTAssertEqual(FIPS.state("11"), "DC")
        XCTAssertNil(FIPS.state("99"))
    }

    /// A service that did not answer says nothing about the address, so the
    /// saved place stays; an address without a district replaces it.
    func testOnlyAServiceFailureIsTemporary() {
        XCTAssertTrue(DistrictLookupError.network(URLError(.timedOut)).isTemporary)
        XCTAssertFalse(DistrictLookupError.noMatch.isTemporary)

        func failure(_ status: Int, _ body: String) -> DistrictLookupError? {
            let response = HTTPURLResponse(url: URL(string: "https://geocoding.geo.census.gov")!, statusCode: status, httpVersion: nil, headerFields: nil)!
            do {
                _ = try DistrictLookup.censusResult(Data(body.utf8), response)
                return nil
            } catch { return error as? DistrictLookupError }
        }
        XCTAssertEqual(failure(503, "<html>Unavailable</html>")?.isTemporary, true)
        XCTAssertEqual(failure(200, "<html>Maintenance</html>")?.isTemporary, true)
        XCTAssertEqual(failure(400, #"{"errors":["Address cannot be empty"]}"#)?.isTemporary, false)
        XCTAssertNil(failure(200, #"{"result":{"addressMatches":[]}}"#))
    }

    /// A place found for one address must never show under another one.
    @MainActor
    func testATypedAddressReplacesTheSavedOneOnlyWithItsPlace() {
        let key = "myrep.address"
        let before = UserDefaults.standard.data(forKey: key)
        defer { UserDefaults.standard.set(before, forKey: key) }
        let place = UserData.SavedPlace(state: "TX", district: "7", label: "Houston", congress: 119)

        let model = MyRepModel()
        model.reset()
        model.street = "1 Old St"; model.city = "Houston"; model.state = "TX"; model.zip = "77002"
        model.startChange()
        model.street = "2 New St"; model.city = "Dallas"
        XCTAssertTrue(MyRepModel().representing(place).hasPrefix("1 Old St, Houston"), "opened again before the lookup")
        model.cancelChange()
        XCTAssertTrue(model.representing(place).hasPrefix("1 Old St, Houston"))
        XCTAssertTrue(MyRepModel().representing(place).hasPrefix("1 Old St, Houston"))

        // Before there is a place, what was typed is kept, as before.
        model.reset()
        model.street = "3 First St"
        XCTAssertEqual(MyRepModel().street, "3 First St")
    }

    /// Census answers when the test says so; Congress.gov has a full list.
    private final class SlowCensus: URLProtocol {
        nonisolated(unsafe) static var asked: XCTestExpectation?
        nonisolated(unsafe) static var answer: DispatchSemaphore?
        nonisolated(unsafe) static var stopped: XCTestExpectation?
        override class func canInit(with request: URLRequest) -> Bool {
            request.url?.host == "geocoding.geo.census.gov" || request.url?.path.contains("/member/congress/") == true
        }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        override func startLoading() {
            let isCensus = request.url?.host == "geocoding.geo.census.gov"
            let body = isCensus
                ? #"{"result":{"addressMatches":[{"geographies":{"119th Congressional Districts":[{"GEOID":"4830","STATE":"48","CD119":"30"}]}}]}}"#
                : #"{"members":[],"pagination":{"count":538}}"#
            DispatchQueue.global().async { [self] in
                if isCensus {
                    Self.asked?.fulfill()
                    Self.answer?.wait()
                }
                client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: 200, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
                client?.urlProtocol(self, didLoad: Data(body.utf8))
                client?.urlProtocolDidFinishLoading(self)
            }
        }
        override func stopLoading() { Self.stopped?.fulfill() }
    }

    /// Cancel means the place on the page stays, also when the answer to the
    /// lookup comes later. Text typed after asking is not what was asked.
    @MainActor
    func testALateAnswerChangesNothingAfterCancel() async {
        let keys = ["myrep.address", "savedPlace"]
        let before = keys.map { UserDefaults.standard.data(forKey: $0) }
        URLProtocol.registerClass(SlowCensus.self)
        defer {
            URLProtocol.unregisterClass(SlowCensus.self)
            SlowCensus.asked = nil
            SlowCensus.answer = nil
            SlowCensus.stopped = nil
            for (key, value) in zip(keys, before) { UserDefaults.standard.set(value, forKey: key) }
        }
        let userData = UserData()
        userData.save(place: .init(state: "TX", district: "7", label: "Houston", congress: 119))
        let model = MyRepModel()
        model.reset()
        model.street = "1 Old St"; model.city = "Houston"; model.state = "TX"

        for cancels in [true, false] {
            let asked = expectation(description: "asked")
            SlowCensus.asked = asked
            SlowCensus.answer = DispatchSemaphore(value: 0)
            model.startChange()
            model.street = "2 New St"; model.city = "Dallas"
            let find = Task { await model.find(into: userData) }
            await fulfillment(of: [asked], timeout: 10)
            if cancels {
                // The request itself is called off, before there is an answer.
                let stopped = expectation(description: "stopped")
                SlowCensus.stopped = stopped
                model.cancelChange()
                await fulfillment(of: [stopped], timeout: 10)
                SlowCensus.stopped = nil
            } else {
                model.city = "Austin"
            }
            SlowCensus.answer?.signal()
            let isDone = await find.value
            XCTAssertEqual(isDone, !cancels)
            XCTAssertFalse(model.isLoading)
            XCTAssertEqual(userData.place?.district, cancels ? "7" : "30")
            XCTAssertEqual(userData.place?.label, cancels ? "Houston" : "Dallas")
            XCTAssertTrue(model.representing(userData.place!).hasPrefix(cancels ? "1 Old St, Houston" : "2 New St, Dallas"))
            XCTAssertEqual(MyRepModel().city, cancels ? "Houston" : "Dallas")
        }
    }

    /// Whatever is asked next, the lookup before it asks nothing more.
    @MainActor
    func testANewLookupStopsTheOneBefore() async {
        let keys = ["myrep.address", "savedPlace"]
        let before = keys.map { UserDefaults.standard.data(forKey: $0) }
        URLProtocol.registerClass(SlowCensus.self)
        defer {
            URLProtocol.unregisterClass(SlowCensus.self)
            SlowCensus.asked = nil
            SlowCensus.answer = nil
            SlowCensus.stopped = nil
            for (key, value) in zip(keys, before) { UserDefaults.standard.set(value, forKey: key) }
        }
        let userData = UserData()
        let model = MyRepModel()
        model.reset()
        model.street = "1 Old St"; model.city = "Houston"; model.state = "TX"
        let held = DispatchSemaphore(value: 0)
        var finds: [Task<Bool, Never>] = []
        for isSecond in [false, true] {
            let asked = expectation(description: "asked")
            SlowCensus.asked = asked
            SlowCensus.answer = held
            let stopped = expectation(description: "the one before stopped")
            if isSecond { SlowCensus.stopped = stopped } else { stopped.fulfill() }
            finds.append(Task { await model.find(into: userData) })
            await fulfillment(of: [asked, stopped], timeout: 10)
            SlowCensus.stopped = nil
        }
        held.signal(); held.signal()
        let first = await finds[0].value, second = await finds[1].value
        XCTAssertFalse(first)
        XCTAssertTrue(second)
        XCTAssertFalse(model.isLoading)
    }

    /// The roster keeps people who have left. Only those on the Congress's own
    /// list are named, with the district it gives them.
    func testOnlyListedMembersAreNamed() throws {
        func person(_ id: String, _ chamber: String, _ district: String? = nil) -> Politician {
            Politician(id: id, name: id, chamberRaw: chamber, state: "TX", district: district, partyRaw: "R", photoURL: nil)
        }
        func listed(_ json: String) throws -> [CongressAPI.MemberSummary] {
            try JSONDecoder().decode([CongressAPI.MemberSummary].self, from: Data(json.utf8))
        }
        let roster = [
            person("GONE", "house", "7"), person("NEW", "house", "9"), person("OTHER", "house"),
            person("LEFT", "senate"), person("SITS", "senate"),
        ]
        let list = try listed(#"[{"bioguideId":"NEW","name":"N","district":7},{"bioguideId":"OTHER","name":"O","district":9},{"bioguideId":"SITS","name":"S"}]"#)
        let found = MyRepModel.reps(in: roster, listed: list, district: "7")
        XCTAssertEqual(found.house.map(\.id), ["NEW"])
        XCTAssertEqual(found.house.map(\.district), ["7"])
        XCTAssertEqual(found.senate.map(\.id), ["SITS"])
        XCTAssertTrue(MyRepModel.reps(in: roster, listed: list, district: nil).house.isEmpty)
        XCTAssertTrue(MyRepModel.reps(in: roster, listed: list, district: "8").house.isEmpty)

        // One seat for the whole state: Congress.gov says 0, or nothing.
        for alone in [#"[{"bioguideId":"NEW","name":"N","district":0}]"#, #"[{"bioguideId":"NEW","name":"N"}]"#] {
            let state = MyRepModel.reps(in: roster, listed: try listed(alone), district: "0")
            XCTAssertEqual(state.house.map(\.id), ["NEW"])
            XCTAssertEqual(state.house.map(\.district), ["AL"])
        }
    }

    // January 3, 2027: new members, and new lines in nine states.

    func testANewCongressSitsAtNoonInWashington() {
        let noon = ISO8601DateFormatter().date(from: "2027-01-03T17:00:00Z")!
        XCTAssertEqual(CongressAPI.sitting(at: noon.addingTimeInterval(-1)), 119)
        XCTAssertEqual(CongressAPI.sitting(at: noon), 120)
    }

    func testLeadersBelongToTheirCongress() {
        let noon = ISO8601DateFormatter().date(from: "2027-01-03T17:00:00Z")!
        let before = MembersLeadership.titles(at: noon.addingTimeInterval(-1)), after = MembersLeadership.titles(at: noon)
        XCTAssertEqual(before["T000250"], "Senate Majority Leader")
        XCTAssertEqual(after["T000250"], "Senate Minority Leader")
        XCTAssertEqual(before["S001176"], "House Majority Leader")
        XCTAssertNil(after["S001176"])
        XCTAssertTrue(MembersModel.Chip.offered(at: noon).contains(.leadership))

        // Without a list there are no titles and no filter for them.
        let later = ISO8601DateFormatter().date(from: "2099-06-01T00:00:00Z")!
        XCTAssertTrue(MembersLeadership.titles(at: later).isEmpty)
        XCTAssertEqual(MembersModel.Chip.offered(at: later), [.all, .house, .senate])
    }

    func testLinesOfEachCongress() {
        XCTAssertEqual(DistrictLookup.vintage(congress: 119), "ACS2025_Current")
        XCTAssertEqual(DistrictLookup.vintage(congress: 120), "Current_Current")
        XCTAssertEqual(DistrictLookup.vintage(congress: 120, state: "MO"), "ACS2025_Current")
    }

    private func saved(_ json: String) throws -> UserData.SavedPlace {
        try JSONDecoder().decode(UserData.SavedPlace.self, from: Data(json.utf8))
    }

    /// A place saved by an earlier version of the app names no Congress. Seen
    /// before the changeover, it can only be on the 119th's lines.
    func testPlaceFromAnEarlierVersionGetsItsCongress() throws {
        let austin = try saved(#"{"state":"TX","district":"37","label":"Austin"}"#)
        XCTAssertNil(austin.congress)
        XCTAssertEqual(austin.on(congress: 119, sitting: 119), .init(state: "TX", district: "37", label: "Austin", congress: 119))
    }

    /// After it, an earlier version could have saved either Congress's lines,
    /// or Missouri's rejected map.
    func testUnknownLinesAreDroppedWhereTheyCanNameSomeoneElse() throws {
        let austin = try saved(#"{"state":"TX","district":"37","label":"Austin"}"#)
        let kansasCity = try saved(#"{"state":"MO","district":"4","label":"Kansas City"}"#)
        let billings = try saved(#"{"state":"MT","district":"2","label":"Billings"}"#)
        for listed in [119, 120] {
            XCTAssertNil(austin.on(congress: listed, sitting: 120).district)
            XCTAssertNil(kansasCity.on(congress: listed, sitting: 120).district)
            XCTAssertEqual(billings.on(congress: listed, sitting: 120), .init(state: "MT", district: "2", label: "Billings", congress: listed))
        }
    }

    func testDistrictStaysOnlyWithMembersElectedOnItsLines() throws {
        let place = { UserData.SavedPlace(state: $0, district: "5", label: nil, congress: $1) }
        XCTAssertEqual(place("TX", 120).on(congress: 120, sitting: 120), place("TX", 120))
        XCTAssertNil(place("TX", 119).on(congress: 120, sitting: 120).district)
        XCTAssertNil(place("TX", 120).on(congress: 119, sitting: 120).district)
        XCTAssertEqual(place("MO", 119).on(congress: 120, sitting: 120), place("MO", 120))
        XCTAssertEqual(try JSONDecoder().decode(UserData.SavedPlace.self, from: JSONEncoder().encode(place("TX", 120))), place("TX", 120))
    }
}

// MARK: - Party normalization

final class PartyTests: XCTestCase {

    /// Congress.gov says "Democratic", Supabase says "Democrat", the FEC uses
    /// single letters. All three have to land on the same case.
    func testNormalizesSpellings() {
        XCTAssertEqual(Party(raw: "Democratic"), .democrat)
        XCTAssertEqual(Party(raw: "Democrat"), .democrat)
        XCTAssertEqual(Party(raw: "D"), .democrat)
        XCTAssertEqual(Party(raw: "Republican"), .republican)
        XCTAssertEqual(Party(raw: "R"), .republican)
        XCTAssertEqual(Party(raw: "Independent"), .independent)
        XCTAssertEqual(Party(raw: "ID"), .independent)
        XCTAssertEqual(Party(raw: nil), .unknown)
        XCTAssertEqual(Party(raw: ""), .unknown)
    }

    private func member(_ chamber: String, _ state: String, _ district: String?, _ party: String) -> Politician {
        Politician(id: "A1", name: "A", chamberRaw: chamber, state: state, district: district, partyRaw: party, photoURL: nil)
    }

    func testASeatInWords() {
        XCTAssertEqual(member("house", "CA", "12", "D").partyAndSeat(), "Democrat, California 12")
        XCTAssertEqual(member("house", "WY", "0", "R").partyAndSeat(), "Republican, Wyoming")
        XCTAssertEqual(member("senate", "CA", nil, "D").partyAndSeat(), "Democrat, California")
        // The roster has no district for House members; Congress.gov does.
        XCTAssertEqual(member("house", "CA", nil, "D").partyAndSeat(), "Democrat, California")
        XCTAssertEqual(member("house", "CA", nil, "D").inSeat(.house, district: 12).partyAndSeat(), "Democrat, California 12")
        XCTAssertEqual(member("house", "CA", "12", "D").inSeat(.senate, district: 12).partyAndSeat(), "Democrat, California")
        XCTAssertEqual(member("house", "PR", "0", "D").partyAndSeat(), "Democrat, Puerto Rico")
        // Who brought a bill, in the same words.
        XCTAssertEqual(BillPage.Sponsor(name: "A", bioguideID: "A1", partyLetter: "D", state: "CA", district: 12).place, "California 12")
        XCTAssertEqual(BillPage.Sponsor(name: "A", bioguideID: "A1", partyLetter: "R", state: "WY", district: 0).place, "Wyoming")
        XCTAssertEqual(BillPage.Sponsor(name: "A", bioguideID: "A1", partyLetter: "R", state: "SC", district: nil).place, "South Carolina")
    }

    func testAJobInWords() {
        XCTAssertEqual(member("house", "CA", "12", "D").job(), "House representative")
        XCTAssertEqual(member("house", "CA", "12", "D").job(.left), "Former House representative")
        XCTAssertEqual(member("house", "DC", nil, "D").job(), "Delegate")
        XCTAssertEqual(member("house", "PR", nil, "D").job(), "Resident Commissioner")
        XCTAssertEqual(member("senate", "SC", nil, "R").job(.left), "Former Senator")
        // Nobody can say whether they serve, so nobody says it.
        XCTAssertEqual(member("senate", "SC", nil, "R").job(.unknown), "U.S. Senate")
    }

    /// Somebody a reader follows can leave Congress.
    func testTheLineUnderSomebodyFollowed() {
        let senator = member("senate", "SC", nil, "R")
        func row(_ start: String, _ end: String?) -> MembersCongressTerm {
            MembersCongressTerm(bioguideID: "A1", congress: 119, termStart: start, termEnd: end, chamber: "senate", state: "SC",
                                district: nil, party: "R", caucus: nil, source: "congress_legislators")
        }
        let now = Date(timeIntervalSince1970: 1_797_000_000) // December 11, 2026
        XCTAssertEqual(senator.line(MemberService([row("2025-01-03", nil)], now: now)), "Senator, Republican, South Carolina")
        XCTAssertEqual(senator.line(MemberService([row("2025-01-03", "2026-07-11")], now: now)), "Former Senator, Republican, South Carolina")
        XCTAssertEqual(senator.line(nil), "U.S. Senate, Republican, South Carolina")
        XCTAssertEqual(member("house", "TX", "7", "D").line(MemberService([row("2025-01-03", "2026-07-11")], now: now)), "Former House representative, Democrat, Texas")
    }
}

// MARK: - Member stats

final class MemberStatsTests: XCTestCase {

    func testParticipationExcludesOnlyNotVoting() {
        let stats = MemberStats(
            politicianID: "X", congress: 119, totalVotes: 100,
            yeaCount: 60, nayCount: 35, presentCount: 2,
            notVotingCount: 3, partyLoyaltyPct: 90
        )
        // Present counts as showing up; only Not Voting is an absence.
        XCTAssertEqual(stats.participationPct, 97)
    }

    func testParticipationNilWithoutTotal() {
        let stats = MemberStats(
            politicianID: "X", congress: nil, totalVotes: 0, yeaCount: nil,
            nayCount: nil, presentCount: nil, notVotingCount: nil, partyLoyaltyPct: nil
        )
        XCTAssertNil(stats.participationPct)
    }

    func testNoPartyFigureBeforeTheFirstYesOrNo() {
        func pct(yea: Int?, nay: Int?) -> Double? {
            MemberStats(politicianID: "X", congress: 120, totalVotes: 1, yeaCount: yea, nayCount: nay,
                        presentCount: 0, notVotingCount: 0, partyLoyaltyPct: 0).partyAgreementPct
        }
        XCTAssertNil(pct(yea: 0, nay: 0))
        XCTAssertNil(pct(yea: nil, nay: nil))
        // One vote, against the party, is a real 0.
        XCTAssertEqual(pct(yea: 0, nay: 1), 0)
    }
}

// MARK: - The election of the Speaker

/// The House elects its Speaker by name. Before this version a name fell
/// through to "Not Voting", so 434 members "Did Not Vote" on January 3, 2025.
final class SpeakerVoteTests: XCTestCase {
    private typealias Row = BallotWatchAPI.VoteWithBill
    private let speaker = "house-120-1-2"

    private func row(_ position: String, candidate: String? = nil, roll: String? = "house-120-1-2") throws -> Row {
        var json: [String: Any] = ["politician_id": "X000001", "position": position, "voted_at": "2027-01-03"]
        json["candidate"] = candidate
        json["roll_call_id"] = roll
        return try JSONDecoder().decode(Row.self, from: JSONSerialization.data(withJSONObject: json))
    }
    private func votes(_ answers: [(String, Int)]) throws -> [Vote] {
        try answers.flatMap { answer, count in
            let plain = ["Yea", "Nay", "Present", "Not Voting"].contains(answer)
            let json: [String: Any] = ["politician_id": "X000001", "position": plain ? answer : "Candidate",
                                       "candidate": plain ? NSNull() : answer, "voted_at": "2027-01-03"]
            let vote = try JSONDecoder().decode(Vote.self, from: JSONSerialization.data(withJSONObject: json))
            return Array(repeating: vote, count: count)
        }
    }
    private func call(_ id: String, _ question: String?) -> (String, RollCall) {
        (id, RollCall(id: id, billID: nil, question: question, description: nil, votedAt: "2027-01-03", createdAt: nil))
    }
    private func shown(_ row: Row) -> String {
        ProfileVote(vote: row, call: nil, stats: nil, fallbackTitle: nil).position
    }

    func testSaysWhoTheMemberVotedFor() throws {
        XCTAssertEqual(shown(try row("Candidate", candidate: "Jeffries")), "Voted for Jeffries")
        XCTAssertEqual(shown(try row("Candidate", candidate: "Johnson (LA)")), "Voted for Johnson (LA)")
        XCTAssertEqual(try votes([("Jeffries", 1)]).first?.named, "Jeffries")
        // A server without the column yet.
        XCTAssertEqual(shown(try row("Candidate")), "Voted by Name")
        // A name counts only with the position that goes with it.
        XCTAssertNil(try row("Not Voting", candidate: "Emmer").named)
    }

    func testAnUnknownAnswerIsNeverAnAbsence() throws {
        for word in ["Paired", "Guilty", "Johnson (LA)", "", "Not recorded"] {
            XCTAssertEqual(VotePosition(raw: word), .unknown, word)
            XCTAssertEqual(shown(try row(word)), "Not Recorded", word)
        }
        XCTAssertEqual(VotePosition(raw: nil), .unknown)
        XCTAssertEqual(VotePosition(raw: "Not Voting"), .notVoting)
        XCTAssertEqual(shown(try row("Not Voting")), "Did Not Vote")
        XCTAssertEqual([VotePosition(raw: "Aye"), VotePosition(raw: "No"), VotePosition(raw: "present")], [.yea, .nay, .present])
    }

    @MainActor
    func testAttendanceFromTheVotesAloneCountsNamesAndLeavesUnknownsOut() {
        XCTAssertEqual(PoliticianDetailModel.attended([.yea, .nay, .present, .notVoting]), 75)
        XCTAssertEqual(PoliticianDetailModel.attended([.candidate, .notVoting, .unknown, .unknown]), 50)
        XCTAssertEqual(PoliticianDetailModel.attended([.candidate, .unknown]), 100)
        XCTAssertNil(PoliticianDetailModel.attended([.unknown]))
        XCTAssertNil(PoliticianDetailModel.attended([]))
    }

    func testCountsByPersonAndNeedsMoreThanHalf() throws {
        let elected = try XCTUnwrap(NamedBallot.ballot(question: "Election of the Speaker", votes: votes([("Emmer", 1), ("Jeffries", 215), ("Johnson (LA)", 218)])))
        XCTAssertEqual(elected.counts, [.init(candidate: "Johnson (LA)", votes: 218), .init(candidate: "Jeffries", votes: 215), .init(candidate: "Emmer", votes: 1)])
        XCTAssertEqual(elected.result, "Johnson (LA) elected")

        // January 3, 2023, first ballot: the most votes, and no Speaker.
        let first = try XCTUnwrap(NamedBallot.ballot(question: "Election of the Speaker", votes: votes([("Jeffries", 212), ("McCarthy", 203), ("Biggs", 10), ("Jordan", 6), ("Banks", 3)])))
        XCTAssertEqual(first.result, "No one elected")

        // January 7, 2023: 216 of 428 by name. The six Present do not count.
        let fifteenth = try XCTUnwrap(NamedBallot.ballot(question: "Election of the Speaker", votes: votes([("McCarthy", 216), ("Jeffries", 212), ("Present", 6), ("Not Voting", 1)])))
        XCTAssertEqual(fifteenth.result, "McCarthy elected")
        XCTAssertEqual([fifteenth.present, fifteenth.notVoting], [6, 1])

        // Two people with one surname are two people.
        let johnsons = try XCTUnwrap(NamedBallot.ballot(question: "ELECTION OF SPEAKER", votes: votes([("Johnson (LA)", 110), ("Johnson (SD)", 110), ("Jeffries", 200)])))
        XCTAssertEqual(johnsons.result, "No one elected")
    }

    /// B had two of three. With B's two names missing A would have been elected.
    func testABallotWithAMissingNameNamesNobody() throws {
        var ballots = try votes([("A", 1), ("B", 2)])
        XCTAssertEqual(NamedBallot.ballot(question: "Election of the Speaker", votes: ballots)?.result, "B elected")
        for index in ballots.indices where ballots[index].candidate == "B" { ballots[index].candidate = nil }
        let half = try XCTUnwrap(NamedBallot.ballot(question: "Election of the Speaker", votes: ballots))
        XCTAssertFalse(half.recorded)
        XCTAssertNil(half.result)
        XCTAssertTrue(half.counts.isEmpty)
    }

    func testOnlyAnElectionIsCountedByName() throws {
        XCTAssertNil(NamedBallot.ballot(question: "On Passage", votes: try votes([("Not Voting", 3)])))
        XCTAssertNil(NamedBallot.ballot(question: nil, votes: []))
        XCTAssertNil(NamedBallot.ballot(question: "On Motion to Table the Election of the Speaker", votes: try votes([("Yea", 2), ("Nay", 1)])))
        // Loaded before names were kept: everyone reads "Not Voting", and nobody was elected or absent for all we know.
        let old = try XCTUnwrap(NamedBallot.ballot(question: "Election of the Speaker", votes: votes([("Not Voting", 434)])))
        XCTAssertFalse(old.recorded)
        XCTAssertNil(old.result)
    }

    /// The official word is "Elected Speaker Name" on every one of these votes,
    /// also where nobody was elected. The votes by name decide.
    func testTheOfficialWordNeverSaysWhoWon() throws {
        let word = "Elected Speaker Name"
        let json: [String: Any] = ["id": "house-119-1-2", "question": "Election of the Speaker", "official_result": word]
        let call = try JSONDecoder().decode(RollCall.self, from: JSONSerialization.data(withJSONObject: json))
        XCTAssertEqual(call.officialResult, word)
        XCTAssertNil(FloorVotes.deriveResult(question: call.question, yea: nil, nay: nil, chamber: .house, officialResult: call.officialResult))
        XCTAssertNil(ProfileVote(vote: try row("Not Voting"), call: call, stats: nil, fallbackTitle: nil).result)

        func source(_ answers: [(String, Int)], official: Bool = false) throws -> String? {
            let ballot = NamedBallot.ballot(question: call.question, votes: try votes(answers))
            return FloorVotes.resultSource(chamber: .house, official: official, ballot: ballot)
        }
        let counted = "We counted the result from the votes by name."
        XCTAssertEqual(try source([("Johnson (LA)", 2), ("Jeffries", 1)]), counted)
        XCTAssertEqual(try source([("Johnson (LA)", 1), ("Jeffries", 1)], official: true), counted)
        XCTAssertNil(try source([("Not Voting", 434)]), "no names, no result, nothing to explain")
        XCTAssertEqual(FloorVotes.resultSource(chamber: .house, official: true), "The result is the one in the House Clerk’s official record.")
    }

    func testAnElectionIsColouredByWhetherSomebodyWon() {
        XCTAssertEqual(FloorVotes.succeeded("Johnson (LA) elected"), true)
        XCTAssertEqual(FloorVotes.succeeded("No one elected"), false)
    }

    func testAnAbsenceTheRecordCannotSupportBecomesUnknown() async throws {
        let rows = try [row("Not Voting"), row("Not Voting"), row("Not Voting", roll: "house-120-1-9"), row("Yea", roll: "house-120-1-9"), row("Not Voting", roll: "senate-120-1-2"), row("Not Voting", roll: nil)]
        let calls = Dictionary(uniqueKeysWithValues: [call(speaker, "Election of the Speaker"), call("house-120-1-9", "On Passage")])
        let asked = Asked()
        func positions(_ calls: [String: RollCall], names: Bool) async -> [VotePosition] {
            await BallotWatchAPI.withoutFalseAbsences(rows, calls: calls) { await asked.add($0); return names }.map(\.position)
        }
        let before = await positions(calls, names: false)
        XCTAssertEqual(before, [.unknown, .unknown, .notVoting, .yea, .notVoting, .notVoting])
        // Once the ballot has names, "Not Voting" is what the member did.
        let after = await positions(calls, names: true)
        XCTAssertEqual(after, [.notVoting, .notVoting, .notVoting, .yea, .notVoting, .notVoting])
        let ids = await asked.ids
        XCTAssertEqual(ids, [speaker, speaker], "one look per ballot")
        // The questions could not be read: any House row may be that election.
        let blind = await positions([:], names: true)
        XCTAssertEqual(blind, [.unknown, .unknown, .unknown, .yea, .notVoting, .notVoting])
    }

    func testReadsTheVotesWithoutTheNameOnlyWhereTheColumnIsMissing() async throws {
        let missing = PostgRESTError.http(status: 400, body: #"{"code":"42703","message":"column votes.candidate does not exist"}"#)
        let columns = try await BallotWatchAPI.withCandidate { if !$0.isEmpty { throw missing }; return "position" + $0 }
        XCTAssertEqual(columns, "position")
        let all = try await BallotWatchAPI.withCandidate { "position" + $0 }
        XCTAssertEqual(all, "position, candidate")
        do {
            _ = try await BallotWatchAPI.withCandidate { (_: String) -> String in throw PostgRESTError.http(status: 500, body: "down") }
            XCTFail("a failed read must not turn into votes without names")
        } catch {}
    }

    func testTheVotePageFiltersByPerson() throws {
        func page(_ question: String, _ answers: [(String, Int)]) throws -> RollCallData {
            let ballot = NamedBallot.ballot(question: question, votes: try votes(answers))
            return RollCallData(id: speaker, meta: try XCTUnwrap(RollCallMeta(id: speaker)), question: question, description: nil, votedAt: nil, bill: nil,
                                tally: nil, party: nil, result: ballot?.result, resultOfficial: false, ballot: ballot, sourceURL: nil, votes: [])
        }
        XCTAssertEqual(try page("Election of the Speaker", [("Jeffries", 1), ("Johnson (LA)", 2)]).choices, ["Johnson (LA)", "Jeffries", "Present", "Not Voting"])
        XCTAssertEqual(try page("Election of the Speaker", [("Not Voting", 3)]).choices, [])
        XCTAssertEqual(try page("On Passage", [("Yea", 3)]).choices, ["Yea", "Nay", "Present", "Not Voting"])

        let member = Politician(id: "J000299", name: "Mike Johnson", chamberRaw: "house", state: "LA", district: "4", partyRaw: "Republican", photoURL: nil)
        XCTAssertEqual(RollCallData.MemberVote(member: member, position: .candidate, candidate: "Emmer").answer, "Emmer")
        XCTAssertEqual(RollCallData.MemberVote(member: member, position: .unknown, candidate: nil).answer, "Not recorded")
    }

    private actor Asked {
        private(set) var ids: [String] = []
        func add(_ id: String) { ids.append(id) }
    }
}

// MARK: - Query building

final class PostgRESTTests: XCTestCase {

    /// PostgREST reads `or=(...)` as a comma-separated filter list, so unescaped
    /// commas and parens in user input would break the query.
    func testSanitizesOrFilterInput() {
        XCTAssertEqual(PostgREST.sanitizeForOr("health, care (act)"), "health  care  act")
        XCTAssertEqual(PostgREST.sanitizeForOr("  100% *"), "100")
    }
}

// MARK: - Account sync

final class AccountSyncTests: XCTestCase {

    func testFirstSyncPreservesBothDevices() {
        let plan = UserData.syncPlan(local: ["local"], remote: ["remote"], baseline: nil)
        XCTAssertEqual(plan.merged, ["local", "remote"])
        XCTAssertEqual(plan.additions, ["local"])
        XCTAssertEqual(plan.removals, [])
    }

    func testRemoteRemovalIsNotResurrectedWhenLocalIsUnchanged() {
        let plan = UserData.syncPlan(local: ["a", "b"], remote: ["a"], baseline: ["a", "b"])
        XCTAssertEqual(plan.merged, ["a"])
        XCTAssertEqual(plan.additions, [])
        XCTAssertEqual(plan.removals, [])
    }

    func testLocalRemovalPropagatesToRemote() {
        let plan = UserData.syncPlan(local: ["a"], remote: ["a", "b"], baseline: ["a", "b"])
        XCTAssertEqual(plan.merged, ["a"])
        XCTAssertEqual(plan.additions, [])
        XCTAssertEqual(plan.removals, ["b"])
    }
}

// MARK: - HTML

final class HTMLStrippingTests: XCTestCase {

    func testStripsMarkupAndEntities() {
        let input = "<p>Amends the <b>Act</b> &amp; adds &quot;rules&quot;.</p>"
        XCTAssertEqual("Amends the Act & adds \"rules\".", input.strippingHTML)
    }
}
