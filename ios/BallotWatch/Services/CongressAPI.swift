import Foundation

/// Congress.gov API — the source for district-level member data.
///
/// The Supabase `politicians` roster stores `district` as null for every House
/// member, so "who represents district CA-12" has to come from here. Everything
/// else (votes, bills, tallies) comes from Supabase.
///
/// Requests go through the BallotWatch proxy (`api/proxy/congress.js`), which
/// adds the api.data.gov key server-side, so no key ships in the app binary.
/// A new path needs an allow-list entry in `api/_lib/upstreamProxy.js`.
enum CongressAPI {
    private static var base: URL { Config.proxyURL(service: "congress") }
    /// The Congress in session today, so the delegation lookup follows a new
    /// Congress on January 3 of odd years, at noon in Washington.
    static var currentCongress: Int { sitting(at: Date()) }
    static func sitting(at now: Date) -> Int { FloorWeb.currentCongress(now) }
    /// The moment the Congress after that begins.
    static func nextNoon(after now: Date) -> Date {
        let year = MembersCongress.startYear(sitting(at: now) + 1)
        return DateComponents(calendar: Calendar(identifier: .gregorian), timeZone: .gmt, year: year, month: 1, day: 3, hour: 17).date ?? .distantFuture
    }

    struct MemberSummary: Decodable, Identifiable, Hashable {
        let bioguideID: String
        let name: String
        let partyName: String?
        let state: String?
        let district: Int?
        let depiction: Depiction?
        let terms: Terms?

        enum CodingKeys: String, CodingKey {
            case bioguideID = "bioguideId"
            case name, partyName, state, district, depiction, terms
        }

        struct Depiction: Decodable, Hashable {
            let imageUrl: String?
            let attribution: String?
        }

        struct Terms: Decodable, Hashable {
            let item: [Term]?
            struct Term: Decodable, Hashable {
                let chamber: String?
                let startYear: Int?
                let endYear: Int?
            }
        }

        var id: String { bioguideID }
        var party: Party { Party(raw: partyName) }

        /// The API returns "Simon, Lateefah" and "Bishop, Sanford D., Jr." in
        /// list responses, "Lateefah Simon" in detail. Normalize to natural order.
        var displayName: String {
            let parts = name.split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }
            guard parts.count > 1 else { return name }
            return ([parts[1], parts[0]] + parts.dropFirst(2)).joined(separator: " ")
        }

        var chamber: Chamber? {
            guard let raw = terms?.item?.last?.chamber else {
                return district == nil ? nil : .house
            }
            return Chamber(raw: raw)
        }
    }

    struct MemberListResponse: Decodable {
        struct Pagination: Decodable { let count: Int? }
        let members: [MemberSummary]
        let pagination: Pagination?
    }

    /// 535 seats and six delegates, less a few empty ones. A shorter list is
    /// still being filled: Congress.gov can take a day or more after January 3.
    static let fullList = 500

    /// The first 60 days of a Congress, in which that can be so.
    static func isNew(at now: Date = Date()) -> Bool {
        sitting(at: now.addingTimeInterval(-60 * 86_400)) < sitting(at: now)
    }

    /// Members of a state in the Congress that sits now, and whether
    /// Congress.gov has listed that whole Congress yet. `currentMember=true`
    /// keeps former members out.
    static func members(
        state: String, now: Date = Date()
    ) async throws -> (congress: Int, members: [MemberSummary], isFull: Bool) {
        let congress = sitting(at: now), list = "member/congress/\(congress)"
        guard isNew(at: now) else { return (congress, try await memberList("\(list)/\(state)", limit: 250).members, true) }
        // While nobody is listed in a Congress yet, Congress.gov takes 5 to 15
        // seconds to say so, or gives no answer. Then our own dates go on alone.
        async let members = try? memberList("\(list)/\(state)", limit: 250, wait: 8).members
        async let count = try? memberList(list, limit: 1, wait: 8).pagination?.count
        guard let listed = await members, let total = await count else { return (congress, [], false) }
        return (congress, listed, total >= fullList)
    }

    /// Congress.gov's list can be days late. The dates we keep ourselves put it
    /// right: nobody who has left this Congress stays on it, everybody stands
    /// with the seat they hold now, and until it is full, members it does not
    /// have yet are added. Same as `putRight` in src/services/memberList.js.
    static func putRight(
        _ listed: [MemberSummary], congress: Int, isFull: Bool, services: [String: MemberService]
    ) -> [MemberSummary] {
        let here = listed.compactMap { member -> MemberSummary? in
            guard let service = services[member.bioguideID], let seat = service.seat else { return member }
            switch service.status {
            case .left: return seat.congress == congress ? nil : member
            case .serving: return hasOldSeat(member, seat) ? moved(member, to: seat) : member
            case .unknown: return member
            }
        }
        guard !isFull else { return here }
        let known = Set(here.map(\.bioguideID))
        return here + services.compactMap { id, service in
            guard service.status == .serving, !known.contains(id), let seat = service.seat else { return nil }
            return moved(MemberSummary(bioguideID: id, name: "", partyName: nil, state: nil, district: nil, depiction: nil, terms: nil), to: seat)
        }
    }

    /// Kevin Hern stood on the list in the House after he had moved to the
    /// Senate. A seat the list does not name is not the one they hold either.
    private static func hasOldSeat(_ member: MemberSummary, _ seat: MembersCongressTerm) -> Bool {
        guard let held = Chamber(raw: seat.chamber) else { return false }
        if member.chamber != held { return true }
        guard held == .house, let district = seat.district.flatMap(Int.init) else { return false }
        return member.district != district
    }

    private static func moved(_ member: MemberSummary, to seat: MembersCongressTerm) -> MemberSummary {
        MemberSummary(bioguideID: member.bioguideID, name: member.name, partyName: seat.party ?? member.partyName, state: seat.state ?? member.state,
                      district: seat.chamber == "house" ? seat.district.flatMap(Int.init) : nil, depiction: member.depiction,
                      terms: .init(item: [.init(chamber: seat.chamber, startYear: nil, endYear: nil)]))
    }

    static func memberList(
        _ path: String, limit: Int, offset: Int = 0, wait: TimeInterval = 60
    ) async throws -> MemberListResponse {
        var components = URLComponents(
            url: base.appendingPathComponent(path), resolvingAgainstBaseURL: false
        )!
        components.queryItems = [
            .init(name: "currentMember", value: "true"),
            .init(name: "limit", value: String(limit)),
            .init(name: "offset", value: String(offset)),
        ]
        let (data, response) = try await URLSession.shared.data(for: URLRequest(url: components.url!, timeoutInterval: wait))
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw PostgRESTError.http(
                status: (response as? HTTPURLResponse)?.statusCode ?? -1,
                body: String(data: data, encoding: .utf8) ?? ""
            )
        }
        return try JSONDecoder().decode(MemberListResponse.self, from: data)
    }

    struct MemberDetail: Decodable {
        let bioguideID: String
        let directOrderName: String?
        let state: String?
        let district: Int?
        let birthYear: String?
        let depiction: MemberSummary.Depiction?
        let officialWebsiteUrl: String?
        let partyHistory: [PartyHistoryItem]?
        let terms: TermsWrapper?

        enum CodingKeys: String, CodingKey {
            case bioguideID = "bioguideId"
            case directOrderName, state, district, birthYear, depiction
            case officialWebsiteUrl, partyHistory, terms
        }

        struct PartyHistoryItem: Decodable {
            let partyName: String?
            let startYear: Int?
        }

        struct TermsWrapper: Decodable {
            let item: [Item]?
            struct Item: Decodable {
                let chamber: String?
                let startYear: Int?
                let endYear: Int?
                let congress: Int?
            }
        }

        var party: Party { Party(raw: partyHistory?.last?.partyName) }
    }

    private struct MemberDetailResponse: Decodable { let member: MemberDetail }

    static func member(bioguideID: String) async throws -> MemberDetail {
        let url = base.appendingPathComponent("member/\(bioguideID)")
        let (data, response) = try await URLSession.shared.data(from: url)
        guard let http = response as? HTTPURLResponse, (200..<300).contains(http.statusCode) else {
            throw PostgRESTError.http(
                status: (response as? HTTPURLResponse)?.statusCode ?? -1,
                body: String(data: data, encoding: .utf8) ?? ""
            )
        }
        return try JSONDecoder().decode(MemberDetailResponse.self, from: data).member
    }
}

// MARK: - Member photos

/// Resolves the best available headshot for a member.
///
/// Ported from `src/utils/memberImage.js`: the unitedstates.github.io
/// collection carries consistent high-resolution portraits for essentially
/// every current and historical member. The Biographical Directory comes last:
/// congress.gov's own thumbnails are missing for exactly the newest members.
enum MemberImage {
    /// Hand-curated overrides for members Congress.gov hasn't published a photo
    /// for yet (usually a special-election arrival). Remove an entry once the
    /// collection catches up.
    private static let overrides: [String: String] = [
        "A000383": "https://upload.wikimedia.org/wikipedia/commons/thumb/b/b0/Senator_Alan_Armstrong_swearing_in_ceremony%2C_2026.jpg/330px-Senator_Alan_Armstrong_swearing_in_ceremony%2C_2026.jpg",
    ]

    /// Where to look for a face under 100 points, best first: the website's own
    /// small portraits (it has the senators), the unitedstates collection, and
    /// the Biographical Directory, which has the members too new for it.
    static func small(_ bioguideID: String, senator: Bool = false) -> [URL] {
        sources(bioguideID, collection: "225x275", first: senator ? ["https://www.ballotwatch.io/faces/\(bioguideID).webp"] : [])
    }

    static func large(_ bioguideID: String) -> [URL] { sources(bioguideID, collection: "450x550", first: []) }

    private static func sources(_ id: String, collection: String, first: [String]) -> [URL] {
        ((overrides[id].map { [$0] } ?? first) + [
            "https://unitedstates.github.io/images/congress/\(collection)/\(id).jpg",
            "https://bioguide.congress.gov/photo/\(id.uppercased()).jpg",
        ]).compactMap(URL.init(string:))
    }

    /// Some congress.gov depiction URLs come back with the bioguide URL
    /// concatenated onto the congress.gov prefix. Keep only the second URL.
    static func stripDoublePrefix(_ url: String?) -> String? {
        guard let url else { return nil }
        guard let range = url.range(
            of: "https://", options: [], range: url.index(url.startIndex, offsetBy: 8)..<url.endIndex
        ) else { return url }
        return String(url[range.lowerBound...])
    }
}
