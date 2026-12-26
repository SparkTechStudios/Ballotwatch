import SwiftUI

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
        ScrollView {
            VStack(alignment: .leading, spacing: 28) {
                header
                figures
                recent
                if let notable = model.notable {
                    pattern("Close Votes With Their Party", notable.typical)
                    pattern("Close Votes Against Their Party", notable.atypical)
                }
                if let estimate = model.ideology, estimate.available, let placement = estimate.placement {
                    VStack(alignment: .leading, spacing: 12) {
                        heading("Where They Stand")
                        Text(estimate.label).plainType(.body)
                        MembersIdeologyScale(placement: placement)
                        Button("How the estimate works") { selected = .ideology }.buttonStyle(SecondaryButtonStyle())
                    }
                }
                if !model.financeRecordMissing { money }
                VStack(alignment: .leading, spacing: 6) {
                    if !model.service.sentence.isEmpty { Text(model.service.sentence).plainType(.heading) }
                    if let count = model.termCount { Text(count).plainType(.secondary) }
                    if model.hasOffice, let url = model.profile?.officialWebsiteUrl.flatMap(URL.init(string:)) {
                        Link("Official website", destination: url).buttonStyle(SecondaryButtonStyle())
                    }
                    if let attribution = model.profile?.depiction?.attribution {
                        Text("Photo: \(MembersFormat.stripTags(attribution))").plainType(.fine).foregroundStyle(theme.ink3)
                    }
                }
            }.frame(maxWidth: .infinity, alignment: .leading).padding(24)
        }
        .foregroundStyle(theme.ink).paperBackground().navigationBarTitleDisplayMode(.inline)
        .toolbar {
            ToolbarItem(placement: .topBarTrailing) {
                ShareLink(item: Config.siteURL.appendingPathComponent("politician/\(politician.id.uppercased())/record"))
            }
        }
        .sheet(item: $selected, onDismiss: { destination = pending; pending = nil }) { panel in
            switch panel {
            case .vote(let item):
                VoteSheet(gists: gists, item: item,
                          memberName: model.profile?.lastName ?? model.name, party: model.effectiveParty,
                          openBill: { navigate(.bill($0)) }, openRoll: { navigate(.roll($0, item.call?.question)) })
            case .fact(let title, let detail): infoPanel(title) { Text(detail).plainType(.body) }
            case .ideology:
                infoPanel("How The Estimate Works") {
                    if let e = model.ideology {
                        Text("Voteview places this member on its liberal to conservative scale using \(e.votes.formatted()) recorded votes in the \(MembersCongress.label(e.congress)). Its model confidence is \(e.confidence.lowercased()).")
                        Text("This measures voting behavior. The member’s official party is \(politician.party.label).")
                    }
                    Link("Voteview methodology", destination: VoteviewIdeology.methodologyURL)
                    Link("Request a correction", destination: VoteviewIdeology.correctionURL)
                }
            case .money:
                infoPanel("Campaign Finance") {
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
        .task(id: model.visibleBillIDs) { await gists.loadVisible(model.visibleBillIDs) }
    }

    private func navigate(_ next: Destination) { pending = next; selected = nil }
    private func heading(_ title: String) -> some View { Text(title).plainType(.heading).accessibilityAddTraits(.isHeader) }
    private func infoPanel<Content: View>(_ title: String, @ViewBuilder content: () -> Content) -> some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 16) {
                Text(title).plainType(.display)
                content()
            }.frame(maxWidth: .infinity, alignment: .leading).padding(24)
        }.font(Typo.body).foregroundStyle(theme.ink).presentationBackground(theme.surface)
            .presentationDragIndicator(.visible).presentationDetents([.medium, .large])
    }
    private var header: some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(spacing: 16) {
                portrait
                VStack(alignment: .leading, spacing: 4) {
                    Text(model.name).plainType(.display)
                    HStack(spacing: 4) {
                        PartyWord(party: politician.party)
                        if model.service.status != .left { Text("· \(politician.chamber.label)") }
                    }
                    Text(model.seat).foregroundStyle(theme.ink2)
                }.font(Typo.secondary)
            }
            HStack(spacing: 20) {
                Button(userData.isFollowing(memberID: politician.id) ? "Unfollow" : "Follow") {
                    userData.toggleFollow(memberID: politician.id)
                }.buttonStyle(PrimaryButtonStyle(fullWidth: false))
                if model.hasOffice, let phone = model.profile?.addressInformation?.phoneNumber?.filter(\.isNumber), !phone.isEmpty,
                   let url = URL(string: "tel:\(phone)") { Link("Call office", destination: url).buttonStyle(SecondaryButtonStyle()) }
            }
        }
    }

    @ViewBuilder private var portrait: some View {
        if let source = model.profile?.depiction?.imageUrl, let url = URL(string: source) {
            AsyncImage(url: url) { phase in
                switch phase {
                case .success(let image): image.resizable().scaledToFill()
                case .failure: MemberPhoto(bioguideID: politician.id, name: model.name, size: 84)
                default: theme.dim
                }
            }.frame(width: 84, height: 84).clipShape(Circle()).accessibilityHidden(true)
        } else {
            MemberPhoto(bioguideID: politician.id, name: model.name, size: 84)
        }
    }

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

    private var recent: some View {
        VStack(alignment: .leading, spacing: 12) {
            heading("Recent Votes")
            AILine(text: "Bill descriptions are written by AI from each bill's official text.")
            Picker("Votes", selection: $model.againstOnly) {
                Text("All").tag(false)
                Text("Against their party").tag(true)
            }.pickerStyle(.segmented)
            if model.loading && model.votes.isEmpty {
                Skeleton {
                    VoteBlock(title: "Congressional vote", first: .init(id: "loading", position: "Voted Yes", open: {}),
                              gist: "Bill description")
                }
            } else if let error = model.voteError {
                Text(error).plainType(.secondary)
                Button("Try again") { Task { await model.loadVotes() } }.buttonStyle(SecondaryButtonStyle())
            } else if model.visible.isEmpty {
                Text(model.againstOnly ? "No recorded votes against their party." : "No recorded votes for this Congress.").plainType(.secondary)
            }
            if !model.visible.isEmpty { recentDays }
            if model.visible.count < model.filtered.count {
                Button("Show more") { model.limit += 10 }.buttonStyle(SecondaryButtonStyle())
            }
        }
    }

    private var recentDays: some View {
        VStack(alignment: .leading, spacing: 36) {
            ForEach(PoliticianDetailModel.dayGroups(model.visible, calendar: PoliticianDetailModel.voteCalendar)) { group in
                VStack(alignment: .leading, spacing: 12) {
                    if let date = group.date {
                        Text(PoliticianDetailModel.voteDateLabel(date, weekday: true, calendar: PoliticianDetailModel.voteCalendar))
                            .font(Typo.secondary).fontWeight(.semibold).foregroundStyle(theme.ink3)
                            .accessibilityAddTraits(.isHeader)
                    }
                    VStack(alignment: .leading, spacing: 28) {
                        ForEach(group.blocks) { block($0) }
                    }
                }
            }
        }
    }

    private func block(_ votes: PoliticianDetailModel.BillBlock, includeDate: Bool = false) -> some View {
        func line(_ item: ProfileVote) -> VoteBlock.Line {
            let date = includeDate ? item.vote.date.map {
                PoliticianDetailModel.voteDateLabel($0, weekday: false, calendar: PoliticianDetailModel.voteCalendar)
            } : nil
            return VoteBlock.Line(id: item.id, position: item.position, date: date, result: item.result) { selected = .vote(item) }
        }
        let first = votes.first
        let loading = first.billID.map { !gists.checked.contains($0) && !gists.failed.contains($0) } ?? false
        return VoteBlock(title: first.title, first: line(first), additional: votes.additional.map(line),
                         gist: first.gist(cached: gists.summaries), loadingGist: loading)
    }

    @ViewBuilder private func pattern(_ title: String, _ items: [ProfileVote]) -> some View {
        if !items.isEmpty {
            VStack(alignment: .leading, spacing: 12) {
                heading(title)
                VStack(alignment: .leading, spacing: 28) {
                    ForEach(items) { block(.init(first: $0), includeDate: true) }
                }
            }
        }
    }
    private var money: some View {
        VStack(alignment: .leading, spacing: 8) {
            heading("Money")
            if let f = model.finance {
                Button { selected = .money } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        Text(MembersFormat.currency(f.totalRaised)).plainType(.figure)
                        Text(model.financeSource(f)).plainType(.secondary)
                    }.multilineTextAlignment(.leading)
                }.buttonStyle(.plain).accessibilityIdentifier("profileFinance")
            } else if let message = model.financeMessage { Text(message).plainType(.secondary) }
            else { Skeleton { Text("Campaign receipts").plainType(.body) } }
        }
    }
}

@MainActor
final class PoliticianDetailModel: ObservableObject {
    let politician: Politician
    @Published private(set) var profile: MembersCongressProfile?
    @Published private(set) var terms: [MembersCongressTerm] = []
    /// Who serves, by the rule the website uses too.
    @Published private(set) var service = MemberService([])
    @Published private(set) var stats: MemberStats?
    @Published private(set) var votes: [ProfileVote] = []
    @Published private(set) var ideology: VoteviewIdeology.Estimate?
    @Published private(set) var finance: FECService.CampaignFinance?
    @Published private(set) var financeRecordMissing = false
    @Published private(set) var financeMessage: String?
    @Published private(set) var loading = true
    @Published private(set) var voteError: String?
    @Published private(set) var notable: (typical: [ProfileVote], atypical: [ProfileVote])?
    @Published var againstOnly = false { didSet { limit = 10 } }
    @Published var limit = 10
    private var loaded = false
    init(politician: Politician) { self.politician = politician }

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
    var effectiveParty: Party { VotingPatterns.effectiveParty(bioguideID: politician.id, party: politician.party) }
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
    var seat: String {
        let state = profile?.state ?? USStates.name(for: politician.state)
        if service.status == .left, let seat = service.seat { return MembersSeats.former(seat, state: state) }
        guard politician.chamber == .house,
              let d = profile?.currentTerm?.district ?? politician.district.flatMap(Int.init) else { return state }
        return d == 0 ? "\(state) at large" : "\(state)’s \(MembersFormat.districtOrdinal(d)) District"
    }
    var termCount: String? {
        if let n = profile?.terms.count, n > 0 { return "\(n) \(n == 1 ? "term" : "terms")" }
        let n = Set(terms.compactMap(\.congress)).count
        return n > 0 ? "\(n) recorded \(n == 1 ? "term" : "terms")" : nil
    }
    var count: Int? { stats?.totalVotes ?? (loading || voteError != nil ? nil : votes.count) }
    var attendance: Int? {
        // The vote feed includes no eligibility flag for territorial or DC seats.
        guard !MembersSeats.isDelegate(politician) else { return nil }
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
    var loyalty: Int? {
        // The totals are of one Congress and the votes below can go back into the
        // one before, so the votes only answer while there are no totals.
        if let stats { return stats.partyAgreementPct.map { Int($0.rounded()) } }
        let substantive = votes.filter { [.yea, .nay].contains($0.vote.position) }
        guard !substantive.isEmpty, substantive.allSatisfy({ $0.stats != nil }) else { return nil }
        let matches = substantive.filter { vote in
            vote.vote.position == VotingPatterns.partyMajorityDirection(stats: vote.stats, party: effectiveParty)
        }
        return Self.percent(matches.count, of: substantive.count)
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
        async let bio: Void = loadBio()
        async let money: Void = loadFinance()
        ideology = try? await VoteviewIdeology.estimate(for: politician.id)
        _ = await (voting, bio, money)
        loaded = !Task.isCancelled
    }
    private func loadBio() async {
        async let p = try? MembersCongressProfile.fetch(bioguideID: politician.id)
        async let t = try? MembersCongressTerm.all(bioguideID: politician.id)
        // Together, so that no office shows up before it is known who left.
        (profile, terms) = (await p, await t ?? [])
        service = MemberService(terms)
    }
    func financeSource(_ f: FECService.CampaignFinance) -> String {
        let raised = "Raised in the \(f.cycle) cycle"
        if f.individualTotal > f.totalRaised / 2 { return raised + ", mostly from individuals." }
        if f.pacTotal > f.totalRaised / 2 { return raised + ", mostly from PACs." }
        if f.individualTotal > 0 || f.pacTotal > 0 {
            return raised + ". Individuals gave \(MembersFormat.currency(f.individualTotal)) and PACs gave \(MembersFormat.currency(f.pacTotal))."
        }
        return raised + "."
    }

    private func loadFinance() async {
        do { finance = try await FECService.campaignFinance(name: politician.name, state: politician.state, chamber: politician.chamber) }
        catch FECService.ServiceError.candidateNotFound, FECService.ServiceError.totalsNotFound { financeRecordMissing = true }
        catch { financeMessage = "Campaign finance could not be loaded." }
    }
    func loadVotes() async {
        loading = true
        voteError = nil
        defer { loading = false }
        do {
            stats = try? await BallotWatchAPI.memberStats(politicianID: politician.id)
            let records = try await MemberCongressVotes.read(memberID: politician.id, congress: congress)
            let ids = Array(Set(records.compactMap(\.rollCallID)))
            var calls: [String: RollCall] = [:]
            var counts: [String: RollCallStats] = [:]
            await withTaskGroup(of: ([RollCall], [RollCallStats]).self) { group in
                for offset in stride(from: 0, to: ids.count, by: 150) {
                    let chunk = Array(ids[offset..<min(offset + 150, ids.count)])
                    group.addTask {
                        async let roll = try? BallotWatchAPI.rollCalls(ids: chunk)
                        async let stats = try? BallotWatchAPI.rollCallStats(ids: chunk)
                        return (await roll ?? [], await stats ?? [])
                    }
                }
                for await (rolls, stats) in group {
                    for roll in rolls { calls[roll.id] = roll }
                    for stat in stats { counts[stat.rollCallID] = stat }
                }
            }
            let missing = Array(Set(records.filter { $0.bill?.title == nil }.compactMap { vote in
                vote.billID ?? vote.rollCallID.flatMap { calls[$0]?.billID }
            }))
            var titles: [String: String] = [:]
            for i in stride(from: 0, to: missing.count, by: 100) {
                let bills = try? await BallotWatchAPI.bills(ids: Array(missing[i..<min(i + 100, missing.count)]))
                for bill in bills ?? [] { titles[bill.id] = bill.title }
            }
            let shown = await BallotWatchAPI.withoutFalseAbsences(records, calls: calls)
            try Task.checkCancellation()
            var seen = Set<String>()
            votes = shown.filter { seen.insert($0.id).inserted }.map { vote in
                let call = vote.rollCallID.flatMap { calls[$0] }
                return ProfileVote(vote: vote, call: call, stats: vote.rollCallID.flatMap { counts[$0] },
                                   fallbackTitle: (vote.billID ?? call?.billID).flatMap { titles[$0] })
            }
            if votes.count >= 50 {
                let ranked = VotingPatterns.rankNotableVotes(bioguideID: politician.id, party: politician.party,
                                                            votes: votes.map(\.vote), statsByRollCall: counts,
                                                            billForRoll: calls.compactMapValues(\.billID))
                let byID = Dictionary(uniqueKeysWithValues: votes.map { ($0.id, $0) })
                notable = (ranked.typical.compactMap { byID[$0.id] }, ranked.atypical.compactMap { byID[$0.id] })
            } else { notable = nil }
        } catch { if !Task.isCancelled { voteError = "The voting record could not be loaded." } }
    }
}
