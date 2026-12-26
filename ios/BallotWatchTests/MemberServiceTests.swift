import XCTest
@testable import BallotWatch

/// Who serves, since when and until when: the same cases as the website's own
/// rule (test/shared/memberService.test.js). The app shows no Congress history,
/// so it leaves out the time each row covers.
final class MemberServiceTests: XCTestCase {
    private struct Case {
        let name: String
        let now: Date
        let rows: [MembersCongressTerm]
        let expect: [String: Any]
    }

    private static let cases: [Case] = {
        let url = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
            .appendingPathComponent("../../test/fixtures/memberService.json").standardized
        let file = try! JSONSerialization.jsonObject(with: Data(contentsOf: url)) as! [String: Any]
        return (file["cases"] as! [[String: Any]]).map { item in
            let rows = (item["rows"] as! [[String: Any]]).map { $0.merging(["bioguide_id": "X000001"]) { own, _ in own } }
            return Case(name: item["name"] as! String,
                        now: ISO8601DateFormatter().date(from: item["now"] as! String)!,
                        rows: try! JSONDecoder().decode([MembersCongressTerm].self, from: JSONSerialization.data(withJSONObject: rows)),
                        expect: item["expect"] as! [String: Any])
        }
    }()

    /// The service of a member the website's cases name, as of December 25, 2026.
    private func service(_ name: String) -> MemberService {
        let found = Self.cases.first { $0.name.hasPrefix(name) }!
        return MemberService(found.rows, now: found.now)
    }

    func testEveryCaseOfTheWebsite() {
        XCTAssertGreaterThan(Self.cases.count, 20)
        for item in Self.cases {
            for rows in [item.rows, item.rows.reversed()] {
                let service = MemberService(rows, now: item.now)
                XCTAssertEqual(service.status.rawValue, item.expect["status"] as? String, item.name)
                XCTAssertEqual(service.since, item.expect["since"] as? String, item.name)
                XCTAssertEqual(service.until, item.expect["until"] as? String, item.name)
                XCTAssertEqual(service.earlier.map { [$0.start, $0.end] },
                               (item.expect["earlier"] as? [[String: String]])?.map { [$0["start"], $0["end"]] }, item.name)
                XCTAssertEqual(service.years, item.expect["years"] as? Int, item.name)
                XCTAssertEqual(service.seat?.congress, (item.expect["seat"] as? [Any])?.first as? Int, item.name)
                XCTAssertEqual(service.seat?.chamber, (item.expect["seat"] as? [Any])?.last as? String, item.name)
                XCTAssertEqual(service.awaiting, item.expect["awaiting"] as? Int, item.name)
                XCTAssertEqual(service.sentence, item.expect["sentence"] as? String, item.name)
            }
        }
    }

    func testTheLineUnderTheNameOfSomebodyWhoLeft() {
        func line(_ chamber: String, _ code: String, _ district: String?, _ state: String) -> String {
            MembersSeats.former(MembersCongressTerm(
                bioguideID: "X000001", congress: 119, termStart: nil, termEnd: nil, chamber: chamber,
                state: code, district: district, party: nil, caucus: nil, source: nil
            ), state: state)
        }
        XCTAssertEqual(line("senate", "SC", nil, "South Carolina"), "Former U.S. Senator for South Carolina")
        XCTAssertEqual(line("house", "CA", "11", "California"), "Former U.S. Representative for California’s 11th District")
        XCTAssertEqual(line("house", "AK", "0", "Alaska"), "Former U.S. Representative for Alaska")
        XCTAssertEqual(line("house", "DC", "0", "District of Columbia"), "Former U.S. Delegate for the District of Columbia")
        XCTAssertEqual(line("house", "VI", "0", "Virgin Islands"), "Former U.S. Delegate for the Virgin Islands")
        XCTAssertEqual(line("house", "PR", "0", "Puerto Rico"), "Former U.S. Resident Commissioner for Puerto Rico")
    }

    func testTheTitleOnACard() {
        func role(_ chamber: String, _ state: String, _ status: MemberService.Status) -> String {
            MembersSeats.role(.init(id: "X", name: "X", chamberRaw: chamber, state: state, district: nil, partyRaw: "D", photoURL: nil), status)
        }
        XCTAssertEqual(role("senate", "SC", .left), "Former Senator")
        XCTAssertEqual(role("senate", "SC", .unknown), "U.S. Senate")
        XCTAssertEqual(role("house", "DC", .serving), "Delegate")
        XCTAssertEqual(role("house", "PR", .left), "Former Resident Commissioner")
        XCTAssertEqual(role("house", "TX", .unknown), "U.S. House")
    }

    // MARK: Who a lookup and the Members tab may offer

    private func listed(_ ids: [String]) throws -> [CongressAPI.MemberSummary] {
        try JSONDecoder().decode([CongressAPI.MemberSummary].self,
                                 from: JSONSerialization.data(withJSONObject: ids.map { ["bioguideId": $0, "name": $0] }))
    }

    func testNobodyWhoLeftStaysOnTheList() throws {
        let services = ["GRAHAM": service("Lindsey Graham"), "BROWN": service("Sherrod Brown"), "GAETZ": service("Matt Gaetz")]
        let list = try listed(["GRAHAM", "BROWN", "OTHER"])
        XCTAssertEqual(CongressAPI.putRight(list, congress: 119, isFull: true, services: services).map(\.bioguideID), ["BROWN", "OTHER"])
        // Our dates cannot be read: Congress.gov's list stands as it is.
        XCTAssertEqual(CongressAPI.putRight(list, congress: 119, isFull: true, services: [:]).map(\.bioguideID), ["GRAHAM", "BROWN", "OTHER"])
        // Somebody who left the last Congress and is listed in this one came back.
        XCTAssertEqual(CongressAPI.putRight(list, congress: 120, isFull: true, services: services).map(\.bioguideID), ["GRAHAM", "BROWN", "OTHER"])
    }

    /// Kevin Hern, a senator since November 30, 2026, still listed in the House.
    func testEverybodyStandsWithTheSeatTheyHoldNow() throws {
        func listed(_ id: String, _ chamber: String, _ district: Int?) throws -> CongressAPI.MemberSummary {
            var json: [String: Any] = ["bioguideId": id, "name": id, "state": "Oklahoma", "terms": ["item": [["chamber": chamber, "startYear": 2025]]]]
            json["district"] = district
            return try JSONDecoder().decode(CongressAPI.MemberSummary.self, from: JSONSerialization.data(withJSONObject: json))
        }
        let services = ["HERN": service("Kevin Hern"), "TITUS": service("Dina Titus")]
        let list = CongressAPI.putRight([try listed("HERN", "House of Representatives", 1), try listed("TITUS", "House of Representatives", 3), try listed("OTHER", "House of Representatives", 2)],
                                        congress: 119, isFull: true, services: services)
        XCTAssertEqual(list.map(\.chamber), [.senate, .house, .house])
        XCTAssertEqual(list.map(\.district), [nil, 1, 2])
        // Somebody already listed in their seat stays as Congress.gov has them.
        let right = try listed("TITUS", "House of Representatives", 1)
        XCTAssertEqual(CongressAPI.putRight([right], congress: 119, isFull: true, services: services), [right])
    }

    func testNobodyIsFormerWhoHasVotedSinceTheyLeft() throws {
        let rows = try XCTUnwrap(Self.cases.first { $0.name.hasPrefix("Lindsey Graham") }).rows
        let now = date("2026-12-25T15:00:00Z")
        XCTAssertEqual(MemberService(rows, now: now).status, .left)
        XCTAssertEqual(MemberService(rows, now: now, lastVote: "2026-07-10").status, .left)
        XCTAssertEqual(MemberService(rows, now: now, lastVote: "2026-08-11").status, .left)
        XCTAssertEqual(MemberService(rows, now: now, lastVote: "2026-08-12").status, .unknown)
        XCTAssertEqual(MemberService(rows, now: now, lastVote: "2026-12-12").sentence, "")
    }

    func testAListThatIsStillBeingFilledGetsTheMembersWeKnowToServe() throws {
        let services = ["GRAHAM": service("Lindsey Graham"), "BROWN": service("Sherrod Brown"),
                        "TITUS": service("Dina Titus"), "GAETZ": service("Matt Gaetz")]
        let list = CongressAPI.putRight(try listed(["OTHER"]), congress: 120, isFull: false, services: services)
        XCTAssertEqual(Set(list.map(\.bioguideID)), ["OTHER", "BROWN", "TITUS"])
        XCTAssertEqual(list.first { $0.bioguideID == "TITUS" }?.district, 1)
        XCTAssertNil(list.first { $0.bioguideID == "BROWN" }?.district)
        // A full list is Congress.gov's to judge: whoever it dropped stays away.
        XCTAssertEqual(CongressAPI.putRight(try listed(["OTHER"]), congress: 120, isFull: true, services: services).map(\.bioguideID), ["OTHER"])
    }

    /// Congress.gov does not answer. For a Congress with no members yet that is
    /// common: it took 5 to 15 seconds, or failed, on December 25, 2026.
    private final class SilentCongress: URLProtocol {
        override class func canInit(with request: URLRequest) -> Bool { request.url?.path.contains("/member/congress/") == true }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }
        override func startLoading() {
            client?.urlProtocol(self, didReceive: HTTPURLResponse(url: request.url!, statusCode: 504, httpVersion: nil, headerFields: nil)!, cacheStoragePolicy: .notAllowed)
            client?.urlProtocolDidFinishLoading(self)
        }
        override func stopLoading() {}
    }

    private func date(_ iso: String) -> Date { ISO8601DateFormatter().date(from: iso)! }

    func testALookupInANewCongressGoesOnWithoutCongressGov() async throws {
        URLProtocol.registerClass(SilentCongress.self)
        defer { URLProtocol.unregisterClass(SilentCongress.self) }
        let found = try await CongressAPI.members(state: "NV", now: date("2027-01-03T17:30:00Z"))
        XCTAssertEqual(found.congress, 120)
        XCTAssertTrue(found.members.isEmpty)
        XCTAssertFalse(found.isFull, "so our own dates are asked, and the note is shown")
        // At any other time it says that it failed.
        for day in ["2026-12-25T15:00:00Z", "2027-06-01T15:00:00Z"] {
            do {
                _ = try await CongressAPI.members(state: "NV", now: date(day))
                XCTFail("no error on \(day)")
            } catch {}
        }
    }

    func testANewCongressIsNewForSixtyDays() {
        XCTAssertFalse(CongressAPI.isNew(at: date("2027-01-03T16:59:59Z")))
        XCTAssertTrue(CongressAPI.isNew(at: date("2027-01-03T17:00:00Z")))
        XCTAssertTrue(CongressAPI.isNew(at: date("2027-03-04T16:00:00Z")))
        XCTAssertFalse(CongressAPI.isNew(at: date("2027-03-04T18:00:00Z")))
    }
}
