import XCTest
@testable import BallotWatch

final class FECServiceTests: XCTestCase {
    func testCurrentCycleUsesNextEvenYear() {
        let calendar = Calendar(identifier: .gregorian)
        let oddYear = calendar.date(from: DateComponents(year: 2025, month: 7, day: 1))!
        let evenYear = calendar.date(from: DateComponents(year: 2026, month: 7, day: 1))!

        XCTAssertEqual(FECService.currentCycle(for: oddYear), 2026)
        XCTAssertEqual(FECService.currentCycle(for: evenYear), 2026)
    }

    func testFECLinksPreserveCandidateAndCycle() {
        let url = FECService.candidateURL(candidateID: "H8NY15148", cycle: 2026)
        XCTAssertTrue(url.absoluteString.contains("H8NY15148"))
        XCTAssertTrue(url.absoluteString.contains("cycle=2026"))
    }

    private func finance(_ name: String, _ state: String, _ candidates: [[String: Any]], people: [[String: Any]] = [], committees: [[String: Any]] = [],
                         raised: [String: Double]? = nil, failing: String = "nothing", times: Int = .max, day: String = "2026-12-28", leftOn: String? = nil) async throws -> (FECService.CampaignFinance, [String]) {
        let asked = Asked()
        let found = try await Stub.serving({ request in
            guard let url = request.url, url.path.contains("/fec/"), let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
            let query = Dictionary((parts.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { first, _ in first })
            var results: [[String: Any]] = []
            if url.absoluteString.contains(failing), Stub.loads(of: request) <= times { return .init(body: "{}", status: 504) }
            if url.path.hasSuffix("candidates/search") { results = candidates; asked.note("\(query["q"] ?? "") \(query["state"] ?? "")") }
            else if url.path.hasSuffix("totals") {
                // By race and cycle. Without a report there is no line.
                let id = url.pathComponents.dropLast().last ?? "", total = raised.map { $0["\(id) \(query["cycle"] ?? "")"] } ?? 5
                results = total.map { [["receipts": $0]] } ?? []
            }
            else if url.path.hasSuffix("committees") { results = [["committee_id": "C1", "name": "For Congress", "designation": "P"]] }
            else if query["line_number"] == "F3-11AI", query["is_individual"] == "true" { results = people }
            else if query["line_number"] == "F3-11C" { results = committees }
            else { results = [["contributor_name": "A LINE THAT IS NO GIFT", "contribution_receipt_amount": 99_999]] }
            return .init(body: String(decoding: try! JSONSerialization.data(withJSONObject: ["results": results]), as: UTF8.self))
        }, { try await FECService.campaignFinance(name: name, state: state, chamber: .house, leftOn: leftOn, date: DateParsing.date(from: day)!) })
        return (found, asked.all)
    }
    private final class Asked: @unchecked Sendable {
        private let lock = NSLock(); private var noted: [String] = []
        func note(_ question: String) { lock.withLock { noted.append(question) } }
        var all: [String] { lock.withLock { noted } }
    }
    private func candidate(_ id: String, _ name: String, _ state: String, _ challenge: String, _ years: [Int] = [2026], cycles: [Int] = []) -> [String: Any] {
        ["candidate_id": id, "name": name, "state": state, "office": String(id.prefix(1)), "incumbent_challenge": challenge, "election_years": years, "cycles": cycles]
    }

    /// Transfers, refunds and lines that only explain another one stood among the donors, and one receipt could count twice.
    func testTheDonorsAreOnlyWhoGave() async throws {
        let one: [String: Any] = ["contributor_name": "DOE, JANE", "contribution_receipt_amount": 3_500, "entity_type": "IND", "sub_id": "1"]
        let (finance, asked) = try await finance("Nancy Pelosi", "CA", [candidate("H1", "PELOSI, NANCY", "CA", "I")],
            people: [one, one, ["contributor_name": "ACTBLUE", "contribution_receipt_amount": 9_000, "memo_code": "X", "sub_id": "2"],
                     ["contributor_name": "A SUBTOTAL", "contribution_receipt_amount": 8_000, "memoed_subtotal": true, "sub_id": "5"],
                     ["contributor_name": "REFUNDED", "contribution_receipt_amount": -50, "sub_id": "3"]],
            committees: [["contributor_name": "A PAC", "contribution_receipt_amount": 5_000, "entity_type": "PAC", "sub_id": "4"]])
        XCTAssertEqual(finance.largestReceipts.map(\.name), ["A PAC", "DOE, JANE"])
        XCTAssertEqual(finance.largestReceipts.map(\.amount), [5_000, 3_500])
        XCTAssertEqual(Set(asked), ["Pelosi CA"])
    }

    /// The FEC finds everybody with that last name.
    func testNobodyElseWithTheSameLastName() async throws {
        let andrew = candidate("H-ANDREW", "JOHNSON, ANDREW", "LA", "C"), speaker = candidate("H-MIKE", "JOHNSON, JAMES MICHAEL", "LA", "I", [2024])
        let (mike, _) = try await finance("Mike Johnson", "LA", [andrew, speaker])
        XCTAssertEqual(mike.candidateID, "H-MIKE")
        // Nobody calls Mike Kelly by the name on file, so it is the one who sits for that state.
        let kelly = candidate("H-KELLY", "KELLY, GEORGE J JR", "PA", "I"), other = candidate("H-OTHER", "KELLY, ROBERT", "PA", "C")
        let (found, _) = try await finance("Mike Kelly", "PA", [other, kelly])
        XCTAssertEqual(found.candidateID, "H-KELLY")
        do {
            _ = try await finance("Mike Johnson", "LA", [andrew])
            XCTFail("somebody else's money")
        } catch { XCTAssertEqual((error as? FECService.ServiceError)?.errorDescription, FECService.ServiceError.candidateNotFound.errorDescription) }
    }

    /// As the election commission had them on December 28, 2026, with the same cases as test/services/donations.test.js: today, and in the
    /// first days of the next cycle, in which nobody has a report.
    func testTheRaceThatAMemberReallyHas() async throws {
        let cases: [(String, String, String, [(String, String, String, [Int])])] = [
            ("Mike Kelly", "PA", "H0PA03271", [("H4PA03117", "KELLY, MIKE", "C", [2016, 2018]), ("H0PA03271", "KELLY, GEORGE J JR", "I", [2024, 2026])]),
            ("Andrew Ogles", "TN", "H2TN05446", [("H2TN04191", "OGLES, WILLIAM ANDREW IV", "C", [2002, 2006]), ("H2TN05446", "OGLES, ANDY", "I", [2024, 2026])]),
            ("Nick LaLota", "NY", "H2NY01190", [("H0NY02200", "LALOTA, NICHOLAS JOSEPH", "O", [2020]), ("H2NY01190", "NICK, LALOTA", "I", [2024, 2026])]),
            ("Roger Wicker", "MS", "S8MS00196", [("H4MS01078", "WICKER, ROGER F.", "I", [2006, 2008]), ("S8MS00196", "WICKER, ROGER SEN.", "I", [2018, 2024, 2030])]),
            ("John Boozman", "AR", "S0AR00150", [("H2AR03176", "BOOZMAN, JOHN N", "I", [2008, 2010]), ("S0AR00150", "BOOZMAN, SEN. JOHN", "I", [2016, 2022, 2028])]),
            ("Adam Schiff", "CA", "S4CA00555", [("H0CA27085", "SCHIFF, ADAM", "I", [2022, 2024]), ("S4CA00555", "SCHIFF, ADAM", "I", [2024, 2030])]),
            ("Ashley Hinson", "IA", "S6IA00314", [("H0IA01174", "ARENHOLZ, ASHLEY HINSON", "I", [2024, 2026]), ("S6IA00314", "ARENHOLZ, ASHLEY HINSON", "O", [2026])]),
            ("Angie Craig", "MN", "S6MN00499", [("H6MN02131", "CRAIG, ANGELA DAWN", "I", [2024, 2026]), ("S6MN00499", "CRAIG, ANGIE", "O", [2026])]),
            ("Julie Johnson", "TX", "H4TX32089", [("H4TX32089", "JOHNSON, JULIE", "O", [2024, 2026]), ("H2TX00015", "JOHNSON, EDDIE BERNICE", "I", [2020, 2022])]),
            ("Raja Krishnamoorthi", "IL", "S6IL00482", [("H6IL08147", "KRISHNAMOORTHI, S. RAJA", "I", [2024, 2026]), ("S6IL00482", "KRISHNAMOORTHI, S", "O", [2026])]),
            // They have left, and nobody has said so. Somebody else of that last name sits there.
            ("Matt Gaetz", "FL", "H6FL01119", [("H6FL01119", "GAETZ, MATT", "I", [2020, 2022, 2024])]),
            ("Sam Synthetic", "TX", "H1TX00001", [("H1TX00001", "SYNTHETIC, SAM", "I", [2018, 2020]), ("H1TX00002", "SYNTHETIC, BEN", "I", [2024, 2026])]),
            // Nor does somebody of nearly the same name who sat there until four or eight years ago.
            ("Sam Synthetic", "TX", "H1TX00002", [("H1TX00001", "SYNTHETIC, SAM A", "I", [2020, 2022]), ("H1TX00002", "SYNTHETIC, SAM B", "O", [2026])]),
            ("Sam Synthetic", "TX", "S1TX00002", [("S1TX00001", "SYNTHETIC, SAM A", "I", [2012, 2018]), ("S1TX00002", "SYNTHETIC, SAM B", "O", [2026])]),
            // Once a senator, and in the House since the last election.
            ("Sam Synthetic", "TX", "H1TX00001", [("S1TX00002", "SYNTHETIC, SAM", "I", [2022]), ("H1TX00001", "SYNTHETIC, SAM", "I", [2024, 2026])]),
            // An initial can be anybody's, and so can a title.
            ("Sam Synthetic", "TX", "H1TX00001", [("H1TX00001", "SYNTHETIC, SAM JOE", "I", [2024, 2026]), ("S1TX00002", "SYNTHETIC, S", "O", [2026])]),
            ("Sam Synthetic", "TX", "H1TX00001", [("H1TX00001", "SYNTHETIC, SAM JOE HON.", "I", [2024, 2026]), ("S1TX00002", "SYNTHETIC, S HON.", "O", [2026])]),
            ("Sam Synthetic", "TX", "S1TX00002", [("H1TX00001", "SYNTHETIC, SAM J.", "I", [2024, 2026]), ("S1TX00002", "SYNTHETIC, SAM HON.", "O", [2026])]),
            ("Sam Synthetic", "TX", "H1TX00001", [("H1TX00001", "SYNTHETIC, GEORGE J", "I", [2024, 2026]), ("H1TX00002", "JONES, SAM SYNTHETIC", "C", [2026])]),
            ("Chris Synthetic Jr.", "TX", "H1TX00001", [("H1TX00001", "SYNTHETIC, CHRIS", "I", [2024, 2026]), ("S1TX00002", "SYNTHETIC, CHRIS SR", "C", [2026])]),
        ]
        for (name, state, id, filed) in cases {
            for day in ["2026-12-28", "2027-01-04"] {
                let (found, _) = try await finance(name, state, filed.map { candidate($0.0, $0.1, state, $0.2, $0.3) }, day: day)
                XCTAssertEqual(found.candidateID, id, "\(name), \(day)")
                XCTAssertEqual(found.raceElsewhere, id.hasPrefix("S") ? .senate : nil)
            }
        }
        // Two members of one last name and none under the name that people use, two whom only a middle name tells apart, and two who have left.
        for (one, other, years) in [("SYNTHETIC, ADAM", "SYNTHETIC, BEN", [2026]), ("SYNTHETIC, SAM A", "SYNTHETIC, SAM B", [2026]), ("SYNTHETIC, SAM A", "SYNTHETIC, SAM B", [2010])] {
            do {
                _ = try await finance("Sam Synthetic", "TX", [candidate("H1", one, "TX", "I", years), candidate("H2", other, "TX", "I", years)])
                XCTFail("somebody else's money")
            } catch FECService.ServiceError.candidateNotFound {}
        }
    }

    /// His father sat in the Senate until 2024, under the same name. Nothing of his stands on this page, whatever the answers are.
    func testNeverASeatFromBeforeBesideTheOneOfNow() async throws {
        for challenge in ["I", "C"] {
            let filed = [candidate("S1", "MENENDEZ, ROBERT", "NJ", challenge, [2018, 2024]), candidate("H1", "MENENDEZ, ROBERT J.", "NJ", "I", [2022, 2024, 2026])]
            let (son, _) = try await finance("Robert Menendez", "NJ", filed, raised: ["H1 2026": 7, "S1 2024": 9])
            XCTAssertEqual([son.candidateID, String(Int(son.totalRaised))], ["H1", "7"])
            do {
                _ = try await finance("Robert Menendez", "NJ", filed, raised: ["S1 2024": 9], failing: "candidate/H1/totals")
                XCTFail("his father's money")
            } catch FECService.ServiceError.requestFailed {}
            do {
                _ = try await finance("Robert Menendez", "NJ", filed, raised: ["S1 2024": 9])
                XCTFail("his father's money")
            } catch FECService.ServiceError.totalsNotFound {}
        }
    }

    /// Who did not run again was elected two years before the last day, and somebody with that last name can sit there now.
    func testWhoeverHasLeftIsLookedUpAsOnTheirLastDay() async throws {
        let filed = [candidate("H1", "SYNTHETIC, SAM", "TX", "I", [2022, 2024]), candidate("H2", "SYNTHETIC, JOE", "TX", "I", [2026])]
        let (left, _) = try await finance("Sam Synthetic", "TX", filed, day: "2027-02-04", leftOn: "2027-01-03")
        XCTAssertEqual([left.candidateID, String(left.cycle)], ["H1", "2024"])
        let (new, _) = try await finance("Joe Synthetic", "TX", filed, day: "2027-02-04")
        XCTAssertEqual(new.candidateID, "H2")
        // Under a name that nobody uses only their own last day finds them. Today it would be whoever sits there now.
        let other = [candidate("H1", "SYNTHETIC, GEORGE J", "TX", "I", [2022, 2024]), candidate("H2", "SYNTHETIC, JOE", "TX", "I", [2026])]
        let (called, _) = try await finance("Mike Synthetic", "TX", other, day: "2027-02-04", leftOn: "2025-01-03")
        XCTAssertEqual([called.candidateID, String(called.cycle)], ["H1", "2024"])
    }

    /// Two races in one cycle, a cycle without a report, and an answer that does not come.
    func testTheNewestCampaignWithAReport() async throws {
        let house = candidate("H1", "SYNTHETIC, SAM", "TX", "I", [2024, 2026]), senate = candidate("S1", "SYNTHETIC, SAM", "TX", "O", [2026])
        func shown(_ candidates: [[String: Any]], _ raised: [String: Double], failing: String = "nothing", day: String = "2026-12-28") async throws -> [String] {
            let (found, _) = try await finance("Sam Synthetic", "TX", candidates, raised: raised, failing: failing, day: day)
            return [found.candidateID, String(found.cycle), String(Int(found.totalRaised))]
        }
        let both: [(raised: [String: Double], shown: [String])] = [
            (["H1 2026": 9, "S1 2026": 2], ["H1", "2026", "9"]), (["H1 2026": 2, "S1 2026": 9], ["S1", "2026", "9"]),
            (["S1 2026": 9], ["S1", "2026", "9"]), (["H1 2026": 3, "S1 2026": 3], ["S1", "2026", "3"]), (["H1 2026": 0], ["H1", "2026", "0"]),
            (["H1 2024": 9, "S1 2026": 2], ["S1", "2026", "2"]),
        ]
        for (raised, expected) in both { let found = try await shown([house, senate], raised); XCTAssertEqual(found, expected) }
        let next = candidate("H1", "SYNTHETIC, SAM", "TX", "I", [2026, 2028]), run = candidate("S1", "SYNTHETIC, SAM", "TX", "", [2028])
        let january = try await shown([next, run], ["H1 2026": 5], day: "2027-01-04")
        XCTAssertEqual(january, ["H1", "2026", "5"])
        let later = try await shown([next, run], ["H1 2026": 5, "S1 2028": 1], day: "2027-05-04")
        XCTAssertEqual(later, ["S1", "2028", "1"])
        // Alexandria Ocasio-Cortez and Kelly Morrison: on file for the Senate in 2028 and in a special election in 2027. Until that cycle has
        // a report, the FEC has the money of the House campaign under both.
        for year in [2028, 2027] {
            let run = candidate("S1", "SYNTHETIC, SAM", "TX", "", [year], cycles: [2026]), seat = candidate("H1", "SYNTHETIC, SAM", "TX", "I", [2024, 2026], cycles: [2024, 2026])
            for (day, raised, expected) in [("2026-12-28", ["H1 2026": 5, "S1 2026": 5], ["H1", "2026", "5"]), ("2027-01-04", ["H1 2026": 5, "S1 2026": 5], ["H1", "2026", "5"]),
                                            ("2027-05-04", ["H1 2026": 5, "S1 2026": 5, "S1 2028": 1], ["S1", "2028", "1"])] as [(String, [String: Double], [String])] {
                let found = try await shown([seat, run], raised, day: day)
                XCTAssertEqual(found, expected, "\(year), \(day)")
            }
        }
        // A senator raises money between two elections too.
        let senator = try await shown([candidate("S1", "SYNTHETIC, SAM", "TX", "I", [2016, 2022, 2028], cycles: [2022, 2024, 2026])], ["S1 2026": 4, "S1 2022": 9])
        XCTAssertEqual(senator, ["S1", "2026", "4"])
        let known = try await shown([house, senate], ["H1 2026": 2, "S1 2026": 9], failing: "candidate/S1/totals")
        XCTAssertEqual(known, ["H1", "2026", "2"])
        do {
            _ = try await shown([house], [:], failing: "candidate/H1/totals")
            XCTFail("no answer is no missing record")
        } catch FECService.ServiceError.requestFailed {}
    }

    func testTheTotalsStayWithoutTheListOfDonors() async throws {
        let member = [candidate("H1", "PELOSI, NANCY", "CA", "I")], jane: [String: Any] = ["contributor_name": "DOE, JANE", "contribution_receipt_amount": 3_500, "sub_id": "1"]
        let (without, _) = try await finance("Nancy Pelosi", "CA", member, people: [jane], failing: "schedule_a")
        XCTAssertEqual([without.totalRaised, Double(without.largestReceipts.count)], [5, 0])
        XCTAssertTrue(without.receiptsUnread)
        let (with, _) = try await finance("Nancy Pelosi", "CA", member, people: [jane])
        XCTAssertEqual(with.largestReceipts.map(\.name), ["DOE, JANE"])
        XCTAssertFalse(with.receiptsUnread)
        // The FEC has often finished by the second time, so one failure is none.
        let (second, _) = try await finance("Nancy Pelosi", "CA", member, people: [jane], failing: "schedule_a", times: 1)
        XCTAssertEqual(second.largestReceipts.map(\.name), ["DOE, JANE"])
    }

    func testCoverageDateDoesNotShiftToPriorDay() {
        let date = DateParsing.date(from: "2026-06-30")
        XCTAssertEqual(DateParsing.medium(date), "Jun 30, 2026")
    }
}

final class VoteviewIdeologyTests: XCTestCase {
    func testClassificationMatchesWebThresholds() {
        XCTAssertEqual(VoteviewIdeology.classify(score: -0.6, votes: 300).label,
                       "Progressive-aligned voting record")
        XCTAssertEqual(VoteviewIdeology.classify(score: -0.3, votes: 300).label,
                       "Liberal-aligned voting record")
        XCTAssertEqual(VoteviewIdeology.classify(score: 0, votes: 300).label,
                       "Cross-partisan voting record")
        XCTAssertEqual(VoteviewIdeology.classify(score: 0.3, votes: 300).label,
                       "Conservative-aligned voting record")
        XCTAssertEqual(VoteviewIdeology.classify(score: 0.6, votes: 300).label,
                       "Very conservative-aligned voting record")
    }

    func testClassificationRequiresEnoughVotesAndReportsConfidence() {
        XCTAssertFalse(VoteviewIdeology.classify(score: -0.7, votes: 24).available)
        XCTAssertEqual(VoteviewIdeology.classify(score: -0.2, votes: 25).confidence, "Limited")
        XCTAssertEqual(VoteviewIdeology.classify(score: -0.2, votes: 75).confidence, "Medium")
        XCTAssertEqual(VoteviewIdeology.classify(score: -0.2, votes: 200).confidence, "High")
    }

    func testParsesVoteviewCSVByBioguideID() throws {
        let csv = """
        congress,chamber,icpsr,state_icpsr,district_code,state_abbrev,party_code,occupancy,last_means,bioguide_id,bioname,born,died,nominate_dim1,nominate_dim2,nominate_log_likelihood,nominate_geo_mean_probability,nominate_number_of_votes,nominate_number_of_errors,conditional
        119,House,21949,13,5,NY,100,0,1,O000172,"OCASIO-CORTEZ, Alexandria",1989,,-0.333,0.1,-20,0.95,535,12,
        """

        let estimate = try VoteviewIdeology.parseRecord(csv: csv, bioguideID: "O000172")
        XCTAssertTrue(estimate.available)
        XCTAssertEqual(estimate.label, "Liberal-aligned voting record")
        XCTAssertEqual(estimate.votes, 535)
        XCTAssertEqual(estimate.placement ?? -1, 33.35, accuracy: 0.001)
    }
}
