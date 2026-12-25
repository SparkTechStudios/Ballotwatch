import SwiftUI

// One system, as on the website: a solid pill for the one main action of a
// view, an outlined pill beside it, and blue words for everything quieter.
// Words only: no arrows and no icons. On the sky all three turn white.

struct PrimaryButtonStyle: ButtonStyle {
    var fullWidth = true
    @Environment(\.theme) private var theme
    @Environment(\.onSky) private var onSky
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Typo.label(18))
            .tracking(-0.2)
            .multilineTextAlignment(.center)
            .foregroundStyle(onSky ? Sky.horizon : theme.onAccent)
            .padding(.horizontal, fullWidth ? 28 : 22)
            .padding(.vertical, 12)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: 54)
            .background(onSky ? .white : configuration.isPressed ? theme.accentHover : theme.accent, in: Capsule())
            .opacity(isEnabled ? (onSky && configuration.isPressed ? 0.85 : 1) : 0.5)
            .contentShape(Capsule())
            .animation(Motion.micro, value: configuration.isPressed)
    }
}

struct OutlineButtonStyle: ButtonStyle {
    var fullWidth = false
    @Environment(\.theme) private var theme
    @Environment(\.onSky) private var onSky

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Typo.label(17))
            .tracking(-0.2)
            .multilineTextAlignment(.center)
            .foregroundStyle(onSky ? .white : theme.ink)
            .padding(.horizontal, fullWidth ? 24 : 18)
            .padding(.vertical, 10)
            .frame(maxWidth: fullWidth ? .infinity : nil, minHeight: 50)
            .background(Capsule().strokeBorder(onSky ? .white.opacity(0.6) : theme.outline, lineWidth: 1.5))
            .opacity(configuration.isPressed ? 0.6 : 1)
            .contentShape(Capsule())
            .animation(Motion.micro, value: configuration.isPressed)
    }
}

/// A quiet action: words in the accent, no box.
struct SecondaryButtonStyle: ButtonStyle {
    @Environment(\.theme) private var theme
    @Environment(\.onSky) private var onSky
    @Environment(\.isEnabled) private var isEnabled

    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(Typo.label(17))
            .tracking(-0.2)
            .underline(onSky)
            .foregroundStyle(onSky ? .white : theme.accent)
            .multilineTextAlignment(.leading)
            .frame(minHeight: 44)
            .contentShape(Rectangle())
            .opacity(isEnabled ? (configuration.isPressed ? 0.6 : 1) : 0.5)
    }
}

/// A row that opens something: it dims while it is pressed.
struct RowButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .contentShape(Rectangle())
            .opacity(configuration.isPressed ? 0.55 : 1)
            .animation(Motion.micro, value: configuration.isPressed)
    }
}

// MARK: - Fields

/// A quiet box with no border; the accent rings it while it is in use.
private struct FieldBox: ViewModifier {
    var focused: Bool
    @Environment(\.theme) private var theme

    func body(content: Content) -> some View {
        content
            .font(Typo.text(18))
            .foregroundStyle(theme.ink)
            .padding(.horizontal, 18)
            .frame(maxWidth: .infinity, minHeight: 56, alignment: .leading)
            .background(theme.dim, in: RoundedRectangle(cornerRadius: Radius.input, style: .continuous))
            .overlay {
                RoundedRectangle(cornerRadius: Radius.input, style: .continuous)
                    .strokeBorder(theme.accent, lineWidth: 2)
                    .opacity(focused ? 1 : 0)
            }
            .contentShape(Rectangle())
    }
}

extension View {
    /// Around a control that opens something, like a menu.
    func fieldBox() -> some View { modifier(FieldBox(focused: false)) }

    /// Around a text field. A tap anywhere in the box starts typing: the field
    /// itself is only as high as its line of text.
    func fieldBox(_ focus: FocusState<Bool>.Binding) -> some View {
        modifier(FieldBox(focused: focus.wrappedValue)).onTapGesture { focus.wrappedValue = true }
    }
}

/// The name of a field above the field.
struct Labeled<Content: View>: View {
    let label: String
    @ViewBuilder var content: Content
    @Environment(\.theme) private var theme

    init(_ label: String, @ViewBuilder content: () -> Content) {
        self.label = label
        self.content = content()
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(label).font(Typo.label(16, relativeTo: .callout)).foregroundStyle(theme.ink).accessibilityHidden(true)
            content.accessibilityLabel(label)
        }
    }
}

struct TextBox: View {
    let label: String
    var prompt = ""
    @Binding var text: String
    var content: UITextContentType?
    var keyboard: UIKeyboardType = .default
    var capitals: TextInputAutocapitalization = .never
    var secure = false
    @FocusState private var focused: Bool
    @Environment(\.theme) private var theme

    var body: some View {
        Labeled(label) {
            Group {
                if secure {
                    SecureField("", text: $text, prompt: Text(prompt).foregroundStyle(theme.ink3))
                } else {
                    TextField("", text: $text, prompt: Text(prompt).foregroundStyle(theme.ink3))
                }
            }
            .textContentType(content)
            .keyboardType(keyboard)
            .textInputAutocapitalization(capitals)
            .autocorrectionDisabled()
            .focused($focused)
            .fieldBox($focused)
        }
    }
}

/// The ZIP field on the sky (`src/components/ZipField.jsx`): one white pill
/// whose end is the button.
struct ZIPField: View {
    @Binding var zip: String
    let working: Bool
    let find: () -> Void
    @FocusState private var focused: Bool
    @Environment(\.dynamicTypeSize) private var size

    var body: some View {
        if size.isAccessibilitySize {
            // Large words do not fit beside each other.
            VStack(spacing: 12) {
                pill { field.padding(.trailing, 26) }
                button.frame(height: 68)
            }
        } else {
            pill {
                HStack(spacing: 0) {
                    field
                    button
                }
            }
        }
    }

    private func pill<Inside: View>(@ViewBuilder _ inside: () -> Inside) -> some View {
        inside()
            .frame(height: size.isAccessibilitySize ? 68 : 64)
            .background(.white, in: Capsule())
            .contentShape(Capsule())
            .onTapGesture { focused = true }
    }

    private var field: some View {
        TextField("", text: $zip, prompt: Text("ZIP code").foregroundStyle(Theme(scheme: .light).ink3))
            .font(.custom(FontFamily.medium, size: 20, relativeTo: .body))
            .foregroundStyle(Theme(scheme: .light).ink)
            .tint(Sky.horizon)
            .keyboardType(.numberPad)
            .textContentType(.postalCode)
            .focused($focused)
            .padding(.leading, 26)
            .frame(maxHeight: .infinity)
            .accessibilityLabel("ZIP code")
            .accessibilityIdentifier("myRepZip")
            .onChange(of: zip) { _, typed in
                let digits = String(typed.filter { $0.isASCII && $0.isNumber }.prefix(5))
                if digits != typed { zip = digits }
            }
    }

    private var button: some View {
        Button {
            focused = false
            find()
        } label: {
            Text(working ? "Finding" : "Find my reps")
                .font(Typo.label(18))
                .tracking(-0.2)
                .foregroundStyle(.white)
                .padding(.horizontal, 24)
                .frame(maxWidth: size.isAccessibilitySize ? .infinity : nil, maxHeight: .infinity)
                .background(Sky.night, in: Capsule())
                .contentShape(Capsule())
        }
        .buttonStyle(RowButtonStyle())
        .disabled(working)
        .accessibilityIdentifier("myRepFind")
    }
}

/// One of several values, on a quiet box as wide as the fields around it.
struct SelectBox<Value: Hashable>: View {
    let label: String
    let options: [(value: Value, label: String)]
    @Binding var selection: Value
    @Environment(\.theme) private var theme

    private var current: String { options.first { $0.value == selection }?.label ?? "" }

    var body: some View {
        Labeled(label) {
            Menu {
                Picker(label, selection: $selection) {
                    ForEach(options, id: \.value) { Text($0.label).tag($0.value) }
                }
            } label: {
                HStack {
                    Text(current)
                    Spacer(minLength: 8)
                    Image(systemName: "chevron.down").font(.system(size: 13, weight: .semibold)).foregroundStyle(theme.ink3)
                }
                .fieldBox()
            }
            .accessibilityValue(current)
        }
    }
}

// MARK: - Pick one

/// The one pick-one control of a page: a quiet pill with the choice in white on
/// it. It wraps when the choices are names.
struct ChoiceBar<Value: Hashable>: View {
    let choices: [(value: Value, label: String)]
    @Binding var selection: Value
    @Environment(\.theme) private var theme

    var body: some View {
        FlowLayout(spacing: 0, lineSpacing: 0) {
            ForEach(choices, id: \.value) { choice in
                let chosen = choice.value == selection
                Button { selection = choice.value } label: {
                    Text(choice.label)
                        .font(Typo.label(16, relativeTo: .callout))
                        .tracking(-0.2)
                        .foregroundStyle(chosen ? theme.ink : theme.ink2)
                        .padding(.horizontal, 15)
                        .frame(minHeight: 44)
                        .background { if chosen { Capsule().fill(theme.scheme == .dark ? Color(hex: 0x2B3A4B) : .white).shadow(color: .black.opacity(0.08), radius: 3, y: 1) } }
                        .contentShape(Capsule())
                }
                .buttonStyle(.plain)
                .accessibilityAddTraits(chosen ? .isSelected : [])
            }
        }
        .padding(4)
        .background(theme.dim, in: RoundedRectangle(cornerRadius: 26, style: .continuous))
        .animation(Motion.short, value: selection)
        .sensoryFeedback(.selection, trigger: selection)
    }
}

/// Lays children out left to right and wraps when a line is full. A child that
/// is wider than the page breaks its own words.
struct FlowLayout: Layout {
    var spacing: CGFloat = 8
    var lineSpacing: CGFloat = 8

    private struct Line { var items: [Int] = []; var width: CGFloat = 0; var height: CGFloat = 0 }

    private func size(_ child: LayoutSubview, _ width: CGFloat) -> CGSize {
        let ideal = child.sizeThatFits(.unspecified)
        return ideal.width <= width ? ideal : child.sizeThatFits(ProposedViewSize(width: width, height: nil))
    }

    private func lines(_ width: CGFloat, _ subviews: Subviews) -> [Line] {
        var lines = [Line()]
        for index in subviews.indices {
            let size = size(subviews[index], width)
            if !lines[lines.count - 1].items.isEmpty, lines[lines.count - 1].width + spacing + size.width > width { lines.append(Line()) }
            let gap = lines[lines.count - 1].items.isEmpty ? 0 : spacing
            lines[lines.count - 1].items.append(index)
            lines[lines.count - 1].width += gap + size.width
            lines[lines.count - 1].height = max(lines[lines.count - 1].height, size.height)
        }
        return lines
    }

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let lines = lines(proposal.width ?? .infinity, subviews)
        return CGSize(width: lines.map(\.width).max() ?? 0,
                      height: lines.map(\.height).reduce(0, +) + lineSpacing * CGFloat(max(lines.count - 1, 0)))
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        var y = bounds.minY
        for line in lines(bounds.width, subviews) {
            var x = bounds.minX
            for index in line.items {
                let size = size(subviews[index], bounds.width)
                subviews[index].place(at: CGPoint(x: x, y: y + (line.height - size.height) / 2), proposal: ProposedViewSize(size))
                x += size.width + spacing
            }
            y += line.height + lineSpacing
        }
    }
}
