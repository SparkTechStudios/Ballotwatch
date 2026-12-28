import SwiftUI

/// Where a member's votes place them between liberal and conservative.
struct MembersIdeologyScale: View {
    let placement: Double
    @Environment(\.theme) private var theme

    var body: some View {
        VStack(spacing: 10) {
            GeometryReader { geo in
                Capsule().fill(theme.dim).frame(height: 12).frame(maxHeight: .infinity)
                Circle().fill(theme.accent).frame(width: 28, height: 28)
                    .offset(x: max(0, geo.size.width - 28) * placement / 100)
            }
            .frame(height: 28)
            HStack {
                Text("Liberal")
                Spacer()
                Text("Conservative")
            }
            .plainType(.secondary)
            .foregroundStyle(theme.ink2)
        }
        .accessibilityElement(children: .ignore)
        .accessibilityLabel("Position on liberal to conservative scale: \(Int(placement.rounded())) percent")
    }
}

/// The money behind a member, in a sheet.
struct MemberFinanceDetails: View {
    let finance: FECService.CampaignFinance
    @Environment(\.theme) private var theme

    var body: some View {
        Text("The \(finance.raceElsewhere.map { "race for the \($0 == .senate ? "Senate" : "House"), " } ?? "")\(String(finance.cycle)) cycle\(DateParsing.date(from: finance.coverageEndDate).map { ", through \(MembersFormat.shortDate($0))" } ?? "").")
        group {
            amount("Total raised", finance.totalRaised)
            amount("From individuals", finance.individualTotal)
            amount("From PACs", finance.pacTotal)
            amount("Spent", finance.totalSpent)
            amount("Cash on hand", finance.cashOnHand)
        }
        if finance.receiptsUnread { Text("Who gave could not be read just now. Open the member again in a moment.").padding(.top, 16) }
        let sectors = MembersIndustry.breakdown(finance.largestReceipts)
        if !sectors.isEmpty {
            SectionTitle("The Largest Donors, By Industry").padding(.top, 16)
            group { ForEach(sectors.prefix(8)) { amount($0.industry, $0.total) } }
        }
        if !finance.largestReceipts.isEmpty {
            SectionTitle("The Largest By Name").padding(.top, 16)
            group {
                ForEach(finance.largestReceipts.prefix(10)) { receipt in
                    VStack(alignment: .leading, spacing: 2) {
                        amount(receipt.name, receipt.amount)
                        let kind = ["COM": "PAC", "PAC": "PAC", "CCM": "Campaign committee", "PTY": "Party committee", "ORG": "Organization"][receipt.entityType ?? ""]
                        Text([kind, receipt.employer, receipt.state].compactMap { $0 }.joined(separator: " · ")).plainType(.secondary)
                    }
                }
            }
            Text("Added up by name and employer from the largest contributions to the main campaign committee, up to 100 from people and organizations and 100 from other political committees. What the campaign’s own other committees passed on is left out. Employers are reported by the people who gave.")
                .plainType(.secondary).foregroundStyle(theme.ink3)
        }
        Link("View FEC records", destination: FECService.candidateURL(candidateID: finance.candidateID, cycle: finance.cycle))
            .buttonStyle(SecondaryButtonStyle())
    }

    private func group<Content: View>(@ViewBuilder _ content: () -> Content) -> some View {
        VStack(alignment: .leading, spacing: 14) { content() }
    }

    private func amount(_ label: String, _ value: Double) -> some View {
        AdaptivePair { Text(label) } trailing: {
            Text(MembersFormat.currency(value)).font(Typo.label(17)).foregroundStyle(theme.ink)
        }
    }
}
