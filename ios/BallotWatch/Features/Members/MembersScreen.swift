import SwiftUI

/// The Members tab: everyone in Congress with a face, a party and a state,
/// searchable from the system search bar, under a small picture of who holds
/// the seats. Data follows the website's members list (AllPoliticians.jsx).
struct MembersScreen: View {
    @StateObject private var model = MembersModel()
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var size

    private var narrowed: Bool { model.chamberFilter != nil || model.partyFilter != nil || model.stateFilter != nil }
    private var searching: Bool { !model.query.trimmed.isEmpty || narrowed || model.chip != .all }

    var body: some View {
        NavigationStack {
            ScrollView {
                Group {
                    if !model.people.isEmpty { register } else if case .failed(let message) = model.state {
                        ErrorStateView(message: message) { Task { await model.load() } }
                    } else if model.state == .loaded {
                        EmptyStateView(title: "Nobody Listed Yet", message: model.note ?? "Congress.gov lists no members right now.",
                                       action: ("Try again", { Task { await model.load() } }))
                    } else {
                        SkeletonRows(count: 8, faces: true)
                    }
                }
                .column("Members")
                .padding(.top, 8)
                .padding(.bottom, Space.section)
            }
            .pageGround()
            .scrollDismissesKeyboard(.immediately)
            .refreshable { await model.refresh() }
            .searchable(text: $model.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search by name")
            .tabRoot("Members")
            .accountButton { filters }
            .task { await model.loadIfNeeded() }
            .onNewCongress { await model.load() }
        }
        .inkBar()
    }

    private var filters: some View {
        FilterMenu(narrowed: narrowed) {
            Picker("Chamber", selection: $model.chamberFilter) {
                Text("Both chambers").tag(Chamber?.none)
                ForEach(Chamber.allCases, id: \.self) { Text($0.label).tag(Optional($0)) }
            }
            .pickerStyle(.menu)
            Picker("Party", selection: $model.partyFilter) {
                Text("All parties").tag(Party?.none)
                ForEach([Party.democrat, .republican, .independent], id: \.self) { Text($0.label).tag(Optional($0)) }
            }
            .pickerStyle(.menu)
            Picker("State", selection: $model.stateFilter) {
                Text("All states").tag(String?.none)
                ForEach(model.states, id: \.self) { Text(USStates.name(for: $0)).tag(Optional($0)) }
            }
            .pickerStyle(.menu)
        }
        .accessibilityLabel("Filter by chamber, party and state")
        .accessibilityValue(model.narrowedTo.joined(separator: ", "))
    }

    private var register: some View {
        let found = model.filtered
        return LazyVStack(alignment: .leading, spacing: 18) {
            if !searching {
                // While a member can still be missing from the list, nobody
                // knows which seats are empty.
                if let note = model.note {
                    Text(note).plainType(.body).foregroundStyle(theme.ink2)
                } else if model.seatsKnown {
                    Text(model.total).plainType(.secondary).foregroundStyle(theme.ink3)
                    seats.padding(.bottom, 22)
                } else {
                    Skeleton { seats }.padding(.bottom, 22)
                }
            }
            ChoiceBar(choices: MembersModel.Chip.offered().map { ($0, $0.label) }, selection: $model.chip)
            if searching {
                Text((model.narrowedTo + ["\(found.count) \(found.count == 1 ? "member" : "members")"]).joined(separator: ", "))
                    .plainType(.secondary).foregroundStyle(theme.ink2)
            }
            if found.isEmpty {
                EmptyStateView(title: "Nobody Matches That", message: "Check the spelling, or clear the filters.", action: ("Clear all", { model.clear() }))
            }
            ForEach(found.prefix(model.visibleCount)) { member in
                NavigationLink { PoliticianDetailScreen(politician: member) } label: {
                    PersonRow(member, line: line(member)) { EmptyView() }
                }
                .buttonStyle(RowButtonStyle())
                .accessibilityElement(children: .combine)
                .accessibilityHint("Opens the member’s record")
            }
            if model.visibleCount < found.count { ProgressView().frame(maxWidth: .infinity).padding(.vertical, 12).onAppear { model.showMore() } }
        }
    }

    /// With what they are, because a senator can have the same party and state.
    /// Where the line is too short for all of it, it breaks after a comma.
    private func line(_ member: Politician) -> String {
        let words = "\(MembersSeats.role(member)), \(member.partyAndSeat())"
        let unbroken = size.isAccessibilitySize ? words : words.replacingOccurrences(of: "(?<!,) ", with: "\u{00A0}", options: .regularExpression)
        return [unbroken, MembersLeadership.titles()[member.id]].compactMap { $0 }.joined(separator: "\n")
    }

    private var seats: some View {
        VStack(alignment: .leading, spacing: 26) {
            SeatsBar(name: "House", total: 435, majority: 218, counts: model.composition.house, delegates: model.composition.delegates)
            SeatsBar(name: "Senate", total: 100, majority: 51, counts: model.composition.senate)
        }
    }
}

// MARK: - Seats

/// Who holds a chamber: the counts in words and one bar. The only place where
/// the parties have a colour.
private struct SeatsBar: View {
    let name: String
    let total: Int
    let majority: Int
    let counts: MembersModel.Counts
    var delegates = 0
    @Environment(\.theme) private var theme

    private var groups: [(n: Int, word: String, color: Color)] {
        [(counts.r, counts.r == 1 ? "Republican" : "Republicans", theme.party(.republican)),
         (counts.d, counts.d == 1 ? "Democrat" : "Democrats", theme.party(.democrat)),
         (counts.i, counts.i == 1 ? "independent" : "independents", theme.party(.independent)),
         (counts.unlisted, "with no party listed", theme.party(.unknown)),
         (counts.vacant, "vacant", theme.ink3.opacity(0.4))].filter { $0.0 > 0 }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(alignment: .firstTextBaseline, spacing: 2) {
                Text(name).plainType(.heading).foregroundStyle(theme.ink)
                InfoTerm("majority")
                Spacer(minLength: 8)
                Text("\(majority) of \(total) is a majority").plainType(.meta).foregroundStyle(theme.ink3)
            }
            GeometryReader { geo in
                let gap: CGFloat = 4
                let room = geo.size.width - gap * CGFloat(max(groups.count - 1, 0))
                let sum = CGFloat(max(groups.reduce(0) { $0 + $1.n }, 1))
                HStack(spacing: gap) {
                    ForEach(groups, id: \.word) { Capsule().fill($0.color).frame(width: max(4, room * CGFloat($0.n) / sum)) }
                }
            }
            .frame(height: 12)
            .accessibilityHidden(true)
            Text(groups.map { "\($0.n) \($0.word)" }.joined(separator: ", ")
                 + (delegates > 0 ? ". Also \(delegates) delegates, who cannot vote on final passage." : ""))
                .plainType(.secondary).foregroundStyle(theme.ink2)
        }
        .accessibilityElement(children: .contain)
    }
}

// MARK: - Model

/// Where the list of members comes from. Tests swap in stubs.
struct MembersSources {
    var listed: (_ congress: Int) async -> (members: [CongressAPI.MemberSummary], isComplete: Bool) = { await MembersList.fetch(congress: $0) }
    var roster: () async throws -> [Politician] = { try await BallotWatchAPI.allPoliticians() }
    var services: () async -> MemberServices = { await MembersCongressTerm.services() }
    var now: () -> Date = { Date() }
}

@MainActor
final class MembersModel: ObservableObject {
    enum State: Equatable { case idle, loading, loaded, failed(String) }

    enum Chip: CaseIterable {
        case all, leadership, house, senate
        var label: String {
            switch self {
            case .all: return "All"
            case .leadership: return "Leaders"
            case .house: return "House"
            case .senate: return "Senate"
            }
        }

        /// No "Leaders" in a Congress whose leaders we do not have yet.
        static func offered(at now: Date = Date()) -> [Chip] {
            allCases.filter { $0 != .leadership || !MembersLeadership.titles(at: now).isEmpty }
        }
    }

    struct Counts: Equatable {
        var r = 0, d = 0, i = 0, unlisted = 0, vacant = 0
        var held: Int { r + d + i + unlisted }
    }
    struct Composition: Equatable {
        var house = Counts()
        var senate = Counts()
        var delegates = 0
    }

    static let pageSize = 24

    @Published private(set) var state: State = .idle
    /// Those who serve, by surname, each in the seat they hold now. The
    /// Supabase roster also holds people who have left.
    @Published private(set) var people: [Politician] = []
    @Published var query = "" { didSet { visibleCount = Self.pageSize } }
    @Published var partyFilter: Party? { didSet { visibleCount = Self.pageSize } }
    @Published var stateFilter: String? { didSet { visibleCount = Self.pageSize } }
    // The menu's chamber also narrows the leaders. House and Senate stand beside
    // them in the bar too, so choosing in one place clears the other.
    @Published var chamberFilter: Chamber? {
        didSet {
            visibleCount = Self.pageSize
            if chamberFilter != nil, chip != .leadership { chip = .all }
        }
    }
    @Published var chip: Chip = .all {
        didSet {
            visibleCount = Self.pageSize
            if chip == .house || chip == .senate { chamberFilter = nil }
        }
    }
    @Published private(set) var visibleCount = MembersModel.pageSize

    private let sources: MembersSources
    /// Whose members `people` are.
    private var congress: Int?
    /// Counts the loads. An answer to an older one changes nothing.
    private var loads = 0
    @Published private var isComplete = true
    @Published private var datesUnread = false
    /// Everybody who sits is on the list, so an empty seat is empty.
    @Published private(set) var seatsKnown = false

    init(sources: MembersSources = MembersSources()) { self.sources = sources }

    /// Why somebody can be missing from the list, or still on it.
    var note: String? {
        let now = sources.now()
        if CongressAPI.isNew(at: now) && people.count < CongressAPI.fullList { return MemberService.newCongressNote(CongressAPI.sitting(at: now)) }
        if !isComplete { return "The list of members did not load in full, so somebody can be missing. Pull down to try again." }
        return datesUnread ? MemberService.datesUnreadNote : nil
    }

    /// "538 members and delegates in the 119th Congress."
    var total: String { "\(people.count) members and delegates in the \(MembersCongress.ordinal(congress ?? MembersCongress.current)) Congress." }

    var states: [String] { Array(Set(people.map(\.state))).sorted() }

    /// The filters of the menu, in words.
    var narrowedTo: [String] {
        [chamberFilter?.label, partyFilter.map { "\($0.label)s" }, stateFilter.map(USStates.name(for:))].compactMap { $0 }
    }

    func clear() {
        query = ""
        chamberFilter = nil
        partyFilter = nil
        stateFilter = nil
        chip = .all
    }

    /// Web `getRosterComposition`: voting seats only; delegates counted apart.
    var composition: Composition {
        var c = Composition()
        for m in people {
            switch (m.chamber, MembersSeats.isDelegate(m)) {
            case (.senate, _): Self.add(m.party, to: &c.senate)
            case (.house, true): c.delegates += 1
            case (.house, false): Self.add(m.party, to: &c.house)
            }
        }
        c.house.vacant = max(0, 435 - c.house.held)
        c.senate.vacant = max(0, 100 - c.senate.held)
        return c
    }

    private static func add(_ party: Party, to counts: inout Counts) {
        switch party {
        case .democrat: counts.d += 1
        case .republican: counts.r += 1
        case .independent: counts.i += 1
        case .unknown: counts.unlisted += 1
        }
    }

    /// Surname first, as Congress.gov writes "Last, First".
    private static func surnameFirst(_ name: String) -> String {
        let suffixes: Set<String> = ["jr.", "jr", "sr.", "sr", "ii", "iii", "iv"]
        let parts = name.split(separator: " ").map(String.init)
        let core = parts.last.map { suffixes.contains($0.lowercased()) } == true ? parts.dropLast() : parts[...]
        let last = core.last ?? name
        return "\(last), \(core.dropLast().joined(separator: " "))"
    }

    var filtered: [Politician] {
        let q = query.trimmed.lowercased()
        let terms = q.split(separator: " ")
        let leaders = chip == .leadership ? MembersLeadership.titles(at: sources.now()) : [:]
        return people.filter { member in
            if let chamberFilter, member.chamber != chamberFilter { return false }
            if let partyFilter, member.party != partyFilter { return false }
            if let stateFilter, member.state != stateFilter { return false }
            switch chip {
            case .all: break
            case .house: if member.chamber != .house { return false }
            case .senate: if member.chamber != .senate { return false }
            case .leadership: if leaders[member.id] == nil { return false }
            }
            guard !q.isEmpty else { return true }
            let name = member.name.lowercased()
            return name.contains(q) || terms.allSatisfy { name.contains($0) }
        }
    }

    func showMore() { visibleCount += Self.pageSize }

    func loadIfNeeded() async {
        guard state == .idle else { return }
        await refresh()
    }

    /// In its own task: SwiftUI cancels the tab's when the tab is left, and a
    /// refresh when the page changes under it.
    func refresh() async { await Task { await load() }.value }

    func load() async {
        loads += 1
        let mine = loads
        let congress = CongressAPI.sitting(at: sources.now())
        state = .loading
        // The members of the Congress before are not in office any more.
        if self.congress != congress { people = []; seatsKnown = false }
        async let listTask = sources.listed(congress)
        async let servicesTask = sources.services()
        do {
            let roster = try await sources.roster()
            let services = await servicesTask
            guard mine == loads else { return }
            // Who serves by our own dates shows at once, Congress.gov's list
            // when it is in.
            if people.isEmpty { show(roster, listed: [], isFull: false, congress: congress, services: services) }
            let (listed, isWhole) = await listTask
            guard mine == loads else { return }
            // Noon on January 3 went by meanwhile: these members are not in office any more.
            guard congress == CongressAPI.sitting(at: sources.now()) else { return await load() }
            let isFull = isWhole && listed.count >= CongressAPI.fullList
            datesUnread = services.unread
            isComplete = show(roster, listed: listed, isFull: isFull, congress: congress, services: services) && isWhole
            seatsKnown = isFull && isComplete && !services.unread
            // Neither a whole list nor our own dates: what is there would pass for all of Congress.
            let isKnown = isFull || CongressAPI.isNew(at: sources.now()) || services.byID.values.contains { $0.status == .serving }
            if !isKnown { people = [] }
            state = isKnown ? .loaded : .failed("The list of current members did not load.")
        } catch {
            guard mine == loads else { return }
            state = .failed((error as? LocalizedError)?.errorDescription ?? error.localizedDescription)
        }
    }

    /// Gives back false when somebody who sits has no place on the page: nobody
    /// knows their chamber or their state yet.
    @discardableResult
    private func show(_ roster: [Politician], listed: [CongressAPI.MemberSummary], isFull: Bool, congress: Int, services: MemberServices) -> Bool {
        let known = Dictionary(roster.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
        var rows: [String: (name: String, person: Politician)] = [:]
        let sitting = CongressAPI.putRight(listed, congress: congress, isFull: isFull, services: services.byID)
        for member in sitting {
            // The roster has no new member before their first recorded vote.
            guard rows[member.bioguideID] == nil, let person = known[member.bioguideID]?.inSeat(of: member) ?? Politician(listed: member) else { continue }
            rows[member.bioguideID] = ((member.name.isEmpty ? Self.surnameFirst(person.name) : member.name).lowercased(), person)
        }
        people = rows.values.sorted { $0.name < $1.name }.map(\.person)
        self.congress = congress
        return rows.count == Set(sitting.map(\.bioguideID)).count
    }
}
