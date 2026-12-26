import SwiftUI

/// The first tab. It opens on one question under the sky, "Who speaks for
/// you?", and a ZIP answers it, as on the website. Then it is your three
/// people, and the members you follow.
struct MyRepScreen: View {
    @StateObject private var model = MyRepModel()
    @State private var typingAddress = false
    @EnvironmentObject private var userData: UserData
    @Environment(\.theme) private var theme
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        Group {
            if let place = userData.place { people(for: place) } else { question }
        }
        .accountButton()
        .sheet(isPresented: $typingAddress, onDismiss: model.cancelChange) { AddressSheet(model: model) }
        .task(id: userData.place) { await loadReps() }
        .onChange(of: scenePhase) { _, phase in
            // Open or asleep since before a new Congress was sworn in, or since a
            // day on which its members were not all known yet.
            guard phase == .active else { return }
            let old = userData.place?.congress.map { $0 < CongressAPI.currentCongress } ?? false
            Task { await loadReps(force: old || model.note != nil || model.repsError != nil) }
        }
        .task(id: userData.followedMembers) { await model.loadFavorites(ids: userData.followedMembers) }
    }

    /// Keeps the place in step with the Congress whose members are shown.
    private func loadReps(force: Bool = false) async {
        guard let place = userData.place,
              let listed = await model.loadReps(for: place, force: force),
              userData.place == place, place.on(congress: listed) != place else { return }
        userData.save(place: place.on(congress: listed))
    }

    // MARK: The question

    private var question: some View {
        SkyHero {
            VStack(spacing: 0) {
                Text("Who Speaks For You?")
                    .plainType(.hero)
                    .accessibilityAddTraits(.isHeader)
                ZIPField(zip: $model.zip, working: model.isLoading) {
                    Task { await model.findZIP(into: userData) }
                }
                .padding(.top, 28)
                if let error = model.error {
                    Text(error).plainType(.body).padding(.top, 14)
                }
                ViewThatFits(in: .horizontal) {
                    HStack(spacing: 28) { otherWays }
                    VStack(spacing: 0) { otherWays }
                }
                .buttonStyle(SecondaryButtonStyle())
                .disabled(model.isLoading)
                .padding(.top, 10)
            }
            .padding(.top, 12)
        }
        .navigationTitle("My Reps")
        .navigationBarTitleDisplayMode(.inline)
        .toolbar { ToolbarItem(placement: .principal) { Color.clear.frame(width: 1, height: 1).accessibilityHidden(true) } }
    }

    @ViewBuilder private var otherWays: some View {
        Button("Use my location") { Task { _ = await model.findByLocation(into: userData) } }
        Button("Use my address") { typingAddress = true }.accessibilityIdentifier("myRepUseAddress")
    }

    // MARK: The answer

    private func people(for place: UserData.SavedPlace) -> some View {
        SkyPage(title: "My Reps", dome: true) {
            VStack(spacing: 0) {
                Text("Your Representatives").plainType(.display).accessibilityAddTraits(.isHeader)
                Text(model.representing(place)).plainType(.body).padding(.top, 14)
                if let district = place.district {
                    InfoPhrase(seat(district, in: place), term: district == "0" ? "atLarge" : "district").plainType(.body)
                }
                Button("Change") {
                    model.startChange()
                    typingAddress = true
                }
                .buttonStyle(SecondaryButtonStyle())
                .accessibilityIdentifier("myRepChangeAddress")
            }
        } content: {
            VStack(alignment: .leading, spacing: Space.section) {
                delegation(place)
                if !model.others.isEmpty { following }
            }
        }
        .refreshable { await loadReps(force: true) }
    }

    /// "Delaware, at-large district" or "Texas, District 37".
    private func seat(_ district: String, in place: UserData.SavedPlace) -> String {
        "\(USStates.name(for: place.state)), " + (district == "0" ? "at-large district" : "District \(district)")
    }

    @ViewBuilder private func delegation(_ place: UserData.SavedPlace) -> some View {
        if let note = model.note { Text(note).plainType(.body).foregroundStyle(theme.ink2) }
        if let error = model.repsError {
            ErrorStateView(message: error) { Task { await loadReps(force: true) } }
        } else if model.house.isEmpty && model.senate.isEmpty {
            if model.isLoadingReps { loading } else if model.note == nil {
                EmptyStateView(title: "Nobody Listed Yet", message: "Congress.gov lists no member for this place right now.")
            }
        } else if place.district == nil {
            if !model.senate.isEmpty {
                VStack(alignment: .leading, spacing: 24) {
                    SectionTitle("Your Senators", term: "senator")
                    rows(model.senate)
                }
            }
            VStack(alignment: .leading, spacing: 20) {
                SectionTitle("Your House Member",
                             line: "A ZIP code can cross House districts. Your street address finds the exact one.",
                             term: "representative")
                Button("Use my address") {
                    model.startChange()
                    typingAddress = true
                }
                .buttonStyle(PrimaryButtonStyle())
            }
        } else {
            rows(model.house + model.senate)
        }
    }

    private func rows(_ reps: [MyRepModel.Rep]) -> some View {
        VStack(alignment: .leading, spacing: 22) {
            ForEach(reps) { RepRow(politician: $0.politician) }
        }
    }

    private var loading: some View {
        Skeleton {
            VStack(alignment: .leading, spacing: 22) {
                ForEach(0..<3, id: \.self) { _ in
                    HStack(spacing: 18) {
                        RoundedRectangle(cornerRadius: 19, style: .continuous).fill(theme.dim).frame(width: 104, height: 127)
                        VStack(alignment: .leading, spacing: 6) {
                            Text("Member name").plainType(.name)
                            Text("House representative").plainType(.body)
                        }
                    }
                }
            }
        }
    }

    private var following: some View {
        VStack(alignment: .leading, spacing: 24) {
            SectionTitle("Following")
            VStack(alignment: .leading, spacing: 18) {
                ForEach(model.others) { member in
                    HStack(spacing: 8) {
                        NavigationLink(value: HomeScreen.Route.member(member)) {
                            PersonRow(member, line: member.line(model.services[member.id])) { EmptyView() }
                        }
                            .buttonStyle(RowButtonStyle())
                        FollowStar(member: member)
                    }
                }
            }
        }
    }
}

/// One of the people who represent you: a large portrait, the name, the job.
private struct RepRow: View {
    let politician: Politician
    @Environment(\.theme) private var theme
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        HStack(spacing: 8) {
            NavigationLink(value: HomeScreen.Route.member(politician)) {
                let layout = size.isAccessibilitySize
                    ? AnyLayout(VStackLayout(alignment: .leading, spacing: 14))
                    : AnyLayout(HStackLayout(spacing: 18))
                layout {
                    Portrait(bioguideID: politician.id, name: politician.name)
                    VStack(alignment: .leading, spacing: 4) {
                        Text(politician.name).plainType(.name).foregroundStyle(theme.ink)
                        Text(politician.job()).plainType(.body)
                        Text(politician.party.label).plainType(.body)
                    }
                    .foregroundStyle(theme.ink2)
                    .multilineTextAlignment(.leading)
                }
                .frame(maxWidth: .infinity, alignment: .leading)
            }
            .buttonStyle(RowButtonStyle())
            FollowStar(member: politician)
        }
    }
}

/// Follow or unfollow a member from a list.
struct FollowStar: View {
    let member: Politician
    @EnvironmentObject private var userData: UserData
    @Environment(\.theme) private var theme

    var body: some View {
        let following = userData.isFollowing(memberID: member.id)
        Button { userData.toggleFollow(memberID: member.id) } label: {
            Image(systemName: following ? "star.fill" : "star")
                .font(.system(size: 20))
                .foregroundStyle(following ? theme.accent : theme.ink3)
                .frame(width: 44, height: 44)
                .contentShape(Rectangle())
        }
        .buttonStyle(.plain)
        .sensoryFeedback(.selection, trigger: following)
        .accessibilityLabel(following ? "Unfollow \(member.name)" : "Follow \(member.name)")
    }
}

// MARK: - Address

/// The street address names the exact House district.
private struct AddressSheet: View {
    @ObservedObject var model: MyRepModel
    @EnvironmentObject private var userData: UserData
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme

    private static let states: [(value: String, label: String)] =
        [("", "State")] + USStates.all.map { ($0.abbr, $0.abbr) }

    var body: some View {
        ScrollView {
            VStack(alignment: .leading, spacing: 22) {
                Text("Your Address").plainType(.title).accessibilityAddTraits(.isHeader)
                TextBox(label: "Street address", prompt: "123 Main St", text: $model.street, content: .streetAddressLine1, capitals: .words)
                    .accessibilityIdentifier("myRepStreet")
                TextBox(label: "City", text: $model.city, content: .addressCity, capitals: .words)
                HStack(alignment: .top, spacing: 14) {
                    SelectBox(label: "State", options: Self.states, selection: $model.state)
                    TextBox(label: "ZIP code", prompt: "12345", text: $model.zip, content: .postalCode, keyboard: .numberPad)
                }
                if let error = model.error {
                    Text(error).plainType(.secondary).foregroundStyle(theme.bad)
                }
                Button(model.isLoading ? "Finding" : "Find my reps") {
                    Task { if await model.find(into: userData) { dismiss() } }
                }
                .buttonStyle(PrimaryButtonStyle())
                .disabled(model.isLoading || model.street.trimmed.isEmpty || model.state.isEmpty)
                .padding(.top, 6)
                .accessibilityIdentifier("myRepFindAddress")
                HStack(spacing: 28) {
                    Button("Use my location") {
                        Task { if await model.findByLocation(into: userData) { dismiss() } }
                    }
                    .disabled(model.isLoading)
                    if userData.place != nil {
                        Button("Clear my address") {
                            model.reset()
                            userData.clearPlace()
                            dismiss()
                        }
                    }
                }
                .buttonStyle(SecondaryButtonStyle())
                .frame(maxWidth: .infinity)
            }
            .padding(.horizontal, Space.lg)
            .padding(.top, Space.xl)
            .padding(.bottom, Space.lg)
        }
        .scrollDismissesKeyboard(.interactively)
        .sheetGround([.large])
    }
}

// MARK: - Model

@MainActor
final class MyRepModel: ObservableObject {
    /// A roster member paired with the district Congress.gov reports, since
    /// the Supabase roster stores district as null.
    struct Rep: Identifiable {
        let politician: Politician
        let district: String?
        var id: String { politician.id }
    }

    private struct SavedAddress: Codable {
        var street = "", city = "", state = "", zip = ""
    }

    private static let storageKey = "myrep.address"

    @Published var street = "" { didSet { persist() } }
    @Published var city = "" { didSet { persist() } }
    @Published var state = "" { didSet { persist() } }
    @Published var zip = "" { didSet { persist() } }

    @Published private(set) var isLoading = false
    @Published private(set) var error: String?
    @Published private(set) var isLoadingReps = false
    @Published private(set) var repsError: String?
    @Published private(set) var house: [Rep] = []
    @Published private(set) var senate: [Rep] = []
    /// What to say while a new Congress is still being filled in.
    @Published private(set) var note: String?
    @Published private(set) var favorites: [Politician] = []
    @Published private(set) var services: [String: MemberService] = [:]

    /// The members followed who are not already on the page as one's own.
    var others: [Politician] {
        let mine = Set((house + senate).map(\.id))
        return favorites.filter { !mine.contains($0.id) }
    }

    private let location = LocationProvider()
    private var loadedPlace: UserData.SavedPlace?
    /// Counts the loads that were started.
    private var load = 0
    /// Counts the lookups, also when one is called off. An answer to an older
    /// one changes nothing.
    private var lookup = 0
    private var asking: Task<DistrictResult, Error>?
    private var restoring = false
    /// The address of the place on the page, while another one is being typed.
    /// Nothing typed is saved until its lookup has replaced that place.
    private var kept: SavedAddress?

    private var typed: SavedAddress {
        get { SavedAddress(street: street, city: city, state: state, zip: zip) }
        set {
            restoring = true
            street = newValue.street; city = newValue.city; state = newValue.state; zip = newValue.zip
            restoring = false
        }
    }

    init() {
        if ProcessInfo.processInfo.arguments.contains("--reset-state") {
            UserDefaults.standard.removeObject(forKey: Self.storageKey)
        }
        if let data = UserDefaults.standard.data(forKey: Self.storageKey),
           let saved = try? JSONDecoder().decode(SavedAddress.self, from: data) {
            typed = saved
        }
    }

    private func persist() {
        guard !restoring, kept == nil else { return }
        if let data = try? JSONEncoder().encode(typed) {
            UserDefaults.standard.set(data, forKey: Self.storageKey)
        }
    }

    func startChange() { kept = typed }

    func cancelChange() {
        callOffLookup()
        if let kept { typed = kept }
        kept = nil
    }

    private func startLookup() -> Int {
        callOffLookup()
        isLoading = true
        error = nil
        return lookup
    }

    /// Also stops what is being asked: a lookup can take more than one request.
    private func callOffLookup() {
        lookup += 1
        isLoading = false
        asking?.cancel()
    }

    private func ask(_ lookup: @escaping () async throws -> DistrictResult) async throws -> DistrictResult {
        let task = Task { try await lookup() }
        asking = task
        return try await task.value
    }

    /// The place on the page now is the one for this address. The form stays
    /// open when there is an error to read, and closing it then changes nothing.
    private func confirm(_ address: SavedAddress) {
        typed = address
        kept = nil
        persist()
        if error != nil { kept = address }
    }

    func reset() {
        callOffLookup()
        kept = nil
        street = ""; city = ""; state = ""; zip = ""
        house = []; senate = []; note = nil; error = nil; repsError = nil; loadedPlace = nil
    }

    /// "Representing 123 Main St, Cheyenne, WY 82001", from what was typed,
    /// else from the saved place.
    func representing(_ place: UserData.SavedPlace) -> String {
        if !street.trimmed.isEmpty, state == place.state {
            let cityPart = city.trimmed.isEmpty ? "" : ", \(city.trimmed)"
            return "\(street.trimmed)\(cityPart), \(state) \(zip)".trimmed
        }
        let label = (place.label ?? "").trimmed
        let zipPart = zip.isEmpty || state != place.state ? "" : " \(zip)"
        if label.isEmpty || label == place.state { return "\(place.state)\(zipPart)" }
        return "\(label), \(place.state)\(zipPart)"
    }

    // MARK: Lookup

    /// A ZIP names the state, so its two senators, and in a state with one House
    /// seat the House member too. It can cross House districts, so anywhere else
    /// the page asks for the street address next.
    func findZIP(into userData: UserData) async {
        guard zip.count == 5 else {
            error = "Enter the five digits of your ZIP code."
            return
        }
        let mine = startLookup()
        defer { if mine == lookup { isLoading = false } }
        let asked = zip
        do {
            let result = try await ask { try await DistrictLookup.lookup(zip: asked) }
            guard mine == lookup else { return }
            userData.save(place: .init(state: result.state, district: result.district, label: result.city))
            confirm(SavedAddress(city: result.city ?? "", state: result.state, zip: asked))
        } catch {
            guard mine == lookup else { return }
            // The website's own words (GuestRepresentativeLookup.jsx).
            self.error = (error as? DistrictLookupError)?.isTemporary ?? true
                ? "We could not load your representatives. Please try again."
                : "Check your ZIP code or enter your street address."
        }
    }

    /// Web `findRepresentatives`: street and state are required; the Census
    /// geocoder finds the district, an at-large state needs none, and
    /// otherwise only the senators are named. True when the form has done its
    /// work.
    func find(into userData: UserData) async -> Bool {
        guard !street.trimmed.isEmpty, !state.isEmpty else {
            error = "Please enter your street address and select a state"
            return false
        }
        let mine = startLookup()
        defer { if mine == lookup { isLoading = false } }
        // What is asked about now, whatever is typed before the answer comes.
        let asked = typed
        let (street, city, state, zip) = (asked.street, asked.city, asked.state, asked.zip)

        let address = [street.trimmed, city.trimmed, "\(state) \(zip)".trimmed]
            .filter { !$0.isEmpty }
            .joined(separator: ", ")
        var resolvedState = state
        var district: String?
        var congress: Int?
        var info: DistrictResult?
        var failure: DistrictLookupError?
        do {
            info = try await ask { try await DistrictLookup.district(forAddress: address) }
        } catch {
            failure = error as? DistrictLookupError
        }
        guard mine == lookup else { return false }
        if let failure, failure.isTemporary, !DistrictLookup.atLargeStates.contains(state) {
            // Nothing was learned about the address, so the saved place stays.
            error = failure.errorDescription
            return false
        }
        if let info, info.district != nil {
            resolvedState = info.state
            district = info.district
            congress = info.congress
        } else if DistrictLookup.atLargeStates.contains(state) {
            district = "0"
        } else {
            error = "We couldn't determine your House district from your address. Visit house.gov/representatives/find-your-representative to find your district number."
        }
        userData.save(place: .init(
            state: resolvedState,
            district: district,
            label: city.trimmed.isEmpty ? street.trimmed : city.trimmed,
            congress: congress
        ))
        confirm(asked)
        return error == nil
    }

    func findByLocation(into userData: UserData) async -> Bool {
        let mine = startLookup()
        defer { if mine == lookup { isLoading = false } }
        do {
            let coordinate = try await location.requestLocation()
            // Called off meanwhile, so the location goes nowhere.
            guard mine == lookup else { return false }
            let result = try await ask { try await DistrictLookup.district(for: coordinate) }
            guard mine == lookup else { return false }
            userData.save(place: .init(state: result.state, district: result.district, label: result.city, congress: result.congress))
            // A street typed earlier is somewhere else.
            confirm(SavedAddress(city: result.city ?? "", state: result.state))
            return true
        } catch {
            guard mine == lookup else { return false }
            self.error = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            return false
        }
    }

    // MARK: Representatives

    /// Gives back the Congress whose members are shown, when it is known.
    func loadReps(for saved: UserData.SavedPlace, force: Bool = false) async -> Int? {
        guard force || saved != loadedPlace else { return nil }
        // An answer that a newer load has overtaken changes nothing.
        load += 1
        let mine = load
        isLoadingReps = true
        repsError = nil
        defer { if mine == load { isLoadingReps = false } }
        loadedPlace = saved
        house = []
        senate = []
        note = nil

        do {
            // The roster in Supabase is the source for identity and photos;
            // Congress.gov supplies the district each House member holds.
            async let rosterTask = BallotWatchAPI.politicians(state: saved.state)
            async let congressTask = CongressAPI.members(state: saved.state)
            async let servicesTask = MembersCongressTerm.services(state: saved.state)

            let roster = try await rosterTask
            // Without it no House member can be named, so a failure says so.
            let (congress, listed, isFull) = try await congressTask
            let services = await servicesTask
            let members = CongressAPI.putRight(listed, congress: congress, isFull: isFull, services: services ?? [:])
            guard mine == load else { return nil }
            // Noon on January 3 went by meanwhile: these members are not in office any more.
            guard congress == CongressAPI.currentCongress else { return await loadReps(for: saved, force: true) }
            // Never a district on other lines than the members were elected on.
            (house, senate) = Self.reps(in: roster, listed: members, district: saved.on(congress: congress).district)
            note = isFull ? (services == nil ? MemberService.datesUnreadNote : nil) : MemberService.newCongressNote(congress)
            return congress
        } catch {
            guard mine == load else { return nil }
            repsError = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
            return nil
        }
    }

    /// Who of the roster represents the district and its state. The roster
    /// also holds people who have left, so only those on the Congress's own
    /// list count, with the district that list gives them.
    nonisolated static func reps(
        in roster: [Politician], listed: [CongressAPI.MemberSummary], district: String?
    ) -> (house: [Rep], senate: [Rep]) {
        let seats = Dictionary(listed.map { ($0.bioguideID, $0.district.map(String.init)) }, uniquingKeysWith: { a, _ in a })
        let serving = roster.filter { seats.keys.contains($0.id) }
        let senate = serving.filter { $0.chamber == .senate }
            .sorted { $0.name < $1.name }
            .map { Rep(politician: $0, district: nil) }
        // Only a known district names a House member, as on the web.
        guard let district else { return ([], senate) }
        let delegation = serving.filter { $0.chamber == .house }
        let house = delegation
            .filter { seats[$0.id] == .some(district) || (district == "0" && delegation.count == 1) }
            .map { Rep(politician: $0, district: district == "0" ? "AL" : district) }
        return (house, senate)
    }

    func loadFavorites(ids: Set<String>) async {
        guard !ids.isEmpty else { favorites = []; return }
        async let servicesTask = MembersCongressTerm.services(ids: Array(ids))
        var found: [Politician] = []
        await withTaskGroup(of: Politician?.self) { group in
            for id in ids {
                group.addTask { try? await BallotWatchAPI.politician(id: id) }
            }
            for await member in group { if let member { found.append(member) } }
        }
        services = await servicesTask ?? [:]
        favorites = found.sorted { $0.name < $1.name }
    }
}
