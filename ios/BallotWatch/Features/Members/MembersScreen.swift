import SwiftUI

/// The Members tab: everyone in Congress with a face, a party and a state,
/// searchable from the system search bar, under a small picture of who holds
/// the seats. Data follows the website's members list (AllPoliticians.jsx).
struct MembersScreen: View {
    @StateObject private var model = MembersModel()
    @Environment(\.theme) private var theme

    private var narrowed: Bool { model.partyFilter != nil || model.stateFilter != nil }
    private var searching: Bool { !model.query.trimmed.isEmpty || narrowed || model.chip != .all }

    var body: some View {
        NavigationStack {
            ScrollView {
                Group {
                    if !model.all.isEmpty { register } else if case .failed(let message) = model.state {
                        ErrorStateView(message: message) { Task { await model.load() } }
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
            .refreshable { await model.load() }
            .searchable(text: $model.query, placement: .navigationBarDrawer(displayMode: .always), prompt: "Search by name")
            .tabRoot("Members")
            .accountButton { filters }
            .task { await model.loadIfNeeded() }
        }
        .inkBar()
    }

    private var filters: some View {
        FilterMenu(narrowed: narrowed) {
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
        .accessibilityLabel("Filter by party and state")
        .accessibilityValue([model.partyFilter?.label, model.stateFilter.map(USStates.name(for:))].compactMap { $0 }.joined(separator: ", "))
    }

    private var register: some View {
        LazyVStack(alignment: .leading, spacing: 18) {
            if !searching {
                // While a new Congress is still being filled in, a missing member
                // is no empty seat.
                if let note = model.note {
                    Text(note).plainType(.body).foregroundStyle(theme.ink2)
                } else {
                    seats.padding(.bottom, 22)
                }
            }
            ChoiceBar(choices: MembersModel.Chip.offered().map { ($0, $0.label) }, selection: $model.chip)
            if searching {
                Text([model.partyFilter.map { "\($0.label)s" }, model.stateFilter.map(USStates.name(for:)),
                      "\(model.filtered.count) \(model.filtered.count == 1 ? "member" : "members")"].compactMap { $0 }.joined(separator: ", "))
                    .plainType(.secondary).foregroundStyle(theme.ink2)
            }
            if model.filtered.isEmpty {
                EmptyStateView(title: "Nobody Matches That", message: "Check the spelling, or clear the filters.",
                               action: ("Clear all", { model.query = ""; model.partyFilter = nil; model.stateFilter = nil; model.chip = .all }))
            }
            ForEach(model.visible) { member in
                NavigationLink { PoliticianDetailScreen(politician: member) } label: {
                    PersonRow(member, line: line(member)) { EmptyView() }
                }
                .buttonStyle(RowButtonStyle())
                .accessibilityElement(children: .combine)
                .accessibilityHint("Opens the member’s record")
            }
            if model.hasMore { ProgressView().frame(maxWidth: .infinity).padding(.vertical, 12).onAppear { model.showMore() } }
        }
    }

    private func line(_ member: Politician) -> String {
        [member.partyAndSeat(district: model.district(for: member)), MembersLeadership.titles()[member.id]].compactMap { $0 }.joined(separator: "\n")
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

    struct Counts: Equatable { var r = 0, d = 0, i = 0, vacant = 0 }
    struct Composition: Equatable {
        var house = Counts()
        var senate = Counts()
        var delegates = 0
    }

    static let pageSize = 24

    @Published private(set) var state: State = .idle
    @Published private(set) var roster: [Politician] = []
    @Published private(set) var enrichment: [String: MembersRosterEnrichment.Entry] = [:]
    @Published var query = "" { didSet { visibleCount = Self.pageSize } }
    @Published var chamberFilter: Chamber? { didSet { visibleCount = Self.pageSize } }
    @Published var partyFilter: Party? { didSet { visibleCount = Self.pageSize } }
    @Published var stateFilter: String? { didSet { visibleCount = Self.pageSize } }
    @Published var chip: Chip = .all { didSet { visibleCount = Self.pageSize } }
    @Published private(set) var visibleCount = MembersModel.pageSize

    /// Those who serve. The Supabase roster also holds people who have left.
    var all: [Politician] { roster.filter { enrichment[$0.id] != nil } }

    /// What to say while a new Congress is still being filled in.
    var note: String? {
        if CongressAPI.isNew() && all.count < CongressAPI.fullList { return MemberService.newCongressNote(CongressAPI.currentCongress) }
        return datesUnread ? MemberService.datesUnreadNote : nil
    }
    @Published private var datesUnread = false

    var states: [String] { Array(Set(all.map(\.state))).sorted() }

    func district(for member: Politician) -> Int? {
        if let d = enrichment[member.id]?.district { return d }
        return member.district.flatMap(Int.init)
    }

    /// Web `getRosterComposition`: voting seats only; delegates counted apart.
    var composition: Composition {
        var c = Composition()
        for m in all {
            switch (m.chamber, MembersSeats.isDelegate(m), m.party) {
            case (_, _, .unknown): continue
            case (.senate, _, let p): Self.add(p, to: &c.senate)
            case (.house, true, _): c.delegates += 1
            case (.house, false, let p): Self.add(p, to: &c.house)
            }
        }
        c.house.vacant = max(0, 435 - (c.house.r + c.house.d + c.house.i))
        c.senate.vacant = max(0, 100 - (c.senate.r + c.senate.d + c.senate.i))
        return c
    }

    private static func add(_ party: Party, to counts: inout Counts) {
        switch party {
        case .democrat: counts.d += 1
        case .republican: counts.r += 1
        case .independent: counts.i += 1
        case .unknown: break
        }
    }

    /// Surname order, as the web sorts Congress.gov's "Last, First" names.
    private func sortKey(_ m: Politician) -> String {
        if let name = enrichment[m.id]?.sortName, !name.isEmpty { return name.lowercased() }
        let suffixes: Set<String> = ["jr.", "jr", "sr.", "sr", "ii", "iii", "iv"]
        let parts = m.name.split(separator: " ").map(String.init)
        let core = parts.last.map { suffixes.contains($0.lowercased()) } == true ? parts.dropLast() : parts[...]
        let last = core.last ?? m.name
        return "\(last), \(core.dropLast().joined(separator: " "))".lowercased()
    }

    var filtered: [Politician] {
        var result = all
        let q = query.trimmed.lowercased()
        if !q.isEmpty {
            let terms = q.split(separator: " ").map(String.init)
            result = result.filter { member in
                let name = member.name.lowercased()
                return name.contains(q) || terms.allSatisfy { name.contains($0) }
            }
        }
        if let chamberFilter { result = result.filter { $0.chamber == chamberFilter } }
        if let partyFilter { result = result.filter { $0.party == partyFilter } }
        if let stateFilter { result = result.filter { $0.state == stateFilter } }
        switch chip {
        case .all: break
        case .house: result = result.filter { $0.chamber != .senate }
        case .senate: result = result.filter { $0.chamber == .senate }
        case .leadership:
            let leaders = MembersLeadership.titles()
            result = result.filter { leaders[$0.id] != nil }
        }
        return result.sorted { sortKey($0) < sortKey($1) }
    }

    var visible: [Politician] { Array(filtered.prefix(visibleCount)) }
    var hasMore: Bool { visibleCount < filtered.count }

    func showMore() { visibleCount += Self.pageSize }

    func loadIfNeeded() async {
        guard state == .idle else { return }
        await load()
    }

    func load() async {
        state = .loading
        let congress = CongressAPI.currentCongress
        async let listTask = MembersRosterEnrichment.fetch(congress: congress)
        async let servicesTask = MembersCongressTerm.services()
        do {
            let people = try await BallotWatchAPI.allPoliticians()
            let dates = await servicesTask
            let services = dates ?? [:]
            // Who serves by our own dates shows at once, Congress.gov's list
            // when it is in.
            if enrichment.isEmpty { list([], congress: congress, services: services) }
            roster = people
            let listed = await listTask
            // Noon on January 3 went by meanwhile: these members are not in office any more.
            guard congress == CongressAPI.currentCongress else {
                enrichment = [:]
                return await load()
            }
            datesUnread = dates == nil
            guard listed.count >= CongressAPI.fullList || !services.isEmpty else {
                state = .failed("The list of current members did not load.")
                return
            }
            list(listed, congress: congress, services: services)
            state = .loaded
        } catch {
            state = .failed((error as? LocalizedError)?.errorDescription ?? error.localizedDescription)
        }
    }

    private func list(_ listed: [CongressAPI.MemberSummary], congress: Int, services: [String: MemberService]) {
        let serving = CongressAPI.putRight(listed, congress: congress, isFull: listed.count >= CongressAPI.fullList, services: services)
        enrichment = Dictionary(serving.map { ($0.bioguideID, .init(district: $0.district, sortName: $0.name)) }, uniquingKeysWith: { a, _ in a })
    }
}
