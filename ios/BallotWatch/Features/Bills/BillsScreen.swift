import SwiftUI

/// The Bills tab: every bill, searchable from the system search bar under the
/// large title, narrowed by Congress and kind from the menu beside it. Rows and
/// data follow the website's bills page (BillsPage.jsx).
struct BillsScreen: View {
    @StateObject private var model = BillsDeskModel()
    @Environment(\.theme) private var theme

    private var narrowed: Bool {
        model.billType != nil || model.sort != .latest || model.congress != BillsFormat.congressMax
    }

    var body: some View {
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 28) {
                    VStack(alignment: .leading, spacing: 6) {
                        InfoPhrase("A bill is a proposed law. Each one is explained in plain English.", term: "bill")
                            .plainType(.body).foregroundStyle(theme.ink2)
                        Text(model.summary).plainType(.secondary).foregroundStyle(theme.ink3)
                    }
                    list
                }
                .column("Bills")
                .padding(.top, 8)
                .padding(.bottom, Space.section)
            }
            .pageGround()
            .scrollDismissesKeyboard(.interactively)
            .refreshable { await model.refresh() }
            .searchable(text: $model.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Title, bill number or sponsor")
            .tabRoot("Bills")
            .accountButton { filters }
            .task { await model.loadIfNeeded() }
        }
        .inkBar()
    }

    private var filters: some View {
        FilterMenu(narrowed: narrowed) {
            Picker("Congress", selection: $model.congress) {
                ForEach(BillsDeskModel.congressOptions, id: \.label) { Text($0.label).tag($0.value) }
            }
            .pickerStyle(.menu)
            Picker("Kind of bill", selection: $model.billType) {
                ForEach(BillsDeskModel.typeOptions, id: \.label) { Text($0.label).tag($0.value) }
            }
            .pickerStyle(.menu)
            Picker("Order", selection: $model.sort) {
                ForEach(BillsDeskModel.Sort.allCases, id: \.self) { Text($0.label).tag($0) }
            }
            .pickerStyle(.menu)
        }
        .accessibilityLabel("Choose which bills to list")
        .accessibilityValue(model.summary)
    }

    @ViewBuilder private var list: some View {
        let rows = model.displayedItems
        if model.isLoading || (model.isSearching && rows.isEmpty) {
            SkeletonRows(count: 6)
        } else if let error = model.error {
            ErrorStateView(message: error) { Task { await model.refresh() } }
        } else if rows.isEmpty {
            EmptyStateView(title: "No Bill Matches That", message: "Try fewer words, or another Congress.",
                           action: ("Clear all", { model.resetAll() }))
        } else {
            ForEach(rows) { item in
                NavigationLink { BillDetailScreen(billID: item.id) } label: { BillsDeskRow(item: item) }
                    .buttonStyle(RowButtonStyle())
            }
            if model.hasMore {
                ProgressView().frame(maxWidth: .infinity).padding(.vertical, 8)
                    .onAppear { if !model.isLoadingMore { Task { await model.loadMore() } } }
                    .id(rows.count)
            }
        }
    }
}

// MARK: - Bill row

/// One bill as the web's /bills list shows it, from either source.
struct BillsListItem: Identifiable, Hashable {
    let id: String
    let key: BillKey?
    let title: String
    let introducedAt: String?
    let latestActionText: String?
    let latestActionDate: String?
    let policyArea: String?
    let sponsorName: String?
    let sponsorParty: String?
    let sponsorState: String?
    /// The database copy's stage; nil for Congress.gov rows.
    let legislativeStage: String?
    /// How many members signed on; nil for a bill the database does not have yet.
    let cosponsors: Int?

    var status: BillsStatus {
        if latestActionText == nil, let legislativeStage {
            return BillsStatus(stage: legislativeStage)
        }
        return BillsStatus(latestAction: latestActionText)
    }
    var chamber: Chamber? { key?.chamber }

    init(bill: Bill) {
        id = bill.id
        key = bill.key
        title = BillsFormat.displayTitle(bill.title, key: bill.key, policyArea: bill.policyArea)
        introducedAt = bill.introducedAt
        latestActionText = nil
        latestActionDate = nil
        policyArea = bill.policyArea
        sponsorName = bill.sponsorName
        sponsorParty = bill.sponsorParty
        sponsorState = bill.sponsorState
        legislativeStage = bill.legislativeStage
        cosponsors = bill.cosponsorCount
    }

    init?(live: BillsCongressGov.ListBill, sponsor: Bill?) {
        guard let id = live.id else { return nil }
        self.id = id
        key = BillKey(id: id)
        title = BillsFormat.displayTitle(live.title, key: key, latestAction: live.latestAction?.text)
        introducedAt = live.introducedDate
        latestActionText = live.latestAction?.text
        latestActionDate = live.latestAction?.actionDate
        policyArea = nil
        sponsorName = sponsor?.sponsorBioguideID == nil ? nil : sponsor?.sponsorName
        sponsorParty = sponsor?.sponsorBioguideID == nil ? nil : sponsor?.sponsorParty
        sponsorState = sponsor?.sponsorBioguideID == nil ? nil : sponsor?.sponsorState
        legislativeStage = nil
        cosponsors = sponsor?.cosponsorCount
    }
}

/// A bill in a list: its name, its number and where it stands, and who brought it.
struct BillsDeskRow: View {
    let item: BillsListItem
    @Environment(\.theme) private var theme

    private var sponsor: String? {
        guard let name = item.sponsorName, !name.isEmpty else { return nil }
        let party = BillsParty.party(item.sponsorParty)
        return (["By \(BillPage.readableName(name))", party == .unknown ? nil : party.label, item.sponsorState.map(USStates.name(for:))] as [String?])
            .compactMap { $0 }.joined(separator: ", ")
    }

    private var status: Text {
        Text(item.status.listLabel).font(Typo.label(16, relativeTo: .callout)).foregroundColor(item.status == .law ? theme.ok : theme.ink2)
    }

    var body: some View {
        let date = BillsFormat.date(item.latestActionDate ?? item.introducedAt)
        VStack(alignment: .leading, spacing: 6) {
            Text(item.title).plainType(.row).foregroundStyle(theme.ink).lineLimit(4)
            Text("\(item.key?.display ?? item.id) · \(status)\(date.isEmpty ? "" : " · \(date)")")
                .plainType(.secondary).foregroundStyle(theme.ink2)
            if let sponsor { Text(sponsor).plainType(.secondary).foregroundStyle(theme.ink3) }
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, alignment: .leading)
    }
}

// MARK: - Model

/// Where the Bills tab's browse list comes from. Tests swap in stubs.
struct BillsDeskSources {
    /// Congress.gov's live list for the current Congress (through the proxy).
    var liveList: (_ congress: Int, _ type: String?, _ limit: Int, _ offset: Int) async throws -> [BillsCongressGov.ListBill]
    /// Database rows for the live list's sponsors and the number of cosponsors.
    var sponsors: (_ ids: [String]) async throws -> [Bill]
    /// The database copy: past Congresses, and the fallback for the current one.
    var archive: (_ congress: Int?, _ type: String?, _ limit: Int, _ offset: Int) async throws -> [Bill]
    /// Title and bill-number search over the database.
    var search: (_ query: String, _ congress: Int?, _ type: String?, _ limit: Int, _ offset: Int) async throws -> [Bill] = { _, _, _, _, _ in [] }

    static let live = BillsDeskSources(
        liveList: { try await BillsCongressGov.list(congress: $0, type: $1, limit: $2, offset: $3) },
        sponsors: { try await BallotWatchAPI.bills(ids: $0) },
        archive: { try await BallotWatchAPI.searchBills(query: nil, congress: $0, billType: $1, limit: $2, offset: $3) },
        search: { try await BallotWatchAPI.searchBills(query: $0, congress: $1, billType: $2, limit: $3, offset: $4) }
    )
}

@MainActor
final class BillsDeskModel: ObservableObject {
    enum Sort: String, CaseIterable {
        case latest, cosponsors, introduced, number
        var label: String {
            switch self {
            case .latest: return "Latest action"
            case .cosponsors: return "Most cosponsors"
            case .introduced: return "Recently introduced"
            case .number: return "Bill number"
            }
        }
    }

    /// nil means "All Congresses Since 2001".
    /// Worked out on each read, so the 120th appears on January 3, 2027
    /// in an app left running since before.
    static var congressOptions: [(value: Int?, label: String)] {
        (BillsFormat.congressMin...BillsFormat.congressMax).reversed().map { (Optional($0), BillsFormat.congressLabel($0)) }
            + [(nil, "All Congresses Since 2001")]
    }

    static let typeOptions: [(value: String?, label: String)] = [
        (nil, "All bill types"),
        ("hr", "House Bills (H.R.)"),
        ("s", "Senate Bills (S.)"),
        ("hjres", "House Joint Resolutions"),
        ("sjres", "Senate Joint Resolutions"),
        ("hres", "House Resolutions"),
        ("sres", "Senate Resolutions"),
    ]

    private static let limit = 20
    /// Congress.gov sorts its list by when it last touched a bill's page, not by
    /// when something happened to the bill: on December 25, 2026 the newest
    /// action stood 324th. So this many are read before they are put in order.
    static let liveLimit = 500
    static let searchLimit = 100
    private static let liveRetryCooldown: TimeInterval = 60

    private let sources: BillsDeskSources

    init(sources: BillsDeskSources = .live) {
        self.sources = sources
    }

    @Published private(set) var items: [BillsListItem] = [] { didSet { arrange() } }
    /// The same bills in the order that was chosen.
    @Published private(set) var displayedItems: [BillsListItem] = []
    @Published private(set) var isLoading = true
    @Published private(set) var isLoadingMore = false
    @Published private(set) var isSearching = false
    @Published private(set) var hasMore = true
    @Published private(set) var error: String?
    @Published var sort: Sort = .latest { didSet { if sort != oldValue { arrange() } } }

    @Published var query = "" {
        didSet {
            guard query != oldValue else { return }
            let wasSearch = BillsDeskModel.isSearch(oldValue)
            if isSearchMode { scheduleSearch() }
            else if wasSearch {
                searchTask?.cancel()
                searchID += 1
                isSearching = false
                Task { await fetchBills(reset: true) }
            }
        }
    }
    @Published var congress: Int? = BillsFormat.congressMax {
        didSet { if congress != oldValue, !settingDefault { filtersChanged() } }
    }
    @Published var billType: String? {
        didSet { if billType != oldValue { filtersChanged() } }
    }

    private var offset = 0
    /// "-hr-1234" when that number was searched for: the bill itself stands
    /// above the titles that mention it.
    private var asked: String?
    /// How far the database copy has been read, which has an order of its own.
    private var archiveOffset = 0
    private var liveListFailed = false
    private var liveFailedAt: Date?
    private var started = false
    /// The first load is moving the default Congress itself; it fetches.
    private var settingDefault = false
    private var searchTask: Task<Void, Never>?
    /// The newest search. A pull to refresh runs its search outside
    /// `searchTask`, so typing does not cancel it; only the search with
    /// this number may publish results, an error or the spinner.
    private var searchID = 0

    var isSearchMode: Bool { Self.isSearch(query) }
    private static func isSearch(_ q: String) -> Bool { q.trimmed.count >= 2 }

    var congressFilterLabel: String {
        congress.map(BillsFormat.congressLabel) ?? "All Congresses Since 2001"
    }

    private var usesArchiveBrowse: Bool {
        !isSearchMode && (congress == nil || (congress ?? 0) < BillsFormat.congressMax)
    }

    /// Dates here are "2026-12-20", which sort as they are written.
    private func arrange() {
        func newest(_ day: KeyPath<BillsListItem, String?>) -> [BillsListItem] {
            items.sorted { ($0[keyPath: day] ?? "") > ($1[keyPath: day] ?? "") }
        }
        let sorted = switch sort {
        case .latest: newest(\.latestActionDate)
        case .cosponsors: items.sorted { ($0.cosponsors ?? 0) > ($1.cosponsors ?? 0) }
        case .introduced: newest(\.introducedAt)
        case .number: items.sorted { ($0.key?.number ?? 0) < ($1.key?.number ?? 0) }
        }
        displayedItems = asked.map { asked in sorted.filter { $0.id.hasSuffix(asked) } + sorted.filter { !$0.id.hasSuffix(asked) } } ?? sorted
    }

    /// How the list is sorted, in words. The database copy has no date of the
    /// latest action, so its bills stand by the day they were introduced.
    private var order: String {
        switch sort {
        case .number: return "by number"
        case .cosponsors: return items.contains { $0.cosponsors != nil } ? "most cosponsors first" : "without the number of cosponsors, which did not load"
        case .introduced: return "newest first"
        case .latest:
            let dated = items.filter { $0.latestActionDate != nil }.count
            return dated == items.count ? "latest action first" : dated == 0 ? "newest first" : "latest action first, then the newest"
        }
    }

    func loadIfNeeded() async {
        guard !started else { return }
        started = true
        await fetchBills(reset: true)
        // Switching tabs cancels the tab's `.task`. A cancelled first load
        // leaves its spinner up (see fetchBills); load again when the tab
        // next appears.
        if Task.isCancelled && isLoading { started = false; return }
        // In the first hours of a new Congress (from January 3) nothing is
        // listed yet: open on the previous Congress rather than an empty tab.
        if items.isEmpty, error == nil, !isSearchMode, congress == BillsFormat.congressMax {
            settingDefault = true
            congress = BillsFormat.congressMax - 1
            settingDefault = false
            await fetchBills(reset: true)
        }
    }

    func refresh() async {
        // In its own task: the reload swaps the list for the spinner, and
        // SwiftUI cancels a `.refreshable` action whose view goes away. A
        // cancelled search would leave "searching..." up.
        if isSearchMode {
            await Task { await self.runSearch() }.value
        } else {
            await Task { await self.fetchBills(reset: true) }.value
        }
    }

    func resetAll() {
        query = ""
        congress = BillsFormat.congressMax
        billType = nil
    }

    private func filtersChanged() {
        if isSearchMode { scheduleSearch() } else { Task { await fetchBills(reset: true) } }
    }

    func loadMore() async {
        guard isSearchMode else { return await fetchBills(reset: false) }
        // While a new search runs, the bills on the page are the last one's.
        if !isSearching { await runSearch(more: true) }
    }

    // MARK: Browse

    func fetchBills(reset: Bool) async {
        if reset {
            isLoading = true
            offset = 0
            archiveOffset = 0
        } else {
            isLoadingMore = true
        }
        var cancelled = false
        defer {
            // A first load cut short keeps its spinner: the tab loads again
            // when it reappears, rather than flashing "No bills found".
            if !(cancelled && items.isEmpty) { isLoading = false }
            isLoadingMore = false
        }

        let currentOffset = reset ? 0 : offset
        let congress = self.congress
        let billType = self.billType

        // After bills of the live list, the copy is read from its start: it has
        // another order. Those that are on the page already are passed over.
        let there = reset ? [] : Set(items.map(\.id))
        var liveEnd = currentOffset, archiveEnd = reset ? 0 : archiveOffset
        var isAtEnd = false
        func browseDB() async throws -> [BillsListItem] {
            let step = archiveEnd < there.count ? 200 : Self.limit
            while true {
                let page = try await sources.archive(congress, billType, step, archiveEnd).map(BillsListItem.init(bill:))
                archiveEnd += page.count
                isAtEnd = page.count < step
                let new = page.filter { !there.contains($0.id) }
                if !new.isEmpty || isAtEnd { return new }
            }
        }

        do {
            var newItems: [BillsListItem]
            let coolingDown = liveFailedAt.map { Date().timeIntervalSince($0) < Self.liveRetryCooldown } ?? false
            if usesArchiveBrowse || (!reset && liveListFailed) || (reset && coolingDown) {
                newItems = try await browseDB()
            } else {
                do {
                    let live = try await sources.liveList(
                        congress ?? BillsFormat.congressMax, billType, Self.liveLimit, currentOffset
                    )
                    isAtEnd = live.count < Self.liveLimit
                    liveEnd += live.count
                    // The list endpoint omits sponsors; one database read fills
                    // the bylines, as the web's enrichBillsWithSponsorsFromDb.
                    let ids = live.compactMap(\.id)
                    let rows = (try? await sources.sponsors(ids)) ?? []
                    try Task.checkCancellation()
                    let byID = Dictionary(rows.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
                    newItems = live.compactMap { bill in
                        BillsListItem(live: bill, sponsor: bill.id.flatMap { byID[$0] })
                    }
                    liveListFailed = false
                } catch {
                    // Leaving the tab is not Congress.gov failing.
                    if Self.isCancellation(error) { throw error }
                    // Congress.gov slow or down (BillsCongressGov.listTimeout):
                    // the ETL keeps the current Congress in the database too,
                    // so show that copy.
                    liveFailedAt = Date()
                    newItems = try await browseDB()
                    liveListFailed = true
                }
            }

            // A stale response for filters that have since changed is dropped.
            guard congress == self.congress, billType == self.billType, !isSearchMode else { return }

            asked = nil
            if reset {
                items = newItems
            } else {
                let existing = Set(items.map(\.id))
                items.append(contentsOf: newItems.filter { !existing.contains($0.id) })
            }
            hasMore = !isAtEnd
            offset = liveEnd
            archiveOffset = archiveEnd
            error = nil
        } catch {
            if Self.isCancellation(error) {
                // The tab went away mid-load: not an error to show.
                // loadIfNeeded loads again when the tab reappears.
                cancelled = true
                return
            }
            self.error = "Failed to load bills: \((error as? LocalizedError)?.errorDescription ?? error.localizedDescription)"
        }
    }

    /// Only a cancelled task counts. A URLError.cancelled on its own (a
    /// cancelled sign-in challenge on hotel Wi-Fi, say) is a failure, and
    /// the database copy should still show.
    private static func isCancellation(_ error: Error) -> Bool {
        Task.isCancelled || error is CancellationError
    }

    // MARK: Search

    private func scheduleSearch() {
        searchTask?.cancel()
        searchID += 1
        isSearching = true
        searchTask = Task {
            try? await Task.sleep(for: .milliseconds(300))
            guard !Task.isCancelled else { return }
            await runSearch()
        }
    }

    private func runSearch(more: Bool = false) async {
        if !more { searchID += 1 }
        let mine = searchID
        let term = query.trimmed
        let congress = self.congress
        let billType = self.billType
        let start = more ? offset : 0
        if more { isLoadingMore = true } else { isSearching = true; error = nil }
        defer { if more { isLoadingMore = false } }
        do {
            let results = try await sources.search(term, congress, billType, Self.searchLimit, start)
            guard mine == searchID, term == query.trimmed, congress == self.congress, billType == self.billType else { return }
            let found = results.map(BillsListItem.init(bill:))
            let existing = more ? Set(items.map(\.id)) : []
            asked = BallotWatchAPI.billNumber(term).map { "-\($0)" }
            items = (more ? items : []) + found.filter { !existing.contains($0.id) }
            hasMore = results.count >= Self.searchLimit
            offset = start + results.count
        } catch {
            // A newer search owns the results. A keystroke also cancels this
            // one, which PostgREST reports as a transport error, so the
            // task's state decides, as in fetchBills.
            guard mine == searchID, !Self.isCancellation(error) else { return }
            self.error = "Search failed: \((error as? LocalizedError)?.errorDescription ?? error.localizedDescription)"
        }
        if !more { isSearching = false }
    }

    /// What the list shows now, in one line.
    var summary: String {
        let place = [billType == nil ? nil : Self.typeOptions.first { $0.value == billType }?.label, congressFilterLabel]
            .compactMap { $0 }.joined(separator: ", ")
        if isSearching { return "Searching the \(place)" }
        if isSearchMode, error == nil {
            // With more to come, nobody has counted them yet.
            return "\(items.count)\(hasMore ? " or more" : "") \(items.count == 1 ? "bill" : "bills") found, \(place)"
        }
        return "\(place), \(order)"
    }
}
