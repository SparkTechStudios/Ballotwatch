import Foundation

// Data the Members tab needs beyond the shared services, ported from the web
// sources the profile and directory read: the Congress.gov member detail
// (office, phone, terms), `member_congress_terms` (records of service), the
// leadership map, the FEC industry classifier, the roll-call result rules and
// the record-based narration. Each is a literal port so the app shows the same
// facts the website does.

// MARK: - Congress.gov member detail

/// The fields of Congress.gov `member/{id}` the web profile renders
/// (`src/components/PoliticianDetail.jsx`). Decoded here rather than in
/// `CongressAPI` so the shared service stays untouched.
struct MembersCongressProfile: Decodable {
    let bioguideID: String
    let directOrderName: String?
    let firstName: String?
    let lastName: String?
    let state: String?
    let birthYear: String?
    /// Whether Congress.gov counts them as a member now.
    let currentMember: Bool?
    let officialWebsiteUrl: String?
    let depiction: Depiction?
    let addressInformation: Address?
    let partyHistory: [PartyItem]?
    let terms: [Term]

    enum CodingKeys: String, CodingKey {
        case bioguideID = "bioguideId"
        case directOrderName, firstName, lastName, state, birthYear, currentMember
        case officialWebsiteUrl, depiction, addressInformation, partyHistory, terms
    }

    struct Depiction: Decodable { let imageUrl: String?; let attribution: String? }
    struct Address: Decodable {
        let officeAddress: String?
        let city: String?
        let zipCode: Int?
        let phoneNumber: String?
    }
    struct PartyItem: Decodable { let partyName: String?; let startYear: Int? }
    struct Term: Decodable {
        let chamber: String?
        let congress: Int?
        let startYear: Int?
        let endYear: Int?
        let stateCode: String?
        let district: Int?
        let partyName: String?
    }

    init(from decoder: Decoder) throws {
        let c = try decoder.container(keyedBy: CodingKeys.self)
        bioguideID = try c.decode(String.self, forKey: .bioguideID)
        directOrderName = try? c.decodeIfPresent(String.self, forKey: .directOrderName)
        firstName = try? c.decodeIfPresent(String.self, forKey: .firstName)
        lastName = try? c.decodeIfPresent(String.self, forKey: .lastName)
        state = try? c.decodeIfPresent(String.self, forKey: .state)
        // Congress.gov has sent birthYear as both a string and a number.
        if let s = try? c.decodeIfPresent(String.self, forKey: .birthYear) {
            birthYear = s
        } else if let n = try? c.decodeIfPresent(Int.self, forKey: .birthYear) {
            birthYear = String(n)
        } else {
            birthYear = nil
        }
        currentMember = try? c.decodeIfPresent(Bool.self, forKey: .currentMember)
        officialWebsiteUrl = try? c.decodeIfPresent(String.self, forKey: .officialWebsiteUrl)
        depiction = try? c.decodeIfPresent(Depiction.self, forKey: .depiction)
        addressInformation = try? c.decodeIfPresent(Address.self, forKey: .addressInformation)
        partyHistory = try? c.decodeIfPresent([PartyItem].self, forKey: .partyHistory)
        // `terms` is an array in the detail response and `{ item: [...] }` in
        // older shapes; accept both, as the web's getTermsArray does.
        if let list = try? c.decodeIfPresent([Term].self, forKey: .terms) {
            terms = list
        } else if let wrapped = try? c.decodeIfPresent(TermsWrapper.self, forKey: .terms) {
            terms = wrapped.item ?? []
        } else {
            terms = []
        }
    }

    private struct TermsWrapper: Decodable { let item: [Term]? }

    /// Web `getCurrentTerm`: the term with the latest start year.
    var currentTerm: Term? { terms.max { ($0.startYear ?? 0) < ($1.startYear ?? 0) } }

    /// The party of today. For some people it stands first, for others last.
    var partyName: String? { partyHistory?.max { ($0.startYear ?? 0) < ($1.startYear ?? 0) }?.partyName }

    private struct Response: Decodable { let member: MembersCongressProfile }

    static func fetch(bioguideID: String) async throws -> MembersCongressProfile {
        let url = Config.proxyURL(service: "congress").appendingPathComponent("member/\(bioguideID)")
        let (data, response) = try await URLSession.shared.data(from: url)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw PostgRESTError.http(
                status: (response as? HTTPURLResponse)?.statusCode ?? -1,
                body: String(data: data, encoding: .utf8) ?? ""
            )
        }
        return try JSONDecoder().decode(Response.self, from: data).member
    }
}

// MARK: - Congress.gov's list of members

/// The roster in Supabase has the seat of each member's last recorded vote, and
/// no House districts. The website's directory reads Congress.gov's list of the
/// Congress that sits now, and so does the app.
enum MembersList {
    /// The list of one Congress. `isComplete` is false when a part of it did not
    /// come, also not the second time, or when it has fewer people than
    /// Congress.gov counts: then a missing member is no empty seat.
    static func fetch(congress: Int) async -> (members: [CongressAPI.MemberSummary], isComplete: Bool) {
        // While nobody is listed yet, Congress.gov takes long to say so.
        let wait: TimeInterval = CongressAPI.isNew() ? 8 : 60
        return await withTaskGroup(of: CongressAPI.MemberListResponse?.self) { group in
            for offset in [0, 250, 500] {
                group.addTask {
                    await twice { try await CongressAPI.memberList("member/congress/\(congress)", limit: 250, offset: offset, wait: wait) }
                }
            }
            var members: [CongressAPI.MemberSummary] = [], counts: [Int?] = []
            for await page in group {
                members += page?.members ?? []
                counts.append(page?.pagination?.count)
            }
            let listed = Set(members.map(\.id)).count
            return (members, counts.allSatisfy { $0 == listed })
        }
    }
}

/// Reads something again when the first try fails, then gives nil.
func twice<T>(_ read: () async throws -> T) async -> T? {
    if let found = try? await read() { return found }
    return Task.isCancelled ? nil : try? await read()
}

// MARK: - member_congress_terms

/// One row of `member_congress_terms` (migration 008): a member's seat in one
/// Congress. `MemberService` reads from them who serves.
struct MembersCongressTerm: Decodable, Hashable {
    let bioguideID: String
    let congress: Int?
    let termStart: String?
    let termEnd: String?
    let chamber: String?
    let state: String?
    let district: String?
    let party: String?
    let caucus: String?
    let source: String?

    enum CodingKeys: String, CodingKey {
        case bioguideID = "bioguide_id"
        case congress
        case termStart = "term_start"
        case termEnd = "term_end"
        case chamber, state, district, party, caucus, source
    }

    private static func select(_ filters: [Filter]) async throws -> [MembersCongressTerm] {
        try await PostgREST.shared.select(
            "member_congress_terms",
            columns: "bioguide_id, congress, term_start, term_end, chamber, state, district, party, caucus, source",
            filters: filters,
            order: [Order("congress", ascending: false), Order("term_start", ascending: false)],
            as: MembersCongressTerm.self
        )
    }

    static func all(bioguideID: String) async throws -> [MembersCongressTerm] {
        try await select([.eq("bioguide_id", bioguideID)])
    }

    /// Who serves: of the members in `ids`, or of everybody with a term in the
    /// Congress that sits now or the one before it, in one state or in all.
    /// Same as `getServices` in src/services/memberTerms.js.
    static func services(ids: [String]? = nil, state: String? = nil) async -> MemberServices {
        let seated = CongressAPI.currentCongress
        let reads = ids.map { [[Filter.inList("bioguide_id", $0)]] } ?? [seated - 1, seated].map { congress in
            [.eq("congress", String(congress))] + (state.map { [.eq("state", $0)] } ?? [])
        }
        let rows = await twice {
            try await withThrowingTaskGroup(of: [MembersCongressTerm].self) { group in
                for filters in reads { group.addTask { try await select(filters) } }
                return try await group.reduce(into: []) { $0 += $1 }
            }
        }
        guard let rows else { return MemberServices(unread: true) }
        return await MemberServices.reckon(rows, votes: votesSinceLeaving)
    }

    /// For members whose dates say that they left: the day of the newest roll
    /// call that lists them again, more than a month later. Same as
    /// `votesSinceLeaving` in shared/memberService.js.
    static func votesSinceLeaving(_ left: [String: MemberService]) async throws -> [String: String] {
        struct Row: Decodable {
            let id: String
            let day: String
            enum CodingKeys: String, CodingKey { case id = "politician_id", day = "voted_at" }
        }
        let asked = left.compactMap { id, service in
            service.until.map { "and(politician_id.eq.\(id),voted_at.gt.\(MemberService.monthAfter($0)))" }
        }
        var found: [String: String] = [:]
        for start in stride(from: 0, to: asked.count, by: 60) {
            let rows = try await PostgREST.shared.select(
                "votes", columns: "politician_id, voted_at", filters: [.or(Array(asked[start..<min(start + 60, asked.count)]))],
                order: [Order("voted_at", ascending: false)], limit: 1000, as: Row.self
            )
            for row in rows where found[row.id] == nil { found[row.id] = row.day }
        }
        return found
    }
}

/// Who serves, for many members at once.
struct MemberServices {
    var byID: [String: MemberService] = [:]
    /// Our own dates could not be read, or the votes that can speak against
    /// them. Then nobody in here has left.
    var unread = false

    subscript(id: String) -> MemberService? { byID[id] }

    /// - Parameter votes: gives the day of a later vote for those whose dates
    ///   say that they left. The list of members can be days behind somebody
    ///   who came back.
    static func reckon(
        _ rows: [MembersCongressTerm], now: Date = Date(), votes: ([String: MemberService]) async throws -> [String: String]
    ) async -> MemberServices {
        let own = Dictionary(grouping: rows, by: \.bioguideID)
        let found = own.mapValues { MemberService($0, now: now) }
        let left = found.filter { $0.value.status == .left }
        guard !left.isEmpty else { return MemberServices(byID: found) }
        guard let later = await twice({ try await votes(left) }) else {
            return MemberServices(byID: found.filter { $0.value.status != .left }, unread: true)
        }
        return MemberServices(byID: found.merging(later.map { ($0, MemberService(own[$0] ?? [], now: now, lastVote: $1)) }) { $1 })
    }
}

// MARK: - Congress numbering

enum MembersCongress {
    /// The Congress in session.
    static var current: Int { FloorWeb.currentCongress() }
    /// Web `BILL_CONGRESS_MIN` (src/utils/congressUtil.ts).
    static let historyFloor = 107

    static func startYear(_ congress: Int) -> Int { 2025 + (congress - 119) * 2 }
    static func endYear(_ congress: Int) -> Int { startYear(congress) + 2 }

    /// "119th".
    static func ordinal(_ n: Int) -> String {
        let v = n % 100
        let suffixes = ["th", "st", "nd", "rd"]
        let s: String
        if (v - 20) % 10 >= 1 && (v - 20) % 10 <= 3 && v > 20 {
            s = suffixes[(v - 20) % 10]
        } else if v >= 1 && v <= 3 {
            s = suffixes[v]
        } else {
            s = "th"
        }
        return "\(n)\(s)"
    }

    /// "116th Congress (2019-2021)" — web `formatCongressLabel`.
    static func label(_ congress: Int) -> String {
        "\(ordinal(congress)) Congress (\(startYear(congress))-\(endYear(congress)))"
    }

    static func year(from date: String?) -> Int? {
        guard let date, date.count >= 4 else { return nil }
        return Int(date.prefix(4))
    }
}

// MARK: - Seats

enum MembersSeats {
    /// Web `NON_VOTING_JURISDICTIONS`.
    static let nonVoting: Set<String> = ["AS", "DC", "GU", "MP", "PR", "VI"]

    static func isDelegate(_ p: Politician) -> Bool {
        p.chamber == .house && nonVoting.contains(p.state.uppercased())
    }

    private static func title(_ chamber: Chamber, state: String) -> String {
        if chamber == .senate { return "Senator" }
        if state.uppercased() == "PR" { return "Resident Commissioner" }
        return nonVoting.contains(state.uppercased()) ? "Delegate" : "Representative"
    }

    /// "Senator", "Former Senator", and only the chamber while nobody can say
    /// whether they serve.
    static func role(_ p: Politician, _ status: MemberService.Status = .serving) -> String {
        switch status {
        case .serving: title(p.chamber, state: p.state)
        case .left: "Former \(title(p.chamber, state: p.state))"
        case .unknown: "U.S. \(p.chamber.label)"
        }
    }

    /// "Former U.S. Senator for South Carolina", for somebody who left `seat`:
    /// the words of `seatLine` in shared/memberRecord.js.
    static func former(_ seat: MembersCongressTerm, state: String) -> String {
        let state = state.range(of: "^(District of|Northern|Virgin)", options: .regularExpression) == nil ? state : "the \(state)"
        let chamber = Chamber(raw: seat.chamber) ?? .house
        let district = chamber == .house ? seat.district.flatMap(Int.init) ?? 0 : 0
        let place = district > 0 ? "\(state)’s \(MembersFormat.districtOrdinal(district)) District" : state
        return "Former U.S. \(title(chamber, state: seat.state ?? "")) for \(place)"
    }
}

// MARK: - Leadership

/// Web `src/data/leadership.js`: a title belongs to one Congress, so the next
/// list takes over by itself at noon Eastern on January 3.
enum MembersLeadership {
    static let byCongress: [Int: [String: String]] = [
        119: [
            "J000299": "Speaker of the House",
            "S001176": "House Majority Leader",
            "E000294": "House Majority Whip",
            "J000294": "House Minority Leader",
            "C001101": "House Minority Whip",
            "T000250": "Senate Majority Leader",
            "B001261": "Senate Majority Whip",
            "S000148": "Senate Minority Leader",
            "D000563": "Senate Minority Whip",
            "G000386": "President pro tempore",
        ],
        // The Speaker and the president pro tempore are elected on January 3,
        // 2027: add both once they are elected, not before.
        120: [
            "C001101": "House Majority Leader",
            "A000371": "House Majority Whip",
            "J000289": "House Minority Leader",
            "E000294": "House Minority Whip",
            "S000148": "Senate Majority Leader",
            "S001194": "Senate Majority Whip",
            "T000250": "Senate Minority Leader",
            "B001261": "Senate Minority Whip",
        ],
    ]

    /// Nobody's in a Congress without a list yet.
    static func titles(at now: Date = Date()) -> [String: String] {
        byCongress[CongressAPI.sitting(at: now)] ?? [:]
    }
}

// MARK: - Industry classifier

/// Web `src/data/industryMap.js`: keyword classification of FEC employers.
enum MembersIndustry {
    private static let special: [(String, [String])] = [
        ("Retired", ["retired", "retired person", "retiree", "homemaker", "home maker", "not employed - retired"]),
        ("Self-Employed", ["self-employed", "self employed", "self", "sole proprietor", "owner", "freelance", "consultant"]),
        ("Not Disclosed", ["not employed", "none", "n/a", "na", "information requested",
                           "information requested per best efforts", "refused", "unknown", "not available", ""]),
    ]

    private static let industries: [(String, [String])] = [
        ("Healthcare", ["pfizer", "johnson & johnson", "unitedhealth", "cigna", "anthem", "merck", "abbvie",
                        "eli lilly", "amgen", "bristol-myers", "hospital", "medical", "pharma", "health",
                        "clinic", "physician", "nurse", "dental", "biotech", "therapeutics"]),
        ("Finance", ["jpmorgan", "goldman sachs", "morgan stanley", "bank of america", "citigroup",
                     "wells fargo", "blackrock", "fidelity", "charles schwab", "investment", "hedge fund",
                     "private equity", "banking", "financial", "insurance", "capital management",
                     "asset management"]),
        ("Technology", ["google", "alphabet", "apple", "microsoft", "amazon", "meta", "oracle", "salesforce",
                        "adobe", "nvidia", "intel", "software", "tech", "computing", "data", "cyber", "ai ",
                        "artificial intelligence", "startup"]),
        ("Energy", ["exxon", "chevron", "conocophillips", "shell", "bp ", "halliburton", "schlumberger", "oil",
                    "gas", "petroleum", "energy", "mining", "coal", "solar", "wind power", "renewable"]),
        ("Defense", ["lockheed", "raytheon", "boeing", "northrop", "general dynamics", "l3harris",
                     "bae systems", "leidos", "defense", "military", "aerospace", "weapons"]),
        ("Real Estate", ["real estate", "property", "realty", "housing", "construction", "developer",
                         "building", "architecture", "mortgage"]),
        ("Legal", ["law firm", "attorney", "legal", "llp", "counsel", "lawyer", "law office", "pllc"]),
        ("Education", ["university", "college", "school", "education", "professor", "teacher", "academic",
                       "research"]),
        ("Retail", ["walmart", "target", "costco", "home depot", "kroger", "retail", "store", "restaurant",
                    "food service", "hospitality"]),
        ("Telecom & Media", ["at&t", "verizon", "comcast", "t-mobile", "disney", "netflix", "telecom", "media",
                             "broadcast", "entertainment", "publishing"]),
        ("Agriculture", ["farm", "ranch", "agriculture", "crop", "livestock", "dairy", "cargill",
                         "archer daniels", "deere"]),
        ("Transportation", ["airline", "railroad", "trucking", "shipping", "logistics", "fedex", "ups",
                            "united airlines", "delta air"]),
    ]

    static func classify(_ employer: String?) -> String {
        let emp = (employer ?? "").lowercased().trimmingCharacters(in: .whitespaces)
        for (category, keywords) in special
        where keywords.contains(where: { emp == $0 || (!$0.isEmpty && emp.contains($0)) }) {
            return category
        }
        let text = "\(emp) "
        for (industry, keywords) in industries where keywords.contains(where: { text.contains($0) }) {
            return industry
        }
        return "Other"
    }

    struct Sector: Identifiable, Hashable {
        let industry: String
        var total: Double
        var id: String { industry }
    }

    /// Web `getIndustryBreakdown`, over the receipts the app holds.
    static func breakdown(_ receipts: [FECService.ItemizedReceipt]) -> [Sector] {
        var sectors: [String: Sector] = [:]
        for receipt in receipts {
            let industry = classify(receipt.employer ?? receipt.name)
            sectors[industry, default: Sector(industry: industry, total: 0)].total += abs(receipt.amount)
        }
        return sectors.values.sorted { $0.total > $1.total }
    }

    /// Web `formatCurrency` in industryMap.js: "$964K", "$1.2M".
    static func compact(_ amount: Double) -> String {
        if amount >= 1_000_000 { return String(format: "$%.1fM", amount / 1_000_000) }
        if amount >= 1_000 { return "$\(Int((amount / 1_000).rounded()))K" }
        return "$\(Int(amount.rounded()))"
    }
}

// MARK: - Roll-call result

/// Web `resultKind` in api/_lib/rollCallResult.js; the result word itself is
/// `FloorVotes.deriveResult`, shared by every screen.
enum MembersRollCallResult {
    static func derive(question: String?, description: String?, yea: Int, nay: Int, chamber: Chamber?, officialResult: String?) -> String? {
        FloorVotes.deriveResult(question: question, yea: yea, nay: nay, chamber: chamber, description: description, officialResult: officialResult)
    }

    static func passed(_ result: String) -> Bool { FloorVotes.succeeded(result) == true }
}

/// Fetch the full voting record for one Congress. A large House term can
/// exceed the public API's per-request row limit.
enum MemberCongressVotes {
    static func read(memberID: String, congress: Int, from database: PostgREST = .shared) async throws -> [BallotWatchAPI.VoteWithBill] {
        try await BallotWatchAPI.withCandidate { try await read(memberID: memberID, congress: congress, candidate: $0, from: database) }
    }

    private static func read(memberID: String, congress: Int, candidate: String, from database: PostgREST) async throws -> [BallotWatchAPI.VoteWithBill] {
        var rows: [BallotWatchAPI.VoteWithBill] = []
        while true {
            try Task.checkCancellation()
            let page = try await database.select(
                "votes", columns: "politician_id,bill_id,roll_call_id,position\(candidate),voted_at,source_url,bills:bill_id(id,title,policy_area)",
                // Two Congresses vote on one January 3, so the id says whose vote it is, as in etl/computeStats.ts.
                filters: [.eq("politician_id", memberID), .or(["house", "senate"].map { "roll_call_id.like.\($0)-\(congress)-*" })],
                order: [Order("voted_at", ascending: false), Order("roll_call_id", ascending: false), Order("id", ascending: true)],
                limit: 500, offset: rows.count, as: BallotWatchAPI.VoteWithBill.self)
            rows += page
            if page.count < 500 { return rows }
        }
    }
}

enum MembersNarration {
    static func sentence(name: String, position: VotePosition, party: Party, majority: VotePosition?) -> String? {
        guard let majority, position == .yea || position == .nay, party != .unknown else { return nil }
        return "\(name) voted \(position == majority ? "with" : "against") most \(party.label)s."
    }
}

// MARK: - Formatting

enum MembersFormat {
    static func currency(_ value: Double) -> String {
        value.formatted(.currency(code: "USD").precision(.fractionLength(0)))
    }

    /// "Sep 16, 2026" in UTC, like the web's toLocaleDateString.
    static func shortDate(_ date: Date?) -> String {
        guard let date else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "MMM d, yyyy"
        return f.string(from: date)
    }

    static func longDate(_ date: Date?) -> String {
        guard let date else { return "" }
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "MMMM d, yyyy"
        return f.string(from: date)
    }

    /// "14th" or "at-large" — web `ordinal()` in PoliticianDetail.jsx.
    static func districtOrdinal(_ n: Int) -> String {
        n == 0 ? "at-large" : MembersCongress.ordinal(n)
    }

    /// Web `parsePhotoAttribution`, reduced to its text.
    static func stripTags(_ html: String) -> String {
        html.replacingOccurrences(of: #"<[^>]+>"#, with: "", options: .regularExpression)
            .replacingOccurrences(of: "&amp;", with: "&")
            .trimmingCharacters(in: .whitespacesAndNewlines)
    }
}
