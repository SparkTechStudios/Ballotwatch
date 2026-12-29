import SwiftUI

/// A member's page: the portrait and the name under the sky, as on the website,
/// then the record: three figures, every vote with its Yes or No as large as
/// the title beside it, and what stands behind them.
struct PoliticianDetailScreen: View {
    let politician: Politician
    @StateObject private var model: PoliticianDetailModel
    @StateObject private var gists = VoteGists()
    @EnvironmentObject private var userData: UserData
    @Environment(\.theme) private var theme
    @State private var selected: Panel?
    @State private var destination: Destination?
    @State private var pending: Destination?

    private enum Panel: Identifiable {
        case vote(ProfileVote), fact(String, String), ideology, money
        var id: String {
            switch self {
            case .vote(let item): item.id
            case .fact(let title, _): title
            case .ideology: "ideology"
            case .money: "money"
            }
        }
    }
    private enum Destination: Hashable { case bill(String), roll(String, String?) }

    init(politician: Politician) {
        self.politician = politician
        _model = StateObject(wrappedValue: PoliticianDetailModel(politician: politician))
    }

    var body: some View {
        SkyPage(title: model.name) { header } content: {
            VStack(alignment: .leading, spacing: Space.section) {
                figures
                recent
                if let notable = model.notable {
                    pattern("Close Votes With Their Party", notable.typical)
                    pattern("Close Votes Against Their Party", notable.atypical)
                }
                if let estimate = model.ideology, estimate.available, let placement = estimate.placement {
                    VStack(alignment: .leading, spacing: 20) {
                        SectionTitle("Where They Stand")
                        Text(estimate.label).plainType(.lede)
                        MembersIdeologyScale(placement: placement)
                        Button("How the estimate works") { selected = .ideology }.buttonStyle(SecondaryButtonStyle())
                    }
                }
                if !model.financeRecordMissing { money }
                if let attribution = model.profile?.depiction?.attribution {
                    Text("Photo: \(MembersFormat.stripTags(attribution))").plainType(.secondary).foregroundStyle(theme.ink3)
                }
            }
        }
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ShareButton(url: Config.siteURL.appendingPathComponent("politician/\(politician.id.uppercased())/record"))
            }
        }
        .sheet(item: $selected, onDismiss: { destination = pending; pending = nil }) { panel in
            switch panel {
            case .vote(let item):
                VoteSheet(gists: gists, item: item,
                          memberName: model.profile?.lastName ?? model.name, party: model.effectiveParty,
                          openBill: { navigate(.bill($0)) }, openRoll: { navigate(.roll($0, item.call?.question)) })
            case .fact(let title, let detail): InfoPanel(title) { Text(detail) }
            case .ideology:
                InfoPanel("How The Estimate Works") {
                    if let e = model.ideology {
                        Text("Voteview places this member on its liberal to conservative scale using \(e.votes.formatted()) recorded votes in the \(MembersCongress.label(e.congress)). Its model confidence is \(e.confidence.lowercased()).")
                        Text("This measures voting behavior. The member’s official party is \(model.member.party.label).")
                    }
                    VStack(alignment: .leading, spacing: 0) {
                        Link("Voteview methodology", destination: VoteviewIdeology.methodologyURL)
                        Link("Request a correction", destination: VoteviewIdeology.correctionURL)
                    }
                    .buttonStyle(SecondaryButtonStyle())
                }
            case .money:
                InfoPanel("Campaign Finance") {
                    if let f = model.finance { MemberFinanceDetails(finance: f) }
                }
            }
        }
        .navigationDestination(item: $destination) { route in
            switch route {
            case .bill(let id): BillDetailScreen(billID: id)
            case .roll(let id, let question): RollCallMembersScreen(rollCallID: id, question: question)
            }
        }
        .task { await model.load() }
        .onNewCongress { await model.reload() }
        .task(id: model.visibleBillIDs) { await gists.loadVisible(model.visibleBillIDs) }
    }

    private func navigate(_ next: Destination) { pending = next; selected = nil }

    // MARK: Header

    private var header: some View {
        VStack(spacing: 0) {
            Portrait(bioguideID: politician.id, name: model.name,
                     depiction: MemberImage.stripDoublePrefix(model.profile?.depiction?.imageUrl).flatMap(URL.init(string:)), width: 140)
            Text(model.name).plainType(.display).accessibilityAddTraits(.isHeader).padding(.top, 20)
            // Who they are stays blank until it is known whether they still serve.
            Text(model.standing).font(Typo.label(18)).opacity(model.described ? 1 : 0).padding(.top, 12)
            InfoPhrase(model.member.party.label, term: "party").font(Typo.label(18))
            if model.described, !model.serviceLine.isEmpty { Text(model.serviceLine).plainType(.body).padding(.top, 6) }
            ViewThatFits(in: .horizontal) {
                HStack(spacing: 12) { actions }
                VStack(spacing: 12) { actions }
            }
            .padding(.top, 24)
        }
    }

    @ViewBuilder private var actions: some View {
        Button(userData.isFollowing(memberID: politician.id) ? "Unfollow" : "Follow") {
            userData.toggleFollow(memberID: politician.id)
        }
        .buttonStyle(PrimaryButtonStyle(fullWidth: false))
        .sensoryFeedback(.selection, trigger: userData.isFollowing(memberID: politician.id))
        if model.hasOffice, let phone = model.profile?.addressInformation?.phoneNumber?.filter(\.isNumber), !phone.isEmpty, let url = URL(string: "tel:\(phone)") {
            Link("Call office", destination: url).buttonStyle(OutlineButtonStyle())
        }
        if model.hasOffice, let url = model.profile?.officialWebsiteUrl.flatMap(URL.init(string:)) {
            Link("Website", destination: url).buttonStyle(OutlineButtonStyle())
        }
    }

    // MARK: Figures

    private var figures: some View {
        let values: [(String?, String, String)] = [
            (model.loyalty.map { "\($0)%" }, "votes with their party", "Yes and no votes that matched the member’s caucus majority, divided by all of the member’s yes and no votes. Present votes and absences are excluded."),
            (model.attendance.map { "\($0)%" }, "of votes attended", "Yes, no and present count as attendance. The denominator includes recorded absences."),
            (model.count.map(String.init), model.congress == MembersCongress.current ? "votes this Congress" : "votes in the \(MembersCongress.label(model.congress))", "The number of recorded roll calls for this member in the \(MembersCongress.label(model.congress)), including votes marked absent.")
        ]
        return FactRow(facts: values.compactMap { value, label, detail in
            guard let value else { return nil }
            return .init(value: value, label: label, action: { selected = .fact("\(value) \(label.capitalized)", detail) })
        })
    }

    // MARK: Votes

    private var recent: some View {
        VStack(alignment: .leading, spacing: 24) {
            SectionTitle("Recent Votes")
            ChoiceBar(choices: [(false, "All"), (true, "Against their party")], selection: $model.againstOnly)
            if model.loading && model.votes.isEmpty {
                SkeletonRows(count: 4)
            } else if let error = model.voteError {
                Text(error).plainType(.body).foregroundStyle(theme.ink2)
                Button("Try again") { Task { await model.reload() } }.buttonStyle(SecondaryButtonStyle())
            } else if model.againstOnly && model.splitsUnread {
                // Without how the parties split, a vote against one's own does not show.
                Text("We could not check how the parties split on every vote.").plainType(.body).foregroundStyle(theme.ink2)
                Button("Try again") { Task { await model.loadVotes() } }.buttonStyle(SecondaryButtonStyle())
            } else if model.visible.isEmpty {
                Text(!model.againstOnly ? "No recorded votes for this Congress." : model.hasParty ? "No recorded votes against their party."
                    : "An independent, and no party caucus is on record, so there is no party to compare with.")
                    .plainType(.body).foregroundStyle(theme.ink2)
            }
            if !model.visible.isEmpty { recentDays }
            if model.visible.count < model.filtered.count {
                Button("Show more") { model.limit += 10 }.buttonStyle(OutlineButtonStyle(fullWidth: true))
            }
            AILine(text: "A bill’s description is its official summary or, where there is none, written by AI from the bill’s text.")
        }
    }

    private var recentDays: some View {
        VStack(alignment: .leading, spacing: 32) {
            ForEach(PoliticianDetailModel.dayGroups(model.visible, calendar: PoliticianDetailModel.voteCalendar)) { group in
                VStack(alignment: .leading, spacing: 22) {
                    if let date = group.date {
                        Text(PoliticianDetailModel.voteDateLabel(date, weekday: true, calendar: PoliticianDetailModel.voteCalendar))
                            .font(Typo.label(16, relativeTo: .callout)).foregroundStyle(theme.ink3)
                            .accessibilityAddTraits(.isHeader)
                    }
                    ForEach(group.blocks) { block($0) }
                }
            }
        }
    }

    private func block(_ votes: PoliticianDetailModel.BillBlock, includeDate: Bool = false) -> some View {
        func line(_ item: ProfileVote) -> VoteBlock.Line {
            let date = includeDate ? item.vote.date.map {
                PoliticianDetailModel.voteDateLabel($0, weekday: false, calendar: PoliticianDetailModel.voteCalendar)
            } : nil
            return VoteBlock.Line(id: item.id, answer: item.answer, spoken: item.position, date: date, result: item.result) { selected = .vote(item) }
        }
        let first = votes.first
        let loading = first.billID.map { !gists.checked.contains($0) && !gists.failed.contains($0) } ?? false
        return VoteBlock(title: first.title, first: line(first), additional: votes.additional.map(line),
                         gist: first.rowGist(cached: gists.summaries), loadingGist: loading)
    }

    @ViewBuilder private func pattern(_ title: String, _ items: [ProfileVote]) -> some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 24) {
                SectionTitle(title)
                ForEach(items) { block(.init(first: $0), includeDate: true) }
            }
        }
    }

    private var money: some View {
        VStack(alignment: .leading, spacing: 18) {
            SectionTitle("Money")
            if let f = model.finance {
                Button { selected = .money } label: {
                    VStack(alignment: .leading, spacing: 8) {
                        Text(MembersFormat.currency(f.totalRaised)).plainType(.figure).foregroundStyle(theme.ink)
                        Text(model.financeSource(f)).plainType(.body).foregroundStyle(theme.ink2)
                    }
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(RowButtonStyle())
                .accessibilityIdentifier("profileFinance")
                Button("Where it came from") { selected = .money }.buttonStyle(SecondaryButtonStyle())
            } else if let message = model.financeMessage {
                Text(message).plainType(.body).foregroundStyle(theme.ink2)
            } else {
                Skeleton { Text("$1,000,000").plainType(.figure) }
            }
        }
    }
}

@MainActor
final class PoliticianDetailModel: ObservableObject {
    let politician: Politician
    @Published private(set) var profile: MembersCongressProfile?
    /// Who serves, by the rule the website uses too.
    @Published private(set) var service = MemberService([])
    /// Our own dates, or the votes that can speak against them, could not be read.
    @Published private(set) var serviceUnread = false
    @Published private(set) var described = false
    @Published private(set) var stats: MemberStats?
    @Published private(set) var votes: [ProfileVote] = []
    @Published private(set) var ideology: VoteviewIdeology.Estimate?
    @Published private(set) var finance: FECService.CampaignFinance?
    @Published private(set) var financeRecordMissing = false
    @Published private(set) var financeMessage: String?
    @Published private(set) var loading = true
    @Published private(set) var voteError: String?
    /// How the member's own party voted could not be read for some of the votes.
    @Published private(set) var splitsUnread = false
    @Published private(set) var notable: (typical: [ProfileVote], atypical: [ProfileVote])?
    @Published var againstOnly = false { didSet { limit = 10 } }
    @Published var limit = 10
    private var loaded = false
    /// Count the reads of the votes, and of the biography. An answer to an older
    /// one changes nothing.
    private var voteReads = 0
    private var bioReads = 0
    private let sources: MemberPageSources
    init(politician: Politician, sources: MemberPageSources = MemberPageSources()) {
        self.politician = politician
        self.sources = sources
    }

    struct BillBlock: Identifiable {
        let first: ProfileVote
        var additional: [ProfileVote] = []
        var id: String { first.id }
    }

    struct DayGroup: Identifiable {
        let date: Date?
        var blocks: [BillBlock] = []
        var id: Date? { date }
    }

    // Vote dates arrive as UTC calendar dates. Local midnight conversion could
    // otherwise move a House vote to the previous day on a US phone.
    static let voteCalendar: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }()

    static func dayGroups(_ votes: [ProfileVote], calendar: Calendar) -> [DayGroup] {
        var groups: [DayGroup] = []
        var days: [Date?: Int] = [:]
        var bills: [Date: [String: Int]] = [:]
        for vote in votes {
            let day = vote.vote.date.map(calendar.startOfDay(for:))
            let index = days[day] ?? groups.count
            if index == groups.count {
                days[day] = index
                groups.append(DayGroup(date: day))
            }
            if let day, let bill = vote.billID, let block = bills[day]?[bill] {
                groups[index].blocks[block].additional.append(vote)
            } else {
                if let day, let bill = vote.billID { bills[day, default: [:]][bill] = groups[index].blocks.count }
                groups[index].blocks.append(BillBlock(first: vote))
            }
        }
        return groups
    }

    private static func makeVoteDateFormatter(_ format: String) -> DateFormatter {
        let formatter = DateFormatter()
        formatter.locale = Locale(identifier: "en_US_POSIX")
        formatter.calendar = voteCalendar
        formatter.timeZone = voteCalendar.timeZone
        formatter.dateFormat = format
        return formatter
    }

    private static let weekdayFormatter = makeVoteDateFormatter("EEE, MMM d")
    private static let monthDayFormatter = makeVoteDateFormatter("MMM d")

    static func voteDateLabel(_ date: Date, weekday: Bool, now: Date = .now, calendar: Calendar) -> String {
        let formatter = weekday ? weekdayFormatter : monthDayFormatter
        if formatter.calendar.identifier != calendar.identifier { formatter.calendar = calendar }
        if formatter.timeZone != calendar.timeZone { formatter.timeZone = calendar.timeZone }
        let label = formatter.string(from: date)
        if calendar.isDate(date, equalTo: now, toGranularity: .year) { return label }
        return "\(label), \(calendar.component(.year, from: date))"
    }

    var name: String { profile?.directOrderName ?? politician.name }
    var congress: Int { stats?.congress ?? MembersCongress.current }
    var effectiveParty: Party { VotingPatterns.effectiveParty(bioguideID: politician.id, party: member.party) }
    /// Nobody answers for somebody who left. When our own dates do not say,
    /// Congress.gov may, for the Congress that sits now.
    var hasOffice: Bool {
        switch service.status {
        case .serving: return true
        case .left: return false
        case .unknown:
            return service.awaiting == nil && profile?.currentMember == true && profile?.currentTerm?.congress == service.seated
        }
    }
    /// The member in the seat they hold, or held last. Our own dates say which
    /// that is. While they do not, Congress.gov's profile does, with a district
    /// only from the Congress that sits now: lines change. Same as `seatOf` in
    /// shared/memberRecord.js.
    var member: Politician {
        guard service.status == .unknown else { return politician.inSeat(of: service) }
        let term = profile?.currentTerm
        let district = term.flatMap { $0.congress == service.seated ? $0.district : nil }
            ?? service.seat.flatMap { $0.congress == service.seated ? $0.district.flatMap(Int.init) : nil }
        return politician.inSeat(Chamber(raw: term?.chamber) ?? politician.chamber, district: district)
    }
    /// "Senator, North Dakota", "Former U.S. Senator for South Carolina".
    var standing: String {
        switch service.status {
        case .left: seat
        case .serving: "\(member.job()), \(seat)"
        case .unknown: "\(member.job(hasOffice ? .serving : .unknown)), \(seat)"
        }
    }
    var seat: String {
        let state = profile?.state ?? USStates.name(for: politician.state)
        if service.status == .left, let seat = service.seat { return MembersSeats.former(seat, state: state) }
        guard !MembersSeats.isDelegate(member), let d = member.district.flatMap(Int.init) else { return state }
        return d == 0 ? "\(state) at large" : "\(state)’s \(MembersFormat.districtOrdinal(d)) District"
    }
    /// How long they have served, or that nobody could check.
    var serviceLine: String {
        serviceUnread ? "We could not check just now whether \(name) is in office." : service.sentence
    }
    var count: Int? { stats?.totalVotes ?? (loading || voteError != nil ? nil : votes.count) }
    var attendance: Int? {
        // The vote feed includes no eligibility flag for territorial or DC seats.
        guard !MembersSeats.isDelegate(member) else { return nil }
        if let rate = stats?.participationPct { return Int(rate.rounded()) }
        return Self.attended(votes.map(\.vote.position))
    }
    /// Percent of votes attended, from the votes alone. A vote by name is a vote
    /// cast. An answer that is not on record is in neither count, so it cannot
    /// read as an absence.
    static func attended(_ positions: [VotePosition]) -> Int? {
        let known = positions.filter { [.yea, .nay, .present, .candidate, .notVoting].contains($0) }
        guard !known.isEmpty else { return nil }
        return percent(known.filter { $0 != .notVoting }.count, of: known.count)
    }
    /// An independent without a caucus has no party to be compared with, only themselves.
    var hasParty: Bool { effectiveParty != .independent }
    var loyalty: Int? {
        guard hasParty else { return nil }
        // The totals are of one Congress and the votes below can go back into the
        // one before, so the votes only answer while there are no totals.
        if let stats { return stats.partyAgreementPct.map { Int($0.rounded()) } }
        let substantive = votes.filter { [.yea, .nay].contains($0.vote.position) }
        guard !substantive.isEmpty, !substantive.contains(where: isUnchecked) else { return nil }
        let matches = substantive.filter { vote in
            vote.vote.position == VotingPatterns.partyMajorityDirection(stats: vote.stats, party: effectiveParty)
        }
        return Self.percent(matches.count, of: substantive.count)
    }
    /// How their own party voted is not on record, so nobody can compare. They
    /// voted themselves, so a party without a vote is a count that is missing.
    private func isUnchecked(_ item: ProfileVote) -> Bool {
        [.yea, .nay].contains(item.vote.position) && VotingPatterns.counts(stats: item.stats, party: effectiveParty) == nil
    }
    private static func percent(_ n: Int, of total: Int) -> Int {
        Int((Double(n) / Double(total) * 100).rounded())
    }
    var filtered: [ProfileVote] {
        guard againstOnly else { return votes }
        return votes.filter { item in
            guard [.yea, .nay].contains(item.vote.position),
                  let side = VotingPatterns.partyMajorityDirection(stats: item.stats, party: effectiveParty) else { return false }
            return item.vote.position != side
        }
    }
    var visible: [ProfileVote] { Array(filtered.prefix(limit)) }
    var visibleBillIDs: [String] {
        Array(Set((visible + (notable?.typical ?? []) + (notable?.atypical ?? [])).compactMap(\.billID))).sorted()
    }
    func load() async {
        guard !loaded else { return }
        async let voting: Void = loadVotes()
        async let rest: Void = loadBioAndFinance()
        ideology = try? await sources.ideology(politician.id)
        _ = await (voting, rest)
        loaded = !Task.isCancelled
    }
    /// What a new Congress changes: the votes, the totals, and maybe the seat.
    func reload() async {
        async let voting: Void = loadVotes()
        async let bio: Void = loadBio()
        _ = await (voting, bio)
    }
    func loadBio() async {
        bioReads += 1
        let mine = bioReads
        async let p = sources.profile(politician.id)
        async let s = readServices()
        // Together, so that no office shows up before it is known who left.
        let (found, services) = await (p, s)
        guard mine == bioReads, !Task.isCancelled else { return }
        profile = found ?? profile
        serviceUnread = services.unread
        service = services[politician.id] ?? MemberService([], now: sources.now())
        compare()
        withAnimation(Motion.short) { described = true }
    }
    /// From their dates and, for somebody who left, the votes since then. The
    /// votes on the page can be of a Congress before those.
    private func readServices() async -> MemberServices {
        guard let terms = await sources.terms(politician.id) else { return MemberServices(unread: true) }
        return await MemberServices.reckon(terms, now: sources.now(), votes: sources.votesSinceLeaving)
    }
    /// Their votes beside those of their party, which comes with the seat.
    private func compare() {
        splitsUnread = hasParty && votes.contains { $0.vote.rollCallID != nil && isUnchecked($0) }
        guard votes.count >= 50 else { notable = nil; return }
        let rolls = Dictionary(votes.compactMap { item in item.vote.rollCallID.map { ($0, item) } }, uniquingKeysWith: { a, _ in a })
        let ranked = VotingPatterns.rankNotableVotes(bioguideID: politician.id, party: member.party, votes: votes.map(\.vote),
                                                    statsByRollCall: rolls.compactMapValues(\.stats),
                                                    billForRoll: rolls.compactMapValues(\.call?.billID))
        let byID = Dictionary(uniqueKeysWithValues: votes.map { ($0.id, $0) })
        notable = (ranked.typical.compactMap { byID[$0.id] }, ranked.atypical.compactMap { byID[$0.id] })
    }
    func financeSource(_ f: FECService.CampaignFinance) -> String {
        let race = f.raceElsewhere.map { " in the race for the \($0 == .senate ? "Senate" : "House")" } ?? ""
        let raised = "Raised in the \(f.cycle) cycle\(race)"
        if f.individualTotal > f.totalRaised / 2 { return raised + ", mostly from individuals." }
        if f.pacTotal > f.totalRaised / 2 { return raised + ", mostly from PACs." }
        if f.individualTotal > 0 || f.pacTotal > 0 {
            return raised + ". Individuals gave \(MembersFormat.currency(f.individualTotal)) and PACs gave \(MembersFormat.currency(f.pacTotal))."
        }
        return raised + "."
    }

    /// Whose campaign it is depends on whether they have left.
    private func loadBioAndFinance() async {
        await loadBio()
        await loadFinance()
    }
    private func loadFinance() async {
        do { finance = try await sources.finance(politician, service.status == .left ? service.until : nil) }
        catch FECService.ServiceError.candidateNotFound, FECService.ServiceError.totalsNotFound { financeRecordMissing = true }
        catch { financeMessage = "Campaign finance could not be loaded." }
    }
    func loadVotes() async {
        voteReads += 1
        let mine = voteReads
        loading = true
        voteError = nil
        defer { if mine == voteReads { loading = false } }
        do {
            let totals = try? await sources.stats(politician.id)
            guard mine == voteReads else { return }
            stats = totals
            let records = try await sources.votes(politician.id, congress)
            let ids = Array(Set(records.compactMap(\.rollCallID)))
            var calls: [String: RollCall] = [:]
            var counts: [String: RollCallStats] = [:]
            await withTaskGroup(of: ([RollCall]?, [RollCallStats]?).self) { [sources] group in
                for offset in stride(from: 0, to: ids.count, by: 150) {
                    let chunk = Array(ids[offset..<min(offset + 150, ids.count)])
                    group.addTask {
                        async let roll = twice { try await sources.rollCalls(chunk) }
                        async let stats = twice { try await sources.splits(chunk) }
                        return (await roll, await stats)
                    }
                }
                for await (rolls, stats) in group {
                    for roll in rolls ?? [] { calls[roll.id] = roll }
                    for stat in stats ?? [] { counts[stat.rollCallID] = stat }
                }
            }
            let missing = Array(Set(records.filter { $0.bill?.title == nil }.compactMap { vote in
                vote.billID ?? vote.rollCallID.flatMap { calls[$0]?.billID }
            }))
            var titles: [String: String] = [:]
            for i in stride(from: 0, to: missing.count, by: 100) {
                let bills = try? await sources.bills(Array(missing[i..<min(i + 100, missing.count)]))
                for bill in bills ?? [] { titles[bill.id] = bill.title }
            }
            let shown = await sources.withoutFalseAbsences(records, calls)
            try Task.checkCancellation()
            guard mine == voteReads else { return }
            var seen = Set<String>()
            votes = shown.filter { seen.insert($0.id).inserted }.map { vote in
                let call = vote.rollCallID.flatMap { calls[$0] }
                return ProfileVote(vote: vote, call: call, stats: vote.rollCallID.flatMap { counts[$0] },
                                   fallbackTitle: (vote.billID ?? call?.billID).flatMap { titles[$0] })
            }
            compare()
        } catch { if mine == voteReads, !Task.isCancelled { voteError = "The voting record could not be loaded." } }
    }
}

/// Where a member's page comes from. Tests swap in stubs.
struct MemberPageSources {
    var profile: (_ id: String) async -> MembersCongressProfile? = { try? await MembersCongressProfile.fetch(bioguideID: $0) }
    /// nil when they cannot be read, also the second time.
    var terms: (_ id: String) async -> [MembersCongressTerm]? = { id in await twice { try await MembersCongressTerm.all(bioguideID: id) } }
    var votesSinceLeaving: (_ left: [String: MemberService]) async throws -> [String: String] = { try await MembersCongressTerm.votesSinceLeaving($0) }
    var stats: (_ id: String) async throws -> MemberStats? = { try await BallotWatchAPI.memberStats(politicianID: $0) }
    var votes: (_ id: String, _ congress: Int) async throws -> [BallotWatchAPI.VoteWithBill] = { try await MemberCongressVotes.read(memberID: $0, congress: $1) }
    var rollCalls: (_ ids: [String]) async throws -> [RollCall] = { try await BallotWatchAPI.rollCalls(ids: $0) }
    /// How the parties split on each vote.
    var splits: (_ ids: [String]) async throws -> [RollCallStats] = { try await BallotWatchAPI.rollCallStats(ids: $0) }
    var bills: (_ ids: [String]) async throws -> [Bill] = { try await BallotWatchAPI.bills(ids: $0) }
    var withoutFalseAbsences: (_ votes: [BallotWatchAPI.VoteWithBill], _ calls: [String: RollCall]) async -> [BallotWatchAPI.VoteWithBill] = {
        await BallotWatchAPI.withoutFalseAbsences($0, calls: $1)
    }
    var ideology: (_ id: String) async throws -> VoteviewIdeology.Estimate? = { try await VoteviewIdeology.estimate(for: $0) }
    var finance: (_ member: Politician, _ leftOn: String?) async throws -> FECService.CampaignFinance = {
        try await FECService.campaignFinance(name: $0.name, state: $0.state, chamber: $0.chamber, leftOn: $1)
    }
    var now: () -> Date = { Date() }
}
