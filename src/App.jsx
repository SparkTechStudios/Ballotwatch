import { useRef } from 'react'
import { Routes, Route, Navigate, useLocation } from 'react-router-dom'
import Navigation from './components/Navigation'
import IncomingCongress, { IncomingProfile } from './components/IncomingCongress'
import Home from './components/Home'
import Landing from './components/Landing'
import Auth from './components/Auth'
import AuthCallback from './components/AuthCallback'
import ResetPassword from './components/ResetPassword'
import AccessGate from './components/AccessGate'
import MyPolitician from './components/MyPolitician'
import GuestRepresentativeLookup from './components/GuestRepresentativeLookup'
import CivicBriefing from './components/CivicBriefing'
import AllPoliticians from './components/AllPoliticians'
import MembersIndex from './components/MembersIndex'
import BillsPage from './components/BillsPage'
import BillDetail from './components/BillDetail'
import PoliticianDetail from './components/PoliticianDetail'
import ShutdownBanner from './components/ShutdownBanner'
import ShutdownTracker from './components/ShutdownTracker'
import DistrictMap from './components/DistrictMap'
import BlogPage from './components/BlogPage'
import ArticlePage from './components/ArticlePage'
import AiCongress from './components/AiCongress'
import AiCongressSession from './components/AiCongressSession'
import DonationComparison from './components/DonationComparison'
import DeveloperPortal from './components/DeveloperPortal'
import ApiKeyManager from './components/ApiKeyManager'
import UsageDashboard from './components/UsageDashboard'
import ApiDocs from './components/ApiDocs'
import AskYourAiPage from './components/AskYourAiPage'
import CommitteePage from './components/CommitteePage'
import ChamberPage from './components/ChamberPage'
import ChamberMethodology from './components/ChamberMethodology'
import OpenSourcePage from './components/OpenSourcePage'
import MethodologyPage from './components/MethodologyPage'
import HowItWorksPage from './components/HowItWorksPage'
import DataSourcesPage from './components/DataSourcesPage'
import AboutPage from './components/AboutPage'
import GlossaryPage from './components/GlossaryPage'
import GovernmentPage from './components/GovernmentPage'
import ContactPage from './components/ContactPage'
import PrivacyPage from './components/PrivacyPage'
import TermsPage from './components/TermsPage'
import Footer from './components/Footer'
import Measurement from './components/Measurement'
import EachCongress from './components/EachCongress'
import ClosingCta from './components/ClosingCta'
import Pricing from './components/Pricing'
import BillAlertsPage from './components/BillAlertsPage'
import RollCallPage from './components/RollCallPage'
import ThisWeekPage from './components/ThisWeekPage'
import MemberRecord from './components/MemberRecord'
import { SHOW_BILL_ALERTS, SHOW_BRIEFINGS, SHOW_CHAMBER } from './config/features'
import { GUEST_LOOKUP_PATH } from './config/access'
import { usePlatform } from './utils/usePlatform'
import { useArrival } from './utils/useArrival'
import { useReaderTurn } from './utils/useReaderTurn'
import { hasLookupPilot } from './services/lookupPilot'

// Feature flag gates the /committee/:code route registration.
// When false, requests fall through to the catch-all redirect to "/" — no
// broken link surface for users on the unflagged build.
const SHOW_ROUTING_PANEL = import.meta.env.VITE_BILLS_SHOW_ROUTING_PANEL === 'true'

function App() {
  const location = useLocation()
  const isLanding = location.pathname === '/'
  const platform = usePlatform()
  const turn = useReaderTurn()
  const page = useRef(null)
  useArrival(page)

  return (
    <div className={platform ? 'app is-platform' : 'app'}>
      {/* The shutdown banner stays off the landing's clean masthead; the
          broadsheet masthead itself now renders on every page. */}
      {!isLanding && <ShutdownBanner />}
      <Navigation />
      <main className="main-content" key={turn} ref={page} tabIndex={-1}>
        <AccessGate>
        <Routes>
          {/* Public routes */}
          {/* The landing page is for people who are not signed in: whoever is and opens the site's address is on the platform. */}
          <Route path="/" element={platform ? <Home /> : <Landing />} />
          <Route path={GUEST_LOOKUP_PATH} element={<GuestRepresentativeLookup />} />
          <Route path="/auth" element={<Auth />} />
          <Route path="/auth/callback" element={<AuthCallback />} />
          <Route path="/auth/reset" element={<ResetPassword />} />
          {SHOW_BRIEFINGS && <Route path="/pricing" element={<Pricing />} />}
          <Route path="/open" element={<OpenSourcePage />} />
          <Route path="/how-it-works" element={<HowItWorksPage />} />
          <Route path="/data-sources" element={<DataSourcesPage />} />
          <Route path="/about" element={<AboutPage />} />
          <Route path="/glossary" element={<GlossaryPage />} />
          <Route path="/government" element={<GovernmentPage />} />
          <Route path="/contact" element={<ContactPage />} />
          <Route path="/privacy" element={<PrivacyPage />} />
          <Route path="/terms" element={<TermsPage />} />
          <Route path="/methodology" element={<MethodologyPage />} />
          <Route path="/methodology/:slug" element={<MethodologyPage />} />
          {SHOW_BILL_ALERTS && (
            <Route path="/alerts" element={<BillAlertsPage />} />
          )}

          {/* The MCP server, explained for everybody. Server-rendered through api/_lib/staticPages.js. */}
          <Route path="/ask-your-ai" element={<AskYourAiPage />} />

          {/* Developer portal */}
          <Route path="/developers" element={<DeveloperPortal />} />
          <Route path="/developers/keys" element={<ApiKeyManager />} />
          <Route path="/developers/usage" element={<UsageDashboard />} />
          <Route path="/developers/docs" element={<ApiDocs />} />

          {/* App routes. Gated ones need a free account: the list is in
              shared/access.js and AccessGate (wrapping these Routes) enforces
              it, so no route wraps itself. */}
          <Route path="/my-representative" element={<MyPolitician />} />
          {SHOW_BRIEFINGS && (
          <Route path="/briefings" element={<CivicBriefing />} />
          )}
          {/* Members list, profiles and bill pages: public, no account needed. */}
          <Route path="/all" element={<AllPoliticians />} />
          {/* Public list of every member with a recorded vote, server-rendered by api/prerender.js. */}
          <Route path="/incoming-congress" element={<IncomingCongress />} />
          <Route path="/incoming-congress/:slug" element={<IncomingProfile />} />
          <Route path="/members" element={<EachCongress><MembersIndex /></EachCongress>} />
          <Route path="/bills" element={<BillsPage />} />
          <Route path="/bill/:congress/:billType/:number" element={<BillDetail />} />
          {/* The param is the whole segment, "P000197-nancy-pelosi"; the pages read the id with bioguideFromSegment. */}
          <Route path="/politician/:bioguideId" element={<PoliticianDetail />} />
          {/* "Record in 60 seconds" card, server-rendered by api/prerender.js. */}
          <Route path="/politician/:bioguideId/record" element={<EachCongress><MemberRecord /></EachCongress>} />
          {/* One roll call: the tally, the derived result, every member's vote.
              Server-rendered first by api/prerender.js; React takes over here. */}
          <Route path="/vote/:congress/:chamber/:session/:roll" element={<RollCallPage />} />
          <Route path="/this-week" element={<ThisWeekPage />} />
          {SHOW_ROUTING_PANEL && (
            <Route path="/committee/:code" element={<CommitteePage />} />
          )}

          {/* Historical chamber — feature flagged until P3 launch */}
          {SHOW_CHAMBER && (
            <>
              <Route path="/chamber" element={<ChamberPage />} />
              <Route path="/chamber/methodology" element={<ChamberMethodology />} />
              <Route path="/chamber/moment/:momentSlug" element={<ChamberPage />} />
              <Route path="/chamber/house" element={<ChamberPage />} />
              <Route path="/chamber/desk/:deskId" element={<ChamberPage />} />
              <Route path="/chamber/:congress" element={<ChamberPage />} />
              <Route path="/chamber/:congress/house" element={<ChamberPage />} />
              <Route path="/chamber/:congress/desk/:deskId" element={<ChamberPage />} />
            </>
          )}
          <Route path="/shutdown-tracker" element={<ShutdownTracker />} />
          <Route path="/map" element={<EachCongress><DistrictMap /></EachCongress>} />
          <Route path="/blog" element={<BlogPage />} />
          <Route path="/blog/:slug" element={<ArticlePage />} />

          {/* AI Congress simulation (account required, see shared/access.js) */}
          <Route path="/ai-congress" element={<AiCongress />} />
          <Route path="/ai-congress/:sessionId" element={<AiCongressSession />} />

          {/* Campaign finance comparison (account required) */}
          <Route path="/compare" element={<DonationComparison />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </AccessGate>
      </main>
      {/* The band asks a visitor to look up their members; the platform has them in its menu.
          Somebody in the lookup study keeps it: their first lookup may start here. */}
      {(!platform || hasLookupPilot()) && <ClosingCta />}
      {/* The website's, for a visitor. A signed-in reader has all of it in the menu and under the profile picture. */}
      {!platform && <Footer />}
      <Measurement />
    </div>
  )
}

export default App
