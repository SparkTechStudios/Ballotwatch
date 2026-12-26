import Observation
import SwiftUI
import UIKit

/// Makes the clock and the battery white over the sky. SwiftUI takes their
/// colour from the app's appearance alone, so a clear window above the app,
/// which takes no touches, answers for them. Each page on the sky reports itself
/// while it is on the screen (`barOverSky`).
@MainActor
@Observable
final class SkyClock {
    private final class Host: UIViewController {
        var white = false { didSet { if white != oldValue { setNeedsStatusBarAppearanceUpdate() } } }
        override var preferredStatusBarStyle: UIStatusBarStyle { white ? .lightContent : .default }

        override func loadView() {
            view = UIView()
            view.isUserInteractionEnabled = false
        }
    }

    /// Whether the page on the screen stands over the sky.
    private(set) var overSky = false

    @ObservationIgnored private let host = Host()
    @ObservationIgnored private var window: UIWindow?
    @ObservationIgnored private var pages: Set<UUID> = []

    /// The app's own appearance, which decides everywhere off the sky.
    @ObservationIgnored var scheme = ColorScheme.light { didSet { window?.overrideUserInterfaceStyle = scheme == .dark ? .dark : .light } }

    fileprivate func attach(to scene: UIWindowScene) {
        guard window == nil else { return }
        let clear = UIWindow(windowScene: scene)
        clear.windowLevel = .normal + 1
        clear.backgroundColor = .clear
        clear.isUserInteractionEnabled = false
        clear.accessibilityElementsHidden = true
        clear.overrideUserInterfaceStyle = scheme == .dark ? .dark : .light
        clear.rootViewController = host
        clear.isHidden = false
        window = clear
    }

    func page(_ id: UUID, overSky: Bool) {
        if overSky { pages.insert(id) } else { pages.remove(id) }
        host.white = !pages.isEmpty
        if self.overSky != host.white { self.overSky = host.white }
    }
}

/// Tells the clock which scene it belongs to.
struct SkyClockAnchor: UIViewRepresentable {
    let clock: SkyClock
    let scheme: ColorScheme

    func makeUIView(context: Context) -> Anchor { Anchor(clock: clock) }
    func updateUIView(_ view: Anchor, context: Context) { clock.scheme = scheme }

    final class Anchor: UIView {
        private let clock: SkyClock

        init(clock: SkyClock) {
            self.clock = clock
            super.init(frame: .zero)
            isUserInteractionEnabled = false
        }

        required init?(coder: NSCoder) { nil }

        override func didMoveToWindow() {
            super.didMoveToWindow()
            #if !targetEnvironment(macCatalyst)
            if let scene = window?.windowScene { clock.attach(to: scene) }
            #endif
        }
    }
}

private struct SkyClockKey: EnvironmentKey {
    static let defaultValue: SkyClock? = nil
}

extension EnvironmentValues {
    var skyClock: SkyClock? {
        get { self[SkyClockKey.self] }
        set { self[SkyClockKey.self] = newValue }
    }
}
