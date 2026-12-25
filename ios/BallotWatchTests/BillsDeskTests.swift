import XCTest
@testable import BallotWatch

/// The Bills tab's browse list reads Congress.gov first and the database copy
/// when Congress.gov is slow. Leaving the tab mid-load cancels the load; that
/// used to strand the tab on "Failed to load bills: cancelled".
@MainActor
final class BillsDeskModelTests: XCTestCase {

    private final class Calls {
        var live = 0
        var archive = 0
    }

    private func dbBill(_ id: String) -> Bill {
        Bill(
            id: id, title: "Clean Water Restoration Act", introducedAt: "2026-12-03",
            summary: nil, crsSummary: nil, policyArea: nil, sourceURL: nil,
            sponsorBioguideID: nil, sponsorName: nil, sponsorParty: nil,
            sponsorState: nil, legislativeStage: nil
        )
    }

    private func liveBill(_ number: Int) throws -> BillsCongressGov.ListBill {
        let json = """
        {"congress": 119, "type": "HR", "number": "\(number)",
         "title": "Clean Water Restoration Act", "introducedDate": "2026-12-03",
         "latestAction": {"actionDate": "2026-12-04", "text": "Referred to the Committee on Energy and Commerce."}}
        """
        return try JSONDecoder().decode(BillsCongressGov.ListBill.self, from: Data(json.utf8))
    }

    /// Congress.gov timing out is the case the database copy exists for: the
    /// tab shows it, with no error.
    func testSlowLiveListShowsTheDatabaseCopy() async {
        let calls = Calls()
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in calls.live += 1; throw URLError(.timedOut) },
            sponsors: { _ in [] },
            archive: { congress, _, _, _ in
                calls.archive += 1
                XCTAssertEqual(congress, BillsFormat.congressMax)
                return [self.dbBill("119-hr-1")]
            }
        ))

        await model.loadIfNeeded()

        XCTAssertEqual(calls.live, 1)
        XCTAssertEqual(calls.archive, 1)
        XCTAssertNil(model.error)
        XCTAssertFalse(model.isLoading)
        XCTAssertEqual(model.items.map(\.id), ["119-hr-1"])

        // Coming back to the tab does not load a finished list again.
        await model.loadIfNeeded()

        XCTAssertEqual(calls.live, 1)
        XCTAssertEqual(calls.archive, 1)
    }

    /// Switching tabs cancels the tab's task. That is not an error, not a
    /// reason to fall back to the database, and not a reason to skip
    /// Congress.gov next time; the tab loads again when it reappears.
    func testCancelledLoadIsNotAnErrorAndLoadsAgainOnReturn() async throws {
        let calls = Calls()
        let bill = try liveBill(5)
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in
                calls.live += 1
                // The first time, Congress.gov is still answering when the
                // reader leaves the tab. URLSession reports that as
                // URLError(.cancelled), not CancellationError.
                if calls.live == 1 {
                    do { try await Task.sleep(for: .seconds(30)) } catch { throw URLError(.cancelled) }
                }
                return [bill]
            },
            sponsors: { _ in [] },
            // A cancelled task fails this read at once, the way PostgREST does.
            archive: { _, _, _, _ in
                calls.archive += 1
                if Task.isCancelled { throw PostgRESTError.transport(URLError(.cancelled)) }
                return []
            }
        ))

        let tab = Task { await model.loadIfNeeded() }
        tab.cancel()
        await tab.value

        XCTAssertNil(model.error, "A cancelled load must not show \"Failed to load bills: cancelled\"")
        XCTAssertTrue(model.isLoading, "The spinner stays until the tab reappears and loads")
        XCTAssertTrue(model.items.isEmpty)
        XCTAssertEqual(calls.archive, 0)

        await model.loadIfNeeded()

        XCTAssertEqual(calls.live, 2, "The live list is tried again: a cancel is not a Congress.gov failure")
        XCTAssertNil(model.error)
        XCTAssertFalse(model.isLoading)
        XCTAssertEqual(model.items.map(\.id), ["119-hr-5"])
    }

    /// Congress.gov timed out and the database copy is loading when the reader
    /// leaves the tab. PostgREST reports that cancel as a transport error; it
    /// is still not an error to show, and the tab loads again on return.
    func testLeavingTheTabDuringTheDatabaseFallbackLoadsAgainOnReturn() async {
        let calls = Calls()
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in calls.live += 1; throw URLError(.timedOut) },
            sponsors: { _ in [] },
            archive: { _, _, _, _ in
                calls.archive += 1
                if calls.archive == 1 {
                    do { try await Task.sleep(for: .seconds(30)) } catch {
                        throw PostgRESTError.transport(URLError(.cancelled))
                    }
                }
                return [self.dbBill("119-hr-3")]
            }
        ))

        let tab = Task { await model.loadIfNeeded() }
        // Wait until the database read has started, then leave the tab.
        for _ in 0..<1000 where calls.archive == 0 { await Task.yield() }
        XCTAssertEqual(calls.archive, 1)
        tab.cancel()
        await tab.value

        XCTAssertNil(model.error, "A cancelled database read must not show \"Failed to load bills: cancelled\"")
        XCTAssertTrue(model.isLoading)
        XCTAssertTrue(model.items.isEmpty)

        await model.loadIfNeeded()

        // Congress.gov just timed out, so the cooldown sends this load straight
        // to the database copy.
        XCTAssertEqual(calls.live, 1)
        XCTAssertNil(model.error)
        XCTAssertFalse(model.isLoading)
        XCTAssertEqual(model.items.map(\.id), ["119-hr-3"])
    }

    /// Leaving the tab while the sponsor bylines load is a cancel too: the
    /// list is not kept without bylines, and the tab loads again on return.
    func testCancelDuringSponsorReadLoadsAgainOnReturn() async throws {
        let calls = Calls()
        let bill = try liveBill(5)
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in calls.live += 1; return [bill] },
            sponsors: { _ in try Task.checkCancellation(); return [] },
            archive: { _, _, _, _ in calls.archive += 1; return [] }
        ))

        let tab = Task { await model.loadIfNeeded() }
        tab.cancel()
        await tab.value

        XCTAssertTrue(model.items.isEmpty)
        XCTAssertTrue(model.isLoading)
        XCTAssertNil(model.error)
        XCTAssertEqual(calls.archive, 0)

        await model.loadIfNeeded()

        XCTAssertEqual(calls.live, 2)
        XCTAssertEqual(model.items.map(\.id), ["119-hr-5"])
        XCTAssertFalse(model.isLoading)
    }

    /// Pull to refresh swaps the list for the spinner, and SwiftUI cancels a
    /// `.refreshable` action whose view goes away. The reload still finishes.
    func testRefreshFinishesWhenItsTaskIsCancelled() async throws {
        let calls = Calls()
        let first = try liveBill(5)
        let second = try liveBill(6)
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in
                calls.live += 1
                try Task.checkCancellation()
                return calls.live == 1 ? [first] : [second]
            },
            sponsors: { _ in [] },
            archive: { _, _, _, _ in calls.archive += 1; try Task.checkCancellation(); return [] }
        ))
        await model.loadIfNeeded()
        XCTAssertEqual(model.items.map(\.id), ["119-hr-5"])

        let pull = Task { await model.refresh() }
        pull.cancel()
        await pull.value

        XCTAssertEqual(model.items.map(\.id), ["119-hr-6"])
        XCTAssertNil(model.error)
        XCTAssertFalse(model.isLoading)
    }

    /// A URLError.cancelled that does not come from a cancelled task (a
    /// cancelled sign-in challenge on public Wi-Fi) is a failure like any
    /// other: the database copy shows.
    func testCancelledURLErrorOutsideACancelledTaskShowsTheDatabaseCopy() async {
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in throw URLError(.cancelled) },
            sponsors: { _ in [] },
            archive: { _, _, _, _ in [self.dbBill("119-hr-2")] }
        ))

        await model.loadIfNeeded()

        XCTAssertNil(model.error)
        XCTAssertFalse(model.isLoading)
        XCTAssertEqual(model.items.map(\.id), ["119-hr-2"])
    }

    /// When the database copy fails too, the reader still gets the error and
    /// its Try Again button.
    func testFailureOfBothSourcesStillShowsTheError() async {
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in throw URLError(.timedOut) },
            sponsors: { _ in [] },
            archive: { _, _, _, _ in throw URLError(.notConnectedToInternet) }
        ))

        await model.loadIfNeeded()

        XCTAssertNotNil(model.error)
        XCTAssertTrue(model.error?.hasPrefix("Failed to load bills") ?? false)
        XCTAssertFalse(model.isLoading)
    }

    /// Typing on while a search is in flight cancels it. PostgREST reports
    /// that cancel as a transport error, which used to show "Search failed:
    /// cancelled" until the newer search came back.
    func testANewerKeystrokeCancelsTheSearchWithoutAnError() async {
        final class Searches { var started: [String] = []; var cancelled = false }
        let searches = Searches()
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in [] },
            sponsors: { _ in [] },
            archive: { _, _, _, _ in [] },
            search: { query, _, _, _, _ in
                searches.started.append(query)
                if query == "wa" {
                    do { try await Task.sleep(for: .seconds(30)) } catch {
                        searches.cancelled = true
                        throw PostgRESTError.transport(URLError(.cancelled))
                    }
                }
                try await Task.sleep(for: .milliseconds(100))
                return [self.dbBill("119-hr-7")]
            }
        ))

        model.query = "wa"
        for _ in 0..<200 where searches.started.isEmpty { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertEqual(searches.started, ["wa"])

        model.query = "water"
        for _ in 0..<200 where !searches.cancelled { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertTrue(searches.cancelled)
        // The cancelled search's catch runs well before the newer search's
        // 300 ms debounce and 100 ms read are done.
        try? await Task.sleep(for: .milliseconds(50))
        XCTAssertNil(model.error, "A cancelled search must not show \"Search failed\"")

        for _ in 0..<200 where model.items.isEmpty { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertEqual(searches.started, ["wa", "water"])
        XCTAssertEqual(model.items.map(\.id), ["119-hr-7"])
        XCTAssertNil(model.error)
        XCTAssertFalse(model.isSearching)
    }

    /// In the first hours of a new Congress neither source lists a bill: the
    /// tab opens on the previous Congress instead of an empty list.
    func testAnEmptyNewCongressOpensOnThePreviousOne() async {
        let previous = BillsFormat.congressMax - 1
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in [] },
            sponsors: { _ in [] },
            archive: { congress, _, _, _ in congress == previous ? [self.dbBill("119-hr-7")] : [] }
        ))

        await model.loadIfNeeded()

        XCTAssertEqual(model.congress, previous)
        XCTAssertEqual(model.items.map(\.id), ["119-hr-7"])
        XCTAssertFalse(model.isLoading)
        XCTAssertNil(model.error)
    }

    /// The live list arrives in the order Congress.gov last touched each page.
    /// The bill where something happened last comes first all the same, however
    /// deep it stands, and the next page starts after everything that was read.
    func testTheLatestActionLeadsHoweverDeepItStands() async throws {
        func bill(_ number: Int, _ acted: String) throws -> BillsCongressGov.ListBill {
            let json = #"{"congress": 119, "type": "HR", "number": "\#(number)", "title": "Bill \#(number) Act", "latestAction": {"actionDate": "\#(acted)", "text": "x"}}"#
            return try JSONDecoder().decode(BillsCongressGov.ListBill.self, from: Data(json.utf8))
        }
        let first = try (1...BillsDeskModel.liveLimit).map { try bill($0, $0 == 349 ? "2026-12-24" : "2025-12-02") }
        var asked: [[Int]] = []
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, limit, offset in
                asked.append([limit, offset])
                return offset == 0 ? first : []
            },
            sponsors: { _ in [] },
            archive: { _, _, _, _ in [] }
        ))

        await model.loadIfNeeded()
        XCTAssertEqual(model.displayedItems.first?.id, "119-hr-349")
        XCTAssertTrue(model.hasMore)

        await model.fetchBills(reset: false)
        XCTAssertEqual(asked, [[500, 0], [500, 500]])
        XCTAssertFalse(model.hasMore)
    }

    /// Typing does not cancel a pull to refresh's search. When it fails
    /// after a newer search has taken over, the newer search owns the screen.
    func testAnOlderRefreshFailingLeavesTheNewerSearch() async {
        final class Searches { var started: [String] = []; var refreshFailed = false }
        let searches = Searches()
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in [] },
            sponsors: { _ in [] },
            archive: { _, _, _, _ in [] },
            search: { query, _, _, _, _ in
                searches.started.append(query)
                if searches.started.count == 2 {
                    // The refresh's search: fails inside the newer search's debounce.
                    try? await Task.sleep(for: .milliseconds(100))
                    searches.refreshFailed = true
                    throw PostgRESTError.transport(URLError(.timedOut))
                }
                return [self.dbBill(query == "water" ? "119-hr-7" : "119-hr-8")]
            }
        ))
        model.query = "water"
        for _ in 0..<200 where model.items.isEmpty { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertEqual(model.items.map(\.id), ["119-hr-7"])

        let pull = Task { await model.refresh() }
        for _ in 0..<200 where searches.started.count < 2 { try? await Task.sleep(for: .milliseconds(10)) }
        model.query = "water act"
        for _ in 0..<200 where !searches.refreshFailed { try? await Task.sleep(for: .milliseconds(10)) }
        try? await Task.sleep(for: .milliseconds(30))
        XCTAssertNil(model.error, "The superseded refresh must not show \"Search failed\"")
        XCTAssertTrue(model.isSearching, "The newer search is still running")

        await pull.value
        for _ in 0..<200 where model.items.map(\.id) != ["119-hr-8"] { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertEqual(searches.started, ["water", "water", "water act"])
        XCTAssertEqual(model.items.map(\.id), ["119-hr-8"])
        XCTAssertNil(model.error)
        XCTAssertFalse(model.isSearching)
    }

    /// Pull to refresh while searching: a cancelled refresh gesture still
    /// finishes the search instead of leaving "searching..." up.
    func testRefreshingASearchFinishesWhenItsTaskIsCancelled() async {
        final class Count { var n = 0 }
        let count = Count()
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in [] },
            sponsors: { _ in [] },
            archive: { _, _, _, _ in [] },
            search: { _, _, _, _, _ in
                count.n += 1
                try Task.checkCancellation()
                return [self.dbBill(count.n == 1 ? "119-hr-7" : "119-hr-8")]
            }
        ))
        model.query = "water"
        for _ in 0..<200 where model.items.isEmpty { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertEqual(model.items.map(\.id), ["119-hr-7"])

        let pull = Task { await model.refresh() }
        pull.cancel()
        await pull.value

        XCTAssertEqual(model.items.map(\.id), ["119-hr-8"])
        XCTAssertFalse(model.isSearching)
        XCTAssertNil(model.error)
    }
}

/// The Bills tab waits `listTimeout` for the first page of Congress.gov's
/// live list, then shows the database copy. "Load more" pages and every
/// other Congress.gov request keep `requestTimeout`.
final class BillsCongressGovTimeoutTests: XCTestCase {

    /// Answers proxy requests with an empty list and records each request's
    /// timeout by URL path and offset.
    private final class RecordingProtocol: URLProtocol {
        static var timeouts: [String: TimeInterval] = [:]

        static func key(_ url: URL?) -> String? {
            guard let url, url.path.contains("/api/proxy/congress/") else { return nil }
            let path = url.path.components(separatedBy: "/api/proxy/congress/").last ?? ""
            let offset = URLComponents(url: url, resolvingAgainstBaseURL: false)?
                .queryItems?.first { $0.name == "offset" }?.value
            return offset.map { "\(path)?offset=\($0)" } ?? path
        }

        override class func canInit(with request: URLRequest) -> Bool { key(request.url) != nil }
        override class func canonicalRequest(for request: URLRequest) -> URLRequest { request }

        override func startLoading() {
            if let key = Self.key(request.url) { Self.timeouts[key] = request.timeoutInterval }
            let response = HTTPURLResponse(
                url: request.url!, statusCode: 200, httpVersion: nil,
                headerFields: ["Content-Type": "application/json"]
            )!
            client?.urlProtocol(self, didReceive: response, cacheStoragePolicy: .notAllowed)
            client?.urlProtocol(self, didLoad: Data(#"{"bills": [], "bill": null}"#.utf8))
            client?.urlProtocolDidFinishLoading(self)
        }

        override func stopLoading() {}
    }

    override func setUp() {
        super.setUp()
        RecordingProtocol.timeouts = [:]
        URLProtocol.registerClass(RecordingProtocol.self)
    }

    override func tearDown() {
        URLProtocol.unregisterClass(RecordingProtocol.self)
        super.tearDown()
    }

    func testFirstPageGetsTheShortBudgetAndEverythingElseTheFullTimeout() async throws {
        XCTAssertLessThan(BillsCongressGov.listTimeout, BillsCongressGov.requestTimeout)

        _ = try await BillsCongressGov.list(congress: 119, type: nil, limit: 20, offset: 0)
        _ = try await BillsCongressGov.list(congress: 119, type: nil, limit: 20, offset: 20)
        _ = try await BillsCongressGov.detail(try XCTUnwrap(BillKey(id: "119-hr-1")))

        XCTAssertEqual(RecordingProtocol.timeouts["bill/119?offset=0"], BillsCongressGov.listTimeout)
        XCTAssertEqual(RecordingProtocol.timeouts["bill/119?offset=20"], BillsCongressGov.requestTimeout)
        XCTAssertEqual(RecordingProtocol.timeouts["bill/119/hr/1"], BillsCongressGov.requestTimeout)
    }

    /// Congress.gov gives 250 at a time. All parts of the first page are part
    /// of the first load, so none may take longer than it.
    func testALongFirstPageComesInParts() async throws {
        _ = try await BillsCongressGov.list(congress: 118, type: nil, limit: BillsDeskModel.liveLimit, offset: 0)

        XCTAssertEqual(RecordingProtocol.timeouts, ["bill/118?offset=0": BillsCongressGov.listTimeout, "bill/118?offset=250": BillsCongressGov.listTimeout])
    }
}
