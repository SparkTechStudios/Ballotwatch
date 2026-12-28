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
        /// The chamber of the race, when it is not the one for the seat that the member holds.
        let raceElsewhere: Chamber?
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
        /// The totals came, and the list of who gave did not.
        let receiptsUnread: Bool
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
        leftOn: String? = nil,
        date: Date = Date()
    ) async throws -> CampaignFinance {
        let activeCycle = currentCycle(for: date)
        // Whoever has left is looked up as on their last day. They were elected at the latest in the year before it.
        let lastDay = leftOn.flatMap(DateParsing.date).map { min(activeCycle, currentCycle(for: $0.addingTimeInterval(-365 * 86_400))) } ?? activeCycle
        let candidates = try await searchCandidates(name: name, state: state, cycle: lastDay)
            .sorted { ($0.lastRace(until: activeCycle), $0.sits ? 1 : 0) > ($1.lastRace(until: activeCycle), $1.sits ? 1 : 0) }
        guard let first = candidates.first else { throw ServiceError.candidateNotFound }
        // A member can run for the House and for the Senate. The app shows the newest campaign that has a report, and of two in one
        // cycle the one that has raised more. When the FEC does not answer for one of them, it is the other one.
        var campaigns: [Campaign] = [], failure: Error?
        for race in [first] + candidates.filter({ $0.office != first.office }).prefix(1) {
            do { if let campaign = try await newestCampaign(of: race, until: activeCycle) { campaigns.append(campaign) } } catch { failure = error }
        }
        guard let campaign = campaigns.max(by: { $0.rank < $1.rank }) else { throw failure ?? ServiceError.totalsNotFound }
        let (candidate, selectedCycle, totals) = (campaign.race, campaign.cycle, campaign.totals)

        async let committeesTask: APIResponse<Committee> = request(
            path: "candidate/\(candidate.candidateID)/committees",
            query: ["cycle": String(selectedCycle), "per_page": "100"]
        )

        let committees = try await committeesTask.results
        let committee = principalCommittee(from: committees, cycle: selectedCycle)

        // For a campaign with hundreds of thousands of receipts the FEC can need longer than the proxy waits. The totals are known.
        var receipts: [Receipt]? = []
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
            do { receipts = contributions(among: try await peopleTask.results + committeesTask.results) } catch { receipts = nil }
        }

        return CampaignFinance(
            candidateID: candidate.candidateID,
            candidateName: candidate.name,
            raceElsewhere: candidate.office == (chamber == .house ? "H" : "S") ? nil : candidate.office == "S" ? .senate : .house,
            committeeID: committee?.committeeID,
            committeeName: committee?.name,
            cycle: selectedCycle,
            totalRaised: totals.receipts ?? 0,
            totalSpent: totals.disbursements ?? 0,
            cashOnHand: totals.cashOnHand ?? 0,
            individualTotal: totals.individualContributions ?? 0,
            pacTotal: totals.pacContributions ?? 0,
            coverageEndDate: totals.coverageEndDate,
            largestReceipts: aggregate(receipts ?? []),
            receiptsUnread: receipts == nil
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

    /// The member's races, one or two of them. The last name alone finds everybody whom the whole name does, and those who are on file
    /// with an initial or another first name. No state has a hundred candidates of one last name.
    private static func searchCandidates(name: String, state: String, cycle: Int) async throws -> [Candidate] {
        guard let last = normalize(name).split(separator: " ").last.map(String.init) else { return [] }
        let response: APIResponse<Candidate> = try await request(
            path: "candidates/search",
            query: ["q": last, "state": state, "per_page": "100"]
        )
        return races(of: name, among: response.results.filter { $0.state.caseInsensitiveCompare(state) == .orderedSame }, cycle: cycle)
    }

    /// The twin of `racesOfMember` in src/services/donations.js, where the reasons are. First comes the one who sits there, with a race
    /// for the Senate beside it, then whoever has run since the last election under that name, then whoever held a seat under it and has
    /// left without anybody telling us, and then the one member with that last name. "KELLY, MIKE" of Pennsylvania ran in 2016, and the
    /// member is "KELLY, GEORGE J JR".
    private static func races(of name: String, among found: [Candidate], cycle: Int) -> [Candidate] {
        func areOne(_ races: [Candidate]) -> [Candidate] {
            races.allSatisfy { one in races.allSatisfy { MemberNames.canBeOne(one.name, $0.name) } } ? races : []
        }
        func isTheirs(_ race: Candidate) -> Bool {
            MemberNames.isSame(name, asFiled: race.name) || (race.sits && MemberNames.hasEveryWord(name, asFiled: race.name))
        }
        func isSince(_ one: Candidate, _ other: Candidate) -> Bool { one.lastRace(until: cycle) >= other.lastRace(until: cycle) }
        let here = found.filter { $0.office != "P" && !MemberNames.haveOtherSuffix(name, $0.name) }
        let recent = here.filter { $0.isRecent(in: cycle) }, theirs = recent.filter(isTheirs), seats = theirs.filter(\.sits)
        if !seats.isEmpty {
            // A member of the House who has also run for the Senate, now or since then.
            let next = recent.filter { race in
                race.office == "S" && !race.sits && seats.allSatisfy {
                    $0.office == "H" && MemberNames.canBeOne($0.name, race.name) && MemberNames.shareAGivenName($0.name, race.name) && isSince(race, $0)
                }
            }
            if next.count == 1 { return next + seats }
            guard !areOne(seats).isEmpty else { return [] }
            // Somebody sits in one seat, the one that they were elected to last. Robert Menendez of the House is not his father.
            let now = seats.filter { seat in seats.allSatisfy { isSince(seat, $0) } }, senate = now.filter { $0.office == "S" }
            return senate.isEmpty ? now : senate
        }
        if !theirs.isEmpty { return areOne(theirs) }
        let former = here.filter { $0.sits && MemberNames.isSame(name, asFiled: $0.name) }
        if !former.isEmpty { return areOne(former) }
        let last = MemberNames.last(name) ?? ""
        let sitting = recent.filter { $0.sits && MemberNames.words($0.name.components(separatedBy: ",")[0]).contains(last) }
        return Set(sitting.map(\.name)).count == 1 ? sitting : []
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

    private struct Campaign {
        let race: Candidate
        let cycle: Int
        let totals: CandidateTotals

        var rank: (Int, Double, Int) { (cycle, totals.receipts ?? 0, race.office == "S" ? 1 : 0) }
    }

    /// The newest campaign in this race that has a report. A cycle begins on January 1, and its first reports come in April.
    private static func newestCampaign(of race: Candidate, until cycle: Int) async throws -> Campaign? {
        for each in race.newestCycles(until: cycle).prefix(2) {
            let response: APIResponse<CandidateTotals> = try await request(
                path: "candidate/\(race.candidateID)/totals",
                query: ["cycle": String(each), "per_page": "1"]
            )
            if let totals = response.results.first { return Campaign(race: race, cycle: each, totals: totals) }
        }
        return nil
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

        var sits: Bool { challenge == "I" }
        /// The year of the last election that this race was for.
        func lastRace(until cycle: Int) -> Int { (electionYears ?? []).filter { $0 <= cycle }.max() ?? 0 }
        /// Whoever sits in Congress was elected no longer ago than their term. The FEC calls somebody who left long ago an incumbent too.
        func isRecent(in cycle: Int) -> Bool { lastRace(until: cycle) >= cycle - (office == "S" ? 6 : 2) }
        /// The cycles that it has been in, the newest first. Whoever sits there raises money between two elections too. A race that somebody
        /// only runs in begins with the cycle of its election: before that the FEC has the money of their seat in the House under it as
        /// well (Alexandria Ocasio-Cortez is on file for the Senate in 2028). A special election in 2027 is in the cycle of 2028.
        func newestCycles(until cycle: Int) -> [Int] {
            let elections = (electionYears ?? []).map { $0 + $0 % 2 }
            let known = Set(elections + (sits ? cycles ?? [] : [])).filter { $0 <= cycle }.sorted(by: >)
            return known.isEmpty ? [cycle] : known
        }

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
