import SwiftUI

// Small pieces shared by the Bills tab and the bill page.

// MARK: - Party helpers

enum BillsParty {
    /// "D", "R", "I" from Congress.gov / database party strings.
    static func letter(_ raw: String?) -> String? {
        guard let raw, let first = raw.lowercased().first else { return nil }
        if first == "d" { return "D" }
        if first == "r" { return "R" }
        return "I"
    }

    static func party(_ raw: String?) -> Party {
        switch letter(raw) {
        case "D": return .democrat
        case "R": return .republican
        case "I": return .independent
        default: return .unknown
        }
    }
}

// MARK: - Bill detail

struct BillProgressStop: Identifiable, Equatable {
    let label: String
    let reached: Bool
    var id: String { label }
}

/// Where a bill stands: one bar per step, filled when the step is reached.
struct BillProgressTrack: View {
    let stops: [BillProgressStop]
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 6))
        layout {
            ForEach(stops) { stop in
                VStack(alignment: .leading, spacing: 10) {
                    Capsule().fill(stop.reached ? theme.accent : theme.dim).frame(height: 12)
                    Text(stop.label).plainType(.meta)
                        .foregroundStyle(stop.reached ? theme.ink : theme.ink3)
                        .lineLimit(1).minimumScaleFactor(0.8)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .accessibilityElement(children: .ignore)
                .accessibilityLabel("\(stop.label), \(stop.reached ? "reached" : "not recorded")")
            }
        }
    }
}

extension BillPage {
    static func timeline(_ actions: [BillsCongressGov.Action]) -> [BillsCongressGov.Action] {
        var seen = Set<String>()
        return actions.filter { action in
            guard let text = action.text?.trimmed, !text.isEmpty else { return false }
            let normalized = text.lowercased().split(whereSeparator: \.isWhitespace).joined(separator: " ")
            return seen.insert("\(action.actionDate ?? "")|\(normalized)").inserted
        }
    }

    static func readableName(_ raw: String) -> String {
        let name = raw.replacingOccurrences(of: #"^(Rep|Sen|Del|Rescom)\.\s*|\s*\[[^\]]+\]\s*$"#,
                                            with: "", options: .regularExpression).trimmed
        let parts = name.components(separatedBy: ",").map(\.trimmed)
        guard parts.count >= 2, !parts[1].isEmpty else { return name }
        return ([parts[1], parts[0]] + parts.dropFirst(2)).joined(separator: " ")
    }

    static func personName(_ person: BillsCongressGov.Person) -> String {
        if let first = person.firstName, let last = person.lastName { return "\(first) \(last)" }
        return readableName(person.displayName)
    }

    /// `enrolled`: there is a text called "Enrolled Bill", which is what both chambers passed, word for word. Without
    /// one, the second chamber has changed the bill, or that text is still to come.
    static func status(latestAction: String?, stage: String?, actions: [BillsCongressGov.Action], enrolled: Bool = false) -> BillsStatus {
        let stored = BillsStatus(stage: stage)
        let latest = BillsStatus(latestAction: latestAction)
        if latest == .law || actions.contains(where: { BillsStatus(latestAction: $0.text) == .law }) { return .law }
        // It stays vetoed until both chambers have passed it again. The record calls it a law on that day.
        if actions.contains(where: \.isVeto) { return .vetoed }
        // The stored "enacted" stage also covers presentment before a signature.
        if latestAction?.localizedCaseInsensitiveContains("presented to president") == true { return .both }
        if stored == .law { return .law }
        if stored == .failed { return .failed }
        if stored == .both || latest == .both || enrolled { return .both }
        if latest == .passedHouse || latest == .passedSenate { return latest }
        // Referral to the second chamber does not undo passage in the first. The newest step comes first.
        if let chamber = actions.lazy.compactMap(\.passedBy).first { return chamber == .house ? .passedHouse : .passedSenate }
        if stored == .passedOne { return stored }
        // The last step can be a hearing on a bill that has left the committee.
        if latest == .committee, actions.lazy.compactMap(\.isInCommittee).first == false { return .progress }
        // The stored stage is from last night, and "committee" also covers a bill that a committee has reported.
        return latestAction != nil ? latest : stage == "committee" ? .progress : stored
    }

    var statusWord: String {
        switch status {
        case .law: "Became law"
        case .both: "Passed both chambers"
        case .passedHouse: "Passed the House"
        case .passedSenate: "Passed the Senate"
        case .passedOne: "Passed one chamber"
        case .committee: "In committee"
        case .introduced: "Introduced"
        case .vetoed: "Vetoed by the President"
        case .failed: "Failed"
        case .progress: "In progress"
        }
    }

    private var singleChamber: Bool { ["hres", "sres"].contains(key.type) }
    /// The President has no part in a concurrent resolution, nor in an amendment to the Constitution: the states vote on that.
    private var needsPresident: Bool {
        let isAmendment = key.type.hasSuffix("jres")
            && title.range(of: #"\bproposing .*\bamendments? to the constitution\b"#, options: [.regularExpression, .caseInsensitive]) != nil
        return !singleChamber && !key.type.hasSuffix("conres") && !isAmendment
    }

    /// "Passed the House. Senate is next." Nobody is once that Congress is over.
    func standing(in congress: Int = FloorWeb.currentCongress()) -> String {
        guard key.congress >= congress, let next else { return statusWord }
        return "\(statusWord). \(next) is next."
    }

    /// Who has to act now. Only with every step in hand, because one that is missing can be the very step that comes next.
    private var next: String? {
        guard hasAllActions else { return nil }
        let haveBothVoted = Set(actions.compactMap(\.votedBy)).count == 2
        if status == .both { return haveBothVoted && needsPresident ? "The President" : nil }
        // The House returned S.J. Res. 3 to the Senate without a vote.
        guard status == .passedHouse || status == .passedSenate, !singleChamber,
              let last = actions.first(where: { $0.votedBy != nil }), let chamber = last.passedBy,
              actions.first?.text?.range(of: "returned to (the )?\(chamber.rawValue)", options: [.regularExpression, .caseInsensitive]) == nil else { return nil }
        // The other chamber, unless it has voted already. When the second one has changed the bill, the first votes again.
        let isSentBack = chamber != key.chamber
            && last.text?.range(of: #"\b(as amended|with (an )?amendments?)\b"#, options: [.regularExpression, .caseInsensitive]) != nil
        guard isSentBack || !haveBothVoted else { return nil }
        return chamber == .house ? Chamber.senate.label : Chamber.house.label
    }

    /// The ⓘ beside it. A resolution the President never gets is done once it is agreed to, and is no law.
    var standingTerm: String {
        let passed: [BillsStatus] = [.both, .passedHouse, .passedSenate, .passedOne]
        return passed.contains(status) && !needsPresident ? "resolution" : status.glossaryTerm
    }

    var stops: [BillProgressStop] {
        var result = [BillProgressStop(label: "Introduced", reached: true)]
        let chambers: [Chamber] = key.chamber == .house ? [.house, .senate] : [.senate, .house]
        for chamber in chambers where !singleChamber || chamber == key.chamber {
            let passed = chamber == .house ? BillsStatus.passedHouse : .passedSenate
            let reached = [.law, .both, .vetoed, passed].contains(status) || actions.contains { $0.passedBy == chamber }
            result.append(.init(label: chamber.label, reached: reached))
        }
        if needsPresident {
            result.append(.init(label: "President", reached: status == .law || status == .vetoed || actions.contains {
                $0.text?.localizedCaseInsensitiveContains("presented to president") == true
            }))
        }
        return result
    }

    var cosponsorSummary: String {
        let counts = Dictionary(grouping: cosponsors) { Party(raw: $0.party) }.mapValues(\.count)
        let totals = [Party.republican, .democrat, .independent, .unknown].compactMap { party -> String? in
            guard let count = counts[party] else { return nil }
            if party == .unknown { return "\(count) party unlisted" }
            return "\(count) \(party.label)\(count == 1 ? "" : "s")"
        }
        let count = cosponsors.count
        let label = cosponsorsPartial ? "listed cosponsors" : (count == 1 ? "cosponsor" : "cosponsors")
        return "\(count) \(label): \(totals.joined(separator: ", "))"
    }
}

extension PlainEnglishExplanation {
    var billSourceDescription: String {
        let description: String
        let label = source?.label?.trimmed ?? ""
        switch source?.kind {
        case "bill-text", "bill-text-partial":
            let version: String
            switch label.lowercased() {
            case "enrolled bill": version = "the final text passed by Congress"
            case "public law": version = "the text signed into law"
            case "introduced in house", "introduced in senate": version = "the text as introduced"
            case "engrossed in house": version = "the text passed by the House"
            case "engrossed in senate": version = "the text passed by the Senate"
            case let name where name.hasPrefix("reported in "): version = "the text reported by committee"
            default: version = label.isEmpty ? "the bill’s official text" : label
            }
            description = source?.kind == "bill-text-partial" ? "the outline and opening of \(version)" : version
        case "crs-summary": description = "the official Congressional Research Service summary"
        default: description = "official records"
        }
        return [description, BillsFormat.date(source?.date)].filter { !$0.isEmpty }.joined(separator: ", ")
    }
}

extension BillDetailModel.Tally {
    var isPassage: Bool {
        let text = question?.lowercased() ?? ""
        return text.contains("on passage") || text.contains("suspend the rules and pass")
    }

    var voteQuestion: String? {
        guard let question = question?.trimmed, !question.isEmpty else { return nil }
        return question
    }

    var linkLabel: String {
        let day = DateParsing.date(from: date)?.formatted(Date.FormatStyle(timeZone: .gmt).month(.abbreviated).day())
        let count = [result, "\(yea) to \(nay)"].compactMap { $0 }.joined(separator: " ")
        return [voteQuestion, count, day].compactMap { $0 }.joined(separator: " · ")
    }
}
