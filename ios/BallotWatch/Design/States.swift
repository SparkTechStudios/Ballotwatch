import SwiftUI

// What a page shows while it waits, when nothing came, and who wrote a text.

/// The shape of what is coming, in quiet bars.
struct Skeleton<Content: View>: View {
    @ViewBuilder var content: Content

    var body: some View {
        content.redacted(reason: .placeholder).allowsHitTesting(false)
            .accessibilityElement(children: .ignore).accessibilityLabel("Loading")
    }
}

/// Rows of a list that is still loading.
struct SkeletonRows: View {
    var count = 6
    var faces = false
    @Environment(\.theme) private var theme

    var body: some View {
        Skeleton {
            VStack(alignment: .leading, spacing: 28) {
                ForEach(0..<count, id: \.self) { index in
                    HStack(spacing: 14) {
                        if faces { Circle().fill(theme.dim).frame(width: 56, height: 56) }
                        VStack(alignment: .leading, spacing: 6) {
                            Text(index % 2 == 0 ? "The name of a bill that Congress" : "The name of a bill").plainType(.row)
                            Text("House, 220 yes, 202 no").plainType(.secondary)
                        }
                    }
                }
            }
        }
    }
}

struct ErrorStateView: View {
    let message: String
    var retry: (() -> Void)?
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 14) {
            Text("This Did Not Load").plainType(.heading).foregroundStyle(theme.ink)
            Text(message).plainType(.body).foregroundStyle(theme.ink2)
            if let retry {
                Button("Try again", action: retry).buttonStyle(PrimaryButtonStyle(fullWidth: false)).padding(.top, 8)
            }
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, Space.gutter)
        .padding(.vertical, Space.xxl)
    }
}

struct EmptyStateView: View {
    let title: String
    var message: String?
    var action: (label: String, run: () -> Void)?
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 14) {
            Text(title).plainType(.heading).foregroundStyle(theme.ink)
            if let message { Text(message).plainType(.body).foregroundStyle(theme.ink2) }
            if let action { Button(action.label, action: action.run).buttonStyle(OutlineButtonStyle()).padding(.top, 8) }
        }
        .multilineTextAlignment(.center)
        .frame(maxWidth: .infinity)
        .padding(.horizontal, Space.gutter)
        .padding(.vertical, Space.xxl)
    }
}

/// AI-written text says so.
struct AILine: View {
    let text: String
    @Environment(\.theme) private var theme

    init(source: String) { text = "Written by AI from \(source)." }
    init(text: String) { self.text = text }

    var body: some View { Text(text).plainType(.secondary).foregroundStyle(theme.ink3) }
}
