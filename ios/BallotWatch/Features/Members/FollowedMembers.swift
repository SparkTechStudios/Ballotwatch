import SwiftUI

/// The members a reader follows, for My Reps and the account sheet.
@MainActor
final class FollowedMembers: ObservableObject {
    enum State { case loading, loaded, failed }

    struct Sources {
        var people: (_ ids: [String]) async throws -> [Politician] = { try await BallotWatchAPI.politicians(ids: $0) }
        var services: (_ ids: [String]) async -> MemberServices = { await MembersCongressTerm.services(ids: $0) }
        /// Somebody the roster does not have yet: new, and without a recorded vote.
        var newcomer: (_ id: String) async throws -> Politician? = { Politician(profile: try await MembersCongressProfile.fetch(bioguideID: $0)) }
    }

    /// By name, each in the seat they hold now, or held last.
    @Published private(set) var members: [Politician] = []
    @Published private(set) var services = MemberServices()
    @Published private(set) var state: State = .loading

    private let sources: Sources
    /// Whose seats were read last.
    private var read: Set<String> = []
    /// Counts the reads. An answer to an older one changes nothing.
    private var reads = 0
    /// A new Congress has begun since these seats were read, or their dates could not be.
    private var isStale = false

    init(sources: Sources = Sources()) { self.sources = sources }

    func load(_ ids: Set<String>, again: Bool = false) async {
        reads += 1
        let mine = reads
        if again { isStale = true }
        members.removeAll { !ids.contains($0.id) }
        // Somebody was unfollowed: there is nothing to read. A visit asks again, because a term can come in overnight.
        if members.count == ids.count, !isStale, ids.isEmpty || ids.isStrictSubset(of: read) { read = ids; state = .loaded; return }
        state = .loading
        let asked = ids.sorted()
        async let servicesTask = sources.services(asked)
        do {
            var found = try await sources.people(asked)
            for id in asked where !found.contains(where: { $0.id == id }) {
                if let new = await twice({ try await sources.newcomer(id) }) ?? nil { found.append(new) }
            }
            let services = await servicesTask
            guard mine == reads, !Task.isCancelled else { return }
            // Without the dates everybody stays in the seat that was shown.
            self.services = services.unread ? MemberServices(byID: self.services.byID.merging(services.byID) { $1 }, unread: true) : services
            members = found.map { $0.inSeat(of: self.services[$0.id]) }.sorted { $0.name < $1.name }
            isStale = services.unread
            read = ids
            state = members.count == asked.count && !isStale ? .loaded : .failed
        } catch {
            guard mine == reads, !Task.isCancelled else { return }
            state = .failed
        }
    }
}

/// Everybody a reader follows, each with the star that ends it.
struct FollowedList<Link: View>: View {
    @ObservedObject var followed: FollowedMembers
    let ids: Set<String>
    /// The row, as a link to the member's page.
    @ViewBuilder let link: (Politician, PersonRow<EmptyView>) -> Link
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var size
    @Environment(\.scenePhase) private var phase

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            ForEach(followed.members) { member in
                HStack(spacing: 8) {
                    link(member, PersonRow(member, line: member.line(followed.services[member.id]).breakingAfterCommas(size)) { EmptyView() })
                        .buttonStyle(RowButtonStyle())
                    FollowStar(member: member)
                }
            }
            switch followed.state {
            case .loading where followed.members.isEmpty: SkeletonRows(count: min(ids.count, 3), faces: true)
            case .failed:
                Text("\(problem) Check your connection.").plainType(.body).foregroundStyle(theme.ink2)
                Button("Try again") { Task { await followed.load(ids) } }.buttonStyle(SecondaryButtonStyle())
            default: EmptyView()
            }
        }
        .task(id: ids) { await followed.load(ids) }
        .onChange(of: phase) { before, _ in
            // Back to the app, maybe after a night.
            if before == .background { Task { await followed.load(ids) } }
        }
        .onNewCongress { await followed.load(ids, again: true) }
    }

    private var problem: String {
        if followed.members.isEmpty { return "The members you follow could not be loaded." }
        return followed.members.count < ids.count ? "Some of the members you follow could not be loaded." : "This list could not be brought up to date."
    }
}
