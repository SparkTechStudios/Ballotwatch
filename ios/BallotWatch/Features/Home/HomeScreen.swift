import SwiftUI

/// The first tab: the lookup and the members it finds. The website's landing
/// page stays on the web.
struct HomeScreen: View {
    enum Route: Hashable {
        case member(Politician)
    }

    @State private var path: [Route] = []

    var body: some View {
        NavigationStack(path: $path) {
            MyRepScreen()
                .navigationDestination(for: Route.self) { route in
                    switch route {
                    case .member(let politician):
                        PoliticianDetailScreen(politician: politician)
                    }
                }
        }
        .inkBar()
    }
}
