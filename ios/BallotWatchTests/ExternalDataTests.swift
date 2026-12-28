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

    private func finance(_ name: String, _ state: String, _ candidates: [[String: Any]], people: [[String: Any]] = [], committees: [[String: Any]] = []) async throws -> (FECService.CampaignFinance, [String?]) {
        let asked = Asked()
        let found = try await Stub.serving({ request in
            guard let url = request.url, url.path.contains("/fec/"), let parts = URLComponents(url: url, resolvingAgainstBaseURL: false) else { return nil }
            let query = Dictionary((parts.queryItems ?? []).map { ($0.name, $0.value ?? "") }, uniquingKeysWith: { first, _ in first })
            var results: [[String: Any]] = []
            if url.path.hasSuffix("candidates/search") { results = candidates; asked.note(query["state"]) }
            else if url.path.hasSuffix("totals") { results = [["receipts": 5.0]] }
            else if url.path.hasSuffix("committees") { results = [["committee_id": "C1", "name": "For Congress", "designation": "P"]] }
            else if query["line_number"] == "F3-11AI", query["is_individual"] == "true" { results = people }
            else if query["line_number"] == "F3-11C" { results = committees }
            else { results = [["contributor_name": "A LINE THAT IS NO GIFT", "contribution_receipt_amount": 99_999]] }
            return .init(body: String(decoding: try! JSONSerialization.data(withJSONObject: ["results": results]), as: UTF8.self))
        }, { try await FECService.campaignFinance(name: name, state: state, chamber: .house) })
        return (found, asked.states)
    }
    private final class Asked: @unchecked Sendable {
        private let lock = NSLock(); private var all: [String?] = []
        func note(_ state: String?) { lock.withLock { all.append(state) } }
        var states: [String?] { lock.withLock { all } }
    }
    private func candidate(_ id: String, _ name: String, _ state: String, _ challenge: String, _ years: [Int] = [2026]) -> [String: Any] {
        ["candidate_id": id, "name": name, "state": state, "office": "H", "incumbent_challenge": challenge, "election_years": years]
    }

    /// Transfers, refunds and lines that only explain another one stood among the donors, and one receipt could count twice.
    func testTheDonorsAreOnlyWhoGave() async throws {
        let one: [String: Any] = ["contributor_name": "DOE, JANE", "contribution_receipt_amount": 3_500, "entity_type": "IND", "sub_id": "1"]
        let (finance, states) = try await finance("Nancy Pelosi", "CA", [candidate("H1", "PELOSI, NANCY", "CA", "I")],
            people: [one, one, ["contributor_name": "ACTBLUE", "contribution_receipt_amount": 9_000, "memo_code": "X", "sub_id": "2"],
                     ["contributor_name": "REFUNDED", "contribution_receipt_amount": -50, "sub_id": "3"]],
            committees: [["contributor_name": "A PAC", "contribution_receipt_amount": 5_000, "entity_type": "PAC", "sub_id": "4"]])
        XCTAssertEqual(finance.largestReceipts.map(\.name), ["A PAC", "DOE, JANE"])
        XCTAssertEqual(finance.largestReceipts.map(\.amount), [5_000, 3_500])
        XCTAssertEqual(Set(states), ["CA"])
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
