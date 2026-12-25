import SwiftUI

/// Sign in and sign up, as on the website's /auth page: no card, the fields and
/// one button. Optional throughout, so the sheet can always be closed.
struct AuthScreen: View {
    @EnvironmentObject private var auth: AuthStore
    @Environment(\.dismiss) private var dismiss
    @Environment(\.theme) private var theme

    @State private var mode: Mode = .signIn
    @State private var email = ""
    @State private var password = ""
    @State private var error: String?
    @State private var message: String?
    @State private var isWorking = false
    @State private var agreeing = false

    private enum Mode {
        case signIn, signUp
        var title: String { self == .signIn ? "Welcome Back" : "Create Your Account" }
        var action: String { self == .signIn ? "Sign in" : "Create account" }
        var prompt: String { self == .signIn ? "New here?" : "Have an account?" }
        var toggle: String { self == .signIn ? "Sign up" : "Sign in" }
    }

    /// With a new password iOS offers one of its own in place of the keyboard.
    /// The interface tests cannot close that offer, so they ask for none.
    private static let newPassword: UITextContentType =
        ProcessInfo.processInfo.arguments.contains("--plain-keyboard") ? .password : .newPassword

    private var canSubmit: Bool { email.contains("@") && password.count >= 6 && !isWorking }

    var body: some View {
        ScrollView {
            VStack(spacing: 24) {
                VStack(spacing: 20) {
                    BrandMark()
                    Text(mode.title).plainType(.title).accessibilityAddTraits(.isHeader)
                }
                .multilineTextAlignment(.center)
                .padding(.bottom, 8)
                TextBox(label: "Email", text: $email, content: .emailAddress, keyboard: .emailAddress)
                TextBox(label: "Password", prompt: mode == .signUp ? "At least 6 characters" : "", text: $password,
                        content: mode == .signIn ? .password : Self.newPassword, secure: true)
                if let error {
                    Text(error).plainType(.secondary).foregroundStyle(theme.bad).frame(maxWidth: .infinity, alignment: .leading)
                }
                if let message { Text(message).plainType(.secondary).frame(maxWidth: .infinity, alignment: .leading) }
                // An account is made only after its reader has seen the terms and agreed.
                Button(isWorking ? "One moment" : mode.action) {
                    if mode == .signUp { agreeing = true } else { Task { await submit() } }
                }
                    .buttonStyle(PrimaryButtonStyle())
                    .disabled(!canSubmit)
                VStack(spacing: 0) {
                    if mode == .signIn {
                        Link("Forgot password?", destination: Config.siteURL.appendingPathComponent("auth"))
                    }
                    HStack(spacing: 6) {
                        Text(mode.prompt).plainType(.body).foregroundStyle(theme.ink2)
                        Button(mode.toggle) {
                            withAnimation(Motion.short) { mode = mode == .signIn ? .signUp : .signIn }
                            error = nil
                            message = nil
                        }
                    }
                }
                .buttonStyle(SecondaryButtonStyle())
            }
            .frame(maxWidth: 420)
            .frame(maxWidth: .infinity)
            .padding(.horizontal, Space.lg)
            .padding(.top, 56)
            .padding(.bottom, Space.lg)
        }
        .scrollDismissesKeyboard(.interactively)
        .sheetGround([.large])
        .sheet(isPresented: $agreeing) { AgreeSheet { Task { await submit() } } }
        .onChange(of: auth.isSignedIn) { _, signedIn in
            if signedIn { dismiss() }
        }
    }

    private func submit() async {
        isWorking = true
        error = nil
        message = nil
        defer { isWorking = false }
        do {
            if mode == .signIn {
                try await auth.signIn(email: email.trimmed, password: password)
            } else {
                try await auth.signUp(email: email.trimmed, password: password)
            }
        } catch AuthError.confirmEmail {
            // The account is made. The link in the email comes first, then the sign-in.
            mode = .signIn
            password = ""
            message = AuthError.confirmEmail.errorDescription
        } catch {
            self.error = (error as? LocalizedError)?.errorDescription ?? error.localizedDescription
        }
    }
}
