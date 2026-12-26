import SwiftUI

/// The Floor tab: the latest votes of the House and the Senate, day by day,
/// then what the House has scheduled (docs.house.gov, through the site's public
/// GET /api/v1/floor/schedule). Rows only ever come from those two sources;
/// counts only when they pass the sanity check in `FloorVotes`.
struct FeedScreen: View {
    @StateObject private var model = FeedModel()
    @Environment(\.theme) private var theme

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: Space.section) {
                    InfoPhrase("Where the House and the Senate vote.", term: "floor")
                        .plainType(.body).foregroundStyle(theme.ink2)
                        .padding(.bottom, -20)
                    latest
                    scheduled
                }
                .column("The Floor")
                .padding(.top, 4)
                .padding(.bottom, Space.section)
            }
            .pageGround()
            .refreshable { await model.refresh() }
            .tabRoot("The Floor")
            .accountButton()
            .task { await model.loadIfNeeded() }
        }
        .inkBar()
    }

    // MARK: Latest votes

    private struct Day: Identifiable {
        let id: String
        var votes: [FloorVote]
    }

    /// The votes under the day they were taken, newest first.
    private func days(_ votes: [FloorVote]) -> [Day] {
        var days: [Day] = []
        for vote in votes {
            let day = vote.date.map(FloorWeb.longDate) ?? "Date not recorded"
            if days.last?.id == day { days[days.count - 1].votes.append(vote) } else { days.append(Day(id: day, votes: [vote])) }
        }
        return days
    }

    private var latest: some View {
        VStack(alignment: .leading, spacing: 28) {
            SectionTitle("Latest Votes", term: "rollCall")
            if model.votesFailed {
                VStack(alignment: .leading, spacing: 0) {
                    Text("The latest votes could not be loaded. Check your connection.").plainType(.body).foregroundStyle(theme.ink2)
                    Button("Try again") { Task { await model.load() } }.buttonStyle(SecondaryButtonStyle())
                }
            }
            if let votes = model.votes {
                if votes.isEmpty { Text("No recorded votes to show right now.").plainType(.body).foregroundStyle(theme.ink2) }
                ForEach(days(votes)) { day in
                    VStack(alignment: .leading, spacing: 28) {
                        Text(day.id).font(Typo.label(16, relativeTo: .callout)).foregroundStyle(theme.ink3)
                            .accessibilityAddTraits(.isHeader)
                        ForEach(day.votes) { FloorRecordedRow(vote: $0) }
                    }
                }
            } else if !model.votesFailed {
                SkeletonRows(count: 4)
            }
        }
    }

    // MARK: Scheduled

    private var scheduled: some View {
        VStack(alignment: .leading, spacing: 28) {
            SectionTitle("Scheduled", line: FloorSchedule.line)
            switch model.schedule {
            case .none: SkeletonRows(count: 3)
            case .some(.none):
                Text("The House floor schedule couldn\u{2019}t be loaded right now. The official copy is on [docs.house.gov](\(FloorSchedule.houseFloorHome.absoluteString)).")
                    .plainType(.body).foregroundStyle(theme.ink2)
            case .some(.some(let schedule)): FloorScheduleWeeks(schedule: schedule, limit: 20)
            }
            Text(FloorSchedule.senateNote).plainType(.secondary).foregroundStyle(theme.ink3)
        }
    }
}

private struct FloorScheduleWeeks: View {
    let schedule: FloorSchedule
    let limit: Int
    @Environment(\.theme) private var theme

    private struct Group: Identifiable {
        var id: String { week.week }
        let week: FloorSchedule.Week
        let shown: [FloorSchedule.Item]
        let hidden: Int
    }

    private var published: [FloorSchedule.Week] {
        schedule.weeks.filter { $0.status == "published" && !$0.items.isEmpty }
    }

    private var groups: [Group] {
        var remaining = limit
        var out: [Group] = []
        for week in published where remaining > 0 {
            let shown = Array(week.items.prefix(remaining))
            remaining -= shown.count
            out.append(Group(week: week, shown: shown, hidden: week.items.count - shown.count))
        }
        return out
    }

    var body: some View {
        let thisWeek = schedule.weeks.first
        let nextWeek = schedule.weeks.count > 1 ? schedule.weeks[1] : nil
        if published.isEmpty {
            note("No floor schedule published for this week\(thisWeek.map { " (week of \(FloorWeb.weekLabel($0.week)))" } ?? ""). The House may be out of session.")
            Link("Check docs.house.gov", destination: thisWeek?.sourceURL ?? FloorSchedule.houseFloorHome).buttonStyle(SecondaryButtonStyle())
        } else {
            if groups.contains(where: { $0.shown.contains { $0.billID != nil && $0.vote == .none } }) { note(FloorSchedule.votesNotChecked) }
            if let thisWeek, thisWeek.status != "published" { note("Nothing published for this week (\(FloorWeb.weekLabel(thisWeek.week))).") }
            ForEach(groups) { group in
                VStack(alignment: .leading, spacing: 24) {
                    Text("\(group.week.week == nextWeek?.week ? "Next week" : "This week"), week of \(FloorWeb.weekLabel(group.week.week))")
                        .font(Typo.label(16, relativeTo: .callout)).foregroundStyle(theme.ink3)
                        .accessibilityAddTraits(.isHeader)
                    ForEach(group.shown) { FloorScheduledRow(item: $0) }
                    if group.hidden > 0, let url = group.week.sourceURL {
                        Link("\(group.hidden) more on the official schedule", destination: url).buttonStyle(SecondaryButtonStyle())
                    }
                }
            }
            ForEach(published.dropFirst(groups.count)) { week in
                if let url = week.sourceURL {
                    Link("Week of \(FloorWeb.weekLabel(week.week)): \(week.items.count) items on the official schedule", destination: url)
                        .buttonStyle(SecondaryButtonStyle())
                }
            }
        }
    }

    private func note(_ text: String) -> some View {
        Text(text).plainType(.body).foregroundStyle(theme.ink2)
    }
}

// MARK: - Rows

/// "Passed  331 yes, 0 no": the only colour in a row is the result.
private struct FloorOutcome: View {
    let result: String?
    let yea: Int?
    let nay: Int?
    @Environment(\.theme) private var theme

    var body: some View {
        HStack(alignment: .firstTextBaseline, spacing: 12) {
            if let result { ResultWord(result) }
            if let yea, let nay { Text("\(yea) yes, \(nay) no").foregroundStyle(theme.ink) }
        }
        .font(Typo.label(16, relativeTo: .callout))
    }
}

struct FloorRecordedRow: View {
    let vote: FloorVote
    @Environment(\.theme) private var theme

    @Environment(\.dynamicTypeSize) private var size
    private var place: String {
        [vote.chamber?.label, vote.number.map { "Roll call \($0)" }].compactMap { $0 }.joined(separator: " · ")
    }

    var body: some View {
        // The bill's number ends the row's last line, as a way to the bill.
        let layout = size.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 0))
            : AnyLayout(ZStackLayout(alignment: Alignment(horizontal: .trailing, vertical: .lastTextBaseline)))
        layout {
            NavigationLink {
                RollCallScreen(rollCallID: vote.id, question: vote.question)
            } label: {
                VStack(alignment: .leading, spacing: 6) {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(vote.billTitle ?? vote.description ?? vote.question ?? "Recorded vote")
                            .plainType(.row).foregroundStyle(theme.ink).lineLimit(3)
                        // The bill's name does not say what was asked about it.
                        if vote.billTitle != nil, let question = vote.question {
                            Text(question).plainType(.secondary).foregroundStyle(theme.ink2).lineLimit(3)
                        }
                    }
                    FloorOutcome(result: vote.result, yea: vote.yea, nay: vote.nay)
                    Text(place).plainType(.secondary).foregroundStyle(theme.ink2).accessibilityIdentifier("floorRowNumber")
                }
                .multilineTextAlignment(.leading)
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(RowButtonStyle())
            .accessibilityIdentifier("floorRow")
            if let billID = vote.billID, let display = vote.billDisplay {
                FloorBillLink(billID: billID, label: display, focus: vote.id)
            }
        }
    }
}

/// The bill a vote or a scheduled item is about.
private struct FloorBillLink: View {
    let billID: String
    let label: String
    var focus: String?

    var body: some View {
        NavigationLink { BillDetailScreen(billID: billID, focusRollCallID: focus) } label: { Text(label) }
            .buttonStyle(SecondaryButtonStyle())
            .accessibilityLabel("Bill \(label)")
    }
}

private struct FloorScheduledRow: View {
    let item: FloorSchedule.Item
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            Text(item.title ?? "Untitled floor item").plainType(.row).foregroundStyle(theme.ink).lineLimit(3)
            // What the record says about the vote; nothing when nobody could check.
            switch item.vote {
            case .some(.some(let vote)):
                NavigationLink {
                    RollCallScreen(rollCallID: vote.rollCallID, question: vote.question)
                } label: {
                    VStack(alignment: .leading, spacing: 4) {
                        // A step is named, because its result is not the bill's.
                        if !vote.onPassage, let question = vote.question { state(question) }
                        if vote.result == nil { state("Voted on \(FloorWeb.weekLabel(vote.votedAt))") }
                        FloorOutcome(result: vote.result, yea: vote.tally?.yea, nay: vote.tally?.nay)
                    }
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(RowButtonStyle())
            case .some(.none): state(FloorSchedule.noVoteYet)
            case .none: EmptyView()
            }
            if let category = item.category { state(category) }
            FlowLayout(spacing: 22, lineSpacing: 0) {
                if let billID = item.billID { FloorBillLink(billID: billID, label: item.label ?? "The bill") }
                else if let label = item.label { state(label).frame(minHeight: 44) }
                if item.vote == .none || item.vote == .some(.none), let url = item.billID.flatMap(BillKey.init(id:))?.congressGovURL {
                    Link("Congress.gov", destination: url).buttonStyle(SecondaryButtonStyle())
                }
                if let url = item.sourceURL { Link("Official schedule", destination: url).buttonStyle(SecondaryButtonStyle()) }
            }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
    }

    private func state(_ text: String) -> some View {
        Text(text).plainType(.secondary).foregroundStyle(theme.ink2)
    }
}

// MARK: - Model

/// Where the Floor tab comes from. Tests swap in stubs.
struct FloorSources {
    var votes: () async throws -> [FloorVote] = { try await FeedModel.recordedVotes() }
    var schedule: () async -> FloorSchedule? = { await FloorSchedule.load() }
}

@MainActor
final class FeedModel: ObservableObject {
    /// nil until they have been read once. A refresh that fails leaves them.
    @Published private(set) var votes: [FloorVote]?
    @Published private(set) var votesFailed = false
    /// .none while loading, .some(nil) when the schedule couldn't be loaded.
    @Published private(set) var schedule: FloorSchedule??

    private let sources: FloorSources
    private var started = false
    /// Counts the loads. An older one changes nothing.
    private var reads = 0

    init(sources: FloorSources = FloorSources()) { self.sources = sources }

    func loadIfNeeded() async {
        guard !started else { return }
        started = true
        await load()
    }

    /// In its own task: SwiftUI cancels a refresh when the page changes under it.
    func refresh() async { await Task { await load() }.value }

    func load() async {
        reads += 1
        let mine = reads
        votesFailed = false
        async let scheduleTask = sources.schedule()
        async let votesTask = try? sources.votes()
        let (s, v) = await (scheduleTask, votesTask)
        guard mine == reads else { return }
        // What failed, or was cut short by leaving the tab, loads when it is opened again.
        started = s != nil && v != nil && !Task.isCancelled
        guard !Task.isCancelled else { return }
        schedule = .some(s)
        votes = v ?? votes
        votesFailed = v == nil
    }

    /// The web asks for max(16, limit * 2) = 40, keeps rows with something to
    /// say, and shows 20. Results use the website's rule (FloorWeb).
    static func recordedVotes() async throws -> [FloorVote] {
        let feed = try await FloorVotes.recent(fetchCount: 40)
        let votes = Array(newestFirst(feed.votes.filter { $0.description != nil || $0.question != nil || $0.billID != nil }).prefix(20))
        let bills = (try? await BallotWatchAPI.bills(ids: Array(Set(votes.compactMap(\.billID))))) ?? []
        let titles = Dictionary(bills.filter { $0.hasRealTitle && $0.title.count <= FloorVote.longTitle }.map { ($0.id, $0.title) },
                                uniquingKeysWith: { a, _ in a })
        return votes.map { vote in
            var v = vote
            v.billTitle = v.billID.flatMap { titles[$0] }
            // Without a count there is nothing to work out. An election of the Speaker has its result already.
            guard v.hasTally else { return v }
            v.result = FloorVotes.deriveResult(
                question: v.question, yea: v.yea, nay: v.nay,
                chamber: v.chamber, description: v.description, officialResult: v.officialResult
            )
            return v
        }
    }

    /// The record keeps the day of a vote. Within a day the higher number is the
    /// later vote of its chamber; the chamber that voted in the newest row leads.
    nonisolated static func newestFirst(_ votes: [FloorVote]) -> [FloorVote] {
        var order: [String: Int] = [:]
        func group(_ vote: FloorVote) -> String { "\(vote.date.map(FloorWeb.longDate) ?? "")/\(vote.chamber?.label ?? "")" }
        for vote in votes where order[group(vote)] == nil { order[group(vote)] = order.count }
        return votes.enumerated().sorted { a, b in
            let (first, second) = (order[group(a.element)] ?? 0, order[group(b.element)] ?? 0)
            if first != second { return first < second }
            let (one, two) = (a.element.number ?? 0, b.element.number ?? 0)
            return one != two ? one > two : a.offset < b.offset
        }.map(\.element)
    }
}
