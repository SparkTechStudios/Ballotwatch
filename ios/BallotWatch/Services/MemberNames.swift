import Foundation

/// Names of members as people type them: without accents, with a title, with a
/// short form of the first name. The app's twin of shared/memberNames.js, where
/// the lists come from; change them together.
enum MemberNames {
    static let titles: Set<String> = [
        "sen", "senator", "rep", "representative", "congressman", "congresswoman", "congressmember", "congressperson",
        "delegate", "del", "rescom", "speaker", "leader", "whip", "chair", "chairman", "chairwoman", "mr", "mrs", "ms", "dr", "hon", "the",
    ]
    static let suffixes: Set<String> = ["jr", "sr", "ii", "iii", "iv"]
    /// A title that says which chamber is meant.
    static let chambers: [String: Chamber] = [
        "sen": .senate, "senator": .senate,
        "rep": .house, "representative": .house, "congressman": .house, "congresswoman": .house, "congressmember": .house,
        "congressperson": .house, "delegate": .house, "del": .house, "rescom": .house, "speaker": .house,
    ]
    /// First names that people use for one another.
    static let nicknames: [[String]] = """
        charles chuck charlie, bernard bernie, william bill billy will, robert bob bobby rob, richard rick dick rich,
        james jim jimmy jamie, joseph joe joey, thomas tom tommy, michael mike, edward ed eddie ted, theodore ted teddy,
        elizabeth liz beth betsy, katherine catherine kathy cathy kate katie, margaret maggie peggy, patricia pat patty, patrick pat,
        christopher chris, christine chris chrissy, daniel dan danny, donald don, david dave, stephen steven steve, timothy tim,
        anthony tony, gregory greg, jeffrey jeff, kenneth ken, lawrence larry, matthew matt, nicholas nick, peter pete, raymond ray,
        ronald ron, samuel sam, andrew andy drew, benjamin ben, gerald gerry jerry, jerrold jerry, john jack johnny, jonathan jon,
        alexander alex, alexandria alex, abigail abby, deborah debbie deb, susan sue susie, suzanne sue, cynthia cindy, mitchell mitch,
        douglas doug, frederick fred, henry hank, harold hal, vincent vince, zachary zach, nathaniel nathan nate, jacob jake,
        joshua josh, philip phil, russell russ, louis lou, leonard len lenny, eugene gene, albert al, alan al, victoria vicky,
        rebecca becca becky, jennifer jen jenny, kimberly kim, pamela pam, sandra sandy, teresa terri terry, barbara barb, marcus marc,
        randall randy, rodney rod, bradley brad, clifford cliff, dennis denny, wesley wes, maxwell max, valerie val, earl buddy,
        jesus chuy
        """.split(separator: ",").map { $0.split(whereSeparator: \.isWhitespace).map(String.init) }
    private static let forms = nicknames.reduce(into: [String: Set<String>]()) { forms, group in
        for name in group { forms[name, default: []].formUnion(group) }
    }

    /// "Nydia M. Velázquez" → ["nydia", "m", "velazquez"]
    static func words(_ text: String) -> [String] {
        let plain = text.decomposedStringWithCanonicalMapping.unicodeScalars
            .filter { !(0x300...0x36F).contains($0.value) && !"'‘’`.".unicodeScalars.contains($0) }
        return String(String.UnicodeScalarView(plain)).lowercased()
            .split { !($0.isASCII && ($0.isLetter || $0.isNumber)) }.map(String.init)
    }

    /// The last name, or the last part of a double one.
    static func last(_ name: String) -> String? { words(name).last { !suffixes.contains($0) } }

    /// A name as people read it. Congress.gov writes "Bean, Aaron", "King, Angus S., Jr.", "Weber, Randy K. Sr." and, on the
    /// member's own page, "Randy K. Weber, Sr.".
    static func reading(_ name: String) -> String {
        let parts = name.components(separatedBy: ",").map { $0.trimmingCharacters(in: .whitespaces) }
        let rest = parts.dropFirst().joined(separator: " ").split(whereSeparator: \.isWhitespace).map(String.init)
        let isSuffix = { (word: String) in words(word).first.map(suffixes.contains) == true }
        return (rest.filter { !isSuffix($0) } + [parts[0]] + rest.filter(isSuffix)).filter { !$0.isEmpty }.joined(separator: " ")
    }

    /// Whether the FEC's "JOHNSON, JAMES MICHAEL" is the member somebody calls "Mike Johnson". "JOHNSON, ANDREW" is not.
    static func isSame(_ called: String, asFiled filed: String) -> Bool {
        let parts = filed.components(separatedBy: ",")
        let mine = words(called).filter { !suffixes.contains($0) }, given = words(parts.dropFirst().joined(separator: " "))
        guard let last = mine.last, words(parts[0]).contains(last), !haveOtherSuffix(called, filed) else { return false }
        let before = mine.dropLast(), names = before.filter { $0.count > 1 }, joined = given.joined()
        // One initial says nothing: "K" is Kevin and Karen.
        if names.isEmpty { return before.count > 1 && joined.hasPrefix(before.joined()) }
        return names.contains { word in given.contains { $0 == word || forms[word]?.contains($0) == true } || (word.count == 2 && joined.hasPrefix(word)) }
    }

    /// "KENNEDY, ROBERT F JR" is nobody's "Sr." A name without one of these can be either.
    static func haveOtherSuffix(_ one: String, _ other: String) -> Bool {
        guard let first = words(one).first(where: suffixes.contains), let second = words(other).first(where: suffixes.contains) else { return false }
        return first != second
    }

    /// Whether every word of the name is in the one on file, or another form of it: the FEC has Nick LaLota as "NICK, LALOTA".
    static func hasEveryWord(_ called: String, asFiled filed: String) -> Bool {
        let theirs = words(filed), mine = words(called).filter { !suffixes.contains($0) }
        return !mine.isEmpty && !haveOtherSuffix(called, filed) && mine.allSatisfy { word in theirs.contains { $0 == word || forms[word]?.contains($0) == true } }
    }

    /// Whether two names on file can be one person: "MOORE, BARRY" and "MOORE, BARRY F" can, that and "MOORE, BARRY T" cannot.
    static func canBeOne(_ one: String, _ other: String) -> Bool {
        let sorted = [one, other].map { words($0).filter { !suffixes.contains($0) && !titles.contains($0) } }.sorted { $0.count < $1.count }
        return !haveOtherSuffix(one, other) && sorted[0].allSatisfy { word in
            sorted[1].contains { $0 == word || (min($0.count, word.count) == 1 && $0.first == word.first) }
        }
    }

    /// Whether two names on file have one given name or initial just as it is written: "KRISHNAMOORTHI, S" and "KRISHNAMOORTHI, S. RAJA"
    /// have. "JOHNSON, M" and "JOHNSON, MIKE" have none, because an initial can be anybody's.
    static func shareAGivenName(_ one: String, _ other: String) -> Bool {
        let given = [one, other].map { Set(words($0.components(separatedBy: ",").dropFirst().joined(separator: " "))).subtracting(suffixes).subtracting(titles) }
        return !given[0].isDisjoint(with: given[1])
    }

    /// Whether each of these words is in the name, or another form of the first name ("chuck" for Charles).
    static func fits(_ name: String, _ typed: [String]) -> Bool {
        let parts = words(name), plain = parts.joined(separator: " ")
        return typed.allSatisfy { plain.contains($0) || forms[$0]?.contains(parts.first ?? "") == true }
    }

    /// The same, but the word has to begin a part of the name: "ed" is not Kennedy.
    static func begins(_ name: String, with word: String) -> Bool {
        let parts = words(name)
        return parts.contains { $0.hasPrefix(word) } || forms[word]?.contains(parts.first ?? "") == true
    }

    /// The seat after a name, "(D-MA)", "[R-TX-15]" or "[R-WY-At Large]", as a bill begins it, and the text without it.
    /// "At Large" is on some bills of a member and not on others, so only a number counts.
    static func seat(in text: String) -> (bracket: String?, rest: String) {
        guard let found = text.firstMatch(of: #/(?:^|[^a-z])([dri]-[a-z]{2})(?![a-z])(?:-?([0-9]{1,2})(?![0-9])|-at large|-\w+)?/#.ignoresCase()) else { return (nil, text) }
        let district = found.2.flatMap { Int($0) }.map { "-\($0)]" } ?? ""
        return ("[\(found.1)\(district)", text.replacingCharacters(in: found.range, with: " "))
    }
}
