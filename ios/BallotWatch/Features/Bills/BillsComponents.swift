import SwiftUI

// Small pieces shared by the Bills desk (/bills) and the bill page, ported
// from BillsPage.css and BillDetail.css. Sizes are the CSS px values.

enum BillsCSS {
    /// Inter's natural line height is ~1.21em; CSS `line-height` adds the rest
    /// as leading. SwiftUI can only add, so tighter values clamp to 0.
    static func leading(_ size: CGFloat, _ lineHeight: CGFloat, natural: CGFloat = 1.21) -> CGFloat {
        max(0, size * lineHeight - size * natural)
    }
}

extension Theme {
    /// `--success-subtle` etc.: the color at 8% (12% in dark mode).
    func subtle(_ color: Color) -> Color { color.opacity(scheme == .dark ? 0.12 : 0.08) }
}

// MARK: - Loading / error (`.bills-page-loading`, `.bill-detail-loading`)

/// The web spinner: a 34px ring in --rule with an accent top arc.
struct BillsSpinner: View {
    var size: CGFloat = 34
    var lineWidth: CGFloat = 3
    @State private var spinning = false
    @Environment(\.theme) private var theme

    var body: some View {
        ZStack {
            Circle().stroke(theme.border, lineWidth: lineWidth)
            Circle()
                .trim(from: 0, to: 0.25)
                .stroke(theme.accent, style: StrokeStyle(lineWidth: lineWidth, lineCap: .butt))
                .rotationEffect(.degrees(spinning ? 360 : 0))
                .animation(.linear(duration: 0.8).repeatForever(autoreverses: false), value: spinning)
        }
        .frame(width: size, height: size)
        .onAppear { spinning = true }
        .accessibilityHidden(true)
    }
}

/// Inline spinner of `.loading-spinner-small`: 13px, current color.
struct BillsSmallSpinner: View {
    var color: Color
    @State private var spinning = false

    var body: some View {
        Circle()
            .trim(from: 0, to: 0.75)
            .stroke(color, lineWidth: 2)
            .frame(width: 13, height: 13)
            .rotationEffect(.degrees(spinning ? 360 : 0))
            .animation(.linear(duration: 0.7).repeatForever(autoreverses: false), value: spinning)
            .onAppear { spinning = true }
            .accessibilityHidden(true)
    }
}

struct BillsPageLoading: View {
    let label: String
    var mono = true
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 16) {
            BillsSpinner()
            Group {
                if mono {
                    Text(label.uppercased())
                        .font(Typo.mono(12))
                        .webTracking(0.08, size: 12)
                        .foregroundStyle(theme.textMuted)
                } else {
                    Text(label)
                        .font(Typo.inter(16))
                        .foregroundStyle(theme.textSecondary)
                }
            }
            .accessibilityLabel(label)
        }
        .frame(maxWidth: .infinity)
        .padding(.horizontal, 32)
        .padding(.vertical, 96)
    }
}

/// `.error-message` box plus the page's primary retry button.
struct BillsPageError: View {
    let message: String
    let buttonTitle: String
    let action: () -> Void
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 16) {
            Text(message)
                .font(Typo.inter(15))
                .foregroundStyle(theme.error)
                .multilineTextAlignment(.center)
                .padding(20)
                .frame(maxWidth: .infinity)
                .background(RoundedRectangle(cornerRadius: 4).fill(theme.subtle(theme.error)))
                .overlay(RoundedRectangle(cornerRadius: 4).stroke(theme.error, lineWidth: 1))
            Button(buttonTitle, action: action)
                .buttonStyle(PrimaryButtonStyle(fullWidth: false))
        }
        .padding(.horizontal, 24)
        .padding(.vertical, 80)
    }
}

// MARK: - Select pill (`.filter-pill`)

/// A native `<select>` styled as the web's filter pill: 46pt tall, hairline
/// box, mono 12px, chevron at the right. Sized to its widest option, as a
/// select is.
struct BillsSelectPill<Value: Hashable>: View {
    let accessibilityLabel: String
    let options: [(value: Value, label: String)]
    @Binding var selection: Value
    @Environment(\.theme) private var theme

    private var currentLabel: String {
        options.first { $0.value == selection }?.label ?? ""
    }

    var body: some View {
        Menu {
            Picker(accessibilityLabel, selection: $selection) {
                ForEach(options, id: \.value) { option in
                    Text(option.label).tag(option.value)
                }
            }
        } label: {
            ZStack(alignment: .leading) {
                // Every option, hidden, so the pill takes the widest width.
                ForEach(options, id: \.value) { option in
                    Text(option.label).hidden()
                }
                Text(currentLabel).foregroundStyle(theme.text)
            }
            .font(Typo.inter(14, 500))
            .lineLimit(1)
            .padding(.leading, 14)
            .padding(.trailing, 30)
            .frame(height: 36)
            .background(Capsule().fill(theme.surface))
            .overlay(Capsule().stroke(theme.border, lineWidth: 0.5))
            .overlay(alignment: .trailing) {
                Image(systemName: "chevron.down")
                    .font(.system(size: 10, weight: .semibold))
                    .foregroundStyle(theme.textMuted)
                    .padding(.trailing, 12)
            }
            .contentShape(Rectangle())
        }
        .accessibilityLabel(accessibilityLabel)
        .accessibilityValue(currentLabel)
    }
}

// MARK: - InfoTip (dotted underline, tap for the explanation)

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

struct BillProgressTrack: View {
    let stops: [BillProgressStop]
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var typeSize

    var body: some View {
        let layout = typeSize.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 12))
            : AnyLayout(HStackLayout(alignment: .top, spacing: 8))
        layout {
            ForEach(stops) { stop in
                VStack(alignment: .leading, spacing: 8) {
                    Capsule().fill(stop.reached ? theme.accent : theme.dim).frame(height: 6)
                    Text(stop.label).plainType(.meta)
                        .foregroundStyle(stop.reached ? theme.ink : theme.ink3)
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
        let name = raw.replacingOccurrences(of: #"^(Rep\.|Sen\.)\s*|\s*\[[^\]]+\]\s*$"#,
                                            with: "", options: .regularExpression).trimmed
        let parts = name.components(separatedBy: ",").map(\.trimmed)
        guard parts.count >= 2, !parts[1].isEmpty else { return name }
        return ([parts[1], parts[0]] + parts.dropFirst(2)).joined(separator: " ")
    }

    static func personName(_ person: BillsCongressGov.Person) -> String {
        if let first = person.firstName, let last = person.lastName { return "\(first) \(last)" }
        return readableName(person.displayName)
    }

    static func status(latestAction: String?, stage: String?, actions: [BillsCongressGov.Action]) -> BillsStatus {
        let stored = BillsStatus(stage: stage)
        let latest = BillsStatus(latestAction: latestAction)
        let history = actions.compactMap(\.text).map { BillsStatus(latestAction: $0) }
        if latest == .law || history.contains(.law) { return .law }
        // The stored "enacted" stage also covers presentment before a signature.
        if latestAction?.localizedCaseInsensitiveContains("presented to president") == true { return .both }
        if stored == .law { return .law }
        if stored == .failed { return .failed }
        if stored == .both || latest == .both { return .both }
        if latest == .passedHouse || latest == .passedSenate { return latest }
        // Referral to the second chamber does not undo passage in the first.
        if let passage = history.first(where: { $0 == .passedHouse || $0 == .passedSenate }) { return passage }
        if stored == .passedOne || stored == .floor { return stored }
        return latest == .progress ? stored : latest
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
        case .floor: "Awaiting a floor vote"
        case .failed: "Failed"
        case .progress: "In progress"
        }
    }

    private var singleChamber: Bool { ["hres", "sres"].contains(key.type) }
    private var needsPresident: Bool {
        !singleChamber && !["hconres", "sconres"].contains(key.type)
            && !title.localizedCaseInsensitiveContains("amendment to the Constitution")
    }

    var statusDetail: String {
        guard key.congress >= FloorWeb.currentCongress() else { return key.display }
        let next: String?
        switch status {
        case .passedHouse where !singleChamber: next = "Senate is next"
        case .passedSenate where !singleChamber: next = "House is next"
        case .both where needsPresident: next = "President is next"
        default: next = nil
        }
        return [next, key.display].compactMap { $0 }.joined(separator: " · ")
    }

    var stops: [BillProgressStop] {
        var result = [BillProgressStop(label: "Introduced", reached: true)]
        let chambers: [Chamber] = key.chamber == .house ? [.house, .senate] : [.senate, .house]
        for chamber in chambers where !singleChamber || chamber == key.chamber {
            let passed = chamber == .house ? BillsStatus.passedHouse : .passedSenate
            let reached = status == .law || status == .both || status == passed
                || actions.contains { BillsStatus(latestAction: $0.text) == passed }
            result.append(.init(label: chamber.label, reached: reached))
        }
        if needsPresident {
            result.append(.init(label: "President", reached: status == .law || actions.contains {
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
