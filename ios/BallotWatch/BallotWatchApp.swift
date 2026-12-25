import SwiftUI

@main
struct BallotWatchApp: App {
    @StateObject private var auth = AuthStore()
    @StateObject private var userData = UserData()
    @StateObject private var router = AppRouter()

    @AppStorage(AppAppearance.key) private var appearance = AppAppearance.light

    private var scheme: ColorScheme {
        let args = ProcessInfo.processInfo.arguments
        if let flag = args.firstIndex(of: "--appearance"),
           args.indices.contains(flag + 1), let choice = AppAppearance(rawValue: args[flag + 1]) {
            return choice.scheme
        }
        return appearance.scheme
    }

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(auth)
                .environmentObject(userData)
                .environmentObject(router)
                .environment(\.theme, Theme(scheme: scheme))
                .tint(Theme(scheme: scheme).accent)
                .preferredColorScheme(scheme)
        }
    }
}

/// Which tab is showing, so screens can switch tabs, and the account sheet
/// every tab can open.
@MainActor
final class AppRouter: ObservableObject {
    enum Tab: Hashable { case home, feed, bills, members }

    @Published var tab: Tab = .home
    @Published var showingAccount = false
}

struct RootView: View {
    @Environment(\.theme) private var theme
    @EnvironmentObject private var auth: AuthStore
    @EnvironmentObject private var userData: UserData
    @EnvironmentObject private var router: AppRouter
    @State private var clock = SkyClock()

    init() { Self.styleSystemText() }

    var body: some View {
        TabView(selection: $router.tab) {
            HomeScreen()
                .tabItem { Label("My Reps", systemImage: "building.columns") }
                .tag(AppRouter.Tab.home)

            FeedScreen()
                .tabItem { Label("Floor", systemImage: "checkmark.square") }
                .tag(AppRouter.Tab.feed)

            BillsScreen()
                .tabItem { Label("Bills", systemImage: "doc.text") }
                .tag(AppRouter.Tab.bills)

            MembersScreen()
                .tabItem { Label("Members", systemImage: "person.2") }
                .tag(AppRouter.Tab.members)
        }
        .tint(theme.accent)
        .environment(\.skyClock, clock)
        .background(SkyClockAnchor(clock: clock, scheme: theme.scheme))
        .sheet(isPresented: $router.showingAccount) { AccountSheet() }
        .task(id: auth.user?.id) {
            guard let user = await auth.prepareDataAccess() else {
                userData.disconnectAccount()
                return
            }
            await userData.syncAccount(userID: user.id)
        }
    }

    /// The words the system draws, in the app's own type: titles in the bar,
    /// tab names and the pick-one control. Their backgrounds stay the system's.
    private static func styleSystemText() {
        func face(_ name: String, _ size: CGFloat, _ style: UIFont.TextStyle, atMost: CGFloat? = nil) -> UIFont {
            let font = UIFont(name: name, size: size) ?? .systemFont(ofSize: size, weight: .semibold)
            let metrics = UIFontMetrics(forTextStyle: style)
            return atMost.map { metrics.scaledFont(for: font, maximumPointSize: $0) } ?? metrics.scaledFont(for: font)
        }
        let bar = UINavigationBar.appearance()
        bar.largeTitleTextAttributes = [.font: face(FontFamily.display, 42, .largeTitle, atMost: 54), .kern: -2.1]
        bar.titleTextAttributes = [.font: face(FontFamily.semibold, 17, .headline, atMost: 22)]
        UITabBarItem.appearance().setTitleTextAttributes([.font: UIFont(name: FontFamily.semibold, size: 11) ?? .systemFont(ofSize: 11)], for: .normal)
        let segments = UISegmentedControl.appearance()
        segments.setTitleTextAttributes([.font: face(FontFamily.semibold, 15, .subheadline, atMost: 20)], for: .normal)
    }
}

/// The way to the account, at the top right of every tab.
struct AccountButton: View {
    @EnvironmentObject private var router: AppRouter

    var body: some View {
        Button { router.showingAccount = true } label: {
            Image(systemName: "person.crop.circle")
        }
        .accessibilityLabel("Account and settings")
        .accessibilityIdentifier("accountButton")
    }
}

extension View {
    func accountButton() -> some View { accountButton { EmptyView() } }

    /// With a control of the page's own before it.
    func accountButton<Control: View>(@ViewBuilder after control: () -> Control) -> some View {
        let control = control()
        return toolbar {
            ToolbarItemGroup(placement: .topBarTrailing) {
                control
                AccountButton()
            }
        }
    }
}
