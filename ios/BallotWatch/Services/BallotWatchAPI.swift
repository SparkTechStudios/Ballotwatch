import Foundation

/// Every read the app makes against Supabase, in one place.
///
/// Query shapes mirror `src/services/*.js` on the web so the two clients show
/// the same numbers. Where the web has a domain rule (which tallies are
/// trustworthy, how a result is derived), that rule is ported rather than
/// reinvented — see `FloorVotes` and `VotingPatterns`.
enum BallotWatchAPI {

    // MARK: - Politicians

    static let politicianColumns = "id, name, chamber, state, district, party, photo_url"

    static func allPoliticians(from database: PostgREST = .shared) async throws -> [Politician] {
        try await database.select(
            "politicians",
            columns: politicianColumns,
            order: [Order("name", ascending: true), Order("id")],
            whole: true,
            as: Politician.self
        )
    }

    /// The names a search for bills compares with. Members come and go rarely, so they are read once an hour.
    @MainActor private static var names: (people: [Politician], read: Date)?
    @MainActor private static func membersByName() async throws -> [Politician] {
        if let names, names.read.timeIntervalSinceNow > -3600 { return names.people }
        let people = try await allPoliticians()
        names = (people, .now)
        return people
    }

    static func politician(id: String) async throws -> Politician? {
        try await PostgREST.shared.selectOne(
            "politicians",
            columns: politicianColumns,
            filters: [.eq("id", id)],
            as: Politician.self
        )
    }

    static func politicians(ids: [String]) async throws -> [Politician] {
        try await PostgREST.shared.select("politicians", columns: politicianColumns, filters: [.inList("id", ids)], as: Politician.self)
    }

    static func politicians(state: String, chamber: Chamber? = nil) async throws -> [Politician] {
        var filters: [Filter] = [.eq("state", state)]
        if let chamber { filters.append(.eq("chamber", chamber.rawValue)) }
        return try await PostgREST.shared.select(
            "politicians",
            columns: politicianColumns,
            filters: filters,
            order: [Order("name", ascending: true)],
            as: Politician.self
        )
    }

    static func memberStats(politicianID: String) async throws -> MemberStats? {
        try await PostgREST.shared.selectOne(
            "member_stats",
            filters: [.eq("politician_id", politicianID)],
            order: [Order("congress", ascending: false)],
            as: MemberStats.self
        )
    }

    // MARK: - Votes

    /// `candidate`, who a member named for Speaker, ships with its own
    /// migration. Where it hasn't landed the votes are read without it. `read`
    /// gets the text to add to its column list.
    static func withCandidate<T>(_ read: (String) async throws -> T) async throws -> T {
        do {
            return try await read(", candidate")
        } catch let error as PostgRESTError where error.isMissingSchema {
            return try await read("")
        }
    }

    /// A member's vote joined to the bill it was on. PostgREST embeds the
    /// related row under `bills`, so this decodes into a wrapper.
    struct VoteWithBill: Decodable, Identifiable, Hashable {
        let politicianID: String
        let billID: String?
        let rollCallID: String?
        var positionRaw: String
        let votedAt: String
        let sourceURL: String?
        let bill: EmbeddedBill?
        var candidate: String?

        enum CodingKeys: String, CodingKey {
            case candidate
            case politicianID = "politician_id"
            case billID = "bill_id"
            case rollCallID = "roll_call_id"
            case positionRaw = "position"
            case votedAt = "voted_at"
            case sourceURL = "source_url"
            case bill = "bills"
        }

        struct EmbeddedBill: Decodable, Hashable {
            let id: String
            let title: String?
            let crsSummary: String?
            let policyArea: String?
            let sourceURL: String?

            enum CodingKeys: String, CodingKey {
                case id, title
                case crsSummary = "crs_summary"
                case policyArea = "policy_area"
                case sourceURL = "source_url"
            }
        }

        var position: VotePosition { VotePosition(raw: positionRaw) }
        /// The person this member named, on a vote by name.
        var named: String? { position == .candidate ? candidate : nil }
        var date: Date? { DateParsing.date(from: votedAt) }

        /// A member votes at most once per roll call, so that pair is unique.
        /// Roll-call-less rows fall back to the bill and date.
        var id: String {
            "\(politicianID)-\(rollCallID ?? billID ?? "")-\(votedAt)"
        }
    }

    static func memberVotes(politicianID: String, limit: Int = 300) async throws -> [VoteWithBill] {
        try await withCandidate { candidate in
            try await PostgREST.shared.select(
                "votes",
                columns: "politician_id, bill_id, roll_call_id, position\(candidate), voted_at, source_url, bills:bill_id(id, title, crs_summary, policy_area, source_url)",
                filters: [.eq("politician_id", politicianID)],
                order: [Order("voted_at", ascending: false)],
                limit: limit,
                as: VoteWithBill.self
            )
        }
    }

    /// The same votes, without an absence the record cannot support. "Not
    /// Voting" becomes unknown on an election of the Speaker whose names are not
    /// on record, and on a House roll call whose question could not be read,
    /// which may be such an election.
    static func withoutFalseAbsences(
        _ votes: [VoteWithBill], calls: [String: RollCall],
        hasNames: (String) async -> Bool = { id in ((try? await votePositionCount(rollCallID: id, position: .candidate)) ?? 0) > 0 }
    ) async -> [VoteWithBill] {
        var named: [String: Bool] = [:]
        var shown = votes
        for index in shown.indices where shown[index].position == .notVoting {
            guard let id = shown[index].rollCallID, id.hasPrefix("house-") else { continue }
            if let call = calls[id] {
                guard NamedBallot.isNamed(call.question) else { continue }
                if named[id] == nil { named[id] = await hasNames(id) }
                if named[id] == true { continue }
            }
            shown[index].positionRaw = VotePosition.unknown.rawValue
        }
        return shown
    }

    /// Every recorded vote on one roll call, used for the member-by-member
    /// breakdown on a bill.
    static func votesForRollCall(_ rollCallID: String, from database: PostgREST = .shared) async throws -> [Vote] {
        try await withCandidate { candidate in
            try await database.select(
                "votes",
                columns: "politician_id, bill_id, roll_call_id, position\(candidate), voted_at, source_url",
                filters: [.eq("roll_call_id", rollCallID)],
                order: [Order("politician_id")],
                whole: true,
                as: Vote.self
            )
        }
    }

    static func votePositionCount(rollCallID: String, position: VotePosition) async throws -> Int {
        try await PostgREST.shared.count("votes", filters: [
            .eq("roll_call_id", rollCallID),
            .eq("position", position.rawValue),
        ])
    }

    // MARK: - Roll calls

    static func recentRollCalls(limit: Int = 16) async throws -> [RollCall] {
        do {
            return try await PostgREST.shared.select(
                "roll_calls",
                columns: "id, bill_id, question, description, created_at, voted_at, official_result",
                order: [
                    // Order by when the vote happened, not when we ingested it.
                    // A history backfill writes months-old roll calls with fresh
                    // created_at timestamps, which is how old procedural motions
                    // used to climb to the top of this feed.
                    Order("voted_at", ascending: false, nullsFirst: false),
                    Order("created_at", ascending: false),
                ],
                limit: limit,
                as: RollCall.self
            )
        } catch let error as PostgRESTError where error.isMissingSchema {
            // `voted_at` ships with its own migration; fall back where it
            // hasn't landed rather than showing an empty feed.
            return try await PostgREST.shared.select(
                "roll_calls",
                columns: "id, bill_id, question, description, created_at, official_result",
                order: [Order("created_at", ascending: false)],
                limit: limit,
                as: RollCall.self
            )
        }
    }

    static func rollCalls(ids: [String]) async throws -> [RollCall] {
        guard !ids.isEmpty else { return [] }
        return try await PostgREST.shared.select(
            "roll_calls",
            columns: "id, bill_id, question, description, created_at, voted_at, official_result",
            filters: [.inList("id", ids)],
            as: RollCall.self
        )
    }

    static func rollCallsForBill(_ billID: String) async throws -> [RollCall] {
        try await PostgREST.shared.select(
            "roll_calls",
            columns: "id, bill_id, question, description, created_at, voted_at, official_result",
            filters: [.eq("bill_id", billID)],
            order: [Order("voted_at", ascending: false, nullsFirst: false)],
            as: RollCall.self
        )
    }

    static func rollCallStats(ids: [String]) async throws -> [RollCallStats] {
        guard !ids.isEmpty else { return [] }
        return try await PostgREST.shared.select(
            "roll_call_stats",
            columns: "roll_call_id, dem_yea, dem_nay, rep_yea, rep_nay, ind_yea, ind_nay",
            filters: [.inList("roll_call_id", ids)],
            as: RollCallStats.self
        )
    }

    /// The most recent vote date we hold, shown as the feed's "recorded
    /// through" watermark so staleness is visible rather than implied.
    static func lastRecordedVoteDate() async throws -> String? {
        struct Row: Decodable { let votedAt: String?
            enum CodingKeys: String, CodingKey { case votedAt = "voted_at" } }
        let rows: [Row] = try await PostgREST.shared.select(
            "votes", columns: "voted_at",
            order: [Order("voted_at", ascending: false)], limit: 1, as: Row.self
        )
        return rows.first?.votedAt
    }

    // MARK: - Bills

    /// Without `summary`: that column held guesses made from a bill's title.
    static let billColumns = "id, title, introduced_at, crs_summary, policy_area, source_url"
    /// The sponsor/stage columns arrived in migration 006. Requesting them
    /// against an environment that predates it 400s the whole query, so reads
    /// fall back to `billColumns`.
    static let billColumnsFull = billColumns + ", sponsor_bioguide_id, sponsor_name, sponsor_party, sponsor_state, legislative_stage"

    static func recentBills(limit: Int = 50, offset: Int = 0) async throws -> [Bill] {
        try await selectBills(
            filters: [.notNull("introduced_at")],
            order: [Order("introduced_at", ascending: false, nullsFirst: false)],
            limit: limit, offset: offset
        )
    }

    /// Search that mirrors `searchBillsInDb` on the web.
    static func searchBills(
        query: String?,
        congress: Int? = nil,
        billType: String? = nil,
        sponsorBioguideID: String? = nil,
        limit: Int = 50,
        offset: Int = 0
    ) async throws -> [Bill] {
        var filters: [Filter] = []

        if let sponsorBioguideID {
            filters.append(.eq("sponsor_bioguide_id", sponsorBioguideID))
        }

        // Titles are worth finding also without the names of the sponsors.
        var noNames: Error?
        if let query, !query.trimmed.isEmpty {
            var people: [Politician] = []
            do { people = try await membersByName() } catch { noNames = error }
            filters.append(searchFilter(query, people: people))
        }

        if let congress {
            if let billType, !billType.isEmpty {
                filters.append(.like("id", "\(congress)-\(billType.lowercased())-*"))
            } else {
                filters.append(.like("id", "\(congress)-*"))
            }
        } else if let billType, !billType.isEmpty {
            filters.append(.like("id", "*-\(billType.lowercased())-*"))
        }

        // Hundreds of bills can share a day. The id settles their order, so the
        // next page repeats and misses none.
        let found = try await selectBills(
            filters: filters,
            order: [Order("introduced_at", ascending: false, nullsFirst: false), Order("id", ascending: true)],
            limit: limit, offset: offset, counted: true
        )
        if let noNames, found.isEmpty, offset == 0 { throw noNames }
        return found
    }

    /// "S 4214" and "hr-1234" match the id, or a title that names them. Other words
    /// stand in the title, or name the sponsor by the website's rule (sponsoredBy in
    /// src/services/billsDb.js): the last name has to be there whole, so "water" is
    /// not Maxine Waters. The others begin a part of the name, as we show it or as the
    /// bill has it ("Rep. Hill, J. French [R-AR-2]", 'Rep. Crawford, Eric A. "Rick" [R-AR-1]'),
    /// so "Ed" is not John Kennedy.
    static func searchFilter(_ query: String, people: [Politician]) -> Filter {
        let safe = PostgREST.sanitizeForOr(query), title = "title.ilike.*\(safe)*"
        // The bill itself ("S 4214", not S. 42140 or H.Res. 4214), and titles that name it.
        if let number = billNumber(safe) { return .or([title, "id.ilike.*-\(number)"]) }
        if safe.allSatisfy(\.isNumber) { return .or([title, "id.ilike.*-\(safe)*"]) }
        let (bracket, name) = MemberNames.seat(in: safe)
        let typed = MemberNames.words(name).filter { !MemberNames.suffixes.contains($0) }
        let words = typed.filter { !MemberNames.titles.contains($0) }
        let named = people.filter { MemberNames.last($0.name).map(words.contains) ?? false }
        if named.isEmpty { return .ilike("title", "*\(safe)*") }
        func sponsoredBy(_ people: [Politician]) -> String { "sponsor_bioguide_id.in.(\(people.map(\.id).joined(separator: ",")))" }
        var rules = [sponsoredBy(named)]
        // A senator's bills are the Senate's: s, sres, sjres and sconres.
        if let chamber = typed.compactMap({ MemberNames.chambers[$0] }).first { rules.append("id.like.*-\(chamber == .senate ? "s" : "h")*") }
        if let bracket { rules.append("sponsor_name.ilike.*\(bracket)*") }
        rules += words.map { word in
            "or(sponsor_name.ilike.* \(word)*[*,sponsor_name.ilike.*\"\(word)*[*,\(sponsoredBy(named.filter { MemberNames.begins($0.name, with: word) })))"
        }
        return .or([title, "and(\(rules.joined(separator: ",")))"])
    }

    /// How many members signed on, beside a bill. Those who withdrew do not count.
    private static let billColumnsCounted = billColumnsFull + ", cosponsors:bill_cosponsors(count)"
    private static let stillSigned = Filter.isNull("cosponsors.withdrawn_at")

    private static func selectBills(
        filters: [Filter], order: [Order], limit: Int, offset: Int, counted: Bool = false
    ) async throws -> [Bill] {
        do {
            return try await PostgREST.shared.select(
                "bills", columns: counted ? billColumnsCounted : billColumnsFull, filters: filters + (counted ? [stillSigned] : []),
                order: order, limit: limit, offset: offset, as: Bill.self
            )
        } catch let error as PostgRESTError where error.isMissingSchema {
            return try await PostgREST.shared.select(
                "bills", columns: billColumns, filters: filters,
                order: order, limit: limit, offset: offset, as: Bill.self
            )
        }
    }

    static func bill(id: String) async throws -> Bill? {
        do {
            return try await PostgREST.shared.selectOne(
                "bills", columns: billColumnsFull, filters: [.eq("id", id)], as: Bill.self
            )
        } catch let error as PostgRESTError where error.isMissingSchema {
            return try await PostgREST.shared.selectOne(
                "bills", columns: billColumns, filters: [.eq("id", id)], as: Bill.self
            )
        }
    }

    /// A long list goes out in parts, because the ids travel in the address.
    static func bills(ids: [String]) async throws -> [Bill] {
        try await withThrowingTaskGroup(of: [Bill].self) { group in
            for start in stride(from: 0, to: ids.count, by: 100) {
                let part = Array(ids[start..<min(start + 100, ids.count)])
                group.addTask {
                    try await PostgREST.shared.select("bills", columns: billColumnsCounted, filters: [.inList("id", part), stillSigned], as: Bill.self)
                }
            }
            return try await group.reduce(into: []) { $0 += $1 }
        }
    }

    static func billsSponsored(by bioguideID: String, limit: Int = 50) async throws -> [Bill] {
        try await selectBills(
            filters: [.eq("sponsor_bioguide_id", bioguideID)],
            order: [Order("introduced_at", ascending: false, nullsFirst: false)],
            limit: limit, offset: 0
        )
    }

    /// "S4214", "S. 4214", "H.R. 1234" → "s-4214" / "hr-1234", as a bill's id ends.
    static func billNumber(_ query: String) -> String? {
        let bare = query.lowercased().filter { !$0.isWhitespace && $0 != "." && $0 != "-" }
        return bare.wholeMatch(of: #/(hr|s|hjres|sjres|hconres|sconres|hres|sres)([0-9]+)/#).map { "\($0.1)-\($0.2)" }
    }

    // MARK: - Plain-English bill explanation

    /// GET /api/explain on the website: the explanation written by AI from the
    /// bill's official text, stored once per bill (shared/billExplainer.js).
    /// The first reader of a bill can wait several seconds while it is written.
    /// nil when there is none (no text published yet, or the service failed).
    enum PlainEnglishResult: Equatable, Sendable {
        case ready(PlainEnglishExplanation), noSource, unavailable, failed

        init(data: Data) {
            guard let body = try? JSONDecoder().decode(PlainEnglishResponse.self, from: data) else {
                self = .failed
                return
            }
            switch body.status {
            case "ok":
                guard let explanation = body.explanation, !explanation.summary.isEmpty else {
                    self = .failed
                    return
                }
                self = .ready(explanation)
            case "no_source": self = .noSource
            case "unavailable": self = .unavailable
            default: self = .failed
            }
        }
    }

    static func plainEnglish(billID: String) async -> PlainEnglishExplanation? {
        if case .ready(let explanation) = await plainEnglishResult(billID: billID) { return explanation }
        return nil
    }

    static func plainEnglishResult(billID: String) async -> PlainEnglishResult {
        var components = URLComponents(url: Config.siteURL.appendingPathComponent("api/explain"), resolvingAgainstBaseURL: false)
        components?.queryItems = [URLQueryItem(name: "bill", value: billID.lowercased())]
        guard let url = components?.url else { return .failed }
        var request = URLRequest(url: url)
        request.timeoutInterval = 90
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        guard let (data, response) = try? await URLSession.shared.data(for: request),
              let http = response as? HTTPURLResponse, http.statusCode == 200
        else { return .failed }
        return PlainEnglishResult(data: data)
    }

    /// What each of these bills does, as far as it is written down already.
    static func cachedVoteExplanations(ids: [String]) async throws -> [String: BillGist] {
        struct Titled: Decodable { let id: String; let title: String; let crs_summary: String? }
        guard !ids.isEmpty else { return [:] }
        async let bills = PostgREST.shared.select("bills", columns: "id,title,crs_summary", filters: [.inList("id", ids)], as: Titled.self)
        // The current version of what AI wrote (shared/billExplainer.js).
        let rows = try await PostgREST.shared.select(
            "bill_explanations", columns: "bill_key,bill_title,explanation,source_kind",
            filters: [.inList("bill_key", ids), .eq("model", "gpt-5.4-mini"), .eq("prompt_version", "3")],
            as: StoredExplanation.self
        )
        let written = Dictionary(rows.map { ($0.bill_key, $0) }, uniquingKeysWith: { a, _ in a })
        return try await bills.reduce(into: [:]) { gists, bill in
            gists[bill.id] = gist(title: bill.title, official: bill.crs_summary, explanation: written[bill.id])
        }
    }

    struct StoredExplanation: Decodable {
        let bill_key: String
        var bill_title: String?
        let explanation: String
        var source_kind: String?
    }

    /// The website's rule (api/_lib/billSummary.js): the official summary,
    /// otherwise the sentence AI wrote from the bill's own text under the title
    /// the bill has now, otherwise nothing.
    static func gist(title: String, official: String?, explanation: StoredExplanation?) -> BillGist? {
        if let first = BillsFormat.summaryParagraphs(official, title: title).first { return BillGist(text: first) }
        func bare(_ text: String) -> String { text.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ") }
        guard let explanation, !explanation.explanation.trimmed.isEmpty, PlainEnglishExplanation.isFromText(explanation.source_kind),
              let written = explanation.bill_title, bare(written) == bare(title) else { return nil }
        return BillGist(text: explanation.explanation, byAI: true)
    }

    // MARK: - Committee routing

    static func routings(billID: String) async throws -> [CommitteeRouting] {
        do {
            return try await PostgREST.shared.select(
                "bill_committee_routings",
                columns: "committee_code, committee_name, subcommittee_name, chamber, referred_at, activity_type",
                filters: [.eq("bill_id", billID)],
                order: [Order("referred_at", ascending: true, nullsFirst: false)],
                as: CommitteeRouting.self
            )
        } catch {
            // Routing is a later migration and purely additive to the page.
            return []
        }
    }

    // MARK: - ETL freshness

    static func lastETLRun() async throws -> Date? {
        struct Row: Decodable { let value: String? }
        let rows: [Row] = try await PostgREST.shared.select(
            "etl_metadata", columns: "value",
            filters: [.eq("key", "last_successful_run")], limit: 1, as: Row.self
        )
        return DateParsing.date(from: rows.first?.value)
    }
}
