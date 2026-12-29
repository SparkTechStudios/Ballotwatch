import Foundation

// The website's bill pages read Congress.gov directly (through the site's
// proxy, which holds the key) for the parts our database doesn't keep: the
// latest action, the action timeline, cosponsors, committees and text
// versions. This mirrors the web's `services/congress.js` calls so the app
// shows the same record: `getBillDetails`, `getBillActions`,
// `getBillCosponsors`, `getBillCommittees`, `getBillText` and the
// `searchBills` list for the current Congress.

enum BillsCongressGov {
    private static var base: URL { Config.proxyURL(service: "congress") }

    // MARK: Shapes (Congress.gov v3 JSON)

    struct LatestAction: Decodable, Hashable {
        let actionDate: String?
        let text: String?
    }

    struct Person: Decodable, Hashable {
        let bioguideId: String?
        let fullName: String?
        let firstName: String?
        let lastName: String?
        let party: String?
        let state: String?
        let district: Int?
        /// The day a cosponsor took their name back.
        let sponsorshipWithdrawnDate: String?

        var displayName: String {
            if let fullName, !fullName.isEmpty { return fullName }
            return [firstName, lastName].compactMap { $0 }.joined(separator: " ")
        }

        private enum CodingKeys: String, CodingKey {
            case bioguideId, fullName, firstName, lastName, party, state, district, sponsorshipWithdrawnDate
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            bioguideId = try? c.decodeIfPresent(String.self, forKey: .bioguideId)
            fullName = try? c.decodeIfPresent(String.self, forKey: .fullName)
            firstName = try? c.decodeIfPresent(String.self, forKey: .firstName)
            lastName = try? c.decodeIfPresent(String.self, forKey: .lastName)
            party = try? c.decodeIfPresent(String.self, forKey: .party)
            state = try? c.decodeIfPresent(String.self, forKey: .state)
            sponsorshipWithdrawnDate = try? c.decodeIfPresent(String.self, forKey: .sponsorshipWithdrawnDate)
            if let n = try? c.decodeIfPresent(Int.self, forKey: .district) {
                district = n
            } else if let s = try? c.decodeIfPresent(String.self, forKey: .district) {
                district = Int(s)
            } else {
                district = nil
            }
        }
    }

    struct ListBill: Decodable, Hashable {
        let congress: Int?
        let type: String?
        let number: String?
        let title: String?
        let introducedDate: String?
        let latestAction: LatestAction?

        private enum CodingKeys: String, CodingKey {
            case congress, type, number, title, introducedDate, latestAction
        }

        init(from decoder: Decoder) throws {
            let c = try decoder.container(keyedBy: CodingKeys.self)
            congress = try? c.decodeIfPresent(Int.self, forKey: .congress)
            type = try? c.decodeIfPresent(String.self, forKey: .type)
            if let s = try? c.decodeIfPresent(String.self, forKey: .number) {
                number = s
            } else if let n = try? c.decodeIfPresent(Int.self, forKey: .number) {
                number = String(n)
            } else {
                number = nil
            }
            title = try? c.decodeIfPresent(String.self, forKey: .title)
            introducedDate = try? c.decodeIfPresent(String.self, forKey: .introducedDate)
            latestAction = try? c.decodeIfPresent(LatestAction.self, forKey: .latestAction)
        }

        var id: String? {
            guard let congress, let type, let number else { return nil }
            return "\(congress)-\(type.lowercased())-\(number)"
        }
    }

    struct Detail: Decodable {
        struct PolicyArea: Decodable { let name: String? }
        struct Count: Decodable { let count: Int? }
        struct Title: Decodable { let title: String?; let titleType: String? }

        let title: String?
        let introducedDate: String?
        let latestAction: LatestAction?
        let policyArea: PolicyArea?
        let sponsors: [Person]?
        let actions: Count?
        let cosponsors: Count?
        let committees: Count?
        let legislationUrl: String?
    }

    struct Action: Decodable, Hashable {
        let actionDate: String?
        let text: String?
        let actionCode: String?

        /// The chamber that passed the bill with this step. The Library of Congress gives such a step a code; its
        /// texts say it in many ways ("Passed/agreed to in House: On motion to suspend the rules and pass the bill").
        var passedBy: Chamber? {
            if actionCode == "8000" { return .house }
            if actionCode == "17000" { return .senate }
            switch BillsStatus(latestAction: text) {
            case .passedHouse: return .house
            case .passedSenate: return .senate
            default: return nil
            }
        }

        /// The chamber that voted with this step on the whole bill, or on what the other one changed in it. Also when it said no.
        var votedBy: Chamber? {
            switch actionCode {
            case "9000", "19500": return .house
            case "18000", "20500": return .senate
            default: return passedBy
            }
        }

        var isVeto: Bool { actionCode == "31000" || text?.localizedCaseInsensitiveContains("vetoed by president") == true }

        /// Whether a committee has the bill after this step. Nil when the step does not say.
        var isInCommittee: Bool? {
            ["1010", "5000", "5500", "14000", "14500", "14900"].contains(actionCode) ? false : BillsStatus.isInCommittee(after: text)
        }
    }

    struct Committee: Decodable, Hashable {
        let chamber: String?
        let name: String?
    }

    struct TextVersion: Decodable, Hashable {
        struct Format: Decodable, Hashable { let type: String?; let url: String? }
        let type: String?
        let date: String?
        let formats: [Format]?
    }

    struct Summary: Decodable, Hashable {
        let text: String?
        let actionDate: String?
    }

    // MARK: Requests

    static let requestTimeout: TimeInterval = 20

    /// How long the Bills tab waits for the first page of the live list
    /// before it shows the database copy. A cached list arrives in well
    /// under a second; an uncached one can take Congress.gov 10 to 40
    /// seconds, and the proxy gives up at 15 (504). "Load more" pages keep
    /// `requestTimeout`: their database fallback is ordered differently.
    static let listTimeout: TimeInterval = 5

    private static func get<T: Decodable>(
        _ path: String, query: [URLQueryItem] = [], timeout: TimeInterval = requestTimeout, as: T.Type
    ) async throws -> T {
        var components = URLComponents(url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { components.queryItems = query }
        var request = URLRequest(url: components.url!)
        request.timeoutInterval = timeout
        let (data, response) = try await URLSession.shared.data(for: request)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw PostgRESTError.http(
                status: (response as? HTTPURLResponse)?.statusCode ?? -1,
                body: String(data: data, encoding: .utf8) ?? ""
            )
        }
        return try JSONDecoder().decode(T.self, from: data)
    }

    /// Congress.gov puts a bill at the front whenever it updates it, which moves
    /// the others, and two answers can be of different ages. So a part, or a
    /// page, begins this many bills before the end of the one before it.
    static let overlap = 20

    /// The web's `searchBills`: the live list for one Congress, newest update
    /// first, optionally one bill type.
    /// One request gives 250 bills at most, so a longer list comes in parts. A
    /// bill in two of them is in the answer twice.
    static func list(congress: Int, type: String?, limit: Int, offset: Int) async throws -> [ListBill] {
        let timeout = offset == 0 ? listTimeout : requestTimeout
        return try await withThrowingTaskGroup(of: (Int, [ListBill]).self) { group in
            for start in stride(from: 0, to: limit, by: 250) {
                let back = start / 250 * overlap
                group.addTask {
                    (start, try await part(congress: congress, type: type, limit: min(250, limit - start), offset: offset + start - back, timeout: timeout))
                }
            }
            var parts: [Int: [ListBill]] = [:]
            for try await (start, bills) in group { parts[start] = bills }
            return parts.sorted { $0.key < $1.key }.flatMap(\.value)
        }
    }

    private static func part(congress: Int, type: String?, limit: Int, offset: Int, timeout: TimeInterval) async throws -> [ListBill] {
        struct Response: Decodable { let bills: [ListBill] }
        var path = "bill/\(congress)"
        if let type { path += "/\(type.lowercased())" }
        let response = try await get(path, query: [
            .init(name: "limit", value: String(limit)),
            .init(name: "offset", value: String(offset)),
            .init(name: "sort", value: "updateDate+desc"),
        ], timeout: timeout, as: Response.self)
        return response.bills
    }

    static func detail(_ key: BillKey) async throws -> Detail? {
        struct Response: Decodable { let bill: Detail? }
        return try await get("bill/\(key.congress)/\(key.type)/\(key.number)", as: Response.self).bill
    }

    static func summaries(_ key: BillKey) async throws -> [Summary] {
        struct Response: Decodable { let summaries: [Summary]? }
        return try await get("bill/\(key.congress)/\(key.type)/\(key.number)/summaries", as: Response.self).summaries ?? []
    }

    struct Records<Item> {
        var rows: [Item]
        var hasMore = false
    }

    private struct Pagination: Decodable { let next: String? }

    /// Keep the proxy host, credentials and query allow-list on every page.
    /// Congress.gov's next URL supplies only the next offset.
    static func collectPages<Item>(
        fetch: (_ offset: Int) async throws -> (rows: [Item], next: String?)
    ) async throws -> Records<Item> {
        var result = Records<Item>(rows: [])
        var offset = 0
        for index in 0..<4 {
            do {
                let page = try await fetch(offset)
                result.rows.append(contentsOf: page.rows)
                guard let next = page.next, !next.isEmpty else {
                    result.hasMore = false
                    break
                }
                result.hasMore = true
                guard let value = URLComponents(string: next)?.queryItems?.first(where: { $0.name == "offset" })?.value,
                      let nextOffset = Int(value), nextOffset > offset else { break }
                offset = nextOffset
            } catch {
                if index == 0 || Task.isCancelled { throw error }
                break
            }
        }
        return result
    }

    static func actions(_ key: BillKey) async throws -> Records<Action> {
        struct Response: Decodable { let actions: [Action]; let pagination: Pagination? }
        return try await collectPages { offset in
            let page = try await get("bill/\(key.congress)/\(key.type)/\(key.number)/actions",
                                     query: [.init(name: "limit", value: "250"), .init(name: "offset", value: String(offset))],
                                     as: Response.self)
            return (page.actions, page.pagination?.next)
        }
    }

    /// Those who still stand behind the bill.
    static func cosponsors(_ key: BillKey) async throws -> Records<Person> {
        struct Response: Decodable { let cosponsors: [Person]; let pagination: Pagination? }
        return try await collectPages { offset in
            let page = try await get("bill/\(key.congress)/\(key.type)/\(key.number)/cosponsors",
                                     query: [.init(name: "limit", value: "250"), .init(name: "offset", value: String(offset))],
                                     as: Response.self)
            return (page.cosponsors.filter { $0.sponsorshipWithdrawnDate == nil }, page.pagination?.next)
        }
    }

    static func committees(_ key: BillKey) async throws -> [Committee] {
        struct Response: Decodable { let committees: [Committee]? }
        return try await get("bill/\(key.congress)/\(key.type)/\(key.number)/committees", as: Response.self).committees ?? []
    }

    static func textVersions(_ key: BillKey) async throws -> [TextVersion] {
        struct Response: Decodable { let textVersions: [TextVersion]? }
        return try await get("bill/\(key.congress)/\(key.type)/\(key.number)/text", as: Response.self).textVersions ?? []
    }
}

// MARK: - Shared helpers (ported from the web utils)

enum BillsFormat {
    /// The Congress in session today (the 120th from January 3, 2027): the
    /// Bills tab's default and the newest one in its picker.
    static var congressMax: Int { FloorWeb.currentCongress() }
    static let congressMin = 107

    /// `formatCongressLabel`: "119th Congress (2025-2027)".
    static func congressLabel(_ congress: Int) -> String {
        let start = 1789 + 2 * (congress - 1)
        return "\(ordinal(congress)) Congress (\(start)-\(start + 2))"
    }

    static func ordinal(_ n: Int) -> String {
        let mod100 = n % 100
        if (11...13).contains(mod100) { return "\(n)th" }
        switch n % 10 {
        case 1: return "\(n)st"
        case 2: return "\(n)nd"
        case 3: return "\(n)rd"
        default: return "\(n)th"
        }
    }

    /// `getBillDisplayTitle` → `tidy`: drop "A bill to"/"To", the trailing
    /// "and for other purposes", capitalize, cap at 200 characters.
    static func displayTitle(_ raw: String?, key: BillKey?, latestAction: String? = nil, policyArea: String? = nil) -> String {
        if let raw, raw.trimmed.count >= 4, BillKey.isRealTitle(raw, for: key) {
            let t = tidy(raw)
            if !t.isEmpty { return t }
        }
        if let action = latestAction, action.count > 8 {
            return String(tidy(action).prefix(180))
        }
        let id = key?.display ?? "Untitled bill"
        if let policyArea, !policyArea.isEmpty { return "\(policyArea) bill \(id)" }
        return id
    }

    static func tidy(_ title: String) -> String {
        var s = title
        let rules: [(String, String)] = [
            ("^A bill to ", ""), ("^To ", ""), ("^An act to ", ""), ("^Providing for ", ""),
            ("^Expressing the sense of (the )?Congress ", "Congress Resolution: "),
            ("^Expressing the sense of (the )?House ", "House Resolution: "),
            ("^Expressing the sense of (the )?Senate ", "Senate Resolution: "),
            (", and for other purposes\\.?$", ""), ("\\.$", ""),
        ]
        for (pattern, replacement) in rules {
            s = s.replacingOccurrences(of: pattern, with: replacement, options: [.regularExpression, .caseInsensitive])
        }
        s = s.trimmed
        guard let first = s.first else { return "" }
        s = first.uppercased() + s.dropFirst()
        if s.count > 200 { s = String(s.prefix(197)) + "..." }
        return s
    }

    /// "Oct 18, 2026" — the web's `toLocaleDateString('en-US', short month)`.
    static func date(_ string: String?) -> String {
        guard let date = DateParsing.date(from: string) else { return "" }
        return shortFormatter.string(from: date)
    }

    private static let shortFormatter: DateFormatter = {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "MMM d, yyyy"
        return f
    }()

    /// "Wednesday, October 21, 2026"
    static func longToday() -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.dateFormat = "EEEE, MMMM d, yyyy"
        return f.string(from: Date())
    }

    /// `officialSummaryParagraphs`: HTML → paragraphs, dropping a first
    /// paragraph that only repeats the title.
    static func summaryParagraphs(_ html: String?, title: String) -> [String] {
        var text = html ?? ""
        text = text.replacingOccurrences(of: "<br\\s*/?>", with: "\n", options: [.regularExpression, .caseInsensitive])
        text = text.replacingOccurrences(of: "</(p|div|li|h[1-6])>", with: "\n\n", options: [.regularExpression, .caseInsensitive])
        text = text.replacingOccurrences(of: "<[^>]+>", with: " ", options: .regularExpression)
        for (entity, value) in ["&nbsp;": " ", "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'"] {
            text = text.replacingOccurrences(of: entity, with: value, options: .caseInsensitive)
        }
        var paragraphs = text
            .components(separatedBy: "\n")
            .reduce(into: [[String]]([[]])) { groups, line in
                if line.trimmingCharacters(in: .whitespaces).isEmpty {
                    if !(groups.last?.isEmpty ?? true) { groups.append([]) }
                } else {
                    groups[groups.count - 1].append(line)
                }
            }
            .map { $0.joined(separator: " ")
                .replacingOccurrences(of: "\\s+", with: " ", options: .regularExpression)
                .trimmed }
            .filter { !$0.isEmpty }
        if paragraphs.count > 1 {
            let normalize: (String) -> String = {
                $0.lowercased().replacingOccurrences(of: "[^a-z0-9]", with: "", options: .regularExpression)
            }
            if normalize(paragraphs[0]) == normalize(title) { paragraphs.removeFirst() }
        }
        return paragraphs
    }
}

// MARK: - Status (`getBillStatus` on /bills, `getStatusInfo` on the bill page)

enum BillsStatus: Equatable {
    case law, both, passedHouse, passedSenate, committee, introduced, progress
    /// Only the bill page knows this one, from the official steps.
    case vetoed
    /// Only the database copy's stage gives these two: it says a bill
    /// passed one chamber without saying which, and keeps the failed stage
    /// Congress.gov's latest-action text leaves to "In Progress".
    case passedOne, failed

    init(latestAction: String?) {
        let text = (latestAction ?? "").lowercased()
        // "Rule H. Res. 988 passed House." is about the debate on H.R. 4366, which was not voted on.
        if text.hasPrefix("rule h"), text.contains("passed house") { self = .progress }
        else if text.contains("became public law") || text.contains("became private law") || text.contains("signed by president") { self = .law }
        else if text.contains("presented to president") || text.contains("passed house") && text.contains("passed senate") { self = .both }
        else if text.contains("passed house") { self = .passedHouse }
        else if text.contains("passed senate") { self = .passedSenate }
        else if text.contains("committee") || text.contains("to be reported") { self = Self.isInCommittee(after: text) == false ? .progress : .committee }
        else if text.contains("introduced") { self = .introduced }
        else { self = .progress }
    }

    /// Whether a committee has the bill after this action. Nil when the action does not say, as with a hearing. "Ordered to be
    /// reported" comes before the report, a subcommittee gives a bill back to its committee, and a referral with a deadline
    /// ("if not reported by that day, the Committee be discharged") can be over.
    static func isInCommittee(after action: String?) -> Bool? {
        let text = (action ?? "").lowercased()
        if text.contains("to be reported") { return true }
        if text.contains("reported") || text.contains("report filed") || text.contains("filed written report")
            || text.contains("discharged") && !text.contains("subcommittee") { return false }
        return text.contains("referred") && text.contains("committee") ? true : nil
    }

    /// The database copy keeps no latest-action text, only the stage the
    /// ETL derived from it (shared/legislativeStage.ts), labeled as the web
    /// labels it there. "passed_one" can follow the second chamber's vote
    /// (the Senate passing an amended House bill), so it names no chamber.
    init(stage: String?) {
        switch stage {
        case "enacted": self = .law
        case "passed_both": self = .both
        case "passed_one": self = .passedOne
        case "dead": self = .failed
        case "referred", "subcommittee", "committee": self = .committee
        case "introduced": self = .introduced
        // unknown, none recorded, or "floor": somebody asked to take it up, and most of the time the Senate said no.
        default: self = .progress
        }
    }

    /// The glossary entry that explains this stage in plain English.
    var glossaryTerm: String {
        switch self {
        case .law: return "enacted"
        case .both: return "passedBoth"
        case .passedHouse, .passedSenate, .passedOne: return "passed"
        case .committee: return "referred"
        case .introduced: return "introduced"
        case .vetoed: return "veto"
        case .progress, .failed: return "latestAction"
        }
    }

    /// Facet key on /bills ("passed" covers either chamber).
    var facetKey: String {
        switch self {
        case .law: return "law"
        case .both: return "both"
        case .passedHouse, .passedSenate, .passedOne: return "passed"
        case .committee: return "committee"
        case .introduced: return "introduced"
        case .progress, .failed, .vetoed: return "progress"
        }
    }

    /// The /bills row label.
    var listLabel: String {
        switch self {
        case .law: return "Became Law"
        case .both: return "Passed Both"
        case .passedHouse: return "Passed House"
        case .passedSenate: return "Passed Senate"
        case .passedOne: return "Passed One Chamber"
        case .committee: return "In Committee"
        case .introduced: return "Introduced"
        case .failed, .vetoed: return "Failed / Vetoed"
        case .progress: return "In Progress"
        }
    }

    /// The bill page pill label.
    var pageLabel: String {
        switch self {
        case .law: return "Became Law"
        case .both: return "Passed Both Chambers · Awaiting Signature"
        case .passedHouse: return "Passed House · Awaiting Senate"
        case .passedSenate: return "Passed Senate · Awaiting House"
        case .passedOne: return "Passed One Chamber"
        case .committee: return "In Committee"
        case .introduced: return "Introduced"
        case .failed, .vetoed: return "Failed / Vetoed"
        case .progress: return "In Progress"
        }
    }
}
