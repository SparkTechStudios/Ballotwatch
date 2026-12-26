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

    /// The new Congress has no bill yet, and the reader leaves the tab while
    /// the one before it is being read.
    func testLeavingDuringTheCongressBeforeLoadsAgainOnReturn() async {
        let calls = Calls()
        let previous = BillsFormat.congressMax - 1
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in [] },
            sponsors: { _ in [] },
            archive: { congress, _, _, _ in
                guard congress == previous else { return [] }
                calls.archive += 1
                if calls.archive == 1 {
                    do { try await Task.sleep(for: .seconds(30)) } catch { throw PostgRESTError.transport(URLError(.cancelled)) }
                }
                return [self.dbBill("118-hr-7")]
            }
        ))
        let tab = Task { await model.loadIfNeeded() }
        for _ in 0..<1000 where calls.archive == 0 { await Task.yield() }
        XCTAssertEqual(calls.archive, 1)
        tab.cancel()
        await tab.value

        await model.loadIfNeeded()
        XCTAssertEqual(calls.archive, 2)
        XCTAssertEqual(model.items.map(\.id), ["118-hr-7"])
        XCTAssertFalse(model.isLoading)
    }

    /// The first list is slow, and the reader pulls to refresh. It comes in last.
    func testAnOlderListDoesNotReplaceTheNewerOne() async throws {
        let gate = Gate(), old = try liveBill(5), new = try liveBill(6)
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in
                guard gate.asked == 0 else { return [new] }
                await gate.wait()
                return [old]
            },
            sponsors: { _ in [] }, archive: { _, _, _, _ in [] }
        ))
        let tab = Task { await model.loadIfNeeded() }
        while gate.asked == 0 { await Task.yield() }
        await model.refresh()
        XCTAssertEqual(model.items.map(\.id), ["119-hr-6"])
        gate.open()
        await tab.value
        XCTAssertEqual(model.items.map(\.id), ["119-hr-6"])
        XCTAssertFalse(model.isLoading)
    }

    /// The list is still on its way when a search has its answer, and then fails.
    func testAnOldFailureDoesNotCoverASearch() async {
        let gate = Gate()
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in await gate.wait(); throw URLError(.timedOut) },
            sponsors: { _ in [] },
            archive: { _, _, _, _ in throw URLError(.notConnectedToInternet) },
            search: { _, _, _, _, _ in [self.dbBill("119-hr-1")] }
        ))
        let tab = Task { await model.loadIfNeeded() }
        while gate.asked == 0 { await Task.yield() }
        model.query = "H.R. 1"
        await settled(model)
        XCTAssertFalse(model.isLoading, "the list that is on its way hides the answer")
        gate.open()
        await tab.value
        XCTAssertNil(model.error)
        XCTAssertEqual(model.items.map(\.id), ["119-hr-1"])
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
        // The next page begins a little before the end of the last one.
        XCTAssertEqual(asked, [[500, 0], [500, 480]])
        XCTAssertFalse(model.hasMore)
    }

    /// Congress.gov puts a bill at the front whenever it updates it, and the
    /// rest moves by one. The answers for two pages can be of different ages.
    func testNoBillIsLostOrDoubledWhenTheListMoves() async throws {
        let old = try (1...900).map(liveBill), new = [old[889]] + old[..<889] + old[890...]
        for (first, then) in [(new, old), (old, new)] {
            let model = BillsDeskModel(sources: .init(
                liveList: { _, _, limit, offset in Array((offset == 0 ? first : then).dropFirst(offset).prefix(limit)) },
                sponsors: { _ in [] }, archive: { _, _, _, _ in [] }
            ))
            await model.loadIfNeeded()
            for _ in 0..<5 where model.hasMore { await model.loadMore() }
            XCTAssertFalse(model.hasMore)
            // A bill from further down that moved to the front after the first page stands there at the next refresh.
            XCTAssertGreaterThanOrEqual(Set(model.items.map(\.id)).count, first[0].id == new[0].id ? 900 : 899)
            XCTAssertEqual(model.items.count, Set(model.items.map(\.id)).count)
        }
        // Two parts of the first page that overlap.
        let model = BillsDeskModel(sources: .init(liveList: { _, _, _, _ in [old[0], old[1], old[0]] }, sponsors: { _ in [] }, archive: { _, _, _, _ in [] }))
        await model.loadIfNeeded()
        XCTAssertEqual(model.items.map(\.id), ["119-hr-1", "119-hr-2"])
    }

    private func dated(_ number: Int, _ introduced: String?) -> Bill {
        Bill(id: "119-hr-\(number)", title: "Bill \(number) Act", introducedAt: introduced, summary: nil, crsSummary: nil, policyArea: nil, sourceURL: nil,
             sponsorBioguideID: nil, sponsorName: nil, sponsorParty: nil, sponsorState: nil, legislativeStage: nil)
    }

    /// Congress.gov answers for the first 500 bills and then not. The database
    /// copy has another order, so it is read from its start, and no bill is lost.
    func testTheDatabaseCopyLeavesNoGapAfterTheLiveList() async throws {
        let live = try (1...BillsDeskModel.liveLimit).map(liveBill)
        let copy = (1...730).reversed().map { dated($0, "2026-01-01") }
        var offsets: [Int] = []
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, offset in
                if offset > 0 { throw URLError(.timedOut) }
                return live
            },
            sponsors: { _ in [] },
            archive: { _, _, limit, offset in
                offsets.append(offset)
                return Array(copy.dropFirst(offset).prefix(limit))
            }
        ))
        await model.loadIfNeeded()
        XCTAssertEqual(model.items.count, 500)
        for _ in 0..<10 where model.hasMore { await model.loadMore() }
        XCTAssertNil(model.error)
        XCTAssertFalse(model.hasMore)
        XCTAssertEqual(Set(model.items.map(\.id)).count, 730)
        XCTAssertEqual(model.items.count, 730)
        XCTAssertEqual(offsets.first, 0)
        XCTAssertTrue(model.summary.hasSuffix("latest action first, then the newest"), model.summary)
    }

    /// The copy alone goes on page by page.
    func testTheDatabaseCopyIsReadPageByPage() async {
        let copy = (1...45).reversed().map { dated($0, "2026-01-01") }
        var asked: [[Int]] = []
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in throw URLError(.timedOut) }, sponsors: { _ in [] },
            archive: { _, _, limit, offset in asked.append([limit, offset]); return Array(copy.dropFirst(offset).prefix(limit)) }
        ))
        await model.loadIfNeeded()
        while model.hasMore { await model.loadMore() }
        XCTAssertEqual(asked, [[20, 0], [20, 20], [20, 40]])
        XCTAssertEqual(model.items.count, 45)
        // It has no date of the latest action, so the list does not claim that order.
        XCTAssertTrue(model.summary.hasSuffix("newest first"), model.summary)
    }

    func testTheOrderIsTheOneTheListNames() async throws {
        func bill(_ number: Int, _ introduced: String, _ acted: String) throws -> BillsCongressGov.ListBill {
            let json = #"{"congress": 119, "type": "HR", "number": "\#(number)", "title": "Bill \#(number) Act", "introducedDate": "\#(introduced)", "latestAction": {"actionDate": "\#(acted)", "text": "x"}}"#
            return try JSONDecoder().decode(BillsCongressGov.ListBill.self, from: Data(json.utf8))
        }
        let bills = try [bill(7, "2026-03-01", "2026-04-01"), bill(3, "2026-01-05", "2026-12-20"), bill(9, "2026-02-01", "2026-02-02")]
        let model = BillsDeskModel(sources: .init(liveList: { _, _, _, _ in bills }, sponsors: { _ in [] }, archive: { _, _, _, _ in [] }))
        await model.loadIfNeeded()
        func order() -> [Int?] { model.displayedItems.map(\.key?.number) }
        XCTAssertEqual(order(), [3, 7, 9])
        XCTAssertTrue(model.summary.hasSuffix("latest action first"), model.summary)
        model.sort = .introduced
        XCTAssertEqual(order(), [7, 9, 3])
        XCTAssertTrue(model.summary.hasSuffix("newest first"), model.summary)
        model.sort = .number
        XCTAssertEqual(order(), [3, 7, 9])
        XCTAssertTrue(model.summary.hasSuffix("by number"), model.summary)
    }

    /// Congress.gov's list has no count of cosponsors. The database has.
    func testTheOrderByCosponsorsUsesTheirNumber() async throws {
        let live = try (1...4).map(liveBill)
        func model(_ sponsors: @escaping ([String]) async throws -> [Bill]) -> BillsDeskModel {
            BillsDeskModel(sources: .init(liveList: { _, _, _, _ in live }, sponsors: sponsors, archive: { _, _, _, _ in [] }))
        }
        let counted = model { ids in
            zip(ids, [3, 40, 0]).map { id, count in
                var bill = self.dbBill(id)
                bill.cosponsors = [.init(count: count)]
                return bill
            }
        }
        await counted.loadIfNeeded()
        counted.sort = .cosponsors
        XCTAssertEqual(counted.displayedItems.map(\.id), [2, 1, 3, 4].map { live[$0 - 1].id })
        XCTAssertTrue(counted.summary.hasSuffix("most cosponsors first"), counted.summary)

        let unread = model { _ in throw URLError(.timedOut) }
        await unread.loadIfNeeded()
        unread.sort = .cosponsors
        XCTAssertEqual(unread.items.count, 4)
        XCTAssertFalse(unread.summary.contains("most cosponsors"), unread.summary)
    }

    func testTheCountOfCosponsorsIsRead() throws {
        let json = #"[{"id": "119-hr-22", "title": "SAVE Act", "cosponsors": [{"count": 20}]}, {"id": "119-hr-1", "title": "Another Act"}]"#
        XCTAssertEqual(try JSONDecoder().decode([Bill].self, from: Data(json.utf8)).map(\.cosponsorCount), [20, nil])
    }

    /// "S. 1" is also in the titles of other, newer bills.
    func testTheBillThatWasAskedForStandsOnTop() async {
        XCTAssertEqual(["H.R. 1", "S4214", "s 4214", "H. J. Res. 5", "hr-1234"].map(BallotWatchAPI.billNumber), ["hr-1", "s-4214", "s-4214", "hjres-5", "hr-1234"])
        for query in ["Section 8", "water", "119", "S. 1 and S. 2", ""] { XCTAssertNil(BallotWatchAPI.billNumber(query), query) }

        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in [] }, sponsors: { _ in [] }, archive: { _, _, _, _ in [] },
            search: { _, _, _, _, _ in [self.dated(9, "2026-12-01"), self.dated(12, "2026-11-01"), self.dated(1, "2025-01-03")] }
        ))
        model.query = "H.R. 1"
        await settled(model)
        XCTAssertEqual(model.displayedItems.map(\.id), ["119-hr-1", "119-hr-9", "119-hr-12"])
        model.sort = .introduced
        XCTAssertEqual(model.displayedItems.first?.id, "119-hr-1")
    }

    /// More than a hundred newer titles name that number.
    func testTheBillThatWasAskedForIsReadOnItsOwn() async {
        let now = BillsFormat.congressMax
        func bill(_ number: Int) -> Bill {
            Bill(id: "\(now)-hr-\(number)", title: "Bill \(number) Act", introducedAt: "2027-01-0\(number == 1 ? 3 : 4)", summary: nil, crsSummary: nil, policyArea: nil,
                 sourceURL: nil, sponsorBioguideID: nil, sponsorName: nil, sponsorParty: nil, sponsorState: nil, legislativeStage: nil)
        }
        let matches = (1...130).reversed().map(bill)
        var asked: [[String]] = []
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in [] }, sponsors: { ids in asked.append(ids); return ids.contains("\(now)-hr-1") ? [bill(1)] : [] }, archive: { _, _, _, _ in [] },
            search: { _, _, _, limit, offset in Array(matches.dropFirst(offset).prefix(limit)) }
        ))
        model.query = "H.R. 1"
        await settled(model)
        XCTAssertEqual(model.displayedItems.first?.id, "\(now)-hr-1")
        XCTAssertEqual(asked, [["\(now)-hr-1"]])
        while model.hasMore { await model.loadMore() }
        XCTAssertEqual(model.items.count, 130)
        XCTAssertEqual(Set(model.items.map(\.id)).count, 130)
        XCTAssertEqual(asked.count, 1)

        // Only in the kind of bill that was chosen, and in every Congress when all were.
        asked = []
        model.billType = "s"
        await settled(model)
        XCTAssertTrue(asked.isEmpty)
        model.billType = nil
        model.congress = nil
        await settled(model)
        XCTAssertEqual(asked.last?.count, now - BillsFormat.congressMin + 1)
        XCTAssertEqual(model.displayedItems.first?.id, "\(now)-hr-1")
    }

    /// The table has a sponsor as "Sen. Warren, Elizabeth [D-MA]". The words of a
    /// search are looked up one by one there, as on the website.
    func testASearchFindsASponsorToo() {
        func filter(_ query: String) -> String { BallotWatchAPI.searchFilter(query).query }
        let warren = "and(sponsor_name.ilike.*Elizabeth*,sponsor_name.ilike.*Warren*)"
        XCTAssertEqual(filter("Elizabeth Warren"), "or=(title.ilike.*Elizabeth Warren*,\(warren))")
        for title in ["Sen.", "sen", "Senator", "Rep.", "REPRESENTATIVE"] {
            XCTAssertEqual(filter("\(title) Elizabeth Warren"), "or=(title.ilike.*\(title) Elizabeth Warren*,\(warren))")
        }
        XCTAssertEqual(filter("water"), "or=(title.ilike.*water*,and(sponsor_name.ilike.*water*))")
        XCTAssertEqual(filter("Representative"), "title=ilike.*Representative*")
        // Signs with a meaning in a filter are taken out, as before.
        XCTAssertEqual(filter("Elizabeth, (Warren*)%"), "or=(title.ilike.*Elizabeth   Warren*,\(warren))")
        // A bill number is looked up as before.
        XCTAssertEqual(filter("S. 4214"), "or=(title.ilike.*S. 4214*,id.ilike.*-s-4214)")
        XCTAssertEqual(filter("4214"), "or=(title.ilike.*4214*,id.ilike.*-4214*)")
    }

    func testEachDateSaysWhatItIs() throws {
        XCTAssertEqual(BillsListItem(live: try liveBill(5), sponsor: nil)?.dates, "Last action Dec 4, 2026 · Introduced Dec 3, 2026")
        XCTAssertEqual(BillsListItem(bill: dbBill("119-hr-5")).dates, "Introduced Dec 3, 2026")
        XCTAssertEqual(BillsListItem(bill: dated(5, nil)).dates, "")
        let sameDay = #"{"congress": 119, "type": "HR", "number": "5", "title": "An Act", "introducedDate": "2026-12-03", "latestAction": {"actionDate": "2026-12-03", "text": "x"}}"#
        let bill = try JSONDecoder().decode(BillsCongressGov.ListBill.self, from: Data(sameDay.utf8))
        XCTAssertEqual(BillsListItem(live: bill, sponsor: nil)?.dates, "Introduced Dec 3, 2026")
    }

    private func settled(_ model: BillsDeskModel) async {
        for _ in 0..<300 where model.isSearching { try? await Task.sleep(for: .milliseconds(10)) }
        XCTAssertFalse(model.isSearching)
    }

    /// More bills match than one answer holds: the list goes on, and says so.
    func testASearchGoesOnAfterItsFirstHundred() async {
        let matches = (1...130).reversed().map { dated($0, "2026-01-01") }
        var asked: [[Int]] = []
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in [] }, sponsors: { _ in [] }, archive: { _, _, _, _ in [] },
            search: { _, _, _, limit, offset in asked.append([limit, offset]); return Array(matches.dropFirst(offset).prefix(limit)) }
        ))
        model.query = "water"
        await settled(model)
        XCTAssertTrue(model.summary.hasPrefix("100 or more bills found, "), model.summary)
        XCTAssertTrue(model.hasMore)
        await model.loadMore()
        XCTAssertEqual(asked, [[100, 0], [100, 100]])
        XCTAssertEqual(model.items.count, 130)
        XCTAssertFalse(model.hasMore)
        XCTAssertTrue(model.summary.hasPrefix("130 bills found, "), model.summary)
    }

    /// "Try again" after a failed search searches again.
    func testTryAgainAfterAFailedSearchSearches() async {
        var isOnline = false, browsed = 0
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in browsed += 1; return [] }, sponsors: { _ in [] }, archive: { _, _, _, _ in browsed += 1; return [] },
            search: { _, _, _, _, _ in
                guard isOnline else { throw URLError(.notConnectedToInternet) }
                return [self.dbBill("119-hr-7")]
            }
        ))
        model.query = "water"
        await settled(model)
        XCTAssertTrue(model.error?.hasPrefix("Search failed") ?? false)
        isOnline = true
        await model.refresh()
        XCTAssertNil(model.error)
        XCTAssertEqual(model.items.map(\.id), ["119-hr-7"])
        XCTAssertEqual(browsed, 0)
    }

    /// The page after the first hundred cannot be read: no smaller count is given out.
    func testAFailedNextPageOfASearchIsAnError() async {
        let matches = (1...100).map { dated($0, "2026-01-01") }
        let model = BillsDeskModel(sources: .init(
            liveList: { _, _, _, _ in [] }, sponsors: { _ in [] }, archive: { _, _, _, _ in [] },
            search: { _, _, _, _, offset in
                if offset > 0 { throw URLError(.timedOut) }
                return matches
            }
        ))
        model.query = "water"
        await settled(model)
        await model.loadMore()
        XCTAssertTrue(model.error?.hasPrefix("Search failed") ?? false)
        XCTAssertFalse(model.summary.contains("found"), model.summary)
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

        XCTAssertEqual(RecordingProtocol.timeouts, ["bill/118?offset=0": BillsCongressGov.listTimeout, "bill/118?offset=230": BillsCongressGov.listTimeout])
    }

    /// The first part is newer than the second: a bill has moved to the front,
    /// and everything before its old place stands one further down.
    func testNoBillIsLostBetweenTheParts() async throws {
        let old = Array(1...600), new = [590] + old.filter { $0 != 590 }
        let bills = try await Stub.serving({ request in
            guard request.url?.path.hasSuffix("/bill/119") == true, let offset = Stub.number("offset", in: request), let limit = Stub.number("limit", in: request) else { return nil }
            let rows = (offset == 0 ? new : old).dropFirst(offset).prefix(limit).map { #"{"congress":119,"type":"HR","number":"\#($0)"}"# }
            return .init(body: #"{"bills":[\#(rows.joined(separator: ","))]}"#)
        }) { try await BillsCongressGov.list(congress: 119, type: nil, limit: 500, offset: 0) }
        XCTAssertEqual((1...480).filter { n in !bills.contains { $0.number == String(n) } }, [])
    }

    /// Something else than a list of bills is no end of the list.
    func testAnAnswerWithoutBillsIsAnError() async {
        await Stub.serving({ $0.url?.path.hasSuffix("/bill/119") == true ? .init(body: "{}") : nil }) {
            do {
                _ = try await BillsCongressGov.list(congress: 119, type: nil, limit: 20, offset: 0)
                XCTFail("read as an empty list")
            } catch {}
        }
    }
}
