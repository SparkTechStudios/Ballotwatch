import SwiftUI

/// The account and everything about the app, in a sheet that every tab opens
/// from its top right corner. Signing in is optional: it only keeps the members
/// and bills you follow on every device.
struct AccountSheet: View {
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var userData: UserData
    @Environment(\.theme) private var theme
    @Environment(\.dismiss) private var dismiss
    @AppStorage(AppAppearance.key) private var appearance = AppAppearance.light
    @State private var signingIn = false
    @State private var confirmingDelete = false
    @State private var deleteError: String?

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 44) {
                    account
                    VStack(alignment: .leading, spacing: 16) {
                        SectionTitle("Appearance")
                        ChoiceBar(choices: [(AppAppearance.light, "Light"), (.dark, "Dark")], selection: $appearance)
                    }
                    if !userData.followedMembers.isEmpty {
                        VStack(alignment: .leading, spacing: 20) {
                            SectionTitle("Members You Follow")
                            FollowedMembersList(ids: userData.followedMembers.sorted())
                        }
                    }
                    if !userData.watchedBills.isEmpty {
                        VStack(alignment: .leading, spacing: 20) {
                            SectionTitle("Bills You Follow")
                            WatchedBillsList(ids: userData.watchedBills.sorted())
                        }
                    }
                    about
                }
                .frame(maxWidth: .infinity, alignment: .leading)
                .padding(.horizontal, Space.lg)
                .padding(.bottom, Space.xl)
            }
            .background(theme.surface)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("Done") { dismiss() } } }
        }
        .sheetGround([.large])
        .sheet(isPresented: $signingIn) { AuthScreen() }
    }

    // MARK: Account

    @ViewBuilder private var account: some View {
        VStack(alignment: .leading, spacing: 14) {
            Text("Account").plainType(.title).accessibilityAddTraits(.isHeader)
            if let user = auth.user {
                Text(user.email ?? "Signed in").plainType(.row)
                syncStatus(userID: user.id)
                HStack(spacing: 28) {
                    Button("Sign out") { Task { await auth.signOut() } }
                    Button("Delete account") { confirmingDelete = true }
                        .disabled(auth.isLoading)
                        .accessibilityIdentifier("deleteAccountButton")
                }
                .buttonStyle(SecondaryButtonStyle())
                if let deleteError { Text(deleteError).plainType(.secondary).foregroundStyle(theme.bad) }
            } else {
                Text("Free. It keeps the members and bills you follow on every device.").plainType(.body).foregroundStyle(theme.ink2)
                Button("Sign in or sign up") { signingIn = true }.buttonStyle(PrimaryButtonStyle()).padding(.top, 6)
            }
        }
        .confirmationDialog("Delete your account?", isPresented: $confirmingDelete, titleVisibility: .visible) {
            Button("Delete account", role: .destructive) {
                Task {
                    do {
                        try await auth.deleteAccount()
                        deleteError = nil
                    } catch {
                        deleteError = error.localizedDescription
                    }
                }
            }
        } message: {
            Text("This permanently deletes your account and the bills and members synced to it. Items saved on this device stay here.")
        }
    }

    @ViewBuilder private func syncStatus(userID: String) -> some View {
        switch userData.syncStatus {
        case .localOnly: quiet("Saved items are stored on this device while account sync starts.")
        case .syncing:
            HStack(spacing: 8) {
                ProgressView().controlSize(.small)
                quiet("Syncing saved bills and members")
            }
        case .synced: quiet("The bills and members you follow sync to this account.")
        case .failed(let message):
            Text("Saved on this device. Account sync failed: \(message)").plainType(.secondary).foregroundStyle(theme.bad)
            Button("Retry sync") {
                Task {
                    guard await auth.prepareDataAccess() != nil else { return }
                    await userData.syncAccount(userID: userID)
                }
            }
            .buttonStyle(SecondaryButtonStyle())
        }
    }

    private func quiet(_ text: String) -> some View {
        Text(text).plainType(.secondary).foregroundStyle(theme.ink2)
    }

    // MARK: About

    private var about: some View {
        VStack(alignment: .leading, spacing: 22) {
            SectionTitle("About \(Brand.name)")
            NavigationLink { GlossaryScreen() } label: {
                IndexRow(title: "Glossary", line: "Every term in the app, in plain English.")
            }
            .accessibilityIdentifier("moreGlossary")
            NavigationLink { MethodologyScreen() } label: {
                IndexRow(title: "Methodology", line: "How each number is made, and what to keep in mind.")
            }
            ForEach(Self.pages, id: \.title) { page in
                Link(destination: Config.siteURL.appendingPathComponent(page.path)) { IndexRow(title: page.title, line: page.line) }
            }
            quiet("\(Brand.name) for iPhone, version \(Self.version)")
        }
        .buttonStyle(RowButtonStyle())
    }

    private static let pages: [(title: String, line: String, path: String)] = [
        ("How it works", "Where the record comes from and what we do with it.", "how-it-works"),
        ("Data sources", "Every source BallotWatch reads, and what each one supports.", "data-sources"),
        ("Who we are", "Who builds BallotWatch and why.", "about"),
        ("Privacy", "What we collect, and what never leaves your device.", "privacy"),
        ("Terms", "The terms of using BallotWatch.", "terms"),
        ("Contact", "Corrections, privacy requests and questions.", "contact"),
    ]

    private static var version: String {
        Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "1.0"
    }
}

/// A page to open: its name and one line on what is there.
private struct IndexRow: View {
    let title: String
    let line: String
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Text(title).plainType(.row).foregroundStyle(theme.ink)
            Text(line).plainType(.secondary).foregroundStyle(theme.ink2)
        }
        .multilineTextAlignment(.leading)
        .frame(maxWidth: .infinity, minHeight: 44, alignment: .leading)
    }
}

// MARK: - What you follow

private struct FollowedMembersList: View {
    let ids: [String]
    @State private var members: [Politician] = []
    @State private var services: [String: MemberService] = [:]

    var body: some View {
        VStack(alignment: .leading, spacing: 18) {
            if members.isEmpty { SkeletonRows(count: min(ids.count, 3), faces: true) }
            ForEach(members) { member in
                HStack(spacing: 8) {
                    NavigationLink { PoliticianDetailScreen(politician: member) } label: {
                        PersonRow(member, line: member.line(services[member.id])) { EmptyView() }
                    }
                        .buttonStyle(RowButtonStyle())
                    FollowStar(member: member)
                }
            }
        }
        .task(id: ids) {
            async let servicesTask = MembersCongressTerm.services(ids: ids)
            var loaded: [Politician] = []
            for id in ids {
                if let member = try? await BallotWatchAPI.politician(id: id) { loaded.append(member) }
            }
            services = await servicesTask ?? [:]
            members = loaded.sorted { $0.name < $1.name }
        }
    }
}

private struct WatchedBillsList: View {
    let ids: [String]
    @State private var titles: [String: String] = [:]
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 20) {
            ForEach(ids, id: \.self) { id in
                let number = BillKey(id: id)?.display ?? id
                NavigationLink { BillDetailScreen(billID: id) } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text(titles[id] ?? number).plainType(.row).foregroundStyle(theme.ink).lineLimit(3)
                        if titles[id] != nil { Text(number).plainType(.secondary).foregroundStyle(theme.ink2) }
                    }
                    .multilineTextAlignment(.leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                }
                .buttonStyle(RowButtonStyle())
            }
        }
        .task(id: ids) {
            for bill in (try? await BallotWatchAPI.bills(ids: ids)) ?? [] where bill.hasRealTitle { titles[bill.id] = bill.title }
        }
    }
}

// MARK: - Methodology

struct MethodologyScreen: View {
    @Environment(\.theme) private var theme
    @State private var updated: Date?

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 40) {
                VStack(alignment: .leading, spacing: 14) {
                    Text("How Each Number Is Made").plainType(.title).accessibilityAddTraits(.isHeader)
                    Text("For every feature that computes or explains something: the source behind it, and what to keep in mind.")
                        .plainType(.body).foregroundStyle(theme.ink2)
                }
                VStack(alignment: .leading, spacing: 16) {
                    SectionTitle("Where The Numbers Come From")
                    ForEach(sources, id: \.0) { name, source in
                        VStack(alignment: .leading, spacing: 2) {
                            Text(name).plainType(.secondary).foregroundStyle(theme.ink2)
                            Text(source).plainType(.row)
                        }
                        .accessibilityElement(children: .combine)
                    }
                }
                ForEach(Self.entries, id: \.title) { entry in
                    VStack(alignment: .leading, spacing: 8) {
                        Text(entry.title).plainType(.name).accessibilityAddTraits(.isHeader)
                        Text(entry.body).plainType(.body).foregroundStyle(theme.ink2)
                    }
                }
            }
            .frame(maxWidth: 760, alignment: .leading)
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(.horizontal, Space.lg)
            .padding(.bottom, Space.xl)
        }
        .foregroundStyle(theme.ink)
        .background(theme.surface)
        .navigationBarTitleDisplayMode(.inline)
        .task { updated = try? await BallotWatchAPI.lastETLRun() }
    }

    private var sources: [(String, String)] {
        [("Votes", "Congress.gov, the House Clerk and the Senate"), ("Members", "Congress.gov and congress-legislators"),
         ("Districts", "U.S. Census Geocoder"), ("Money", "Federal Election Commission")]
            + (updated.map { [("Updated", DateParsing.medium($0))] } ?? [])
    }

    private static let entries: [(title: String, body: String)] = [
        ("Vote Counts",
         "A count is shown only when the total is greater than zero and no larger than the chamber it came from: 435 for the House, 100 for the Senate. Where a count is missing or implausible we show nothing rather than a number we can\u{2019}t stand behind. Where the stored counts lag, they are counted again from the members\u{2019} own votes."),
        ("Results",
         "Results are the ones in the official records of the House and the Senate. Until we have read one, we say only what the count proves. The election of the Speaker is counted from the votes by name."),
        ("Votes With Their Party",
         "The share of a member\u{2019}s recorded yes and no votes that matched their own party\u{2019}s majority on the same vote. It counts only votes where we hold a party breakdown. Present and not voting are left out, since neither takes a position. Independents who caucus with a party are measured against that party."),
        ("Close Votes",
         "Ranked by the narrowest margin first, then by the newest. Close votes are where a single member most plausibly mattered. Everyone sees the same votes for the same member."),
        ("Bill Titles",
         "Some bills in the record carry placeholder titles that only repeat the bill number. Then the app shows the number alone."),
        ("Your District",
         "A street address is matched by the U.S. Census Geocoder, which returns the actual congressional district. A ZIP code alone tells only the state, because ZIP codes cross district lines. Then you see your senators, and the app asks for your street address."),
        ("Members Who Leave",
         "When a member leaves mid-term, their votes stay theirs, not their successor\u{2019}s. Where a successor shares the last name, the votes are told apart by first name and by the dates each of them served."),
        ("What\u{2019}s Missing",
         "How a district leans, which the website shows, is not in this app yet."),
    ]
}
