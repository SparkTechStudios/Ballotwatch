import SwiftUI

/// The website's vote page, /vote/:congress/:chamber/:session/:roll: what was
/// decided under the sky, the two counts as large as the page allows, who stood
/// on each side, how it ended, then every member. Data is read the way
/// src/services/rollCall.js reads it, but for the count (`RollCallData.tally`).
///
/// The web's "Write to your representative" is left out: the app cannot write
/// a letter yet, and a dead link would be worse than no link.
struct RollCallScreen: View {
    let rollCallID: String
    private let question: String?

    @StateObject private var model: RollCallModel

    init(rollCallID: String, question: String? = nil) {
        self.rollCallID = rollCallID
        self.question = question
        _model = StateObject(wrappedValue: RollCallModel(rollCallID: rollCallID))
    }

    var body: some View {
        Group {
            switch model.state {
            case .idle, .loading: loading
            case .failed(let message):
                ErrorStateView(message: message) { Task { await model.load() } }
                    .frame(maxHeight: .infinity)
            case .notFound: missing
            case .loaded(let rc): RollCallPage(rc: rc)
            }
        }
        .pageGround()
        .navigationBarTitleDisplayMode(.inline)
        .task { await model.loadIfNeeded() }
    }

    private var loading: some View {
        SkyPage(title: "Vote", dome: true) {
            Text(question ?? "Recorded Vote").plainType(.title)
        } content: {
            Skeleton {
                VStack(alignment: .leading, spacing: 40) {
                    ForEach(0..<2, id: \.self) { _ in
                        VStack(alignment: .leading, spacing: 14) {
                            Text("220").font(Typo.count(120))
                            Text("204 Republicans, 15 Democrats").plainType(.body)
                        }
                    }
                }
            }
        }
    }

    private var missing: some View {
        let meta = RollCallMeta(id: rollCallID)
        return EmptyStateView(title: "Vote Not Found", message: meta.map {
            "We don\u{2019}t hold a \($0.chamber.label) roll call \($0.number) for session \($0.session) of the \(FloorWeb.ordinal($0.congress)) Congress."
        })
        .frame(maxHeight: .infinity)
    }
}

/// Bills and Members push this name; it is the same page.
typealias RollCallMembersScreen = RollCallScreen

// MARK: - Page

private struct RollCallPage: View {
    let rc: RollCallData

    @State private var filter = ""
    /// A position, or on an election of the Speaker the person named.
    @State private var answer: String?
    @State private var whole = false
    @State private var width: CGFloat = 362
    @State private var member: Politician?
    @State private var showBill = false
    @FocusState private var filtering: Bool
    @Environment(\.theme) private var theme
    @Environment(\.openURL) private var openURL

    /// A first look, then everybody. A search or a filter shows every match.
    private static let first = 24

    /// The bill's name leads when it has a short one, else the question
    /// (`voteHeadline` in shared/voteWords.js).
    private var billLeads: Bool { rc.bill?.title.map { $0.count <= FloorVote.longTitle } ?? false }
    private var title: String { billLeads ? rc.bill?.title ?? "" : rc.question ?? "Recorded vote" }

    var body: some View {
        SkyPage(title: title, dome: true) { header } content: {
            VStack(alignment: .leading, spacing: Space.section) {
                outcome
                everyone
                colophon
            }
            .onGeometryChange(for: CGFloat.self) { $0.size.width } action: { width = $0 }
        }
        .scrollDismissesKeyboard(.interactively)
        .navigationDestination(isPresented: $showBill) {
            if let bill = rc.bill { BillDetailScreen(billID: bill.id, focusRollCallID: rc.id) }
        }
        .navigationDestination(item: $member) { PoliticianDetailScreen(politician: $0) }
    }

    // MARK: Header

    private var header: some View {
        let term = Glossary.termForQuestion(rc.question)
        return VStack(spacing: 0) {
            if billLeads || term == nil { Text(title).plainType(.title(for: title)).accessibilityAddTraits(.isHeader) }
            else if let term { InfoPhrase(title, term: term).plainType(.title(for: title)).accessibilityAddTraits(.isHeader) }
            VStack(spacing: 2) {
                if billLeads {
                    if let question = rc.question { InfoPhrase(question, term: term ?? "question") }
                } else if let words = rc.bill?.title ?? rc.description { Text(words) }
                Text([rc.meta.chamber.label, rc.votedAt.map(FloorWeb.longDate)].compactMap { $0 }.joined(separator: ", "))
            }
            .plainType(.body)
            .padding(.top, 14)
            if let bill = rc.bill {
                Button("Open \(bill.label)") { showBill = true }.buttonStyle(SecondaryButtonStyle()).padding(.top, 2)
            }
        }
    }

    // MARK: The count

    @ViewBuilder private var outcome: some View {
        VStack(alignment: .leading, spacing: 48) {
            if let ballot = rc.ballot {
                named(ballot)
            } else if let tally = rc.tally {
                sides(tally)
            } else {
                Text("The count is not recorded yet.").plainType(.body).foregroundStyle(theme.ink2)
            }
            VStack(spacing: 22) {
                if let result = rc.result {
                    HStack(alignment: .firstTextBaseline, spacing: 2) {
                        ResultWord(result).plainType(.heading)
                        // Its text is about passed and failed. A ballot prints its own rule.
                        if rc.ballot == nil { InfoTerm("voteResult") }
                    }
                }
                if let line = note { Text(line).plainType(.body).foregroundStyle(theme.ink2) }
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 12) { links }
                    VStack(spacing: 12) { links }
                }
                .buttonStyle(OutlineButtonStyle())
            }
            .multilineTextAlignment(.center)
            .frame(maxWidth: .infinity)
        }
    }

    private var note: String? {
        if let ballot = rc.ballot {
            return ballot.recorded ? NamedBallot.majorityRule : "Members voted for a person by name. Those names are not in our record yet."
        }
        return rc.tally.flatMap { FloorVotes.tieLine(chamber: rc.meta.chamber, result: rc.result, yea: $0.yea, nay: $0.nay) }
    }

    @ViewBuilder private var links: some View {
        if let url = rc.sourceURL { Button("Official record") { openURL(url) } }
        if let url = rc.bill?.sourceURL { Button("Bill on Congress.gov") { openURL(url) } }
    }

    /// The split counted from the members, when they add up to the official
    /// count; otherwise the stored one (`partySplit` in shared/voteWords.js).
    private func parties(_ tally: RollCallData.Tally) -> [PartySplit.Count] {
        let yes = rc.voters(.yea), no = rc.voters(.nay)
        if yes.count == tally.yea, no.count == tally.nay, !(yes + no).contains(where: { $0.party == .unknown }) {
            return [Party.republican, .democrat, .independent].map { party in
                .init(party: party, yes: yes.filter { $0.party == party }.count, no: no.filter { $0.party == party }.count)
            }
        }
        guard let stored = rc.party else { return [] }
        return [.init(party: .republican, yes: stored.repYea, no: stored.repNay),
                .init(party: .democrat, yes: stored.demYea, no: stored.demNay),
                .init(party: .independent, yes: stored.indYea, no: stored.indNay)]
    }

    private func sides(_ tally: RollCallData.Tally) -> some View {
        let split = parties(tally)
        let yes = rc.voters(.yea), no = rc.voters(.nay)
        // The crowd counts itself, so it is drawn only when the members on file
        // add up to the official count.
        let crowd = rc.meta.chamber == .senate && rc.votes.count <= 110 && yes.count == tally.yea && no.count == tally.nay
        let size = crowd ? min(width * (max(tally.yea, tally.nay) >= 100 ? 0.46 : 0.6), 250) : min(width * 0.44, 200)
        return VStack(alignment: .leading, spacing: 48) {
            VStack(alignment: .leading, spacing: 30) {
                VoteCount(count: tally.yea, word: "Yes", term: "yea", who: PartySplit.line(split, \.yes), size: size, explainsSplit: tally.yea > 0)
                if crowd { VoteCrowd(members: yes) { member = $0 } }
            }
            VStack(alignment: .leading, spacing: 30) {
                VoteCount(count: tally.nay, word: "No", term: "nay", who: PartySplit.line(split, \.no), size: size, explainsSplit: tally.yea == 0)
                if crowd { VoteCrowd(members: no, rows: no.count > 35 ? (7, 6) : (5, 4)) { member = $0 } }
            }
            if !crowd { VoteBar(yes: tally.yea, no: tally.nay) }
            absent(tally, faces: crowd)
        }
    }

    @ViewBuilder private func absent(_ tally: RollCallData.Tally, faces: Bool) -> some View {
        let line = [tally.present > 0 ? "\(tally.present) answered present" : nil,
                    tally.notVoting > 0 ? "\(tally.notVoting) did not vote" : nil].compactMap { $0 }.joined(separator: ", ")
        if !line.isEmpty {
            HStack(spacing: 14) {
                let away = rc.voters(.present) + rc.voters(.notVoting)
                if faces, away.count <= 4 {
                    HStack(spacing: 6) {
                        ForEach(away) { MemberPhoto(bioguideID: $0.id, name: $0.name, senator: true, size: 46) }
                    }
                }
                HStack(alignment: .firstTextBaseline, spacing: 2) {
                    Text(line).plainType(.body).foregroundStyle(theme.ink2)
                    InfoTerm(tally.notVoting > 0 ? "notVoting" : "present")
                }
            }
        }
    }

    /// The election of the Speaker: how many named each person.
    @ViewBuilder private func named(_ ballot: NamedBallot.Ballot) -> some View {
        if ballot.recorded {
            VStack(alignment: .leading, spacing: 48) {
                ForEach(ballot.counts.prefix(2), id: \.self) { count in
                    VStack(alignment: .leading, spacing: 12) {
                        Text(String(count.votes))
                            .font(Typo.count(min(width * 0.44, 200))).tight(min(width * 0.44, 200) * -0.07)
                            .padding(.vertical, min(width * 0.44, 200) * -0.13)
                            .foregroundStyle(theme.ink)
                        Text(count.candidate).plainType(.title).foregroundStyle(theme.ink)
                        Text(partyLine(for: count.candidate)).plainType(.body).foregroundStyle(theme.ink2)
                    }
                    .accessibilityElement(children: .combine)
                }
                let rest = ballot.counts.dropFirst(2).map { "\($0.candidate) \($0.votes)" }
                    + (ballot.present > 0 ? ["Present \(ballot.present)"] : [])
                    + (ballot.notVoting > 0 ? ["Not voting \(ballot.notVoting)"] : [])
                if !rest.isEmpty { Text(rest.joined(separator: " · ")).plainType(.row).foregroundStyle(theme.ink) }
            }
        }
    }

    private func partyLine(for candidate: String) -> String {
        let who = rc.votes.filter { $0.candidate == candidate }.map(\.member)
        return PartySplit.line([Party.republican, .democrat, .independent].map { party in
            .init(party: party, yes: who.filter { $0.party == party }.count, no: 0)
        }, \.yes)
    }

    // MARK: Everyone

    /// Without the names on record, nobody can say how a member voted.
    private var listed: Bool { !rc.votes.isEmpty && rc.ballot?.recorded != false }

    private var visible: [RollCallData.MemberVote] {
        let q = filter.trimmed.lowercased(), typed = MemberNames.words(q)
        return rc.votes.filter { vote in
            (answer == nil || vote.answer == answer)
                && (q.isEmpty || MemberNames.fits(vote.member.name, typed) || vote.member.state.lowercased() == q
                    || USStates.name(for: vote.member.state).lowercased().hasPrefix(q))
        }
    }

    private var everyone: some View {
        VStack(alignment: .leading, spacing: 22) {
            SectionTitle("How Each Member Voted")
            if listed {
                TextField("", text: $filter, prompt: Text("Filter by name or state").foregroundStyle(theme.ink3))
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .submitLabel(.search)
                    .focused($filtering)
                    .fieldBox($filtering)
                    .accessibilityLabel("Filter members by name or state")
                    .accessibilityIdentifier("rollCallFilter")
                ChoiceBar(choices: [(nil, "All")] + rc.choices.filter { choice in rc.votes.contains { $0.answer == choice } }
                    .map { (Optional($0), VotePosition(rawValue: $0)?.said ?? $0) }, selection: $answer)
                let all = visible
                let shown = whole || answer != nil || !filter.trimmed.isEmpty ? all : Array(all.prefix(Self.first))
                LazyVStack(alignment: .leading, spacing: 18) {
                    ForEach(shown) { vote in
                        Button { member = vote.member } label: {
                            PersonRow(vote.member) {
                                Text(vote.candidate ?? vote.position.said)
                                    .font(Typo.label(18))
                                    .foregroundStyle([.present, .notVoting, .unknown].contains(vote.position) ? theme.ink3 : theme.ink)
                            }
                        }
                        .buttonStyle(RowButtonStyle())
                    }
                }
                if shown.count < all.count {
                    Button("Show all \(all.count)") { whole = true }.buttonStyle(OutlineButtonStyle(fullWidth: true))
                }
                if all.isEmpty { Text("No member matches that.").plainType(.body).foregroundStyle(theme.ink2) }
            } else if rc.ballot != nil, let url = rc.sourceURL {
                Button("The official record lists who each member named") { openURL(url) }.buttonStyle(SecondaryButtonStyle())
            } else {
                Text("Who voted how is not recorded yet.").plainType(.body).foregroundStyle(theme.ink2)
            }
        }
    }

    private var colophon: some View {
        var methodology = AttributedString("Methodology")
        methodology.link = Config.siteURL.appendingPathComponent("methodology")
        let source = FloorVotes.resultSource(chamber: rc.meta.chamber, official: rc.resultOfficial, ballot: rc.ballot)
        return VStack(alignment: .leading, spacing: 6) {
            InfoPhrase("Roll call \(rc.meta.number), session \(rc.meta.session) of the \(FloorWeb.ordinal(rc.meta.congress)) Congress", term: "rollCall")
            Text(AttributedString(["Data from Congress.gov, the House Clerk, and the Senate.", source].compactMap { $0 }.joined(separator: " ") + " ") + methodology)
        }
        .plainType(.secondary)
        .foregroundStyle(theme.ink3)
    }
}

// MARK: - Data

struct RollCallData: Sendable {
    struct Tally: Sendable { let yea: Int; let nay: Int; let present: Int; let notVoting: Int }
    struct PartySplit: Sendable {
        let demYea: Int, demNay: Int, repYea: Int, repNay: Int, indYea: Int, indNay: Int
    }
    struct BillRef: Sendable { let id: String; let label: String; let title: String?; let sourceURL: URL? }
    struct MemberVote: Identifiable, Sendable {
        var id: String { member.id }
        let member: Politician
        let position: VotePosition
        /// Who this member named, in an election of the Speaker.
        let candidate: String?

        /// The word in the Vote column, and what the filter matches.
        var answer: String { candidate ?? position.label }
    }

    let id: String
    let meta: RollCallMeta
    let question: String?
    let description: String?
    let votedAt: Date?
    let bill: BillRef?
    let tally: Tally?
    let party: PartySplit?
    let result: String?
    /// The result is the chamber's own, not only what the count proves.
    let resultOfficial: Bool
    /// Set on an election of the Speaker, which has no yes and no no.
    let ballot: NamedBallot.Ballot?
    let sourceURL: URL?
    let votes: [MemberVote]
    /// Who gave each answer, by surname: sorted once, because the page is drawn
    /// again with every letter typed into its filter.
    private let sides: [VotePosition: [Politician]]

    init(
        id: String, meta: RollCallMeta, question: String?, description: String?, votedAt: Date?, bill: BillRef?, tally: Tally?,
        party: PartySplit?, result: String?, resultOfficial: Bool, ballot: NamedBallot.Ballot?, sourceURL: URL?, votes: [MemberVote]
    ) {
        self.id = id
        self.meta = meta
        self.question = question
        self.description = description
        self.votedAt = votedAt
        self.bill = bill
        self.tally = tally
        self.party = party
        self.result = result
        self.resultOfficial = resultOfficial
        self.ballot = ballot
        self.sourceURL = sourceURL
        self.votes = votes
        sides = Dictionary(grouping: votes, by: \.position).mapValues { side in
            side.map { (name: Self.surname($0.member.name), member: $0.member) }
                .sorted { $0.name.localizedCompare($1.name) == .orderedAscending }
                .map(\.member)
        }
    }

    func voters(_ position: VotePosition) -> [Politician] { sides[position] ?? [] }

    private static func surname(_ name: String) -> String {
        let suffixes: Set<String> = ["Jr", "Jr.", "Sr", "Sr.", "II", "III", "IV"]
        let parts = name.split(separator: " ").map(String.init)
        let core = parts.last.map(suffixes.contains) == true && parts.count > 1 ? parts.dropLast() : parts[...]
        return core.last?.trimmingCharacters(in: CharacterSet(charactersIn: ",")) ?? name
    }

    /// How many answered what. Everybody on record counts, also somebody who is
    /// not in our roster. The stored count and the members' own votes can each be
    /// a part of it. The stored one speaks when it has more yes and no, and leaves
    /// room in the chamber for those who were present or absent. An election of
    /// the Speaker has a count per person instead.
    static func tally(_ votes: [Vote], stored: RollCallStats?, isBallot: Bool, chamber: Chamber) -> Tally? {
        guard !isBallot else { return nil }
        func count(_ position: VotePosition) -> Int { votes.reduce(0) { $0 + ($1.position == position ? 1 : 0) } }
        let present = count(.present), notVoting = count(.notVoting)
        // Six delegates vote with the 435 members on amendments.
        let seats = chamber == .house ? 441 : 100
        var counts = [(yea: count(.yea), nay: count(.nay))]
        if let stored, stored.totalYea + stored.totalNay + present + notVoting <= seats { counts.append((stored.totalYea, stored.totalNay)) }
        // The first of two equals: the members' own.
        guard let most = counts.filter({ FloorVotes.isSane(yea: $0.yea, nay: $0.nay, chamber: chamber) })
            .max(by: { $0.yea + $0.nay < $1.yea + $1.nay }) else { return nil }
        return Tally(yea: most.yea, nay: most.nay, present: present, notVoting: notVoting)
    }

    /// The stored split between the parties, when it adds up to the count that is shown.
    static func party(_ stored: RollCallStats?, for tally: Tally?) -> PartySplit? {
        guard let stored, let tally, stored.totalYea == tally.yea, stored.totalNay == tally.nay else { return nil }
        return PartySplit(demYea: stored.demYea ?? 0, demNay: stored.demNay ?? 0, repYea: stored.repYea ?? 0, repNay: stored.repNay ?? 0,
                          indYea: stored.indYea ?? 0, indNay: stored.indNay ?? 0)
    }

    /// The filters under the table's heading.
    var choices: [String] {
        let sides = ballot.map { $0.counts.map(\.candidate) } ?? [VotePosition.yea.label, VotePosition.nay.label]
        let rest: [VotePosition] = ballot?.recorded == false ? [] : [.present, .notVoting]
        return sides + rest.map(\.label)
    }
}

@MainActor
final class RollCallModel: ObservableObject {
    enum State { case idle, loading, loaded(RollCallData), notFound, failed(String) }

    @Published private(set) var state: State = .idle
    private let rollCallID: String

    init(rollCallID: String) { self.rollCallID = rollCallID }

    func loadIfNeeded() async {
        guard case .idle = state else { return }
        // In its own task: SwiftUI cancels the page's when the page is left.
        await Task { await load() }.value
    }

    func load() async {
        state = .loading
        guard let meta = RollCallMeta(id: rollCallID) else { state = .notFound; return }
        let id = rollCallID
        do {
            async let callTask = BallotWatchAPI.rollCalls(ids: [id])
            async let statsTask = try? BallotWatchAPI.rollCallStats(ids: [id])
            async let votesTask = BallotWatchAPI.votesForRollCall(id)
            async let rosterTask = BallotWatchAPI.allPoliticians()

            guard let call = try await callTask.first else { state = .notFound; return }
            let stats = (await statsTask)?.first
            let votes = try await votesTask
            let roster = try await rosterTask

            var bill: RollCallData.BillRef?
            if let billID = call.billID {
                let row = try? await BallotWatchAPI.bill(id: billID)
                bill = RollCallData.BillRef(
                    id: billID,
                    label: BillKey(id: billID)?.display ?? billID,
                    title: row?.title,
                    sourceURL: row?.sourceURL.flatMap(URL.init(string:))
                )
            }

            let byID = Dictionary(roster.map { ($0.id, $0) }, uniquingKeysWith: { a, _ in a })
            let ballot = NamedBallot.ballot(question: call.question, votes: votes)
            let members = votes.compactMap { v -> RollCallData.MemberVote? in
                // Without the names on record, nobody can say who was absent.
                let position = ballot?.recorded == false && v.position == .notVoting ? .unknown : v.position
                return byID[v.politicianID].map { RollCallData.MemberVote(member: $0, position: position, candidate: v.named) }
            }
            .sorted { $0.member.name.localizedCompare($1.member.name) == .orderedAscending }

            let tally = RollCallData.tally(votes, stored: stats, isBallot: ballot != nil, chamber: meta.chamber)

            let result = ballot?.result ?? tally.flatMap {
                FloorVotes.deriveResult(question: call.question, yea: $0.yea, nay: $0.nay, chamber: meta.chamber, description: call.description,
                                        officialResult: call.officialResult)
            }

            let party = RollCallData.party(stats, for: tally)

            let votedAt = call.date ?? votes.first?.date
            let source = FloorWeb.officialRollCallURL(id) ?? votes.first?.sourceURL.flatMap(URL.init(string:))

            state = .loaded(RollCallData(
                id: id, meta: meta,
                question: call.question?.floorNonEmpty, description: call.description?.floorNonEmpty,
                votedAt: votedAt, bill: bill, tally: tally, party: party, result: result,
                resultOfficial: ballot == nil && FloorVotes.officialOutcome(call.officialResult) != nil,
                ballot: ballot,
                sourceURL: source, votes: members
            ))
        } catch {
            state = .failed((error as? LocalizedError)?.errorDescription ?? error.localizedDescription)
        }
    }
}

private extension String {
    var floorNonEmpty: String? { isEmpty ? nil : self }
}
