import SwiftUI

/// Before an account is made, its reader sees the actual terms and the actual
/// privacy notice, gets to the end with one button, and then agrees (founder,
/// December 17, 2026). The words come from the website while the sheet opens, so
/// nobody agrees to an old copy.
struct AgreeSheet: View {
    let agree: () -> Void

    @State private var texts: [LegalText] = []
    @State private var failed = false
    @State private var atEnd = false
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme
    @Environment(\.accessibilityReduceMotion) private var reduceMotion

    var body: some View {
        NavigationStack {
            ScrollViewReader { reader in
                ScrollView {
                    VStack(alignment: .leading, spacing: Space.section) {
                        if failed {
                            ErrorStateView(message: "The terms could not be loaded. Check your connection and try again.") { Task { await load() } }
                        } else if texts.isEmpty {
                            Skeleton { Text(String(repeating: "The terms are on their way. ", count: 24)).plainType(.body) }
                        }
                        ForEach(texts) { LegalTextView(text: $0) }
                        if !texts.isEmpty {
                            Color.clear.frame(height: 1).id(Self.end)
                                .onGeometryChange(for: Bool.self) { $0.bounds(of: .scrollView).map { $0.maxY > -12 } ?? false } action: { if $0 { atEnd = true } }
                        }
                    }
                    .frame(maxWidth: 760, alignment: .leading)
                    .frame(maxWidth: .infinity, alignment: .leading)
                    .padding(.horizontal, Space.lg)
                    .padding(.bottom, Space.lg)
                }
                .safeAreaInset(edge: .bottom, spacing: 0) {
                    Button(atEnd ? "Agree" : "Scroll to bottom") {
                        if atEnd {
                            dismiss()
                            agree()
                        } else {
                            withAnimation(reduceMotion ? nil : .easeInOut(duration: 0.6)) { reader.scrollTo(Self.end, anchor: .bottom) }
                        }
                    }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(texts.isEmpty)
                    .accessibilityIdentifier("agreeButton")
                    .padding(.horizontal, Space.lg)
                    .padding(.vertical, Space.sm)
                    .background(theme.surface)
                }
            }
            .background(theme.surface)
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .cancellationAction) { Button("Cancel") { dismiss() } } }
        }
        .sheetGround([.large])
        .task { await load() }
    }

    private static let end = "end"

    private func load() async {
        failed = false
        do {
            async let terms = LegalText.load("terms")
            async let privacy = LegalText.load("privacy")
            texts = try await [terms, privacy]
        } catch {
            if !Task.isCancelled { failed = true }
        }
    }
}

private struct LegalTextView: View {
    let text: LegalText
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(alignment: .leading, spacing: 14) {
            ForEach(Array(text.blocks.enumerated()), id: \.offset) { _, block in
                switch block {
                case .title(let words): Text(words).plainType(.title).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader)
                case .heading(let words): Text(words).plainType(.name).foregroundStyle(theme.ink).accessibilityAddTraits(.isHeader).padding(.top, 14)
                case .paragraph(let words): Text(words)
                case .point(let words):
                    HStack(alignment: .firstTextBaseline, spacing: 10) {
                        Text("\u{2022}").accessibilityHidden(true)
                        Text(words)
                    }
                }
            }
        }
        .plainType(.body)
        .foregroundStyle(theme.ink2)
    }
}

/// A legal page of the website in its plain-text form (`Accept: text/markdown`).
struct LegalText: Identifiable {
    enum Block: Equatable { case title(AttributedString), heading(AttributedString), paragraph(AttributedString), point(AttributedString) }

    let id: String
    let blocks: [Block]

    static func load(_ page: String) async throws -> LegalText {
        var request = URLRequest(url: Config.siteURL.appendingPathComponent(page), timeoutInterval: 15)
        request.setValue("text/markdown", forHTTPHeaderField: "Accept")
        let (data, response) = try await URLSession.shared.data(for: request)
        guard (response as? HTTPURLResponse)?.statusCode == 200,
              let text = LegalText(page: page, answer: String(decoding: data, as: UTF8.self)) else { throw URLError(.badServerResponse) }
        return text
    }

    /// The whole of one page, or nil. Anything else, a sign-in page of a hotel,
    /// another page, a text cut short, is no text to agree to. Every page of the
    /// website names itself near its head, and ends with the line for programs.
    /// The title of a legal page begins with its name too.
    init?(page: String, answer: String) {
        let lines = answer.components(separatedBy: .newlines).map(\.trimmed).filter { !$0.isEmpty }
        let own = "\(Self.forMachines[0]) \(Config.siteURL.appendingPathComponent(page).absoluteString)"
        guard lines.contains(own), lines.last?.hasPrefix(Self.forMachines[1]) == true else { return nil }
        self.init(id: page, markdown: answer)
        guard case .title(let title)? = blocks.first, String(title.characters).lowercased().hasPrefix(page), blocks.count > 10 else { return nil }
    }

    /// What the plain-text form adds for programs that read it.
    private static let forMachines = ["- Canonical:", "Record URL patterns, API and MCP:"]

    init(id: String, markdown: String) {
        self.id = id
        blocks = markdown.components(separatedBy: .newlines).compactMap { line in
            func words(_ drop: Int) -> AttributedString {
                let text = String(line.dropFirst(drop))
                return (try? AttributedString(markdown: text, options: .init(interpretedSyntax: .inlineOnly))) ?? AttributedString(text)
            }
            if line.trimmed.isEmpty || Self.forMachines.contains(where: line.hasPrefix) { return nil }
            if line.hasPrefix("# ") { return .title(words(2)) }
            if line.hasPrefix("## ") { return .heading(words(3)) }
            if line.hasPrefix("### ") { return .heading(words(4)) }
            if line.hasPrefix("- ") { return .point(words(2)) }
            return .paragraph(words(0))
        }
    }
}
