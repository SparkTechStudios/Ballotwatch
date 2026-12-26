import SwiftUI

/// A bill's page: its name under the sky, then what it would do in plain
/// English, how each chamber voted, where it stands and who brought it.
struct BillDetailScreen: View {
    let billID: String
    let focusRollCallID: String?
    @StateObject private var model: BillDetailModel
    @EnvironmentObject private var userData: UserData
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @State private var sheet: DetailSheet?
    @State private var allPoints = false
    @State private var sponsorOpen = false
    /// The page can stand open while one Congress ends and the next one begins.
    @State private var congress = FloorWeb.currentCongress()

    private enum DetailSheet: String, Identifiable {
        case timeline = "What’s Happened So Far"
        case cosponsors = "Cosponsors"
        case summary = "Official Summary"
        var id: Self { self }
    }

    init(billID: String, focusRollCallID: String? = nil) {
        self.billID = billID
        self.focusRollCallID = focusRollCallID
        _model = StateObject(wrappedValue: BillDetailModel(billID: billID))
    }

    var body: some View {
        ScrollViewReader { proxy in
            Group {
                if let page = model.page {
                    SkyPage(title: page.key.display) { header(page) } content: {
                        VStack(alignment: .leading, spacing: Space.section) {
                            explanation(page)
                            votes
                            progress(page)
                            sponsors(page)
                            documents(page)
                        }
                    }
                } else if model.isLoading {
                    SkyPage(title: BillKey(id: billID)?.display ?? "Bill") {
                        Text(BillKey(id: billID)?.display ?? "Bill").plainType(.title)
                    } content: { reading }
                } else {
                    ErrorStateView(message: model.errorMessage ?? "We could not find this bill.")
                        .frame(maxHeight: .infinity)
                }
            }
            .onChange(of: model.tallies.map(\.id)) { _, ids in
                if let focusRollCallID, ids.contains(focusRollCallID) {
                    proxy.scrollTo(focusRollCallID, anchor: .top)
                }
            }
        }
        .pageGround()
        .navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                if let key = BillKey(id: billID) {
                    ShareButton(url: Config.siteURL.appendingPathComponent("s/bill/\(key.congress)/\(key.type)/\(key.number)"))
                }
            }
        }
        .sheet(item: $sheet) { selection in
            if let page = model.page { detailSheet(selection, page: page) }
        }
        .navigationDestination(isPresented: $sponsorOpen) {
            if let sponsor = model.page?.sponsor, let id = sponsor.bioguideID {
                BillsMemberLoader(bioguideID: id, name: sponsor.name)
            }
        }
        .task {
            await model.loadIfNeeded()
            userData.noteViewed(billID: billID)
        }
        .onNewCongress { congress = FloorWeb.currentCongress() }
    }

    // MARK: Header

    private func header(_ page: BillPage) -> some View {
        VStack(spacing: 12) {
            Text(page.title).plainType(.title(for: page.title)).accessibilityAddTraits(.isHeader)
            InfoPhrase("\(page.key.display) · \(FloorWeb.ordinal(page.key.congress)) Congress", term: "billNumber").font(Typo.label(17))
            InfoPhrase(page.standing(in: congress), term: page.standingTerm).plainType(.body)
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { actions(page) }
                VStack(spacing: 12) { actions(page) }
            }
            .padding(.top, 14)
        }
    }

    @ViewBuilder private func actions(_ page: BillPage) -> some View {
        let watching = userData.isWatching(billID: billID)
        Button(watching ? "Unfollow bill" : "Follow bill") { userData.toggleWatch(billID: billID) }
            .buttonStyle(PrimaryButtonStyle(fullWidth: false))
            .sensoryFeedback(.selection, trigger: watching)
        if let url = page.fullTextURL ?? model.billTextSourceURL {
            Link("Read full text", destination: url).buttonStyle(OutlineButtonStyle())
        }
    }

    // MARK: In plain English

    private var reading: some View {
        VStack(alignment: .leading, spacing: 20) {
            Text("Reading the bill’s text").plainType(.body).foregroundStyle(theme.ink2)
            Skeleton {
                VStack(alignment: .leading, spacing: 20) {
                    Text("One sentence that explains what the bill would do, in everyday words.").plainType(.lede)
                    ForEach(0..<3, id: \.self) { _ in Text("A provision in the bill, in short").plainType(.body) }
                }
            }
        }
        .accessibilityIdentifier("billExplanationLoading")
    }

    @ViewBuilder private func explanation(_ page: BillPage) -> some View {
        VStack(alignment: .leading, spacing: 24) {
            SectionTitle("In Plain English", term: "plainEnglish")
            switch model.explanation {
            case nil: reading
            case .ready(let plain):
                Text(plain.summary).plainType(.lede).accessibilityIdentifier("billExplanation")
                if !plain.keyPoints.isEmpty {
                    VStack(alignment: .leading, spacing: 18) {
                        Text("What it does").font(Typo.label(17)).foregroundStyle(theme.ink3).accessibilityAddTraits(.isHeader)
                        ForEach(Array(plain.keyPoints.prefix(allPoints ? plain.keyPoints.count : 3).enumerated()), id: \.offset) { _, point in
                            Text(point).plainType(.row)
                        }
                        if plain.keyPoints.count > 3 {
                            Button(allPoints ? "Show fewer" : "Show \(plain.keyPoints.count - 3) more") {
                                withAnimation(Motion.medium) { allPoints.toggle() }
                            }
                            .buttonStyle(SecondaryButtonStyle())
                        }
                    }
                }
                AILine(source: plain.billSourceDescription)
            case .noSource: said("Congress has not published this bill’s text yet.")
            case .unavailable, .failed:
                if let first = page.summaryParagraphs.first {
                    VStack(alignment: .leading, spacing: 8) {
                        Text("From the official summary").plainType(.secondary).foregroundStyle(theme.ink3)
                        said(first)
                    }
                } else if page.summaryPending {
                    reading
                } else {
                    said(model.explanation == .failed ? "The explanation could not be loaded." : "A plain-English explanation is unavailable.")
                }
            }
        }
    }

    private func said(_ text: String) -> some View {
        Text(text).plainType(.lede).accessibilityIdentifier("billExplanation")
    }

    // MARK: Votes

    @ViewBuilder private var votes: some View {
        ForEach([Chamber.house, .senate], id: \.self) { chamber in
            let chamberVotes = model.tallies.filter { $0.chamber == chamber }
            if let tally = chamberVotes.first(where: \.isPassage) ?? chamberVotes.first {
                VStack(alignment: .leading, spacing: 24) {
                    SectionTitle("How The \(chamber.label) Voted")
                    NavigationLink {
                        RollCallMembersScreen(rollCallID: tally.id, question: tally.question)
                    } label: {
                        VStack(alignment: .leading, spacing: 20) {
                            if !tally.isPassage, let question = tally.voteQuestion { Text(question).plainType(.body).foregroundStyle(theme.ink2) }
                            VoteSplit(yes: tally.yea, no: tally.nay, counts: tally.parties)
                            HStack(alignment: .firstTextBaseline, spacing: 12) {
                                if let result = tally.result { ResultWord(result).font(Typo.label(18)) }
                                Text(BillsFormat.date(tally.date)).plainType(.secondary).foregroundStyle(theme.ink2)
                            }
                            Text("See every vote").font(Typo.label(17)).foregroundStyle(theme.accent)
                        }
                        .multilineTextAlignment(.leading)
                        .frame(maxWidth: .infinity, alignment: .leading)
                    }
                    .buttonStyle(RowButtonStyle())
                    .id(tally.id)
                    ForEach(chamberVotes.filter { $0.id != tally.id }) { other in
                        NavigationLink {
                            RollCallMembersScreen(rollCallID: other.id, question: other.question)
                        } label: {
                            Text(other.linkLabel).plainType(.secondary).foregroundStyle(theme.ink2)
                                .multilineTextAlignment(.leading)
                                .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .buttonStyle(RowButtonStyle())
                        .id(other.id)
                    }
                }
            }
        }
    }

    // MARK: Where it stands

    private func progress(_ page: BillPage) -> some View {
        VStack(alignment: .leading, spacing: 22) {
            SectionTitle("Where It Stands")
            BillProgressTrack(stops: page.stops)
            if !page.actions.isEmpty || !page.committees.isEmpty || page.committeeCount > 0 || page.actionsPartial {
                Button("See every step") { sheet = .timeline }.buttonStyle(SecondaryButtonStyle())
            }
        }
    }

    @ViewBuilder private func sponsors(_ page: BillPage) -> some View {
        if page.sponsor != nil || !page.cosponsors.isEmpty {
            VStack(alignment: .leading, spacing: 22) {
                SectionTitle("Sponsor", term: "sponsor")
                if let sponsor = page.sponsor {
                    if let id = sponsor.bioguideID {
                        Button { sponsorOpen = true } label: {
                            HStack(spacing: 18) {
                                Portrait(bioguideID: id, name: sponsor.name)
                                VStack(alignment: .leading, spacing: 4) {
                                    Text(BillPage.readableName(sponsor.name)).plainType(.name).foregroundStyle(theme.ink)
                                    Text([Party(raw: sponsor.partyLetter).label, sponsor.place].compactMap { $0 }.joined(separator: ", "))
                                        .plainType(.body).foregroundStyle(theme.ink2)
                                }
                                .multilineTextAlignment(.leading)
                            }
                            .frame(maxWidth: .infinity, alignment: .leading)
                        }
                        .buttonStyle(RowButtonStyle())
                    } else {
                        Text([sponsor.name, sponsor.meta].compactMap { $0 }.joined(separator: " · ")).plainType(.body)
                    }
                }
                if !page.cosponsors.isEmpty {
                    Button(page.cosponsorSummary) { sheet = .cosponsors }.buttonStyle(SecondaryButtonStyle())
                }
            }
        }
    }

    private func documents(_ page: BillPage) -> some View {
        VStack(alignment: .leading, spacing: 0) {
            if !page.summaryParagraphs.isEmpty {
                Button("Official summary") { sheet = .summary }
            }
            if let url = page.congressGovURL { Link("This bill on Congress.gov", destination: url) }
        }
        .buttonStyle(SecondaryButtonStyle())
    }

    // MARK: Sheets

    private func detailSheet(_ selection: DetailSheet, page: BillPage) -> some View {
        NavigationStack {
            ScrollView {
                LazyVStack(alignment: .leading, spacing: 22) {
                    Text(selection.rawValue).plainType(.title).accessibilityAddTraits(.isHeader)
                    switch selection {
                    case .summary:
                        ForEach(Array(page.summaryParagraphs.enumerated()), id: \.offset) { _, text in
                            Text(text).plainType(.body).foregroundStyle(theme.ink2).textSelection(.enabled)
                        }
                    case .timeline: timeline(page)
                    case .cosponsors:
                        ForEach(Array(page.cosponsors.enumerated()), id: \.offset) { _, person in
                            let name = BillPage.personName(person)
                            let line = [Party(raw: person.party).label, person.state.map(USStates.name(for:))].compactMap { $0 }.joined(separator: ", ")
                            if let id = person.bioguideId {
                                NavigationLink { BillsMemberLoader(bioguideID: id, name: name) } label: {
                                    PersonRow(bioguideID: id, name: name, line: line)
                                }
                                .buttonStyle(RowButtonStyle())
                            } else {
                                PersonRow(bioguideID: nil, name: name, line: line)
                            }
                        }
                        if page.cosponsorsPartial, let url = page.congressGovURL {
                            Link("All cosponsors on Congress.gov", destination: url.appendingPathComponent("cosponsors")).buttonStyle(SecondaryButtonStyle())
                        }
                    }
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Space.lg)
                .padding(.bottom, Space.lg)
            }
            .background(theme.surface)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { sheet = nil } } }
        }
        .sheetGround()
    }

    @ViewBuilder private func timeline(_ page: BillPage) -> some View {
        ForEach(Array(page.actions.enumerated()), id: \.offset) { _, action in
            VStack(alignment: .leading, spacing: 4) {
                Text(BillsFormat.date(action.actionDate)).plainType(.meta).foregroundStyle(theme.ink3)
                Text(action.text ?? "").plainType(.body)
            }
        }
        if page.actionsPartial, let url = page.congressGovURL {
            Link("All actions on Congress.gov", destination: url.appendingPathComponent("all-actions")).buttonStyle(SecondaryButtonStyle())
        }
        if !page.committees.isEmpty || page.committeeCount > 0 {
            SectionTitle("Committees", term: "committee").padding(.top, 16)
            ForEach(Array(page.committees.enumerated()), id: \.offset) { _, committee in
                Text([committee.chamber, committee.name].compactMap { $0 }.joined(separator: " · ")).plainType(.body)
            }
            if page.committees.isEmpty, let url = page.congressGovURL {
                Link("View committees on Congress.gov", destination: url.appendingPathComponent("committees")).buttonStyle(SecondaryButtonStyle())
            }
        }
    }
}

/// Opens a member page from a bioguide id (the bill page only holds ids).
struct BillsMemberLoader: View {
    let bioguideID: String
    let name: String
    @State private var politician: Politician?
    @State private var failed = false

    var body: some View {
        Group {
            if let politician {
                PoliticianDetailScreen(politician: politician)
            } else if failed {
                EmptyStateView(title: name, message: "We don’t hold a member record for this person yet.").frame(maxHeight: .infinity)
            } else {
                SkyPage(title: name) {
                    VStack(spacing: 24) {
                        Portrait(bioguideID: bioguideID, name: name, width: 176)
                        Text(BillPage.readableName(name)).plainType(.display)
                    }
                } content: { SkeletonRows(count: 4) }
            }
        }
        .pageGround()
        .navigationBarTitleDisplayMode(.inline)
        .task {
            guard politician == nil else { return }
            if let found = try? await BallotWatchAPI.politician(id: bioguideID) {
                politician = found
            } else {
                failed = true
            }
        }
    }
}

// MARK: - Page data

/// Everything the bill page shows, from Congress.gov (as the web reads it)
/// with our database copy as the fallback when Congress.gov is unreachable.
struct BillPage {
    struct Sponsor {
        let name: String
        let bioguideID: String?
        let partyLetter: String?
        let state: String?
        let district: Int?

        var seat: String? { state.map { s in district.map { "\(s)-\($0)" } ?? s } }

        /// "California 12", as in every list of members.
        var place: String? { state.map { USStates.name(for: $0) + (district.flatMap { $0 > 0 ? " \($0)" : nil } ?? "") } }

        var meta: String? {
            let parts = [partyLetter, seat].compactMap { $0 }
            return parts.isEmpty ? nil : parts.joined(separator: " · ")
        }

        /// From our database, where the name has the seat too: "Rep. De La Cruz, Monica [R-TX-15]".
        static func stored(_ name: String, bioguideID: String?, party: String?, state: String?) -> Sponsor {
            .init(name: BillPage.readableName(name), bioguideID: bioguideID, partyLetter: BillsParty.letter(party), state: state,
                  district: name.firstMatch(of: #/-([0-9]{1,2})\]\s*$/#).flatMap { Int($0.1) })
        }
    }

    let key: BillKey
    let title: String
    let status: BillsStatus
    let sponsor: Sponsor?
    let summaryParagraphs: [String]
    /// No summary yet, and Congress.gov's is still on its way.
    let summaryPending: Bool
    let actionsPartial: Bool
    /// Every official step is in, also the one that Congress.gov calls the last.
    let hasAllActions: Bool
    let cosponsorsPartial: Bool
    let actions: [BillsCongressGov.Action]
    let cosponsors: [BillsCongressGov.Person]
    let committees: [BillsCongressGov.Committee]
    let committeeCount: Int
    let textVersions: [BillsCongressGov.TextVersion]
    let congressGovURL: URL?
    let isFallback: Bool

    var fullTextURL: URL? {
        textVersions.first?.formats?.first?.url.flatMap(URL.init(string:))
    }
}

// MARK: - Model

/// Where the bill page's data comes from. Tests swap in stubs.
struct BillDetailSources {
    var bill: (_ id: String) async throws -> Bill?
    var detail: (_ key: BillKey) async throws -> BillsCongressGov.Detail?
    var summaries: (_ key: BillKey) async throws -> [BillsCongressGov.Summary]
    var actions: (_ key: BillKey) async throws -> BillsCongressGov.Records<BillsCongressGov.Action>
    var cosponsors: (_ key: BillKey) async throws -> BillsCongressGov.Records<BillsCongressGov.Person>
    var committees: (_ key: BillKey) async throws -> [BillsCongressGov.Committee]
    var textVersions: (_ key: BillKey) async throws -> [BillsCongressGov.TextVersion]
    var rollCalls: (_ billID: String) async throws -> [RollCall]
    var routings: (_ billID: String) async throws -> [CommitteeRouting]
    var rollCallStats: (_ ids: [String]) async throws -> [RollCallStats]
    var plainEnglish: (_ billID: String) async -> BallotWatchAPI.PlainEnglishResult

    static let live = BillDetailSources(
        bill: { try await BallotWatchAPI.bill(id: $0) },
        detail: { try await BillsCongressGov.detail($0) },
        summaries: { try await BillsCongressGov.summaries($0) },
        actions: { try await BillsCongressGov.actions($0) },
        cosponsors: { try await BillsCongressGov.cosponsors($0) },
        committees: { try await BillsCongressGov.committees($0) },
        textVersions: { try await BillsCongressGov.textVersions($0) },
        rollCalls: { try await BallotWatchAPI.rollCallsForBill($0) },
        routings: { try await BallotWatchAPI.routings(billID: $0) },
        rollCallStats: { try await BallotWatchAPI.rollCallStats(ids: $0) },
        plainEnglish: { await BallotWatchAPI.plainEnglishResult(billID: $0) }
    )
}

@MainActor
final class BillDetailModel: ObservableObject {
    struct Tally: Identifiable {
        let id: String
        let chamber: Chamber?
        let date: String?
        let question: String?
        /// Nil when the record does not say how a new vote ended: the count shows alone.
        let result: String?
        let parties: [PartySplit.Count]
        let yea: Int
        let nay: Int
    }

    /// Publish the database record as soon as it arrives. Congress.gov enriches it in place.
    nonisolated static let congressGovBudget: Duration = .zero

    @Published private(set) var isLoading = true
    @Published private(set) var page: BillPage?
    @Published private(set) var tallies: [Tally] = []
    @Published private(set) var errorMessage: String?
    /// Written by AI from the bill's own text (GET /api/explain).
    @Published private(set) var explanation: BallotWatchAPI.PlainEnglishResult?

    var billTextSourceURL: URL? {
        guard case .ready(let plain) = explanation, plain.source?.kind?.hasPrefix("bill-text") == true else { return nil }
        return plain.sourceURL
    }

    private let billID: String
    private let sources: BillDetailSources
    private let budget: Duration
    /// What came back so far, kept across visits: a visit cut short (the page
    /// left, or the sponsor opened over it) neither asks again for what
    /// arrived nor blanks a section already on screen.
    private var parts = Parts()
    /// The newest visit's number. Only that visit may publish.
    private var visit = 0
    private var finished = false
    private var explanationStarted = false

    init(billID: String, sources: BillDetailSources = .live, budget: Duration = BillDetailModel.congressGovBudget) {
        self.billID = billID
        self.sources = sources
        self.budget = budget
    }

    /// Leaving the page, or opening the sponsor over it, cancels the view's
    /// task. Each appearance until a load finishes starts a new visit, which
    /// takes over from one still winding down, so a quick return still loads.
    func loadIfNeeded() async {
        guard !finished else { return }
        visit += 1
        await load(visit: visit)
    }

    private enum Source: CaseIterable {
        case db, calls, stats, routings, detail, summaries, actions, cosponsors, committees, texts

        var isDatabase: Bool { [.db, .calls, .stats, .routings].contains(self) }
    }

    private struct Parts {
        var db: Bill?
        var detail: BillsCongressGov.Detail?
        var summaries: [BillsCongressGov.Summary] = []
        var actionsPartial = false
        var actions: [BillsCongressGov.Action] = []
        var cosponsorsPartial = false
        var cosponsors: [BillsCongressGov.Person] = []
        var committees: [BillsCongressGov.Committee] = []
        var texts: [BillsCongressGov.TextVersion] = []
        var routings: [CommitteeRouting] = []
        var calls: [RollCall] = []
        var stats: [RollCallStats] = []
        /// Reads that succeeded, in any visit.
        var received: Set<Source> = []
        /// Reads the current visit is still waiting on.
        var pending: Set<Source> = []

        var statsNeeded: Bool { received.contains(.calls) && !calls.isEmpty && !received.contains(.stats) }

        /// A failed or cancelled read (nil) keeps what an earlier visit got.
        mutating func take<T>(_ source: Source, _ value: [T]?, into path: WritableKeyPath<Parts, [T]>) {
            pending.remove(source)
            guard let value else { return }
            self[keyPath: path] = value
            received.insert(source)
        }
    }

    /// One read's answer; nil when it failed, was cancelled, or found nothing.
    private enum Part {
        case db(Bill?)
        case calls([RollCall]?)
        case stats([RollCallStats]?)
        case routings([CommitteeRouting]?)
        case detail(BillsCongressGov.Detail?)
        case summaries([BillsCongressGov.Summary]?)
        case actions(BillsCongressGov.Records<BillsCongressGov.Action>?)
        case cosponsors(BillsCongressGov.Records<BillsCongressGov.Person>?)
        case committees([BillsCongressGov.Committee]?)
        case texts([BillsCongressGov.TextVersion]?)
        case budgetSpent
    }

    private func load(visit mine: Int) async {
        // A reload after a cancelled visit keeps whatever page is up.
        if page == nil { isLoading = true }
        guard let key = BillKey(id: billID) else {
            errorMessage = "Bill not found"
            isLoading = false
            finished = true
            return
        }

        if !explanationStarted {
            explanationStarted = true
            // The first explanation of a bill can take several seconds to
            // write, so it loads beside the page instead of holding it up.
            Task { [billID, sources] in
                let explanation = await sources.plainEnglish(billID)
                self.explanation = explanation
            }
        }

        let billID = self.billID
        let sources = self.sources
        let budget = self.budget
        var shown = page != nil

        func publish() {
            guard let page = Self.makePage(parts, key: key) else { return }
            self.page = page
            tallies = Self.makeTallies(calls: parts.calls, stats: parts.stats)
            shown = true
            isLoading = false
        }

        // Ask only for what no visit has received yet.
        var asks = Source.allCases.filter { $0 != .stats && !parts.received.contains($0) }
        if parts.statsNeeded { asks.append(.stats) }
        parts.pending = Set(asks)

        if !asks.isEmpty {
            await withTaskGroup(of: Part.self) { group in
                func ask(_ source: Source, callIDs: [String]) {
                    switch source {
                    // The database: the page's core, and the roll calls on this bill.
                    case .db: group.addTask { .db(try? await sources.bill(billID)) }
                    case .calls: group.addTask { .calls(try? await sources.rollCalls(billID)) }
                    case .routings: group.addTask { .routings(try? await sources.routings(billID)) }
                    case .stats:
                        // The tallies: one more database read, once the roll calls are in.
                        group.addTask { .stats(try? await sources.rollCallStats(callIDs)) }
                    // Congress.gov, through the site proxy.
                    case .detail: group.addTask { .detail(try? await sources.detail(key)) }
                    case .summaries: group.addTask { .summaries(try? await sources.summaries(key)) }
                    case .actions: group.addTask { .actions(try? await sources.actions(key)) }
                    case .cosponsors: group.addTask { .cosponsors(try? await sources.cosponsors(key)) }
                    case .committees: group.addTask { .committees(try? await sources.committees(key)) }
                    case .texts: group.addTask { .texts(try? await sources.textVersions(key)) }
                    }
                }

                let callIDs = parts.calls.map(\.id)
                for source in asks { ask(source, callIDs: callIDs) }
                group.addTask {
                    try? await Task.sleep(for: budget)
                    return .budgetSpent
                }

                var budgetSpent = false

                while let part = await group.next() {
                    // A newer visit took over: it publishes from here on.
                    guard visit == mine else { group.cancelAll(); break }

                    switch part {
                    case .db(let bill):
                        parts.pending.remove(.db)
                        if let bill { parts.db = bill; parts.received.insert(.db) }
                    case .calls(let calls):
                        parts.take(.calls, calls, into: \.calls)
                        if parts.statsNeeded, !Task.isCancelled {
                            parts.pending.insert(.stats)
                            ask(.stats, callIDs: parts.calls.map(\.id))
                        }
                    case .stats(let stats): parts.take(.stats, stats, into: \.stats)
                    case .routings(let routings): parts.take(.routings, routings, into: \.routings)
                    case .detail(let detail):
                        parts.pending.remove(.detail)
                        if let detail { parts.detail = detail; parts.received.insert(.detail) }
                    case .summaries(let summaries): parts.take(.summaries, summaries, into: \.summaries)
                    case .actions(let records):
                        if let records { parts.actionsPartial = records.hasMore }
                        parts.take(.actions, records?.rows, into: \.actions)
                    case .cosponsors(let records):
                        if let records { parts.cosponsorsPartial = records.hasMore }
                        parts.take(.cosponsors, records?.rows, into: \.cosponsors)
                    case .committees(let committees): parts.take(.committees, committees, into: \.committees)
                    case .texts(let texts): parts.take(.texts, texts, into: \.texts)
                    case .budgetSpent:
                        budgetSpent = true
                        if shown { continue }
                    }

                    let everything = parts.pending.isEmpty
                    // All in: stop the budget timer so the group can finish.
                    if everything { group.cancelAll() }
                    // The page went away; the next visit shows what arrived.
                    if Task.isCancelled { continue }

                    let databaseIn = !parts.pending.contains(where: \.isDatabase)
                        && (parts.db != nil || parts.detail != nil)
                    guard shown || everything || (budgetSpent && databaseIn) else { continue }
                    publish()
                }
            }
        }

        // The page went away mid-load, or a newer visit took over: that
        // visit, or the next appearance, finishes the job.
        if Task.isCancelled || visit != mine { return }
        // Nothing was left to ask: what earlier visits received is the page.
        if !shown { publish() }
        if !shown { errorMessage = "Failed to load bill details. Please try again." }
        parts.pending = []
        isLoading = false
        finished = true
    }

    private static func makePage(_ parts: Parts, key: BillKey) -> BillPage? {
        let db = parts.db
        let detail = parts.detail
        guard detail != nil || db != nil else { return nil }

        let latestAction = detail?.latestAction?.text ?? parts.actions.first?.text
        // The bill and its steps come in answers of their own, and one can be older. Both say how many steps there were.
        let hasAllActions = parts.received.contains(.actions) && !parts.actionsPartial
            && (detail == nil || detail?.actions?.count == parts.actions.count)
            && (latestAction == nil || parts.actions.contains { $0.text?.trimmed == latestAction?.trimmed })
        let title = [detail?.title, db?.title].compactMap { $0?.trimmed }
            .first { BillKey.isRealTitle($0, for: key) && !$0.isEmpty } ?? key.display

        let sponsor: BillPage.Sponsor? = {
            if let s = detail?.sponsors?.first {
                return .init(name: BillPage.personName(s), bioguideID: s.bioguideId,
                             partyLetter: BillsParty.letter(s.party), state: s.state, district: s.district)
            }
            if let db, let name = db.sponsorName, !name.isEmpty {
                return .stored(name, bioguideID: db.sponsorBioguideID, party: db.sponsorParty, state: db.sponsorState)
            }
            return nil
        }()

        // The latest official (CRS) summary; our database keeps the same text.
        let summaryHTML = parts.summaries.filter { $0.text?.trimmed.isEmpty == false }
            .max { ($0.actionDate ?? "") < ($1.actionDate ?? "") }?.text ?? db?.crsSummary
        let paragraphs = BillsFormat.summaryParagraphs(summaryHTML, title: title)

        var committees = parts.committees
        if committees.isEmpty {
            committees = parts.routings
                .filter { $0.subcommitteeName?.isEmpty ?? true }
                .map { .init(chamber: $0.chamberRaw.map { $0.capitalized }, name: $0.committeeName ?? $0.committeeCode) }
        }

        return BillPage(
            key: key, title: title,
            // Until Congress.gov answers, the stage the ETL stored.
            status: BillPage.status(latestAction: latestAction, stage: db?.legislativeStage, actions: parts.actions,
                                    enrolled: parts.texts.contains { $0.type == "Enrolled Bill" }),
            sponsor: sponsor,
            summaryParagraphs: paragraphs,
            summaryPending: paragraphs.isEmpty && parts.pending.contains(.summaries),
            actionsPartial: parts.actionsPartial, hasAllActions: hasAllActions, cosponsorsPartial: parts.cosponsorsPartial,
            actions: BillPage.timeline(parts.actions),
            cosponsors: parts.cosponsors,
            committees: committees,
            committeeCount: detail?.committees?.count ?? 0,
            textVersions: parts.texts,
            congressGovURL: detail?.legislationUrl.flatMap(URL.init(string:)) ?? key.congressGovURL,
            isFallback: detail == nil
        )
    }

    private static func makeTallies(calls: [RollCall], stats: [RollCallStats]) -> [Tally] {
        let byID = Dictionary(stats.map { ($0.rollCallID, $0) }, uniquingKeysWith: { a, _ in a })
        return calls.compactMap { call in
            guard let s = byID[call.id] else { return nil }
            let chamber = call.meta?.chamber
            // Only tallies that pass the sanity check (some ingested rows
            // are double-counted).
            guard FloorVotes.isSane(yea: s.totalYea, nay: s.totalNay, chamber: chamber) else { return nil }
            let result = FloorVotes.deriveResult(question: call.question, yea: s.totalYea, nay: s.totalNay, chamber: chamber,
                                                 description: call.description, officialResult: call.officialResult)
            let parties: [PartySplit.Count] = [
                .init(party: .republican, yes: s.repYea ?? 0, no: s.repNay ?? 0),
                .init(party: .democrat, yes: s.demYea ?? 0, no: s.demNay ?? 0),
                .init(party: .independent, yes: s.indYea ?? 0, no: s.indNay ?? 0)
            ].filter { $0.yes + $0.no > 0 }
            return Tally(id: call.id, chamber: chamber, date: call.votedAt, question: call.question,
                         result: result, parties: parties, yea: s.totalYea, nay: s.totalNay)
        }
    }
}

// MARK: - HTML stripping

extension String {
    /// CRS summaries arrive with light HTML markup.
    var strippingHTML: String {
        replacingOccurrences(of: "<[^>]+>", with: "", options: .regularExpression)
            .replacingOccurrences(of: "&nbsp;", with: " ")
            .replacingOccurrences(of: "&amp;", with: "&")
            .replacingOccurrences(of: "&lt;", with: "<")
            .replacingOccurrences(of: "&gt;", with: ">")
            .replacingOccurrences(of: "&quot;", with: "\"")
            .replacingOccurrences(of: "&#39;", with: "'")
            .trimmed
    }
}
