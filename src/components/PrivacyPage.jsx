import { Link } from 'react-router-dom'
import PageHead from './PageHead'
import SEO from './SEO'
import { BRAND } from '../config/brand'
import { SHOW_BILL_ALERTS, SHOW_BRIEFINGS } from '../config/features'
import '../styles/InfoPage.css'

// NOTE FOR MAINTAINERS: this notice was written from an audit of the code on
// 2026-10-04 (AuthContext, userService, TellYourRep, api/_lib/auth.js +
// usage.js, server/alerts, api/briefings, App.jsx analytics). It has NOT been
// reviewed by counsel. Have counsel review it before relying on it, and update
// it whenever data handling changes.

export const PRIVACY_UPDATED = 'December 28, 2026'
const REPO_URL = 'https://github.com/Shoberman2/politalapp'

function ContactLine() {
  if (BRAND.contactEmail) {
    return <>email <a href={`mailto:${BRAND.contactEmail}`}>{BRAND.contactEmail}</a></>
  }
  return <>see our <Link to="/contact">contact page</Link></>
}

export const privacyLede = (
  <>
    Member profiles, record cards, bills, roll call votes, this week’s votes, the representative lookup and the
    iPhone app need no account. The site’s tools (saved representatives, the searchable members list, the bills browser, the district
    map, the shutdown tracker, campaign-finance comparison and AI Congress) need a free one. This page
    explains, in plain language, the small amount of information we do handle and why.
  </>
)

/** The notice itself, for this page and for the sign-up (AgreeToTerms.jsx). */
export function PrivacyText({ H = 'h2' }) {
  return (
    <>
      <section>
        <div className="ip-inner">
          <H>The Short Version</H>
          <ul className="ip-bullets">
            <li>
              Reading record cards, bills and votes requires no account. The site sets no tracking or
              advertising cookies.
            </li>
            <li>
              An account stores your email address, a hash of your password if you use one, and what you make with it:
              the members and bills you follow in the iPhone app, and API keys.
            </li>
            <li>
              <strong>Tell your rep messages are never sent to or stored by us.</strong> You write the text in your
              browser and send it yourself through your representative’s official contact page.
            </li>
            <li>When you choose to save an address from lookup, it is stored in your browser.</li>
            <li>We don’t sell personal information, and we don’t use it for advertising.</li>
          </ul>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>Finding Your Representatives</H>
          <p>
            When you look up a ZIP code, your browser sends it to the free Zippopotam.us service to find your state.
            When you enter a street address, your browser sends it to the U.S. Census Bureau’s public geocoder to find
            your district. Neither request goes through {BRAND.name}’s servers, and we never log or store them.
            Your browser saves the address when you choose to save it from lookup or look it up in the
            signed-in app. My reps looks up the saved address again each time you open it, with two exceptions.
            When you open {BRAND.name} while you are signed in, you are on My reps too. That page, also when you
            come back to it or reload it, goes by the district the last lookup found, and sends the address only when
            it has none from this Congress. And “Change address” sends nothing until you press “Find my reps”. You can
            remove the address with “Clear” there, or by clearing this site’s data in your browser.
          </p>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>Tell Your Rep</H>
          <p>
            The Tell your rep panel prefills a factual outline of a vote or bill. You write the message, copy it, and
            open your representative’s official contact page to send it. The text you write stays in your browser:
            we never receive it, store it, or send it anywhere.
          </p>
          <p>
            To understand whether the feature is useful, we count three anonymous events: <code>draft_opened</code>,{' '}
            <code>contact_page_opened</code>, and <code>message_sent_confirmed</code> (when you mark a message as
            sent). Each carries only a reference to the vote, bill or member page and the member’s public Bioguide ID. They
            contain no message text, address, or account information.
          </p>
          <p>
            When you mark a message as sent, your browser also keeps a short note of it in local storage so the
            “You wrote; they voted” list can show what that member did on the bill afterwards: the member, the bill,
            vote, or member page it was about, and when you marked it. It never includes what you wrote, and it is not
            sent to our servers.
          </p>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>Accounts</H>
          <p>
            An account is free. You need one for the site’s tools (saved representatives, the searchable members list, the bills browser, the
            district map, the shutdown tracker, campaign-finance comparison and AI Congress) and for an API
            key. Member profiles, record cards, bills, votes, the representative lookup and the iPhone app don’t need one. Accounts are handled by Supabase
            Auth. It stores your email address and a hash of your password, never the password itself, and we keep a
            profile record linked to it. If you sign up with Google, where it is offered, there is no password: Google
            gives us your email address, name and profile picture. If you ask to reset your password, a one-time link is emailed to your
            account address. Your signed-in session is kept in your browser’s local storage.
          </p>
          {SHOW_BRIEFINGS && (
            <p>
              If you buy a paid plan, payment is handled by Stripe on its own checkout page. We store your Stripe
              customer ID and subscription status, never your card details.
            </p>
          )}
        </div>
      </section>

      {SHOW_BILL_ALERTS && (
      <section>
        <div className="ip-inner">
          <H>Bill Alerts</H>
          <p>
            If you watch a bill, we store which bills you follow and your alert settings, linked to your account. If
            you turn on email alerts, we send them to your account email address through Resend, our email delivery
            provider. Resend reports back whether each email was delivered or bounced, and we keep those delivery
            events for up to 90 days. Queued and sent alert records are deleted after about 31 days.
          </p>
        </div>
      </section>
      )}

      {SHOW_BRIEFINGS && (
      <section>
        <div className="ip-inner">
          <H>Civic Briefings And Gmail</H>
          <p>
            Civic briefings are an optional paid feature that emails you a summary about a member or district you
            choose. If you connect Gmail to deliver them, we ask Google only for your email address and permission
            to send email (<code>gmail.send</code>). We cannot read your inbox. We store your Gmail address and the
            access tokens Google issues, encrypted, and use them only to send briefings to your own account email.
            You can disconnect Gmail at any time, which revokes our access.
          </p>
        </div>
      </section>
      )}

      <section>
        <div className="ip-inner">
          <H>The iPhone App</H>
          <p>
            In the app, your iPhone sends a ZIP code to Zippopotam.us (older versions send it to the U.S. Census
            Bureau), and a street address or, when you choose “Use my location” and allow it, your location to the
            Census Bureau’s public geocoder. None of them goes through{' '}
            {BRAND.name}’s servers. The address you typed, your state and district, and the members and bills you follow
            are kept on your iPhone, and deleting the app removes them. If you sign in, the members and bills you follow
            are also stored with your account, so they appear on your other devices. The app contains no analytics.
          </p>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>Analytics</H>
          <p>
            We use Vercel Web Analytics to count page views in aggregate. It is cookieless and does not build a
            profile of you across sites. A page is counted without what follows the question mark in its address,
            except the labels a link uses to name its source (<code>ref</code> and <code>utm_…</code>). Of the site
            that linked here only its name is counted, never the page or a search. These are the only custom events,
            with every field each one carries. None of them ever carries an address, a ZIP code, your name or
            anything you typed:
          </p>
          <ul className="ip-bullets" data-testid="analytics-events">
            <li>
              <code>real_visit</code>: sent once when the site loads and someone moves the pointer, taps, scrolls or
              types. It tells people apart from automated visits and carries nothing else.
            </li>
            <li>
              <code>lookup_first</code>, <code>lookup_returned</code> and <code>lookup_again</code>: a finished lookup
              of representatives, on any page. The name says whether it was this browser’s first, its first in a later week, or
              any other. Each carries how you looked (ZIP code, street address or saved address) and what was found
              (House member, delegate or Senate).
            </li>
            <li>
              <code>rep_lookup</code>: this browser’s first finished lookup of a week. It carries whether there was one
              in an earlier week and how many weeks ago the first one was, never which page you were on.
            </li>
            <li><code>lookup_no_match</code> and <code>lookup_error</code>: how you looked.</li>
            <li>
              <code>signup_opened</code>: somebody opened the form that creates an account. It carries whether that was
              to save what a lookup found.
            </li>
            <li>
              <code>signed_up</code> and <code>signed_in</code>: an account was created, or somebody signed in. Each
              carries whether it was with email or Google. <code>signed_up</code> also carries whether it was to save
              what a lookup found.
            </li>
            <li><code>draft_opened</code>: the vote, bill or member page it is about, and the member’s Bioguide ID.</li>
            <li><code>contact_page_opened</code>: the vote, bill or member page it is about, and the member’s Bioguide ID.</li>
            <li><code>message_sent_confirmed</code>: the vote, bill or member page it is about, and the member’s Bioguide ID.</li>
            <li>
              <code>record_shared</code>: the member’s Bioguide ID and how the record card was shared (copy, native
              share, X, Bluesky, Facebook, or email). Never the share text.
            </li>
            <li><code>bill_shared</code>: the bill and how it was shared (copy or native share).</li>
            <li>
              If you join the representative lookup study, <code>rep_pilot_start</code> and{' '}
              <code>rep_pilot_record_clicked</code> carry the study week. <code>rep_pilot_result</code> carries the
              week, the result type (House member, delegate, or Senate), whether it was your first result that
              week, whether it was a return, whether it was your first return, and whether you used a study update
              link. These events contain no address, ZIP code, member ID, or participant ID.
            </li>
          </ul>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>The API And MCP Server</H>
          <p>
            The public API and MCP server work without a key. To enforce rate limits, we compute a keyed hash of the
            caller’s IP address (a salted HMAC, so the address can’t be recovered from it) and keep short-lived
            counters. For API requests without a key we log the endpoint path, the response status and time, and that
            hashed IP. For requests with a key we log the same details against the key instead. We store an
            API key only as a one-way hash, with its first 12 characters so that you can tell your keys apart.
          </p>
          <p>
            When a program uses one of the MCP server’s tools, we also log the tool and its short inputs, such as a bill
            number, a search or a ZIP code, with the name of the program, its country and that hashed IP. The street
            address given to look up representatives is not logged. If you type an address into a search instead, we
            try to remove house numbers, but the log may contain your full address. When we recognize an AI assistant
            or AI crawler reading this site, we log the web address it asked for in the same way.
          </p>
          <p>
            Like any website, our hosting provider (Vercel) and database provider (Supabase) process standard request
            information, such as IP addresses, to deliver and secure the service.
          </p>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>Cookies And Local Storage</H>
          <p>
            We don’t set advertising or tracking cookies. Everything below stays in your browser; you can remove it
            at any time by clearing this site’s data. The site’s local storage holds:
          </p>
          <ul className="ip-bullets" data-testid="storage-keys">
            <li><code>userData</code>: the address you entered to find your representatives, the district that the last lookup of it found and when that was, and any members you saved as favorites. Each account that signs in here has its own (<code>userData:</code> and the account’s number), and visitors have theirs.</li>
            <li><code>bw-pending-address</code>: an address you asked to save before you had an account. It moves to <code>userData</code> when you finish that sign-up. It is thrown away if someone signs in another way or saves another address first, and ignored after 30 minutes.</li>
            <li>
              <code>wrote:v1</code>: the messages you marked as sent: the member, the bill, vote, or member page it was
              about, and when you marked it. Never the message text. Up to 200 entries.
            </li>
            <li><code>bw-lookup-week</code> and <code>bw-first-lookup-week</code>: a number for the week of your last and of your first lookup, so we can count how many people come back, and after how many weeks. Nothing about who or where.</li>
            <li><code>bw-counted-account</code>: when an account you made here with Google was created, so that it is counted once.</li>
            <li><code>bw-agreed-terms</code>: the date of the terms you agreed to here, so that “Continue with Google” does not show them every time.</li>
            <li><code>bw-theme</code>: your light or dark theme choice, set under Account when you are signed in.</li>
            <li>
              <code>bw-representative-pilot-v1</code> remembers your opt-in, the study start date, and which results
              and record clicks were counted each week. Leaving the study clears it. It stops counting after
              week three.
            </li>
            <li><code>chamber_scrubber_taught_v1</code>: that you have seen the chamber chart hint.</li>
            <li>
              Your signed-in session (Supabase’s <code>sb-…-auth-token</code>), only if you sign in. While a sign-up,
              a Google sign-in or a password reset is under way, also its one-time code,{' '}
              <code>sb-…-auth-token-code-verifier</code>.
            </li>
            <li>
              Cached copies of public data so pages load faster: campaign-finance lookups (<code>fec_…</code>),
              voting-pattern analyses (<code>vpa_…</code>, <code>vpa_index</code>), and bill editorial summaries
              (<code>nb_editorial_…</code>).
            </li>
          </ul>
          <p>
            Session storage (cleared when you close the tab) holds the ZIP code you enter on the home page until the
            lookup page reads and removes it (<code>bw-pending-zip</code>, ignored after 30 minutes), that you opened a
            password reset link (<code>bw-recovery</code>), and whether you dismissed the shutdown banner
            (<code>shutdownBannerDismissed</code>). Stripe may set its own cookies on its pages when you pay. Google may do the same if Google sign-in is
            offered and you use it.
          </p>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>Who We Share Data With</H>
          <p>
            Only the service providers that run the features above: Supabase (accounts and database), Vercel
            (hosting and analytics), Resend (alert email), Stripe (payments), Google (Gmail delivery and, where it is offered, sign-in, if
            you use them), and Upstash (rate-limit counters, where enabled). Bill text and public summaries are sent to an AI
            provider to write explanations; no personal information is included. We may disclose information if the
            law requires it.
          </p>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>Retention And Deletion</H>
          <p>
            Account data is kept while your account exists. Alert delivery records are deleted on the schedule
            above. API usage logs are kept to operate and secure the API. To delete your account and the data linked
            to it, or to ask what we hold about you, <ContactLine />. Deleting your account removes your profile,
            followed bills, alert settings, API keys, briefing preferences, and Gmail connection.
          </p>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>Children</H>
          <p>
            {BRAND.name} is a general-audience civic reference and is not directed to children under 13. We don’t
            knowingly collect personal information from children under 13. If you believe a child has created an
            account, <ContactLine /> and we will delete it.
          </p>
        </div>
      </section>

      <section>
        <div className="ip-inner">
          <H>Changes And Contact</H>
          <p>
            If we change how we handle information, we’ll update this page and the date at the top. Because the code
            is open source, you can also check what the site does on{' '}
            <a href={REPO_URL} target="_blank" rel="noopener noreferrer">GitHub</a>.
            Questions about this notice: <ContactLine />.
          </p>
          <div className="ip-links">
            <Link className="btn-text" to="/terms">Terms of use</Link>
            <Link className="btn-text" to="/contact">Contact</Link>
          </div>
        </div>
      </section>
    </>
  )
}

function PrivacyPage() {
  return (
    <div className="bw info-page ip-compact legal-page">
      <SEO
        title="Privacy"
        description={`What ${BRAND.name} collects, what it doesn't, and why. Tell your rep messages are never sent to or stored by us.`}
        path="/privacy"
      />

      <PageHead>
        <div className="ip-inner">
          <h1 className="ip-title">Privacy Notice</h1>
          <p className="ip-lede">{privacyLede}</p>
          <p className="ip-updated">Last updated: {PRIVACY_UPDATED}</p>
        </div>
      </PageHead>

      <PrivacyText />
    </div>
  )
}

export default PrivacyPage
