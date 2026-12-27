import { Link } from 'react-router-dom'
import PageHead from './PageHead'
import SEO from './SEO'
import BillReader from './BillReader'
import { SHOW_BILL_ALERTS } from '../config/features'
import '../styles/InfoPage.css'

function HowItWorksPage() {
  return (
    <div className="bw info-page how-page">
      <SEO
        title="How It Works"
        description="Follow the Social Security Fairness Act from the text of the bill to the House vote. Learn how to check your representative’s record."
        path="/how-it-works"
      />
      <article className="how-article">
        <PageHead>
          <h1 className="ip-title">How BallotWatch Works</h1>
          <p className="ip-lede">What does a vote to strike one paragraph mean for a retired teacher?</p>
        </PageHead>

        <p>Imagine a retired teacher who gets a public pension. After her husband dies she applies for Social Security based on his earnings. Under an old rule her pension could reduce that payment or wipe it out.</p>
        <p>Congress changed that rule in the Social Security Fairness Act. Here’s how to read the bill and check who voted for it.</p>

        <h2>Read the Highlighted Words</h2>
        <p>Section 2 of H.R. 82 says “striking paragraph (5).” That means deleting a paragraph from an existing law. The words alone don’t tell you what the paragraph did.</p>
        <BillReader />
        <p>The paragraph set out the Government Pension Offset. It applied to certain public jobs that didn’t pay into Social Security. Removing it means the teacher’s pension no longer cuts her survivor benefit under that rule.</p>
        <p>The law also ended a separate reduction in some workers’ own benefits. It was signed on January 5, 2025. The <a href="https://www.ssa.gov/faqs/en/questions/KA-02041.html">Social Security Administration</a> explains why the change covers payments from January 2024.</p>

        <h2>Check the Vote</h2>
        <p>The House voted on this bill on November 12, 2024. The <a href="https://clerk.house.gov/Votes/2024456">official House record</a> shows 327 votes for it and 75 against. Search the list for a name to see how that person voted.</p>
        <p>When you open a <Link to="/this-week">recent vote</Link> on BallotWatch, read the question first. A vote to end debate can move a bill forward without passing it.</p>

        <h2>Find Your Representative</h2>
        <p>Choose Find my reps and enter your ZIP code. It identifies your state. If it has several House districts you’ll need a street address to find your House member.</p>
        <p>Open a member’s record to see their votes. You can start a message from a vote and send it through the member’s official contact page.{SHOW_BILL_ALERTS && <> You can also <Link to="/alerts">follow a bill</Link>.</>}</p>

        <h2>Where the Facts Come From</h2>
        <p>We get the text and vote counts from <Link to="/data-sources">public records</Link>. We use AI to explain bills and voting patterns. AI assistants can also retrieve records through our MCP server.</p>
        <p>We don’t guess how someone would vote or speak for them. Our <Link to="/methodology">methodology</Link> explains the calculations. You can inspect the code behind <Link to="/about">BallotWatch</Link>.</p>
      </article>
    </div>
  )
}

export default HowItWorksPage
