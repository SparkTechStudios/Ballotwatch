import XCTest
@testable import BallotWatch

private func date(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso)! }
private let december = date("2026-12-26T15:00:00Z")
/// One second before the 120th Congress, and the moment it begins.
private let before = date("2027-01-03T16:59:59Z"), noon = date("2027-01-03T17:00:00Z")

private func person(_ id: String, _ chamber: String = "house", state: String = "TX", district: String? = nil, party: String = "Republican") -> Politician {
    Politician(id: id, name: "First \(id)", chamberRaw: chamber, state: state, district: district, partyRaw: party, photoURL: nil)
}

private func listed(_ id: String, _ chamber: String? = "House of Representatives", district: Int? = nil, state: String = "Texas",
                    party: String? = "Republican") -> CongressAPI.MemberSummary {
    var json: [String: Any] = ["bioguideId": id, "name": "\(id), First", "state": state]
    json["partyName"] = party
    json["terms"] = chamber.map { ["item": [["chamber": $0, "startYear": 2025]]] }
    json["district"] = district
    return try! JSONDecoder().decode(CongressAPI.MemberSummary.self, from: JSONSerialization.data(withJSONObject: json))
}

private func term(_ id: String, _ congress: Int = 119, _ chamber: String = "house", district: String? = nil, end: String? = nil, state: String = "TX",
                  party: String = "R") -> MembersCongressTerm {
    MembersCongressTerm(bioguideID: id, congress: congress, termStart: "\(MembersCongress.startYear(congress))-01-03", termEnd: end, chamber: chamber,
                        state: state, district: district, party: party, caucus: nil, source: "congress_legislators")
}

private func services(_ rows: [MembersCongressTerm], now: Date = december) -> MemberServices {
    MemberServices(byID: Dictionary(grouping: rows, by: \.bioguideID).mapValues { MemberService($0, now: now) })
}

/// The Members tab, when a part of the answer is late, missing or older than the rest.
@MainActor
final class MembersDirectoryTests: XCTestCase {
    /// 430 in the House and 100 senators: five seats are empty.
    // Two lines on purpose: Swift gives two stored properties of one line the same closure.
    private let house = (1...430).map { "H\($0)" }
    private let senate = (1...100).map { "S\($0)" }
    private var roster: [Politician] { house.map { person($0) } + senate.map { person($0, "senate") } }
    private var whole: [CongressAPI.MemberSummary] { house.enumerated().map { listed($1, district: $0 + 1) } + senate.map { listed($0, "Senate") } }
    private var terms: [MembersCongressTerm] { house.enumerated().map { term($1, district: String($0 + 1)) } + senate.map { term($0, 119, "senate") } }

    func testAWholeListShowsTheEmptySeats() async {
        let model = MembersModel(sources: .init(listed: { _ in (self.whole, true) }, roster: { self.roster }, services: { services(self.terms) }, now: { december }))
        await model.loadIfNeeded()
        XCTAssertEqual(model.state, .loaded)
        XCTAssertEqual(model.people.count, 530)
        XCTAssertNil(model.note)
        XCTAssertTrue(model.seatsKnown)
        XCTAssertEqual([model.composition.house.vacant, model.composition.senate.vacant], [5, 0])
        XCTAssertEqual(model.people.first { $0.id == "H12" }?.partyAndSeat(), "Republican, Texas 12")
        XCTAssertEqual(model.total, "530 members and delegates in the 119th Congress.")
    }

    func testTheSearchMindsNoAccents() async {
        let nydia = Politician(id: "H1", name: "Nydia M. Velázquez", chamberRaw: "house", state: "NY", district: "7", partyRaw: "Democratic", photoURL: nil)
        let model = MembersModel(sources: .init(listed: { _ in (self.whole, true) }, roster: { [nydia] + self.roster.dropFirst() }, services: { services(self.terms) }, now: { december }))
        await model.loadIfNeeded()
        for typed in ["velazquez", "Velázquez", "nydia vel"] {
            model.query = typed
            XCTAssertEqual(model.filtered.map(\.id), ["H1"], typed)
        }
        model.query = " "
        XCTAssertEqual(model.filtered.count, 530)
    }

    /// Every page came, and together they hold fewer people than Congress.gov counts.
    func testAShortPageIsNoWholeList() async {
        func isWhole(_ sizes: [Int], count: Int) async -> Bool {
            await Stub.serving({ request in
                guard request.url?.path.hasSuffix("/member/congress/119") == true, let offset = Stub.number("offset", in: request) else { return nil }
                let members = (0..<sizes[offset / 250]).map { #"{"bioguideId":"M\#(offset + $0)","name":"A, B"}"# }
                return .init(body: #"{"members":[\#(members.joined(separator: ","))],"pagination":{"count":\#(count)}}"#)
            }) { await MembersList.fetch(congress: 119).isComplete }
        }
        let whole = await isWhole([250, 250, 38], count: 538)
        XCTAssertTrue(whole)
        let short = await isWhole([250, 250, 0], count: 535)
        XCTAssertFalse(short, "35 people would be empty seats")
    }

    /// Somebody whose party nobody has on file yet still holds the seat.
    func testASeatWithoutAPartyIsNotEmpty() async {
        let list = whole.dropLast() + [listed("S100", "Senate", party: nil), listed("DC", district: 0, state: "District of Columbia", party: nil)]
        let people = roster.dropLast() + [person("S100", "senate", party: "")]
        let model = MembersModel(sources: .init(listed: { _ in (Array(list), true) }, roster: { Array(people) }, services: { services(self.terms) }, now: { december }))
        await model.load()
        XCTAssertEqual(model.composition.senate, .init(r: 99, unlisted: 1))
        XCTAssertEqual(model.composition.house, .init(r: 430, vacant: 5))
        XCTAssertEqual(model.composition.delegates, 1)
    }

    /// Everybody is on the list, one of them without a chamber and not in our
    /// roster yet. The seat of somebody we cannot place is not empty.
    func testSomebodyWeCannotPlaceIsNoEmptySeat() async {
        let list = whole.dropLast() + [listed("NEW", nil, state: "Ohio")], people = roster.dropLast(), known = terms.dropLast()
        let model = MembersModel(sources: .init(listed: { _ in (Array(list), true) }, roster: { Array(people) }, services: { services(Array(known)) }, now: { december }))
        await model.load()
        XCTAssertEqual(model.state, .loaded)
        XCTAssertEqual(model.people.count, 529)
        XCTAssertFalse(model.seatsKnown)
        XCTAssertEqual(model.note, "The list of members did not load in full, so somebody can be missing. Pull down to try again.")
    }

    /// Whoever left by our own dates is not missing: that seat is empty.
    func testTheSeatOfSomebodyWhoLeftIsEmpty() async {
        let known = terms.dropLast() + [term("S100", 119, "senate", end: "2026-12-21")]
        let model = MembersModel(sources: .init(listed: { _ in (self.whole, true) }, roster: { self.roster }, services: { services(Array(known)) }, now: { december }))
        await model.load()
        XCTAssertNil(model.note)
        XCTAssertTrue(model.seatsKnown)
        XCTAssertEqual(model.composition.senate.vacant, 1)
    }

    /// Switching tabs cancels the tab's task, and the reader is back before that is through.
    func testLeavingTheTabAndComingBackAtOnceEndsWithTheMembers() async {
        let gate = Gate()
        let model = MembersModel(sources: .init(listed: { _ in (self.whole, true) }, roster: {
            await gate.wait()
            try Task.checkCancellation()
            return self.roster
        }, services: { services(self.terms) }, now: { december }))
        let tab = Task { await model.loadIfNeeded() }
        while gate.asked == 0 { await Task.yield() }
        tab.cancel()
        await model.loadIfNeeded()
        gate.open()
        await tab.value
        XCTAssertEqual(model.state, .loaded)
        XCTAssertEqual(model.people.count, 530)
        XCTAssertEqual(gate.asked, 1)
    }

    /// A page of the list fails twice. Whoever stood on it is no empty seat.
    func testAPartOfTheListInventsNoEmptySeats() async {
        for known in [terms, Array(terms.prefix(400))] {
            let model = MembersModel(sources: .init(listed: { _ in (Array(self.whole.prefix(500)), false) }, roster: { self.roster }, services: { services(known) }, now: { december }))
            await model.load()
            XCTAssertEqual(model.state, .loaded)
            XCTAssertFalse(model.seatsKnown)
            XCTAssertEqual(model.note, "The list of members did not load in full, so somebody can be missing. Pull down to try again.")
            // Our own dates fill the gap as far as they go.
            XCTAssertEqual(model.people.count, known.count == terms.count ? 530 : 500)
        }
        // Neither a whole list nor our dates.
        let model = MembersModel(sources: .init(listed: { _ in (Array(self.whole.prefix(500)), false) }, roster: { self.roster }, services: { MemberServices(unread: true) }, now: { december }))
        await model.load()
        XCTAssertEqual(model.state, .failed("The list of current members did not load."))
        XCTAssertTrue(model.people.isEmpty)
    }

    func testSaysWhenNobodyCouldCheckWhoLeft() async {
        let model = MembersModel(sources: .init(listed: { _ in (self.whole, true) }, roster: { self.roster }, services: { MemberServices(unread: true) }, now: { december }))
        await model.load()
        XCTAssertEqual(model.state, .loaded)
        XCTAssertEqual(model.note, MemberService.datesUnreadNote)
        XCTAssertFalse(model.seatsKnown)
    }

    /// Kevin Hern moved to the Senate; the roster and Congress.gov had him in the House.
    func testEverybodyStandsInTheSeatTheyHoldNow() async {
        let hern = [term("HERN", 118, district: "1", end: "2025-01-03", state: "OK"), term("HERN", district: "1", end: "2026-11-30", state: "OK"),
                    MembersCongressTerm(bioguideID: "HERN", congress: 119, termStart: "2026-11-30", termEnd: nil, chamber: "senate", state: "OK", district: nil,
                                        party: "R", caucus: nil, source: "congress_legislators")]
        let list = whole + [listed("HERN", district: 1, state: "Oklahoma")], people = roster + [person("HERN", state: "OK")]
        let model = MembersModel(sources: .init(listed: { _ in (list, true) }, roster: { people }, services: { services(self.terms + hern) }, now: { december }))
        await model.load()
        XCTAssertEqual(model.people.first { $0.id == "HERN" }?.partyAndSeat(), "Republican, Oklahoma")
        model.chip = .senate
        XCTAssertTrue(model.filtered.contains { $0.id == "HERN" })
        model.chip = .house
        XCTAssertFalse(model.filtered.contains { $0.id == "HERN" })

        // The same person for somebody in Oklahoma.
        let right = CongressAPI.putRight([listed("HERN", district: 1, state: "Oklahoma")], congress: 119, isFull: true, services: services(hern).byID)
        let found = MyRepModel.reps(in: people, listed: right, district: "1")
        XCTAssertTrue(found.house.isEmpty)
        XCTAssertEqual(found.senate.map(\.politician.chamber), [.senate])
    }

    /// The list has an old House district and no chamber at all. Our dates say Senate.
    func testAMemberListedWithoutAChamberStandsInTheSeatOfOurDates() {
        let hern = MembersCongressTerm(bioguideID: "HERN", congress: 119, termStart: "2026-11-30", termEnd: nil, chamber: "senate", state: "OK", district: nil,
                                       party: "R", caucus: nil, source: "congress_legislators")
        for member in [listed("HERN", nil, district: 1, state: "Oklahoma"), listed("HERN", nil, state: "Oklahoma")] {
            let right = CongressAPI.putRight([member], congress: 119, isFull: true, services: services([hern]).byID)
            let found = MyRepModel.reps(in: [person("HERN", state: "OK")], listed: right, district: "1")
            XCTAssertTrue(found.house.isEmpty)
            XCTAssertEqual(found.senate.map(\.politician.id), ["HERN"])
        }
        // The party stands in the same row as the seat.
        let left = MembersCongressTerm(bioguideID: "HERN", congress: 119, termStart: "2026-11-30", termEnd: nil, chamber: "senate", state: "OK", district: nil,
                                       party: "D", caucus: nil, source: "congress_legislators")
        let moved = CongressAPI.putRight([listed("HERN", district: 1, state: "Oklahoma")], congress: 119, isFull: true, services: services([left]).byID)
        XCTAssertEqual(moved.compactMap { Politician(listed: $0)?.partyAndSeat() }, ["Democrat, Oklahoma"])
        // A list that names no district for a House member gets ours.
        let right = CongressAPI.putRight([listed("REP")], congress: 119, isFull: true, services: services([term("REP", district: "7")]).byID)
        XCTAssertEqual(right.map(\.district), [7])
    }

    /// The roster has the seat, the state and the party of the last recorded vote.
    func testStateAndPartyComeFromTheListToo() {
        let old = person("NEW", state: "TX", district: "30")
        XCTAssertEqual(old.inSeat(of: listed("NEW", district: 12, state: "California", party: "Democratic")).partyAndSeat(), "Democrat, California 12")
        // What the list does not say, the roster does.
        XCTAssertEqual(old.inSeat(of: listed("NEW", district: 12, party: nil)).partyAndSeat(), "Republican, Texas 12")
    }

    /// The roster has nobody before their first recorded vote.
    func testANewMemberIsThereBeforeTheirFirstVote() async {
        let list = whole + [listed("NEW", district: 0, state: "Puerto Rico"), listed("NOBODY", state: "Atlantis")]
        let model = MembersModel(sources: .init(listed: { _ in (list, true) }, roster: { self.roster }, services: { services(self.terms) }, now: { december }))
        await model.load()
        let new = model.people.first { $0.id == "NEW" }
        XCTAssertEqual(new?.name, "First NEW")
        XCTAssertEqual(new?.job(), "Resident Commissioner")
        XCTAssertEqual(new?.partyAndSeat(), "Republican, Puerto Rico")
        XCTAssertFalse(model.people.contains { $0.id == "NOBODY" })
        XCTAssertEqual(MyRepModel.reps(in: [], listed: [listed("NEW", district: 0, state: "Puerto Rico")], district: "0").house.map(\.id), ["NEW"])
    }

    /// The page was open, or asleep, when the new Congress was sworn in.
    func testTheMembersOfTheCongressBeforeAreGoneAtNoon() async {
        var now = before, asked: [Int] = [], shownWhileReading: Int?
        var model: MembersModel!
        model = MembersModel(sources: .init(
            listed: { congress in asked.append(congress); return congress == 119 ? (self.whole, true) : (Array(self.whole.suffix(100)), true) },
            roster: { if now == noon { shownWhileReading = model.people.count }; return self.roster },
            services: { services(now == noon ? [] : self.terms, now: now) },
            now: { now }
        ))
        await model.load()
        XCTAssertEqual(model.people.count, 530)
        now = noon
        await model.load()
        XCTAssertEqual(shownWhileReading, 0)
        XCTAssertEqual(asked, [119, 120])
        XCTAssertEqual(model.people.count, 100)
        XCTAssertEqual(model.note, MemberService.newCongressNote(120))
        XCTAssertFalse(model.seatsKnown)
    }

    func testAnAnswerFromBeforeNoonIsAskedForAgain() async {
        var now = before, asked: [Int] = []
        let model = MembersModel(sources: .init(
            listed: { congress in asked.append(congress); now = noon; return (self.whole, true) },
            roster: { self.roster }, services: { services(self.terms, now: now) }, now: { now }
        ))
        await model.load()
        XCTAssertEqual(asked, [119, 120])
        XCTAssertEqual(model.state, .loaded)
    }

    /// In the first hours nobody is listed, and our dates do not say yet who
    /// stayed. That is an answer, and no list that is still loading.
    func testAnEmptyNewCongressIsNoEndlessWait() async {
        let model = MembersModel(sources: .init(listed: { _ in ([], true) }, roster: { self.roster }, services: { services(self.terms, now: noon) }, now: { noon }))
        await model.load()
        XCTAssertEqual(model.state, .loaded)
        XCTAssertTrue(model.people.isEmpty)
        XCTAssertEqual(model.note, "The 120th Congress began January 3, 2027. We are still updating who serves in it.")
    }

    func testAnOlderLoadChangesNothing() async {
        let gate = Gate()
        var isFirst = true
        let model = MembersModel(sources: .init(
            listed: { _ in
                guard isFirst else { return (self.whole, true) }
                isFirst = false
                await gate.wait()
                return ([], false)
            },
            roster: { self.roster }, services: { services(self.terms) }, now: { december }
        ))
        let first = Task { await model.load() }
        while gate.asked == 0 { await Task.yield() }
        await model.load()
        gate.open()
        await first.value
        XCTAssertNil(model.note)
        XCTAssertTrue(model.seatsKnown)
        XCTAssertEqual(model.state, .loaded)
    }

    /// The menu's chamber narrows the leaders, as the old picker did. House and
    /// Senate beside "Leaders" never speak against it.
    func testLeadersCanBeNarrowedToAChamber() async {
        let leaders = MembersLeadership.titles(at: december)
        let people = leaders.map { person($0, $1.contains("Senate") || $1.contains("tempore") ? "senate" : "house") }
        let list = people.map { listed($0.id, $0.chamber == .senate ? "Senate" : "House of Representatives") }
        let model = MembersModel(sources: .init(listed: { _ in (self.whole + list, true) }, roster: { self.roster + people }, services: { services(self.terms) }, now: { december }))
        await model.load()
        model.chip = .leadership
        XCTAssertEqual(model.filtered.count, leaders.count)
        model.chamberFilter = .senate
        XCTAssertEqual(model.chip, .leadership)
        XCTAssertEqual(model.filtered.count, leaders.values.filter { $0.contains("Senate") || $0.contains("tempore") }.count)
        XCTAssertTrue(model.filtered.allSatisfy { $0.chamber == .senate })
        XCTAssertEqual(model.narrowedTo, ["Senate"])

        model.chip = .house
        XCTAssertNil(model.chamberFilter)
        XCTAssertEqual(model.filtered.count, 430 + leaders.values.filter { !$0.contains("Senate") && !$0.contains("tempore") }.count)
        model.chamberFilter = .senate
        XCTAssertEqual(model.chip, .all)
        model.clear()
        XCTAssertEqual(model.filtered.count, model.people.count)
    }

    func testWhenTheNextCongressBegins() {
        XCTAssertEqual(CongressAPI.nextNoon(after: december), noon)
        XCTAssertEqual(CongressAPI.nextNoon(after: before), noon)
        XCTAssertEqual(CongressAPI.nextNoon(after: noon), date("2029-01-03T17:00:00Z"))
    }

    func testNamesFromAListReadNaturally() {
        func name(_ text: String) throws -> String {
            try JSONDecoder().decode(CongressAPI.MemberSummary.self, from: JSONSerialization.data(withJSONObject: ["bioguideId": "X", "name": text])).displayName
        }
        XCTAssertEqual(try name("Simon, Lateefah"), "Lateefah Simon")
        XCTAssertEqual(try name("Bishop, Sanford D., Jr."), "Sanford D. Bishop Jr.")
        XCTAssertEqual(try name("Madonna"), "Madonna")
        // Congress.gov writes it both ways, and once between the first and the last name (December 2026).
        XCTAssertEqual(try name("Weber, Randy K. Sr."), "Randy K. Weber Sr.")
        XCTAssertEqual(try name("King, Angus S., Jr."), "Angus S. King Jr.")
    }
}

/// The members a reader follows.
@MainActor
final class FollowedMembersTests: XCTestCase {
    func testOfflineSaysSoAndTriesAgain() async {
        var isOnline = false
        let followed = FollowedMembers(sources: .init(people: { ids in
            guard isOnline else { throw URLError(.notConnectedToInternet) }
            return ids.map { person($0) }
        }, services: { _ in MemberServices(unread: !isOnline) }))
        await followed.load(["A", "B"])
        XCTAssertEqual(followed.state, .failed)
        XCTAssertTrue(followed.members.isEmpty)
        isOnline = true
        await followed.load(["A", "B"])
        XCTAssertEqual(followed.state, .loaded)
        XCTAssertEqual(followed.members.map(\.id), ["A", "B"])
    }

    /// The refresh for a new Congress fails. "Try again" asks again, and does
    /// not pass the old seat for the new one.
    func testTryAgainAfterAFailedRefreshAsksAgain() async {
        var isOnline = true, seat = "7"
        let followed = FollowedMembers(sources: .init(people: { ids in
            guard isOnline else { throw URLError(.notConnectedToInternet) }
            return ids.map { person($0) }
        }, services: { _ in services([term("A", district: seat)]) }))
        await followed.load(["A"])
        XCTAssertEqual(followed.members.map { $0.partyAndSeat() }, ["Republican, Texas 7"])
        isOnline = false
        seat = "9"
        await followed.reload()
        XCTAssertEqual(followed.state, .failed)
        await followed.load(["A"])
        XCTAssertEqual(followed.state, .failed)
        isOnline = true
        await followed.load(["A"])
        XCTAssertEqual(followed.state, .loaded)
        XCTAssertEqual(followed.members.map { $0.partyAndSeat() }, ["Republican, Texas 9"])
    }

    /// The dates cannot be read this time. Everybody stays in the seat that was
    /// shown, and the next visit asks again.
    func testARefreshWithoutTheDatesKeepsTheSeats() async {
        var answer = services([term("REP", district: "7"), term("LEFT", 119, "senate", end: "2026-07-11", state: "SC")]), asked = 0
        let followed = FollowedMembers(sources: .init(people: { ids in ids.map { person($0, state: $0 == "LEFT" ? "SC" : "TX", district: "3") } },
                                                      services: { _ in asked += 1; return answer }))
        func lines() -> [String] { followed.members.map { $0.line(followed.services[$0.id]) } }
        await followed.load(["LEFT", "REP"])
        XCTAssertEqual(lines(), ["Former Senator, Republican, South Carolina", "House representative, Republican, Texas 7"])
        answer = MemberServices(unread: true)
        await followed.reload()
        XCTAssertEqual(lines(), ["Former Senator, Republican, South Carolina", "House representative, Republican, Texas 7"])
        XCTAssertEqual(followed.state, .failed)
        answer = services([term("REP", district: "9"), term("LEFT", 119, "senate", end: "2026-07-11", state: "SC")])
        await followed.load(["LEFT", "REP"])
        XCTAssertEqual(asked, 3)
        XCTAssertEqual(lines(), ["Former Senator, Republican, South Carolina", "House representative, Republican, Texas 9"])
        XCTAssertEqual(followed.state, .loaded)
    }

    /// The roster has the party of the last recorded vote.
    func testThePartyComesWithTheSeat() async {
        let followed = FollowedMembers(sources: .init(people: { ids in ids.map { person($0, state: "CA") } },
                                                      services: { _ in services([term("A", 119, "senate", state: "CA", party: "D")]) }))
        await followed.load(["A"])
        XCTAssertEqual(followed.members.map { $0.partyAndSeat() }, ["Democrat, California"])
    }

    /// The roster has nobody before their first recorded vote.
    func testSomebodyWhoIsNotInTheRosterIsNotLost() async {
        var isOnline = false
        let followed = FollowedMembers(sources: .init(people: { ids in ids.filter { $0 != "NEW" }.map { person($0) } }, services: { _ in MemberServices() }, newcomer: { id in
            guard isOnline else { throw URLError(.notConnectedToInternet) }
            return person(id, "senate")
        }))
        await followed.load(["A", "NEW"])
        XCTAssertEqual(followed.state, .failed, "nobody says that one is missing")
        XCTAssertEqual(followed.members.map(\.id), ["A"])
        isOnline = true
        await followed.load(["A", "NEW"])
        XCTAssertEqual(followed.state, .loaded)
        XCTAssertEqual(followed.members.map(\.id), ["A", "NEW"])
    }

    /// Congress.gov puts the newest party first for some people, and last for others.
    func testAMemberFromTheirOwnPageOnCongressGov() throws {
        func read(_ history: String) throws -> Politician? {
            let json = """
            {"bioguideId": "K000401", "directOrderName": "Kevin Kiley", "state": "California", "partyHistory": [\(history)],
             "terms": [{"chamber": "House of Representatives", "congress": 118, "startYear": 2023, "stateCode": "CA", "district": 3},
                       {"chamber": "House of Representatives", "congress": 119, "startYear": 2025, "stateCode": "CA", "district": 6}]}
            """
            return Politician(profile: try JSONDecoder().decode(MembersCongressProfile.self, from: Data(json.utf8)))
        }
        let old = #"{"partyName": "Republican", "startYear": 2023}"#, new = #"{"partyName": "Independent", "startYear": 2026}"#
        for history in ["\(old), \(new)", "\(new), \(old)"] {
            let member = try XCTUnwrap(read(history))
            XCTAssertEqual(member.name, "Kevin Kiley")
            XCTAssertEqual(member.partyAndSeat(), "Independent, California 6")
        }
    }

    /// Somebody is unfollowed while an older answer is still on its way.
    func testAnOlderAnswerBringsNobodyBack() async {
        let gate = Gate()
        let followed = FollowedMembers(sources: .init(people: { ids in
            if ids == ["A"] { await gate.wait() }
            return ids.map { person($0) }
        }, services: { _ in MemberServices() }))
        let older = Task { await followed.load(["A"]) }
        while gate.asked == 0 { await Task.yield() }
        await followed.load([])
        gate.open()
        await older.value
        XCTAssertTrue(followed.members.isEmpty)
        XCTAssertEqual(followed.state, .loaded)
    }

    /// The timer for a new Congress began to wait before somebody was unfollowed.
    func testWhatWaitedBringsNobodyBack() async {
        let followed = FollowedMembers(sources: .init(people: { ids in ids.map { person($0) } }, services: { _ in MemberServices() }))
        await followed.load(["A", "B"])
        let atNoon = { await followed.reload() }
        await followed.load(["A"])
        await atNoon()
        XCTAssertEqual(followed.members.map(\.id), ["A"])
        await followed.load([])
        await atNoon()
        XCTAssertTrue(followed.members.isEmpty)
        XCTAssertEqual(followed.state, .loaded)
    }

    /// Somebody else is unfollowed after the import has brought a new term, also while the list is being read again.
    func testUnfollowingSomebodyElseShowsTheNewSeat() async {
        var rows = [term("BACK", 118, "house", district: "5", end: "2025-01-03", state: "OK")]
        let gate = Gate()
        var isSlow = false
        let followed = FollowedMembers(sources: .init(people: { ids in
            if isSlow, ids.count == 2 { await gate.wait() }
            return ids.map { person($0, state: "OK") }
        }, services: { _ in services(rows) }))
        func line() -> String? { followed.members.first { $0.id == "BACK" }.map { $0.line(followed.services[$0.id]) } }
        await followed.load(["BACK", "OTHER"])
        XCTAssertEqual(line(), "Former House representative, Republican, Oklahoma")
        rows.append(term("BACK", 119, "senate", state: "OK"))
        isSlow = true
        let older = Task { await followed.reload() }
        while gate.asked == 0 { await Task.yield() }
        XCTAssertEqual(followed.members.count, 2, "the list stays while it is read again")
        await followed.load(["BACK"])
        XCTAssertEqual(line(), "Senator, Republican, Oklahoma")
        XCTAssertEqual(followed.state, .loaded)
        gate.open()
        await older.value
        XCTAssertEqual(followed.members.map(\.id), ["BACK"])
        XCTAssertEqual(line(), "Senator, Republican, Oklahoma")
    }

    /// Somebody comes back to Congress on January 3. The nightly import brings
    /// the new term, and the next visit shows it.
    func testAVisitReadsTheSeatsAgain() async {
        var rows = [term("BACK", 118, "house", district: "5", end: "2025-01-03", state: "OK")]
        let followed = FollowedMembers(sources: .init(people: { ids in ids.map { person($0, state: "OK") } }, services: { _ in services(rows) }))
        func line() -> String? { followed.members.first.map { $0.line(followed.services[$0.id]) } }
        await followed.load(["BACK"])
        XCTAssertEqual(line(), "Former House representative, Republican, Oklahoma")
        rows.append(term("BACK", 119, "senate", state: "OK"))
        await followed.load(["BACK"])
        XCTAssertEqual(line(), "Senator, Republican, Oklahoma")
        XCTAssertEqual(followed.state, .loaded)
    }

    func testEachStandsInTheirSeat() async {
        let rows = [term("LEFT", 119, "senate", end: "2026-07-11", state: "SC"), term("REP", district: "7")]
        let followed = FollowedMembers(sources: .init(people: { ids in ids.map { person($0, state: $0 == "LEFT" ? "SC" : "TX") } }, services: { _ in services(rows) }))
        await followed.load(["LEFT", "REP"])
        XCTAssertEqual(followed.members.map { $0.line(followed.services[$0.id]) }, ["Former Senator, Republican, South Carolina", "House representative, Republican, Texas 7"])
    }
}

/// A member's page, when a part of it cannot be read.
@MainActor
final class MemberPageTests: XCTestCase {
    private func vote(_ position: String, _ roll: String, _ day: String) -> BallotWatchAPI.VoteWithBill {
        .init(politicianID: "HERN", billID: nil, rollCallID: roll, positionRaw: position, votedAt: day, sourceURL: nil, bill: nil)
    }
    private func split(_ roll: String, yes: Int, no: Int) -> RollCallStats {
        .init(rollCallID: roll, demYea: 0, demNay: 0, repYea: yes, repNay: no, indYea: 0, indNay: 0)
    }
    private func profile(_ chamber: String, _ congress: Int, district: Int?) -> MembersCongressProfile {
        var last: [String: Any] = ["chamber": chamber, "congress": congress, "startYear": MembersCongress.startYear(congress)]
        last["district"] = district
        let json: [String: Any] = ["bioguideId": "HERN", "directOrderName": "Kevin Hern", "state": "Oklahoma", "currentMember": true, "terms": [last]]
        return try! JSONDecoder().decode(MembersCongressProfile.self, from: JSONSerialization.data(withJSONObject: json))
    }
    private func sources(_ terms: [MembersCongressTerm]?, profile: MembersCongressProfile? = nil, now: Date = december) -> MemberPageSources {
        MemberPageSources(profile: { _ in profile }, terms: { _ in terms }, votesSinceLeaving: { _ in [:] }, stats: { _ in nil }, votes: { _, _ in [] }, rollCalls: { _ in [] }, splits: { _ in [] },
                          bills: { _ in [] }, withoutFalseAbsences: { votes, _ in votes }, ideology: { _ in nil }, finance: { _, _ in throw URLError(.badURL) }, now: { now })
    }

    /// How the parties split cannot be read, so nobody can say that no vote went against the party.
    func testNoVoteAgainstThePartyOnlyWhenEveryVoteWasChecked() async {
        var isDown = true
        var from = sources([term("HERN", district: "1")])
        from.votes = { _, _ in [self.vote("Yea", "a", "2026-12-10"), self.vote("Nay", "b", "2026-12-11"), self.vote("Not Voting", "c", "2026-12-12")] }
        from.splits = { ids in
            if isDown { throw URLError(.timedOut) }
            return ids.map { self.split($0, yes: 200, no: 10) }
        }
        let model = PoliticianDetailModel(politician: person("HERN", state: "OK"), sources: from)
        await model.load()
        model.againstOnly = true
        XCTAssertTrue(model.visible.isEmpty)
        XCTAssertTrue(model.splitsUnread)
        XCTAssertNil(model.loyalty)
        isDown = false
        await model.loadVotes()
        XCTAssertFalse(model.splitsUnread)
        XCTAssertEqual(model.visible.map(\.vote.rollCallID), ["b"])
        XCTAssertEqual(model.loyalty, 50)
    }

    /// Whose campaign it is goes by the last day of somebody who has left.
    func testTheMoneyIsLookedUpAsOnTheLastDay() async {
        for (end, expected) in [(nil, nil), ("2026-12-01", "2026-12-01")] as [(String?, String?)] {
            var from = sources([term("HERN", district: "1", end: end, state: "OK")]), asked: [String?] = []
            from.finance = { _, leftOn in asked.append(leftOn); throw URLError(.badURL) }
            await PoliticianDetailModel(politician: person("HERN", state: "OK"), sources: from).load()
            XCTAssertEqual(asked, [expected])
        }
    }

    /// The split is there, without the counts of the member's own party.
    func testASplitWithoutTheirOwnPartyWasNotChecked() async {
        for (yes, no) in [(nil, nil), (0, 0), (1, nil), (nil, 4)] as [(Int?, Int?)] {
            var from = sources([term("HERN", district: "1")])
            from.votes = { _, _ in [self.vote("Nay", "a", "2026-12-10")] }
            from.splits = { ids in ids.map { .init(rollCallID: $0, demYea: 200, demNay: 5, repYea: yes, repNay: no, indYea: 0, indNay: 0) } }
            let model = PoliticianDetailModel(politician: person("HERN", state: "OK"), sources: from)
            await model.load()
            XCTAssertTrue(model.splitsUnread)
            XCTAssertNil(model.loyalty, "nobody can say how often")
        }
    }

    /// Somebody who had left is back at noon on January 3. Their votes and
    /// totals say so, not only their dates.
    func testANewCongressReadsTheWholePageAgain() async {
        var now = before
        var from = sources([term("HERN", 118, "senate", end: "2025-01-03", state: "OK")])
        from.now = { now }
        from.stats = { _ in
            MemberStats(politicianID: "HERN", congress: now == noon ? 120 : 118, totalVotes: now == noon ? 1 : 500, yeaCount: 1, nayCount: 0,
                        presentCount: 0, notVotingCount: 0, partyLoyaltyPct: 100)
        }
        from.votes = { _, congress in [congress == 120 ? self.vote("Yea", "new", "2027-01-03") : self.vote("Yea", "old", "2024-12-17")] }
        from.votesSinceLeaving = { left in now == noon ? left.mapValues { _ in "2027-01-03" } : [:] }
        let model = PoliticianDetailModel(politician: person("HERN", "senate", state: "OK"), sources: from)
        await model.load()
        XCTAssertEqual(model.standing, "Former U.S. Senator for Oklahoma")
        now = noon
        await model.reload()
        XCTAssertEqual(model.votes.map(\.vote.rollCallID), ["new"])
        XCTAssertEqual(model.count, 1)
        XCTAssertEqual(model.standing, "U.S. Senate, Oklahoma")
        XCTAssertTrue(model.described)
    }

    /// The same, while the newest totals are still of the Congress they left.
    /// The page shows those votes, and does not call them former.
    func testSomebodyWhoIsBackIsNotFormerWhileTheTotalsAreOld() async {
        var from = sources([term("HERN", 118, "senate", end: "2025-01-03", state: "OK")], now: noon)
        from.stats = { _ in
            MemberStats(politicianID: "HERN", congress: 118, totalVotes: 500, yeaCount: 1, nayCount: 0, presentCount: 0, notVotingCount: 0, partyLoyaltyPct: 100)
        }
        from.votes = { _, _ in [self.vote("Yea", "old", "2024-12-17")] }
        from.votesSinceLeaving = { left in left.mapValues { _ in "2027-01-03" } }
        let model = PoliticianDetailModel(politician: person("HERN", "senate", state: "OK"), sources: from)
        await model.load()
        XCTAssertEqual(model.congress, 118)
        XCTAssertEqual(model.votes.map(\.vote.rollCallID), ["old"])
        XCTAssertEqual(model.standing, "U.S. Senate, Oklahoma")
        XCTAssertEqual(model.serviceLine, "")
    }

    /// The page asks again while an answer is still on its way.
    func testAnOlderAnswerNeverReplacesANewerOne() async {
        let gate = Gate()
        var profiles = 0, records = 0
        var from = sources([term("HERN", 118, "senate", end: "2025-01-03", state: "OK")])
        from.profile = { _ in
            profiles += 1
            guard profiles == 1 else { return self.profile("Senate", 120, district: nil) }
            await gate.wait()
            return self.profile("House of Representatives", 119, district: 1)
        }
        from.votes = { _, _ in
            records += 1
            guard records == 1 else { return [self.vote("Yea", "new", "2026-12-20")] }
            await gate.wait()
            throw URLError(.timedOut)
        }
        let model = PoliticianDetailModel(politician: person("HERN", state: "OK"), sources: from)
        let first = Task { await model.load() }
        while gate.asked < 2 { await Task.yield() }
        await model.loadBio()
        await model.loadVotes()
        gate.open()
        await first.value
        XCTAssertEqual(model.profile?.currentTerm?.congress, 120)
        XCTAssertEqual(model.votes.map(\.vote.rollCallID), ["new"])
        XCTAssertNil(model.voteError)
        XCTAssertFalse(model.loading)
    }

    /// The dates say "left", the first look for later votes fails, and the second shows a new one.
    func testSomebodyWhoIsBackIsNotCalledFormerAfterATryAgain() async {
        let left = [term("HERN", 118, "senate", end: "2025-01-03", state: "OK")]
        var answer: [String: String]?
        var from = sources(left)
        from.votes = { _, _ in
            if answer == nil { throw URLError(.timedOut) }
            return []
        }
        from.votesSinceLeaving = { _ in
            guard let answer else { throw URLError(.timedOut) }
            return answer
        }
        let model = PoliticianDetailModel(politician: person("HERN", "senate", state: "OK"), sources: from)
        await model.load()
        XCTAssertNotNil(model.voteError)
        XCTAssertEqual(model.service.status, .unknown)
        XCTAssertEqual(model.serviceLine, "We could not check just now whether First HERN is in office.")
        XCTAssertTrue(model.described)
        XCTAssertEqual(model.standing, "U.S. Senate, Oklahoma")

        answer = ["HERN": "2026-12-17"]
        await model.reload()
        XCTAssertNil(model.voteError)
        XCTAssertEqual(model.service.status, .unknown)
        XCTAssertEqual(model.serviceLine, "")

        // Without a later vote they have left.
        answer = [:]
        await model.reload()
        XCTAssertEqual(model.service.status, .left)
        XCTAssertEqual(model.serviceLine, "Served from 2023 to January 3, 2025.")
        XCTAssertEqual(model.standing, "Former U.S. Senator for Oklahoma")
    }

    /// While nobody knows yet whether they have voted again, nobody reads "former" and then something else.
    func testNobodyIsCalledFormerBeforeTheVotesAreIn() async {
        let gate = Gate()
        var from = sources([term("HERN", 118, "senate", end: "2025-01-03", state: "OK")])
        from.votesSinceLeaving = { _ in await gate.wait(); return [:] }
        let model = PoliticianDetailModel(politician: person("HERN", "senate", state: "OK"), sources: from)
        let load = Task { await model.load() }
        for _ in 0..<500 where gate.asked == 0 { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertFalse(model.described)
        XCTAssertFalse(model.hasOffice)
        gate.open()
        await load.value
        XCTAssertTrue(model.described)
        XCTAssertEqual(model.service.status, .left)
    }

    func testThePageNamesTheSeatTheyHoldNow() async {
        let rows = [term("HERN", district: "1", end: "2026-11-30", state: "OK"),
                    MembersCongressTerm(bioguideID: "HERN", congress: 119, termStart: "2026-11-30", termEnd: nil, chamber: "senate", state: "OK", district: nil,
                                        party: "R", caucus: nil, source: "congress_legislators")]
        let model = PoliticianDetailModel(politician: person("HERN", state: "OK", district: "1"), sources: sources(rows, profile: profile("House of Representatives", 119, district: 1)))
        await model.load()
        XCTAssertEqual(model.member.chamber, .senate)
        XCTAssertEqual(model.standing, "Senator, Oklahoma")
        XCTAssertTrue(model.hasOffice)
    }

    /// The page was opened with the party of an old vote. The heading, and the
    /// party their votes are compared with, are those of the seat they hold.
    func testThePageHasThePartyOfTheSeat() async {
        var from = sources([term("HERN", district: "1", state: "OK", party: "D")])
        from.votes = { _, _ in (0..<50).map { self.vote("Yea", "r\($0)", "2026-12-10") } }
        from.splits = { ids in ids.map { .init(rollCallID: $0, demYea: 5, demNay: 200, repYea: 200, repNay: 5, indYea: 0, indNay: 0) } }
        let model = PoliticianDetailModel(politician: person("HERN", state: "OK"), sources: from)
        await model.load()
        XCTAssertEqual(model.member.party, .democrat)
        XCTAssertEqual(model.effectiveParty, .democrat)
        XCTAssertEqual(model.loyalty, 0)
        XCTAssertEqual([model.notable?.typical.count, model.notable?.atypical.count], [0, 6])
    }

    /// Nobody agrees with themselves "100%". The stored figure of an independent without a caucus did (Kevin Kiley, December 2026).
    func testAnIndependentWithoutACaucusIsComparedWithNobody() async {
        var from = sources([term("HERN", district: "1", state: "OK", party: "I")])
        from.votes = { _, _ in (0..<50).map { self.vote("Yea", "r\($0)", "2026-12-10") } }
        from.splits = { ids in ids.map { .init(rollCallID: $0, demYea: 5, demNay: 200, repYea: 200, repNay: 5, indYea: 1, indNay: 0) } }
        let fromVotes = PoliticianDetailModel(politician: person("HERN", state: "OK"), sources: from)
        await fromVotes.load()
        XCTAssertEqual(fromVotes.effectiveParty, .independent)
        XCTAssertNil(fromVotes.loyalty)
        XCTAssertEqual([fromVotes.notable?.typical.count ?? 0, fromVotes.notable?.atypical.count ?? 0], [0, 0])
        // Nothing is missing, so there is nothing to try again.
        fromVotes.againstOnly = true
        XCTAssertEqual([fromVotes.hasParty, fromVotes.splitsUnread, fromVotes.visible.isEmpty], [false, false, true])
        from.stats = { _ in MemberStats(politicianID: "HERN", congress: 119, totalVotes: 50, yeaCount: 50, nayCount: 0, presentCount: 0, notVotingCount: 0, partyLoyaltyPct: 100) }
        let fromTotals = PoliticianDetailModel(politician: person("HERN", state: "OK"), sources: from)
        await fromTotals.load()
        XCTAssertNil(fromTotals.loyalty)
        XCTAssertEqual(fromTotals.attendance, 100)
    }

    /// District lines belong to one Congress.
    func testNoOldDistrictWhileTheNewSeatIsNotConfirmed() async {
        let rows = [term("HERN", district: "1", end: nil, state: "OK")]
        let old = PoliticianDetailModel(politician: person("HERN", state: "OK", district: "1"),
                                        sources: sources(rows, profile: profile("House of Representatives", 119, district: 1), now: noon))
        await old.load()
        XCTAssertEqual(old.service.status, .unknown)
        XCTAssertEqual(old.standing, "U.S. House, Oklahoma")
        XCTAssertEqual(old.serviceLine, MemberService.newCongressNote(120))
        XCTAssertFalse(old.hasOffice)

        let new = PoliticianDetailModel(politician: person("HERN", state: "OK"), sources: sources([], profile: profile("House of Representatives", 120, district: 5), now: noon))
        await new.load()
        XCTAssertEqual(new.standing, "House representative, Oklahoma’s 5th District")
        XCTAssertTrue(new.hasOffice)
    }

    func testSaysWhenTheDatesCannotBeRead() async {
        let model = PoliticianDetailModel(politician: person("HERN", state: "OK"), sources: sources(nil, profile: profile("House of Representatives", 119, district: 1)))
        await model.load()
        XCTAssertEqual(model.serviceLine, "We could not check just now whether Kevin Hern is in office.")
        XCTAssertEqual(model.standing, "House representative, Oklahoma’s 1st District")
    }
}

/// Who serves, for many at once.
final class MemberServicesTests: XCTestCase {
    private let rows = [term("LEFT", 119, "senate", end: "2026-07-11"), term("BACK", 118, "senate", end: "2025-01-03"), term("HERE", district: "7")]

    func testALaterVoteSpeaksAgainstTheDates() async {
        var asked: Set<String> = []
        let found = await MemberServices.reckon(rows, now: december) { left in
            asked = Set(left.keys)
            return ["BACK": "2026-12-17"]
        }
        XCTAssertEqual(asked, ["LEFT", "BACK"])
        XCTAssertFalse(found.unread)
        XCTAssertEqual([found["LEFT"]?.status, found["BACK"]?.status, found["HERE"]?.status], [.left, .unknown, .serving])
    }

    func testWithoutTheVotesNobodyHasLeft() async {
        var tries = 0
        let found = await MemberServices.reckon(rows, now: december) { _ in tries += 1; throw URLError(.timedOut) }
        XCTAssertEqual(tries, 2)
        XCTAssertTrue(found.unread)
        XCTAssertNil(found["LEFT"])
        XCTAssertEqual(found["HERE"]?.status, .serving)
    }

    func testAMonthAfterTheLastDay() {
        XCTAssertEqual(MemberService.monthAfter("2026-07-11"), "2026-08-11")
        XCTAssertEqual(MemberService.monthAfter("2026-12-15"), "2027-01-15")
    }
}
