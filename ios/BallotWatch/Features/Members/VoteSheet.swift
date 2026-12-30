import SwiftUI

enum ProfileBillTitle {
    private static let disapproval = try! NSRegularExpression(
        pattern: #"^(?:a joint resolution )?(?:providing for )?congressional disapproval under chapter 8 of title 5, United States Code, of the (?:final )?rule submitted by (?:the )?(.+?)(?: (?:relating to|entitled|with respect to|relating(?= ["“])) (.+?))?\.?$"#,
        options: [.caseInsensitive]
    )
    private static let measureNumber = try! NSRegularExpression(
        pattern: #"\(\s*([hs](?:[.\s]*(?:r|j[.\s]*res|con[.\s]*res|res))?)[.\s]*(\d+)\s*\)"#,
        options: [.caseInsensitive]
    )

    private static let documentTypes: Set<String> = [
        "notice of decision", "final rule", "interim final rule", "direct final rule",
        "request for authorization", "opportunity for public hearing and comment",
    ]

    private static func ruleSubject(_ subject: String) -> String {
        var segments = subject.components(separatedBy: "; ")
        let closingQuotes: [Character: Character] = ["“": "”", "‘": "’", "\"": "\"", "'": "'"]
        let closingQuote = subject.first.flatMap { closingQuotes[$0] }
        while segments.count > 1, let last = segments.last {
            let name = last.replacingOccurrences(of: #"[\p{P}\s]+$"#, with: "", options: .regularExpression)
            guard documentTypes.contains(name.lowercased()) else { break }
            segments.removeLast()
        }
        let shortened = segments.joined(separator: "; ")
        if shortened != subject, let closingQuote, subject.last == closingQuote {
            return shortened + String(closingQuote)
        }
        return shortened
    }

    static func format(_ raw: String, key: BillKey?) -> String {
        let tidy = BillsFormat.tidy(raw)
        // Match the full source before tidy's 200-character display limit.
        let title = raw.trimmed as NSString
        let range = NSRange(location: 0, length: title.length)
        if let match = disapproval.firstMatch(in: title as String, range: range) {
            let agencyName = title.substring(with: match.range(at: 1))
            let agency = agencyName.caseInsensitiveCompare("Environmental Protection Agency") == .orderedSame ? "EPA" : agencyName
            let subject = match.range(at: 2)
            if subject.location == NSNotFound { return "Overturning a rule from the \(agency)" }
            return "Overturning the \(agency) rule on \(ruleSubject(title.substring(with: subject)))"
        }
        guard title.lowercased.hasPrefix("providing for consideration of "), let key else { return tidy }
        var seen = Set<String>()
        var measures: [String] = []
        for match in measureNumber.matches(in: title as String, range: range) {
            let type = title.substring(with: match.range(at: 1)).lowercased().filter(\.isLetter)
            guard BillKey.typeLabels[type] != nil, let number = Int(title.substring(with: match.range(at: 2))) else { continue }
            let display = BillKey(congress: key.congress, type: type, number: number).display
            if seen.insert(display).inserted { measures.append(display) }
        }
        guard !measures.isEmpty else { return tidy }
        var listed = Array(measures.prefix(3))
        if measures.count > 3 { listed.append("\(measures.count - 3) more") }
        let last = listed.removeLast()
        let names = listed.isEmpty ? last : listed.joined(separator: ", ") + " and " + last
        return "House rules for debating " + names
    }
}

struct ProfileVote: Identifiable {
    let vote: BallotWatchAPI.VoteWithBill
    let call: RollCall?
    let stats: RollCallStats?
    let fallbackTitle: String?
    var id: String { vote.id }
    var billID: String? { vote.billID ?? vote.bill?.id ?? call?.billID }
    var position: String {
        switch vote.position {
        case .yea: "Voted Yes"
        case .nay: "Voted No"
        case .present: "Voted Present"
        case .notVoting: "Did Not Vote"
        case .candidate: vote.named.map { "Voted for \($0)" } ?? "Voted by Name"
        case .unknown: "Not Recorded"
        }
    }
    /// The same in one word, set as large as the vote's title.
    var answer: String { vote.named ?? vote.position.said }
    var title: String {
        if let billID {
            let key = BillKey(id: billID)
            return [vote.bill?.title, fallbackTitle].compactMap { $0 }.first { BillKey.isRealTitle($0, for: key) }
                .map { ProfileBillTitle.format($0, key: key) } ?? key?.display ?? billID
        }
        return subjectParts.first ?? call?.question ?? "Recorded vote"
    }
    /// Senate descriptions commonly put the named measure or nominee before
    /// a semicolon and the rest of the official description after it.
    private var subjectParts: [String] {
        (call?.description ?? "").split(separator: ";", maxSplits: 1)
            .map { String($0).trimmed }.filter { !$0.isEmpty }
    }

    var motionExplanation: String? {
        guard billID == nil else { return nil }
        let definition = Glossary.termForQuestion(call?.question ?? call?.description).flatMap(Glossary.entry)?.def
        let pieces = [definition, subjectParts.dropFirst().first].compactMap { $0 }.filter { !$0.isEmpty }
        return pieces.isEmpty ? nil : pieces.joined(separator: " ")
    }
    func gist(cached: [String: BillGist]) -> BillGist? {
        billID.flatMap { cached[$0] } ?? motionExplanation.map { BillGist(text: $0) }
    }
    /// In a list: what this one vote was about. What a nomination is would stand
    /// there again under every nomination; the sheet explains it once.
    func rowGist(cached: [String: BillGist]) -> String? {
        if let billID { return cached[billID]?.text }
        return subjectParts.dropFirst().first
    }
    private enum Question {
        case passage(String), vetoOverride, procedure(String), unknown

        init(_ raw: String?, billID: String?) {
            let q = (raw ?? "").trimmed.lowercased()
            let text = q.hasPrefix("on ") ? String(q.dropFirst(3)) : q
            let subject = text.hasPrefix("the ") ? String(text.dropFirst(4)) : text
            let key = billID.flatMap(BillKey.init(id:))
            let measure: String
            switch key?.type {
            case "hr", "s": measure = "bill"
            case "hres", "sres", "hjres", "sjres", "hconres", "sconres": measure = "resolution"
            default: measure = subject.hasPrefix("passage of the bill") ? "bill" : "measure"
            }
            let overrideForms = ["passage", "shall the bill pass", "veto override", "overriding", "motion to override", "override"]
            let concernsVeto = q.contains("veto") || (q.contains("objections of the president") && q.contains("notwithstanding"))
            if concernsVeto && overrideForms.contains(where: subject.hasPrefix) {
                self = .vetoOverride
            } else if subject.hasPrefix("passage") || subject.hasPrefix("motion to suspend the rules and pass") ||
                        subject.hasPrefix("conference report") || subject.hasPrefix("agreeing to the conference report") {
                self = .passage(measure)
            } else if subject.hasPrefix("agreeing to the resolution") || ["resolution", "joint resolution", "concurrent resolution"].contains(subject) ||
                        subject.hasPrefix("motion to suspend the rules and agree") && !q.contains("amendment") {
                self = .passage("resolution")
            } else if subject.hasPrefix("motion to "), !subject.hasPrefix("motion to invoke cloture") {
                // The outer motion is the question, even when it mentions an amendment or another motion.
                let label = subject.replacingOccurrences(of: "suspend the rules and ", with: "")
                    .replacingOccurrences(of: "senate", with: "Senate").replacingOccurrences(of: "house", with: "House")
                self = .procedure(label)
            } else if subject.contains("ratification") || subject.hasPrefix("treaty") {
                self = .procedure("treaty")
            } else if let term = Glossary.termForQuestion(q).flatMap(Glossary.entry)?.term {
                self = .procedure(term.lowercased())
            } else if subject == "ordering the previous question" {
                self = .procedure("motion to end debate")
            } else if subject == "motion" || subject == "decision of the chair" || subject == "point of order" {
                self = .procedure(subject)
            } else if subject.hasPrefix("consideration of ") {
                self = .procedure(subject.replacingOccurrences(of: "consideration of ", with: "motion to consider "))
            } else if subject.hasPrefix("retaining ") {
                self = .procedure(subject.replacingOccurrences(of: "retaining ", with: "motion to retain "))
            } else {
                self = .unknown
            }
        }
    }

    private var question: Question { Question(call?.question, billID: billID) }

    private var tally: (outcome: String, verb: String, counts: String)? {
        guard let stats,
              FloorVotes.isSane(yea: stats.totalYea, nay: stats.totalNay, chamber: call?.meta?.chamber) else { return nil }
        let wording: String?
        switch question {
        case .passage: wording = call?.question?.lowercased().contains("suspend the rules") == true ? "suspend the rules" : "passage"
        case .vetoOverride: wording = "veto override" // Also covers "objections of the President ... notwithstanding".
        case .procedure(let name) where name.hasPrefix("motion") && call?.question?.lowercased().contains("suspend the rules") != true:
            wording = name.hasPrefix("motion to waive") ? "motion to waive" : "motion"
        default: wording = call?.question
        }
        guard let outcome = FloorVotes.deriveResult(question: wording, yea: stats.totalYea, nay: stats.totalNay,
                                                    chamber: call?.meta?.chamber, description: call?.description,
                                                    officialResult: call?.officialResult) else { return nil }
        let verbs = ["Motion agreed to": "passed", "Motion rejected": "failed", "Cloture invoked": "invoked",
                     "Cloture rejected": "rejected", "Veto overridden": "overridden", "Veto sustained": "sustained",
                     "Amendment agreed to": "passed", "Amendment rejected": "failed",
                     "Point of order upheld": "upheld", "Point of order rejected": "rejected",
                     "Ruling upheld": "upheld", "Ruling overturned": "overturned"]
        return (outcome, verbs[outcome] ?? outcome.lowercased(), "\(stats.totalYea) to \(stats.totalNay).")
    }

    var result: String? {
        guard let tally else { return nil }
        let prefix: String
        switch question {
        case .passage: prefix = ""
        case .vetoOverride: prefix = "veto "
        case .procedure(let subject): prefix = subject + " "
        // Senate amendments are stored without a question.
        case .unknown: prefix = tally.outcome.hasPrefix("Amendment ") ? "amendment " : "this vote "
        }
        let line = prefix + tally.verb + " " + tally.counts
        return line.prefix(1).uppercased() + line.dropFirst()
    }

    func sheetSummary(member: String, party: Party) -> String {
        let majority = VotingPatterns.partyMajorityDirection(stats: stats, party: party)
        let comparison = MembersNarration.sentence(name: member, position: vote.position, party: party, majority: majority)
        guard let tally else { return comparison ?? "" }
        let conclusion: String
        switch question {
        case .passage(let subject): conclusion = "The \(subject) \(tally.verb) \(tally.counts)"
        case .vetoOverride: conclusion = "The veto was \(tally.verb) \(tally.counts)"
        case .procedure(let subject) where vote.position == .yea || vote.position == .nay:
            let direction = vote.position == .yea ? "for" : "against"
            if subject == "cloture" {
                return "\(member) voted \(direction) ending debate. Cloture was \(tally.verb) \(tally.counts)"
            }
            let object = "the " + subject
            let passive = ["invoked", "rejected", "confirmed", "ratified", "not ratified", "upheld", "overturned"].contains(tally.verb)
            return "\(member) voted \(direction) \(object). It \(passive ? "was " : "")\(tally.verb) \(tally.counts)"
        default: conclusion = result ?? ""
        }
        return [comparison, conclusion].compactMap { $0 }.joined(separator: " ")
    }

    var split: [PartySplit.Count] {
        guard let stats, FloorVotes.isSane(yea: stats.totalYea, nay: stats.totalNay, chamber: call?.meta?.chamber) else { return [] }
        return [PartySplit.Count(party: .republican, yes: stats.repYea ?? 0, no: stats.repNay ?? 0),
                .init(party: .democrat, yes: stats.demYea ?? 0, no: stats.demNay ?? 0),
                .init(party: .independent, yes: stats.indYea ?? 0, no: stats.indNay ?? 0)].filter { $0.yes + $0.no > 0 }
    }
}

@MainActor
final class VoteGists: ObservableObject {
    @Published private(set) var summaries: [String: BillGist] = [:]
    @Published private(set) var checked = Set<String>()
    @Published private(set) var failed = Set<String>()
    @Published private(set) var sheetResults: [String: BallotWatchAPI.PlainEnglishResult] = [:]
    private let batch: ([String]) async throws -> [String: BillGist]
    private let explain: (String) async -> BallotWatchAPI.PlainEnglishResult
    private var pending: [String: Task<[String: BillGist], Error>] = [:]
    private var sheetRequests = Set<String>()

    init(batch: @escaping ([String]) async throws -> [String: BillGist] = BallotWatchAPI.cachedVoteExplanations,
         explain: @escaping (String) async -> BallotWatchAPI.PlainEnglishResult = BallotWatchAPI.plainEnglishResult) {
        self.batch = batch
        self.explain = explain
    }

    func loadVisible(_ ids: [String]) async {
        let missing = Set(ids).subtracting(checked).subtracting(pending.keys)
        guard !missing.isEmpty else { return }
        let request = Task { try await batch(missing.sorted()) }
        for id in missing { pending[id] = request }
        do {
            let cached = try await request.value
            summaries.merge(cached) { existing, _ in existing }
            checked.formUnion(missing)
            failed.subtract(missing)
        } catch {
            failed.formUnion(missing)
        }
        for id in missing { pending[id] = nil }
    }

    /// Only a tap can enter this path. Reopening a sheet shares its first
    /// request, including when the reader dismisses it before the reply.
    func opened(billID: String?) async {
        guard let id = billID, summaries[id] == nil else { return }
        if let request = pending[id], let cached = try? await request.value, cached[id] != nil { return }
        guard summaries[id] == nil, sheetRequests.insert(id).inserted else { return }
        let request = Task { await explain(id) }
        var result = await request.value
        if case .ready(let plain) = result {
            if PlainEnglishExplanation.isFromText(plain.source?.kind) {
                summaries[id] = BillGist(text: plain.summary, byAI: true)
                checked.insert(id)
            } else {
                result = .unavailable
            }
        }
        sheetResults[id] = result
    }
}

struct VoteSheet: View {
    @ObservedObject var gists: VoteGists
    let item: ProfileVote
    let memberName: String
    let party: Party
    let openBill: (String) -> Void
    let openRoll: (String) -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 32) {
                VStack(alignment: .leading, spacing: 12) {
                    Text(item.position).plainType(.display).accessibilityAddTraits(.isHeader)
                    Text(item.title).plainType(.row)
                    Text(MembersFormat.shortDate(item.vote.date)).plainType(.secondary).foregroundStyle(theme.ink2)
                }
                explanation.foregroundStyle(theme.ink2)
                if !item.split.isEmpty {
                    VStack(alignment: .leading, spacing: 18) {
                        SectionTitle("How It Split")
                        VoteSplit(yes: item.split.reduce(0) { $0 + $1.yes }, no: item.split.reduce(0) { $0 + $1.no }, counts: item.split)
                    }
                }
                let line = item.sheetSummary(member: memberName, party: party)
                if !line.isEmpty { Text(line).plainType(.body).foregroundStyle(theme.ink2) }
                VStack(spacing: 12) {
                    if let id = item.billID { Button("Open the bill") { openBill(id) }.buttonStyle(PrimaryButtonStyle()) }
                    if let id = item.vote.rollCallID { Button("See every vote") { openRoll(id) }.buttonStyle(OutlineButtonStyle(fullWidth: true)) }
                }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Space.lg)
            .padding(.top, 40)
            .padding(.bottom, Space.lg)
        }
        .sheetGround()
        .task { await gists.opened(billID: item.billID) }
    }

    @ViewBuilder private var explanation: some View {
        if let gist = item.gist(cached: gists.summaries) {
            VStack(alignment: .leading, spacing: 8) {
                Text(gist.text).plainType(.body)
                if item.billID != nil { AILine(text: gist.byAI ? "Written by AI from the bill’s official text." : "From the official summary.") }
            }
        } else if let id = item.billID {
            switch gists.sheetResults[id] {
            case .noSource: Text("Congress has not published this bill’s text yet.").plainType(.body)
            case .ready, .unavailable, .failed: Text("The bill description is unavailable.").plainType(.body)
            case nil: Skeleton { Text("Reading the bill’s text, one moment.").plainType(.body) }
            }
        }
    }
}
