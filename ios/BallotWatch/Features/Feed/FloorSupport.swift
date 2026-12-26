import SwiftUI

// Helpers for the Floor tab, ported from the website so the app says exactly
// what ballotwatch.io says:
//   - the official record URL (api/_lib/rollCallResult.js officialRollCallUrl)
//   - the House floor schedule (GET /api/v1/floor/schedule, public, no key)

// MARK: - Web rules

enum FloorWeb {

    enum ResultKind { case pass, fail, neutral }

    /// How a result is coloured, on the feed and on the roll-call page.
    static func resultKind(_ result: String?) -> ResultKind {
        guard let result, let succeeded = FloorVotes.succeeded(result) else { return .neutral }
        return succeeded ? .pass : .fail
    }

    static func resultColor(_ result: String?, _ theme: Theme) -> Color {
        switch resultKind(result) {
        case .pass: return theme.ok
        case .fail: return theme.bad
        case .neutral: return theme.ink2
        }
    }

    /// The House Clerk or Senate LIS page for a roll call.
    static func officialRollCallURL(_ id: String) -> URL? {
        guard let m = RollCallMeta(id: id) else { return nil }
        switch m.chamber {
        case .house:
            guard m.session == 1 || m.session == 2 else { return nil }
            let year = 1789 + 2 * (m.congress - 1) + (m.session - 1)
            return URL(string: "https://clerk.house.gov/Votes/\(year)\(m.number)")
        case .senate:
            guard m.session == 1 || m.session == 2 else { return nil }
            let roll = String(format: "%05d", m.number)
            return URL(string: "https://www.senate.gov/legislative/LIS/roll_call_votes/vote\(m.congress)\(m.session)/vote_\(m.congress)_\(m.session)_\(roll).htm")
        }
    }

    static func ordinal(_ n: Int) -> String {
        let v = n % 100
        let suffixes = ["th", "st", "nd", "rd"]
        let idx = (v - 20) % 10
        if idx >= 1 && idx <= 3 && v > 20 { return "\(n)\(suffixes[idx])" }
        if v >= 1 && v <= 3 { return "\(n)\(suffixes[v])" }
        return "\(n)th"
    }

    /// The Congress that sits at `date`. A new one is sworn in on January 3 of
    /// odd years at noon in Washington, 17:00 UTC. The one calendar of the app,
    /// and the same as `getSeatedCongress` in shared/congressCalendar.js.
    static func currentCongress(_ date: Date = Date()) -> Int {
        var cal = Calendar(identifier: .gregorian)
        cal.timeZone = TimeZone(identifier: "UTC")!
        let c = cal.dateComponents([.year, .month, .day], from: date.addingTimeInterval(-17 * 3600))
        var year = c.year ?? 2026
        if c.month == 1 && (c.day ?? 1) < 3 { year -= 1 }
        return (year - 1789) / 2 + 1
    }

    private static let months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]

    /// "2026-09-14" -> "Sep 14", no timezone shift.
    static func weekLabel(_ iso: String) -> String {
        let parts = iso.split(separator: "-")
        guard parts.count == 3, let m = Int(parts[1]), let d = Int(parts[2]), (1...12).contains(m) else { return iso }
        return "\(months[m - 1]) \(d)"
    }

    /// "September 30, 2026" in UTC, like the web's fmtDate.
    static func longDate(_ date: Date) -> String {
        let f = DateFormatter()
        f.locale = Locale(identifier: "en_US")
        f.timeZone = TimeZone(identifier: "UTC")
        f.dateFormat = "MMMM d, yyyy"
        return f.string(from: date)
    }

    /// "/bill/119/hr/7401" -> "119-hr-7401"
    static func billID(fromPath path: String?) -> String? {
        guard let path else { return nil }
        let parts = path.split(separator: "/")
        guard parts.count == 4, parts[0] == "bill" else { return nil }
        return "\(parts[1])-\(parts[2])-\(parts[3])"
    }
}

// MARK: - House floor schedule

struct FloorSchedule: Sendable {
    /// The House's vote on a scheduled bill since that week began.
    struct RecordedVote: Decodable, Sendable, Equatable {
        struct Tally: Decodable, Sendable, Equatable { let yea: Int, nay: Int }
        let rollCallID: String
        let votedAt: String
        let question: String?
        /// False for a step such as a motion to recommit: the result is not the bill's.
        let onPassage: Bool
        let tally: Tally?
        let result: String?

        private enum CodingKeys: String, CodingKey {
            case rollCallID = "roll_call_id", votedAt = "voted_at", question, onPassage = "on_passage", tally, result
        }
    }
    struct Item: Identifiable, Sendable {
        let id: String
        let label: String?
        let title: String?
        let category: String?
        let billID: String?
        let sourceURL: URL?
        /// .none when the votes could not be checked, .some(nil) when there is
        /// no recorded vote yet, otherwise the vote.
        let vote: RecordedVote??
    }
    struct Week: Identifiable, Sendable {
        var id: String { week }
        let week: String
        let status: String
        let sourceURL: URL?
        let items: [Item]
    }
    let weeks: [Week]

    /// Same wording as SENATE_NOTE in src/services/floorSchedule.js.
    static let senateNote = "House schedule; the Senate does not publish one in this format."
    static let houseFloorHome = URL(string: "https://docs.house.gov/floor/")!
    /// Same wording as shared/scheduleWords.js.
    static let line = "The House\u{2019}s list for the week, and how it voted. Many bills pass by voice, with no recorded vote."
    static let noVoteYet = "No recorded vote yet"
    static let votesNotChecked = "We couldn\u{2019}t check for votes on these bills right now."

    private struct Body: Decodable {
        struct DataBody: Decodable { let weeks: [RawWeek]? }
        struct RawWeek: Decodable {
            let week: String
            let status: String?
            let source_url: String?
            let items: [RawItem]?
        }
        struct RawItem: Decodable {
            let item_id: LossyString?
            let label: String?
            let title: String?
            let category: String?
            let bill_id: String?
            let bill_path: String?
            let recorded_vote: RecordedVote??

            private enum CodingKeys: String, CodingKey { case item_id, label, title, category, bill_id, bill_path, recorded_vote }

            init(from decoder: Decoder) throws {
                let c = try decoder.container(keyedBy: CodingKeys.self)
                item_id = try c.decodeIfPresent(LossyString.self, forKey: .item_id)
                label = try c.decodeIfPresent(String.self, forKey: .label)
                title = try c.decodeIfPresent(String.self, forKey: .title)
                category = try c.decodeIfPresent(String.self, forKey: .category)
                bill_id = try c.decodeIfPresent(String.self, forKey: .bill_id)
                bill_path = try c.decodeIfPresent(String.self, forKey: .bill_path)
                // Null says there is no vote yet. A missing field says nobody could check.
                recorded_vote = c.contains(.recorded_vote)
                    ? .some(try c.decodeIfPresent(RecordedVote.self, forKey: .recorded_vote)) : .none
            }
        }
        let data: DataBody?
    }

    /// Accepts a JSON string or number.
    private struct LossyString: Decodable {
        let value: String
        init(from decoder: Decoder) throws {
            let c = try decoder.singleValueContainer()
            if let s = try? c.decode(String.self) { value = s }
            else if let i = try? c.decode(Int.self) { value = String(i) }
            else { value = "" }
        }
    }

    /// nil when the schedule couldn't be loaded.
    static func load() async -> FloorSchedule? {
        let url = Config.siteURL.appendingPathComponent("api/v1/floor/schedule")
        var request = URLRequest(url: url, timeoutInterval: 20)
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        do {
            let (data, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { return nil }
            return try parse(data)
        } catch {
            return nil
        }
    }

    static func parse(_ data: Data) throws -> FloorSchedule? {
        let body = try JSONDecoder().decode(Body.self, from: data)
        guard let weeks = body.data?.weeks else { return nil }
        return FloorSchedule(weeks: weeks.map { w in
            let source = w.source_url.flatMap(URL.init(string:))
            return Week(
                week: w.week,
                status: w.status ?? "unavailable",
                sourceURL: source,
                items: (w.items ?? []).enumerated().map { index, raw in
                    Item(
                        id: "\(w.week):\(raw.item_id?.value ?? raw.label ?? raw.title ?? String(index)):\(index)",
                        label: raw.label,
                        title: raw.title,
                        category: raw.category,
                        billID: raw.bill_id ?? FloorWeb.billID(fromPath: raw.bill_path),
                        sourceURL: source,
                        vote: raw.recorded_vote
                    )
                }
            )
        })
    }
}
