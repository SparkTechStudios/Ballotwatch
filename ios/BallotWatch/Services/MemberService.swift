import Foundation

/// Who serves in Congress, since when, and until when: the app's twin of
/// shared/memberService.js, which explains the rule. Both run on
/// test/fixtures/memberService.json; change them together.
struct MemberService {
    enum Status: String {
        case serving, left
        /// Nobody can say, so no "Serving since" and no "Former".
        case unknown
    }

    struct Stretch: Equatable {
        let start: String
        var end: String?
    }

    let status: Status
    /// First day of the service without a break that runs now, or ran last.
    let since: String?
    /// Last day, for somebody who left.
    let until: String?
    /// Stretches of service before that, oldest first.
    let earlier: [Stretch]
    /// Full years served, breaks not counted.
    let years: Int?
    /// The seat they hold, or held last.
    let seat: MembersCongressTerm?
    /// The Congress that sits now.
    let seated: Int
    /// That Congress, while the public list does not say yet who is in it.
    let awaiting: Int?

    /// What the nightly import writes into `source` for a row that the public
    /// list of members stands behind.
    private static let termsList = "congress_legislators"
    /// A pause no longer than this, between two terms or two chambers, is no break.
    private static let sameServiceDays = 31

    private struct Term {
        let row: MembersCongressTerm
        let congress: Int
        let start: String
        let end: String?
        /// Somebody has checked the dates of this row.
        let isChecked: Bool
    }

    /// - Parameters:
    ///   - rows: one member's rows in `member_congress_terms`.
    ///   - lastVote: the day of the newest roll call that lists them. More than
    ///     a month after the last day we know, it says that they are back and
    ///     the list does not have it yet: then nobody can say "former".
    init(_ rows: [MembersCongressTerm], now: Date = Date(), lastVote: String? = nil) {
        let seated = CongressAPI.sitting(at: now)
        let today = Self.washingtonDay(now)
        let terms = rows.compactMap { row -> Term? in
            guard let congress = row.congress, congress <= seated,
                  let start = row.termStart, start <= today else { return nil }
            return Term(row: row, congress: congress, start: start, end: row.termEnd.flatMap { $0 <= today ? $0 : nil },
                        isChecked: row.termEnd != nil || row.source?.contains(Self.termsList) == true)
        }.sorted { ($0.congress, $0.start) < ($1.congress, $1.start) }

        let checked = terms.filter(\.isChecked)
        let holding = checked.last { $0.end == nil && $0.congress == seated }
        let lastEnded = checked.last { $0.end != nil }
        // An open row that is not older than the last known end: nobody has
        // said yet whether the member stayed. An older one is a leftover.
        let open = terms.last { $0.end == nil && $0.congress >= (lastEnded?.congress ?? 0) }

        var stretches: [Stretch] = []
        for term in checked {
            let end = term.end ?? (term.congress < seated ? Self.firstDay(of: term.congress + 1) : nil)
            if let before = stretches.last, before.end.map({ Self.days(from: $0, to: term.start) <= Self.sameServiceDays }) ?? true {
                stretches[stretches.count - 1].end = before.end.flatMap { last in end.map { max(last, $0) } }
            } else {
                stretches.append(Stretch(start: term.start, end: end))
            }
        }

        let isBack = lastEnded?.end.flatMap { end in lastVote.map { Self.days(from: end, to: String($0.prefix(10))) > Self.sameServiceDays } } ?? false

        self.seated = seated
        if let seat = holding ?? (open == nil && !isBack ? lastEnded : nil) {
            status = holding == nil ? .left : .serving
            since = stretches.last?.start
            until = holding == nil ? stretches.last?.end : nil
            earlier = Array(stretches.dropLast())
            years = Self.fullYears(stretches, today: today)
            self.seat = seat.row
            awaiting = nil
        } else {
            status = .unknown
            since = nil
            until = nil
            earlier = []
            years = nil
            seat = terms.last?.row
            awaiting = open?.congress == seated - 1 ? seated : nil
        }
    }

    // MARK: Words

    /// "Serving since 2019, 7 years in Congress."
    /// "Serving since December 15, 2026. Served before from 1993 to 2025."
    /// "Served from 1995 to July 11, 2026."
    /// Empty when nobody can say.
    var sentence: String {
        guard let since else { return awaiting.map(Self.newCongressNote) ?? "" }
        let before = earlier.map { stretch in
            let (from, to) = (stretch.start.prefix(4), (stretch.end ?? "").prefix(4))
            return from == to ? "in \(to)" : "from \(from) to \(to)"
        }
        if let until {
            let from = since.prefix(4) == until.prefix(4) ? Self.longDate(since) : String(since.prefix(4))
            return "Served \(Self.list(before + ["from \(from) to \(Self.longDate(until))"]))."
        }
        if !before.isEmpty { return "Serving since \(Self.say(since)). Served before \(Self.list(before))." }
        let length = years.flatMap { $0 > 0 ? ", \($0) \($0 == 1 ? "year" : "years") in Congress" : nil } ?? ""
        return "Serving since \(since.prefix(4))\(length)."
    }

    /// For the first hours or days of a Congress, while the list does not say
    /// who sits in it.
    static func newCongressNote(_ congress: Int) -> String {
        "The \(MembersCongress.ordinal(congress)) Congress began \(longDate(firstDay(of: congress))). We are still updating who serves in it."
    }

    /// When our own dates could not be read.
    static let datesUnreadNote = "We could not check just now whether anybody here has left office in the last few days."

    /// The day one Congress ends and the next begins needs no more than its year.
    private static func say(_ day: String) -> String {
        day.hasSuffix("-01-03") && !year(day).isMultiple(of: 2) ? String(day.prefix(4)) : longDate(day)
    }

    private static func list(_ parts: [String]) -> String {
        guard parts.count > 1, let last = parts.last else { return parts.joined() }
        return "\(parts.dropLast().joined(separator: ", ")) and \(last)"
    }

    // MARK: Days

    // Days are the strings the table holds, "2026-07-11": they sort by date.

    private static func year(_ day: String) -> Int { Int(day.prefix(4)) ?? 0 }

    /// January 3 of the year a Congress begins, also the last day of the one before.
    private static func firstDay(of congress: Int) -> String { "\(MembersCongress.startYear(congress))-01-03" }

    private static let utc: Calendar = {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = .gmt
        return calendar
    }()

    private static func date(_ day: String) -> Date {
        let parts = day.split(separator: "-").compactMap { Int($0) }
        guard parts.count == 3 else { return .distantPast }
        return utc.date(from: DateComponents(year: parts[0], month: parts[1], day: parts[2])) ?? .distantPast
    }

    private static func days(from: String, to: String) -> Int {
        utc.dateComponents([.day], from: date(from), to: date(to)).day ?? 0
    }

    /// Only a vote after this day says that somebody who left on `day` is back.
    static func monthAfter(_ day: String) -> String {
        Date.ISO8601FormatStyle(timeZone: .gmt).year().month().day().format(date(day).addingTimeInterval(Double(sameServiceDays) * 86_400))
    }

    private static func longDate(_ day: String) -> String { MembersFormat.longDate(date(day)) }

    private static func washingtonDay(_ now: Date) -> String {
        Date.ISO8601FormatStyle(timeZone: TimeZone(identifier: "America/New_York")!).year().month().day().format(now)
    }

    private static func fullYears(_ stretches: [Stretch], today: String) -> Int {
        var years = 0
        var days = 0
        for stretch in stretches {
            let last = stretch.end ?? today
            func anniversary(_ n: Int) -> String { "\(year(stretch.start) + n)\(stretch.start.dropFirst(4))" }
            var whole = year(last) - year(stretch.start)
            if anniversary(whole) > last { whole -= 1 }
            years += whole
            days += Self.days(from: anniversary(whole), to: last)
        }
        return years + days / 365
    }
}
