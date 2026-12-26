import Foundation

/// The recent-floor-votes feed.
///
/// Ported from `src/services/floorVotes.js`, including its restraint. Bill
/// *titles* in the table are often placeholder stubs ("HR 915") and some ETL'd
/// tallies are corrupt (party columns double-counted), so this shows the bill
/// *number* rather than a title, and a Yea/Nay count only when it survives a
/// sanity check against the chamber's size. Nothing is fabricated; missing data
/// is simply omitted.

struct FloorVote: Identifiable, Hashable, Sendable {
    let id: String
    let chamber: Chamber?
    let number: Int?
    let question: String?
    let description: String?
    let billID: String?
    let billDisplay: String?
    /// The bill's name, when it has a short one. It says more than the question.
    var billTitle: String?
    let officialResult: String?
    var yea: Int?
    var nay: Int?
    var result: String?
    let date: Date?

    /// `LONG_TITLE` in shared/voteWords.js: a longer title is a sentence, not a name.
    static let longTitle = 90

    var hasTally: Bool { yea != nil && nay != nil }
    var total: Int? { hasTally ? yea! + nay! : nil }
}

struct FloorVoteFeed: Sendable {
    let votes: [FloorVote]
    /// The latest vote date we actually hold, so the UI can say how current the
    /// record is instead of implying it's live.
    let recordedThrough: Date?
}

enum FloorVotes {

    /// Reject impossible totals (double-counted ETL rows) and empty rows.
    static func isSane(yea: Int, nay: Int, chamber: Chamber?) -> Bool {
        let total = yea + nay
        return total > 0 && total <= (chamber?.size ?? Chamber.house.size)
    }

    /// The words the House and the Senate use for how a vote ended. An election
    /// of the Speaker has the text "Elected Speaker Name" instead, which is neither.
    private static let succeededWords: Set<String> = [
        "agreed to", "confirmed", "passed", "ratified", "sustained", "well taken", "held germane", "veto overridden", "guilty",
    ]
    private static let failedWords: Set<String> = [
        "failed", "not agreed to", "rejected", "not sustained", "not well taken", "held not germane", "veto sustained", "not guilty",
    ]

    /// Whether a vote succeeded by the chamber's own word, or nil without a
    /// word we know. Port of `succeeded` in api/_lib/rollCallResult.js.
    static func officialOutcome(_ officialResult: String?) -> Bool? {
        guard let word = officialResult?.trimmingCharacters(in: .whitespacesAndNewlines).lowercased() else { return nil }
        if succeededWords.contains(word) { return true }
        return failedWords.contains(word) ? false : nil
    }

    /// A Senate tie without an official result yet: the Vice President may have broken it.
    static let tied = "Tied"

    private enum SenateKind { case cloture, veto, treaty, motion, ruling, point, nomination, amendment, measure, other }

    /// The House puts a veto to the vote in the Constitution's words: "Passage,
    /// Objections of the President To The Contrary Notwithstanding".
    private static let veto = "overrid|veto|objections of the president"

    /// What a Senate vote was about, and its two words: it succeeded, it
    /// failed. The first match wins.
    private static let senateWords: [(pattern: String, kind: SenateKind, yes: String, no: String)] = [
        ("cloture", .cloture, "Cloture invoked", "Cloture rejected"),
        (veto, .veto, "Veto overridden", "Veto sustained"),
        ("treaty|ratification", .treaty, "Ratified", "Not ratified"),
        (#"\bmotion\b|proceed"#, .motion, "Motion agreed to", "Motion rejected"),
        ("decision of the chair", .ruling, "Ruling upheld", "Ruling overturned"),
        (#"point of order|\bin order\b"#, .point, "Point of order upheld", "Point of order rejected"),
        ("nominat|confirm", .nomination, "Confirmed", "Rejected"),
        (#"\b(amdt|admt|amendment)\b"#, .amendment, "Amendment agreed to", "Amendment rejected"),
        (#"passage|resolution|\bbill\b|conference report"#, .measure, "Passed", "Failed"),
        ("", .other, "Agreed to", "Rejected"),
    ]

    private static func matches(_ text: String, _ pattern: String) -> Bool {
        pattern.isEmpty || text.range(of: pattern, options: .regularExpression) != nil
    }

    private enum Outcome { case succeeded, failed, tied }

    /// What the count alone proves about a Senate vote, or nil. Bills,
    /// amendments and motions can each be put to a 60-vote test by agreement,
    /// and nothing we store says when one was. So a yes majority under 60
    /// proves nothing, except on a nomination.
    private static func countProves(
        _ kind: SenateKind, question: String, subject: String, description: String, yea: Int, nay: Int
    ) -> Outcome? {
        if yea == nay { return .tied }
        // A ruling can stand on fewer yes than no, and a point of order can be
        // asked either way round.
        if [.ruling, .point, .other].contains(kind) { return nil }
        if nay > yea { return .failed }
        let twoThirds = kind == .veto || kind == .treaty
            || (kind == .motion && [question, subject].contains { matches($0, #"^(\S+ ){0,2}motion to suspend\b"#) })
            || (kind == .measure && matches(description.lowercased(), "proposing an amendment to the constitution"))
        if twoThirds { return yea * 3 >= (yea + nay) * 2 ? .succeeded : .failed }
        // "Motion to Invoke Cloture: Jane Doe to be Under Secretary of State".
        // A resolution about nominations is not one, so only the words before
        // the first bill or resolution count.
        let measure = subject.range(of: #"\b(h\.? ?r|s|res)\.? ?\d"#, options: .regularExpression)
        let lead = String(subject[..<(measure?.lowerBound ?? subject.endIndex)])
        let nominee = kind == .nomination
            || ([.cloture, .motion].contains(kind) && matches(lead, #"\bnominations?\b|\bto be\b"#))
        return nominee || yea >= 60 ? .succeeded : nil
    }

    private static func senateResult(question: String?, yea: Int, nay: Int, description: String, official: Bool?) -> String? {
        // The Senate names the subject before the first semicolon. Amendments
        // and budget waivers are stored without a question, so there the
        // subject decides.
        let subject = description.prefix { $0 != ";" }.lowercased()
        let asked = question.flatMap { $0.isEmpty ? nil : $0.lowercased() } ?? subject
        guard let words = senateWords.first(where: { matches(asked, $0.pattern) }) else { return nil }
        let outcome = official.map { $0 ? Outcome.succeeded : .failed }
            ?? countProves(words.kind, question: asked, subject: subject, description: description, yea: yea, nay: nay)
        switch outcome {
        case .succeeded: return words.yes
        case .failed: return words.kind == .measure && yea == nay ? "Failed on a tie" : words.no
        case .tied: return tied
        case nil: return nil
        }
    }

    /// The line under the result of a tied Senate vote, as on the website
    /// (`tieLine` in shared/voteWords.js), or nil.
    static func tieLine(chamber: Chamber?, result: String?, yea: Int, nay: Int) -> String? {
        if result == tied { return "The official record says whether the Vice President broke the tie." }
        // Only the Vice President can make a tied question succeed. A ruling of
        // the chair is the exception: it stands on a tie by itself.
        guard chamber == .senate, yea == nay, let result, succeeded(result) == true, result != "Ruling upheld" else { return nil }
        return "The Vice President broke the tie."
    }

    /// Where a vote's result comes from (`resultSource` in shared/voteWords.js),
    /// or nil for an election of the Speaker without names on record.
    static func resultSource(chamber: Chamber, official: Bool, ballot: NamedBallot.Ballot? = nil) -> String? {
        if let ballot { return ballot.recorded ? "We counted the result from the votes by name." : nil }
        return official
            ? "The result is the one in the \(chamber == .senate ? "Senate’s" : "House Clerk’s") official record."
            : "We have not read the official result of this vote yet, so we say only what the count proves."
    }

    /// Whether a result word means the vote succeeded; nil for a tie.
    /// Port of `resultKind` in api/_lib/rollCallResult.js.
    static func succeeded(_ result: String) -> Bool? {
        if result == tied { return nil }
        let r = result.lowercased()
        // A vote by name: "Johnson (LA) elected", "No one elected".
        if r.hasSuffix(" elected") { return !r.hasPrefix("no one ") }
        return r.hasPrefix("passed") || ["invoked", "confirmed", "agreed", "overridden"].contains(where: r.contains)
            || r == "ratified" || r.hasSuffix(" upheld")
    }

    /// How a roll call ended, in the website's words, or nil when the record
    /// does not prove it. Port of `deriveResult` in api/_lib/rollCallResult.js;
    /// keep the two in step.
    ///
    /// The outcome is the official one. Until the import has read it, a Senate
    /// vote says only what its count proves; in the House, suspension of the
    /// rules and veto overrides need two-thirds, everything else a simple
    /// majority.
    static func deriveResult(
        question: String?, yea: Int?, nay: Int?, chamber: Chamber?, description: String? = nil, officialResult: String? = nil
    ) -> String? {
        guard let yea, let nay else { return nil }
        let official = officialOutcome(officialResult)
        if chamber == .senate {
            return senateResult(question: question, yea: yea, nay: nay, description: description ?? "", official: official)
        }
        let q = (question ?? "").lowercased()
        let text = "\(q) \((description ?? "").lowercased())"
        let total = yea + nay
        let twoThirds = official ?? (total > 0 && Double(yea) / Double(total) >= 2.0 / 3.0)
        let majority = official ?? (yea > nay)
        let mentionsNomination = { (s: String) in s.contains("nominat") || s.contains("confirm") }

        if q.contains("cloture") {
            if official ?? (yea >= 60) { return "Cloture invoked" }
            if mentionsNomination(text) { return majority ? "Cloture invoked" : "Cloture rejected" }
            if !majority { return "Cloture rejected" }
            return nil
        }
        if matches(q, veto) { return twoThirds ? "Veto overridden" : "Veto sustained" }
        if q.contains("treaty") || q.contains("ratification") { return twoThirds ? "Ratified" : "Not ratified" }
        if q.contains("suspend") { return twoThirds ? "Passed" : "Failed" }
        if q.range(of: #"\bmotion\b"#, options: .regularExpression) != nil || q.contains("proceed") {
            return majority ? "Motion agreed to" : "Motion rejected"
        }
        if mentionsNomination(q) { return majority ? "Confirmed" : "Rejected" }
        if !majority && yea == nay { return "Failed on a tie" }
        return majority ? "Passed" : "Failed"
    }

    private static func tally(from stats: RollCallStats?, chamber: Chamber?) -> (yea: Int?, nay: Int?) {
        guard let stats else { return (nil, nil) }
        let yea = stats.totalYea
        let nay = stats.totalNay
        return isSane(yea: yea, nay: nay, chamber: chamber) ? (yea, nay) : (nil, nil)
    }

    /// `roll_call_stats` is written by a batch ETL that lags the newest roll
    /// calls, which would leave the feed with no tallies at all. The per-member
    /// `votes` table IS populated for those same roll calls, so count Yea/Nay
    /// straight from it as a fallback — two header-only count requests rather
    /// than 435 rows of payload. Still the real record, sanity-checked the same
    /// way. Budgeted, because it's a request pair per roll call.
    private static let tallyFallbackLimit = 8

    private static func tallyFromVotes(rollCallID: String, chamber: Chamber?) async -> (yea: Int, nay: Int)? {
        async let yeaCount = try? BallotWatchAPI.votePositionCount(rollCallID: rollCallID, position: .yea)
        async let nayCount = try? BallotWatchAPI.votePositionCount(rollCallID: rollCallID, position: .nay)
        guard let yea = await yeaCount, let nay = await nayCount,
              isSane(yea: yea, nay: nay, chamber: chamber) else { return nil }
        return (yea, nay)
    }

    static func recent(fetchCount: Int = 16) async throws -> FloorVoteFeed {
        let calls = try await BallotWatchAPI.recentRollCalls(limit: fetchCount)
        guard !calls.isEmpty else { return FloorVoteFeed(votes: [], recordedThrough: nil) }

        let ids = calls.map(\.id)
        async let statsTask = try? BallotWatchAPI.rollCallStats(ids: ids)
        async let freshTask = try? BallotWatchAPI.lastRecordedVoteDate()

        let statsList = await statsTask ?? []
        let recordedThrough = DateParsing.date(from: await freshTask ?? nil)
        let statsMap = Dictionary(statsList.map { ($0.rollCallID, $0) }, uniquingKeysWith: { a, _ in a })

        var votes: [FloorVote] = calls.map { call in
            let meta = call.meta
            let chamber = meta?.chamber
            let (yea, nay) = tally(from: statsMap[call.id], chamber: chamber)
            let key = call.billID.flatMap { BillKey(id: $0) }
            return FloorVote(
                id: call.id,
                chamber: chamber,
                number: meta?.number,
                question: call.question,
                // Nomination and procedural descriptions carry the real human
                // substance — often the only readable thing on the row.
                description: call.description,
                billID: call.billID,
                billDisplay: key?.display,
                officialResult: call.officialResult,
                yea: yea,
                nay: nay,
                result: deriveResult(
                    question: call.question, yea: yea, nay: nay, chamber: chamber, description: call.description,
                    officialResult: call.officialResult
                ),
                date: call.date
            )
        }

        // Fill in tallies the stats table is missing, for just the handful the
        // feed will actually show. Bill votes go first: they're what leads the
        // feed. Both chambers are covered member-level, so this fallback is
        // about the aggregate lagging, not about missing votes.
        let missingIndexes = votes.indices.filter { votes[$0].yea == nil }
        let ordered = missingIndexes.filter { votes[$0].billID != nil }
            + missingIndexes.filter { votes[$0].billID == nil && votes[$0].description != nil }

        await withTaskGroup(of: (Int, (yea: Int, nay: Int)?).self) { group in
            for index in ordered.prefix(tallyFallbackLimit) {
                let id = votes[index].id
                let chamber = votes[index].chamber
                group.addTask { (index, await tallyFromVotes(rollCallID: id, chamber: chamber)) }
            }
            for await (index, tally) in group {
                guard let tally else { continue }
                votes[index].yea = tally.yea
                votes[index].nay = tally.nay
                votes[index].result = deriveResult(
                    question: votes[index].question,
                    yea: tally.yea, nay: tally.nay, chamber: votes[index].chamber,
                    description: votes[index].description, officialResult: votes[index].officialResult
                )
            }
        }

        // The election of the Speaker has no yes and no no: the votes by name say who won.
        for index in votes.indices where NamedBallot.isNamed(votes[index].question) {
            let cast = (try? await BallotWatchAPI.votesForRollCall(votes[index].id)) ?? []
            guard let ballot = NamedBallot.ballot(question: votes[index].question, votes: cast) else { continue }
            votes[index].yea = nil
            votes[index].nay = nil
            votes[index].result = ballot.result
        }

        return FloorVoteFeed(votes: votes, recordedThrough: recordedThrough)
    }
}
