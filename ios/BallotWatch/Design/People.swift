import SwiftUI

// People have faces: wherever members are listed there is a portrait, the name
// in ink and one quiet line under it.

/// Portraits, kept in memory so a list never blinks while it scrolls.
enum Faces {
    private static let memory = NSCache<NSURL, UIImage>()

    static func kept(_ url: URL) -> UIImage? { memory.object(forKey: url as NSURL) }

    static func load(_ url: URL) async -> UIImage? {
        if let image = kept(url) { return image }
        guard let (data, response) = try? await URLSession.shared.data(from: url),
              (response as? HTTPURLResponse)?.statusCode == 200,
              let image = await UIImage(data: data)?.byPreparingForDisplay() else { return nil }
        memory.setObject(image, forKey: url as NSURL)
        return image
    }
}

/// The first picture of a member that exists, filling this view from the top
/// of the head down; initials when there is none.
private struct Face: View {
    let name: String
    let urls: [URL]
    let width: CGFloat
    let height: CGFloat
    @State private var found: UIImage?
    @State private var missing = false
    @Environment(\.theme) private var theme

    var body: some View {
        ZStack {
            theme.dim
            if let image = found ?? urls.lazy.compactMap(Faces.kept).first {
                Image(uiImage: image).resizable().scaledToFill()
                    .frame(width: width, height: height, alignment: .top)
            } else if missing {
                Text(Self.initials(name))
                    .font(.custom(FontFamily.semibold, fixedSize: width * 0.34))
                    .foregroundStyle(theme.ink3)
            }
        }
        .frame(width: width, height: height)
        .clipped()
        .accessibilityHidden(true)
        .task(id: urls) {
            found = nil
            missing = false
            for url in urls {
                if let image = await Faces.load(url) { found = image; return }
                if Task.isCancelled { return }
            }
            missing = true
        }
    }

    static func initials(_ name: String) -> String {
        String(name.split(separator: " ").filter { $0.count > 1 }.prefix(2).compactMap(\.first)).uppercased()
    }
}

/// A round face for a list.
struct MemberPhoto: View {
    let bioguideID: String
    let name: String
    var senator = false
    var size: CGFloat = 56

    var body: some View {
        Face(name: name, urls: MemberImage.small(bioguideID, senator: senator), width: size, height: size).clipShape(Circle())
    }
}

/// A large portrait: a member's own page, and the people who represent you.
struct Portrait: View {
    let bioguideID: String
    let name: String
    /// The picture Congress.gov names for this member, when it is known.
    var depiction: URL?
    var width: CGFloat = 104

    var body: some View {
        Face(name: name, urls: MemberImage.large(bioguideID) + [depiction].compactMap { $0 }, width: width, height: width * 1.22)
            .clipShape(RoundedRectangle(cornerRadius: width * 0.18, style: .continuous))
    }
}

/// A member in a list: face, name, one line, and what the list is about at the
/// end (how they voted, a star).
struct PersonRow<Trailing: View>: View {
    let bioguideID: String?
    let name: String
    let line: String
    var senator = false
    @ViewBuilder var trailing: Trailing
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        let layout = size.isAccessibilitySize
            ? AnyLayout(VStackLayout(alignment: .leading, spacing: 10))
            : AnyLayout(HStackLayout(spacing: 14))
        layout {
            if let bioguideID { MemberPhoto(bioguideID: bioguideID, name: name, senator: senator) }
            VStack(alignment: .leading, spacing: 2) {
                Text(name).plainType(.row).foregroundStyle(theme.ink)
                if !line.isEmpty { Text(line).plainType(.secondary).foregroundStyle(theme.ink2) }
            }
            .multilineTextAlignment(.leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            trailing
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .contentShape(Rectangle())
    }
}

extension PersonRow where Trailing == EmptyView {
    init(bioguideID: String?, name: String, line: String, senator: Bool = false) {
        self.init(bioguideID: bioguideID, name: name, line: line, senator: senator) { EmptyView() }
    }
}

extension PersonRow {
    init(_ member: Politician, line: String? = nil, @ViewBuilder trailing: () -> Trailing) {
        self.init(bioguideID: member.id, name: member.name, line: line ?? member.partyAndSeat(),
                  senator: member.chamber == .senate, trailing: trailing)
    }
}

extension Politician {
    /// "Democrat, California 12", as the website writes a seat. The roster has no
    /// district for House members; `inSeat` gives them theirs.
    func partyAndSeat(numbered: Bool = true) -> String {
        let place = USStates.name(for: state)
        let number = numbered && chamber == .house ? district.flatMap(Int.init).flatMap { $0 > 0 ? " \($0)" : nil } ?? "" : ""
        return [party == .unknown ? partyRaw : party.label, place + number].filter { !$0.isEmpty }.joined(separator: ", ")
    }

    /// "Senator", "House representative", "Former Delegate"; only "U.S. Senate"
    /// while nobody can say whether they serve.
    func job(_ status: MemberService.Status = .serving) -> String {
        MembersSeats.role(self, status).replacingOccurrences(of: "Representative", with: "House representative")
    }

    /// The line under somebody a reader follows: "House representative, Republican, Texas 7",
    /// and "Former House representative, Republican, Texas" once they have left.
    func line(_ service: MemberService?) -> String {
        let status = service?.status ?? .unknown
        return "\(job(status)), \(partyAndSeat(numbered: status != .left))"
    }
}

extension String {
    /// Where a line is too short for all of it, it breaks after a comma.
    func breakingAfterCommas(_ size: DynamicTypeSize) -> String {
        size.isAccessibilitySize ? self : replacingOccurrences(of: "(?<!,) ", with: "\u{00A0}", options: .regularExpression)
    }
}
