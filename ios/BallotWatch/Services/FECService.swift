import Foundation

/// Current-cycle campaign-finance data from the official OpenFEC API.
///
/// Candidate totals come from `/candidate/{id}/totals/`. Committee metadata
/// does not contain receipts, which was the source of the web app's former $0
/// totals. The receipt list is intentionally limited to the largest itemized
/// contributions to the selected candidate's principal campaign committee: the
/// lines 11(a)(i) and 11(c) of its report. On the others are transfers from the
/// campaign's own committees, loans, refunds and interest, which nobody gave.
enum FECService {
    /// The BallotWatch proxy (`api/proxy/fec.js`) adds the OpenFEC key
    /// server-side; paths and parameters must be on its allow-list.
    private static var baseURL: URL { Config.proxyURL(service: "fec") }

    enum ServiceError: LocalizedError {
        case invalidURL
        case requestFailed(Int)
        case candidateNotFound
        case totalsNotFound

        var errorDescription: String? {
            switch self {
            case .invalidURL:
                return "The FEC request could not be created."
            case .requestFailed:
                return "The FEC service is unavailable right now."
            case .candidateNotFound:
                return "No matching federal candidate filing was found."
            case .totalsNotFound:
                return "No campaign totals are available for this election cycle."
            }
        }
    }

    struct ItemizedReceipt: Identifiable, Hashable, Sendable {
        let name: String
        let employer: String?
        let state: String?
        let amount: Double
        let contributionCount: Int
        let entityType: String?

        var id: String { "\(name.lowercased())|\((employer ?? "").lowercased())" }
    }

    struct CampaignFinance: Hashable, Sendable {
        let candidateID: String
        let candidateName: String
        let committeeID: String?
        let committeeName: String?
        let cycle: Int
        let totalRaised: Double
        let totalSpent: Double
        let cashOnHand: Double
        let individualTotal: Double
        let pacTotal: Double
        let coverageEndDate: String?
        let largestReceipts: [ItemizedReceipt]
    }

    static func currentCycle(for date: Date = Date()) -> Int {
        let year = Calendar(identifier: .gregorian).dateComponents(
            in: TimeZone(secondsFromGMT: 0)!, from: date
        ).year ?? 0
        return year.isMultiple(of: 2) ? year : year + 1
    }

    static func searchURL(name: String) -> URL {
        var components = URLComponents(string: "https://www.fec.gov/data/candidates/")!
        components.queryItems = [URLQueryItem(name: "q", value: name)]
        return components.url!
    }

    static func candidateURL(candidateID: String, cycle: Int) -> URL {
        var components = URLComponents(
            string: "https://www.fec.gov/data/candidate/\(candidateID)/"
        )!
        components.queryItems = [
            URLQueryItem(name: "cycle", value: String(cycle)),
            URLQueryItem(name: "election_full", value: "true"),
        ]
        return components.url!
    }

    static func campaignFinance(
        name: String,
        state: String,
        chamber: Chamber,
        date: Date = Date()
    ) async throws -> CampaignFinance {
        let activeCycle = currentCycle(for: date)
        let candidates = try await searchCandidates(name: name, state: state, chamber: chamber)

        guard let candidate = candidates.max(by: {
            candidateScore($0, activeCycle: activeCycle) < candidateScore($1, activeCycle: activeCycle)
        }) else {
            throw ServiceError.candidateNotFound
        }

        let selectedCycle = candidate.availableCycles
            .filter { $0 <= activeCycle }
            .sorted(by: >)
            .first ?? activeCycle

        async let totalsTask: APIResponse<CandidateTotals> = request(
            path: "candidate/\(candidate.candidateID)/totals",
            query: ["cycle": String(selectedCycle), "per_page": "1"]
        )
        async let committeesTask: APIResponse<Committee> = request(
            path: "candidate/\(candidate.candidateID)/committees",
            query: ["cycle": String(selectedCycle), "per_page": "100"]
        )

        guard let totals = try await totalsTask.results.first else {
            throw ServiceError.totalsNotFound
        }
        let committees = try await committeesTask.results
        let committee = principalCommittee(from: committees, cycle: selectedCycle)

        let receipts: [Receipt]
        if let committee {
            let common = [
                "committee_id": committee.committeeID,
                "per_page": "100",
                "sort": "-contribution_receipt_amount",
                "two_year_transaction_period": String(selectedCycle),
            ]
            async let peopleTask: APIResponse<Receipt> = request(
                path: "schedules/schedule_a",
                query: common.merging(["is_individual": "true", "line_number": "F3-11AI"], uniquingKeysWith: { _, new in new })
            )
            async let committeesTask: APIResponse<Receipt> = request(
                path: "schedules/schedule_a",
                query: common.merging(["line_number": "F3-11C"], uniquingKeysWith: { _, new in new })
            )
            receipts = contributions(among: try await peopleTask.results + committeesTask.results)
        } else {
            receipts = []
        }

        return CampaignFinance(
            candidateID: candidate.candidateID,
            candidateName: candidate.name,
            committeeID: committee?.committeeID,
            committeeName: committee?.name,
            cycle: selectedCycle,
            totalRaised: totals.receipts ?? 0,
            totalSpent: totals.disbursements ?? 0,
            cashOnHand: totals.cashOnHand ?? 0,
            individualTotal: totals.individualContributions ?? 0,
            pacTotal: totals.pacContributions ?? 0,
            coverageEndDate: totals.coverageEndDate,
            largestReceipts: aggregate(receipts)
        )
    }

    /// Each receipt once, and none of the entries that only explain another one ("memo").
    private static func contributions(among receipts: [Receipt]) -> [Receipt] {
        var seen = Set<String>()
        return receipts.filter { receipt in
            guard receipt.memoCode == nil, receipt.isMemo != true, (receipt.amount ?? 0) > 0 else { return false }
            return receipt.subID.map { seen.insert($0).inserted } ?? true
        }
    }

    /// The candidacies of this member. The FEC finds everybody with that last name, so the first name has to fit too. It can also
    /// know a member by a name that nobody uses ("KELLY, GEORGE J" is Mike Kelly): then it is the one who sits for that state.
    private static func searchCandidates(name: String, state: String, chamber: Chamber) async throws -> [Candidate] {
        let normalized = normalize(name)
        let parts = normalized.split(separator: " ").map(String.init)
        let first = parts.first ?? ""
        let last = parts.last ?? normalized
        let variants = [normalized, "\(last), \(first)", "\(last) \(first)", last]
            .filter { !$0.trimmingCharacters(in: .whitespaces).isEmpty }
        var sitting: [String: Candidate] = [:]

        for variant in variants {
            let response: APIResponse<Candidate> = try await request(
                path: "candidates/search",
                query: ["q": variant, "state": state, "per_page": "100"]
            )
            let here = response.results.filter {
                $0.state.caseInsensitiveCompare(state) == .orderedSame && $0.office == (chamber == .house ? "H" : "S")
            }
            let same = here.filter { MemberNames.isSame(name, asFiled: $0.name) }
            let seated = same.filter { $0.challenge == "I" }
            if !same.isEmpty { return seated.isEmpty ? same : seated }
            guard let last = MemberNames.last(name) else { return [] }
            for candidate in here where candidate.challenge == "I" && MemberNames.words(candidate.name.components(separatedBy: ",")[0]).contains(last) {
                sitting[candidate.name] = candidate
            }
        }
        return sitting.count == 1 ? Array(sitting.values) : []
    }

    private static func normalize(_ name: String) -> String {
        name
            .replacingOccurrences(
                of: "^(Rep\\.|Sen\\.|Representative|Senator)\\s+",
                with: "",
                options: [.regularExpression, .caseInsensitive]
            )
            .replacingOccurrences(
                of: "\\s+(Jr\\.|Sr\\.|III|II|IV)$",
                with: "",
                options: [.regularExpression, .caseInsensitive]
            )
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }

    private static func candidateScore(_ candidate: Candidate, activeCycle: Int) -> Int {
        let recent = candidate.availableCycles.filter { $0 <= activeCycle }.max() ?? 0
        return (candidate.availableCycles.contains(activeCycle) ? 10_000 : 0) + recent
    }

    private static func principalCommittee(from committees: [Committee], cycle: Int) -> Committee? {
        committees.max {
            committeeScore($0, cycle: cycle) < committeeScore($1, cycle: cycle)
        }
    }

    private static func committeeScore(_ committee: Committee, cycle: Int) -> Int {
        (committee.designation == "P" ? 100 : 0)
            + ((committee.cycles ?? []).contains(cycle) ? 50 : 0)
            + (committee.designation == "A" ? 10 : 0)
    }

    private static func aggregate(_ receipts: [Receipt]) -> [ItemizedReceipt] {
        struct Accumulator {
            var displayName: String
            var employer: String?
            var state: String?
            var amount: Double
            var count: Int
            var entityType: String?
        }

        var values: [String: Accumulator] = [:]
        for receipt in receipts {
            let name = receipt.contributorName?.trimmed
            guard let name, !name.isEmpty else { continue }
            let key = "\(name.lowercased())|\((receipt.employer ?? "").lowercased())"
            if var existing = values[key] {
                existing.amount += receipt.amount ?? 0
                existing.count += 1
                values[key] = existing
            } else {
                values[key] = Accumulator(
                    displayName: name,
                    employer: receipt.employer?.trimmed.nilIfEmpty,
                    state: receipt.state?.trimmed.nilIfEmpty,
                    amount: receipt.amount ?? 0,
                    count: 1,
                    entityType: receipt.entityType
                )
            }
        }

        return values.values
            .map {
                ItemizedReceipt(
                    name: $0.displayName,
                    employer: $0.employer,
                    state: $0.state,
                    amount: $0.amount,
                    contributionCount: $0.count,
                    entityType: $0.entityType
                )
            }
            .sorted { $0.amount > $1.amount }
            .prefix(12)
            .map { $0 }
    }

    private static func request<T: Decodable>(
        path: String,
        query: [String: String]
    ) async throws -> APIResponse<T> {
        guard var components = URLComponents(
            url: baseURL.appendingPathComponent(path), resolvingAgainstBaseURL: false
        ) else { throw ServiceError.invalidURL }
        components.queryItems = query
            .map { URLQueryItem(name: $0.key, value: $0.value) }
        guard let url = components.url else { throw ServiceError.invalidURL }

        var request = URLRequest(url: url)
        request.timeoutInterval = 20
        request.cachePolicy = .returnCacheDataElseLoad
        // OpenFEC is slow on an uncached itemized-receipts query and the
        // proxy answers 504 after 15s; by the second try it has usually
        // finished, so a 5xx gets one more attempt.
        for attempt in 0..<2 {
            let (data, response) = try await URLSession.shared.data(for: request)
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if 200..<300 ~= status {
                return try JSONDecoder().decode(APIResponse<T>.self, from: data)
            }
            if attempt == 0, status >= 500 { continue }
            throw ServiceError.requestFailed(status)
        }
        throw ServiceError.requestFailed(0)
    }

    private struct APIResponse<Result: Decodable>: Decodable {
        let results: [Result]
    }

    private struct Candidate: Decodable {
        let candidateID: String
        let name: String
        let state: String
        let office: String
        let cycles: [Int]?
        let electionYears: [Int]?
        /// "I" for whoever sits in the seat.
        let challenge: String?

        var availableCycles: [Int] { Array(Set((cycles ?? []) + (electionYears ?? []))) }

        enum CodingKeys: String, CodingKey {
            case name, state, office, cycles
            case candidateID = "candidate_id"
            case electionYears = "election_years"
            case challenge = "incumbent_challenge"
        }
    }

    private struct Committee: Decodable {
        let committeeID: String
        let name: String
        let designation: String?
        let cycles: [Int]?

        enum CodingKeys: String, CodingKey {
            case name, designation, cycles
            case committeeID = "committee_id"
        }
    }

    private struct CandidateTotals: Decodable {
        let receipts: Double?
        let disbursements: Double?
        let cashOnHand: Double?
        let individualContributions: Double?
        let pacContributions: Double?
        let coverageEndDate: String?

        enum CodingKeys: String, CodingKey {
            case receipts, disbursements
            case cashOnHand = "last_cash_on_hand_end_period"
            case individualContributions = "individual_contributions"
            case pacContributions = "other_political_committee_contributions"
            case coverageEndDate = "coverage_end_date"
        }
    }

    private struct Receipt: Decodable {
        let contributorName: String?
        let employer: String?
        let state: String?
        let amount: Double?
        let entityType: String?
        let subID: String?
        let memoCode: String?
        let isMemo: Bool?

        enum CodingKeys: String, CodingKey {
            case subID = "sub_id"
            case memoCode = "memo_code"
            case isMemo = "memoed_subtotal"
            case contributorName = "contributor_name"
            case employer = "contributor_employer"
            case state = "contributor_state"
            case amount = "contribution_receipt_amount"
            case entityType = "entity_type"
        }
    }
}

private extension String {
    var nilIfEmpty: String? { isEmpty ? nil : self }
}
