import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { DEFAULT_SIGNED_IN_PATH, GUEST_LOOKUP_PATH } from '../config/access'
import { representativesSignupHref } from '../config/cta'
import { getCongressionalDistrict, getDistrictFromAddress, memberListNote } from '../services/district'
import { findMembersForDistrict } from '../services/myMembers'
import { holdAddress, saveUserAddress } from '../services/userService'
import { recordPilotMatch, recordPilotRecordClick, recordPilotStart } from '../services/lookupPilot'
import { countLookup, countLookupError, seatFound } from '../services/lookupCount'
import { isAtLargeState, isDelegateJurisdiction, territoryForZip } from '../../shared/atLargeStates.js'
import { getSeatedCongress } from '../../shared/congressCalendar.js'
import { displayName } from '../utils/tellYourRepDraft'
import { congressImageUrl, handleMemberPhotoError } from '../utils/memberImage'
import { LOOK_AGAIN, useSeatedCongress } from '../utils/useSeatedCongress'
import { pendingZip, forgetZip } from '../services/lookupZip'
import ZipLookup from './ZipLookup'
import LookupStudy from './LookupStudy'
import RecordLink from './RecordLink'
import RepresentativeAddressForm from './RepresentativeAddressForm'
import SEO from './SEO'
import '../styles/MyPolitician.css'

const HOUSE_DIRECTORY = 'https://www.house.gov/representatives/find-your-representative'

export default function GuestRepresentativeLookup() {
  const { hash, key, search, state } = useLocation()
  const { user } = useAuth()
  const prefill = state?.zipLookup
  const [request, setRequest] = useState(() => {
    const saved = new URLSearchParams(search).get('resume') === 'zip' && pendingZip()
    return saved ? { zip: saved, resumed: true } : null
  })
  const zip = request?.zip || ''
  const [addressMode, setAddressMode] = useState(Boolean(prefill) || hash === '#street')
  const [form, setForm] = useState({
    street: '', city: prefill?.city || '', state: prefill?.state || '', zip: prefill?.zip || zip,
  })
  // The city and state a ZIP code filled in, until the reader changes them.
  const filled = useRef({ ...prefill })
  const [pending, setPending] = useState(Boolean(zip))
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const submitting = useRef(false)
  const left = useRef(false)
  const resultsHeading = useRef(null)
  const [addressKey] = useState(() => Math.random().toString(36).slice(2))
  const prompted = new URLSearchParams(search).get('from') === 'pilot-update'
  const validAddress = form.street.trim() && form.state && (form.city.trim() || /^\d{5}$/.test(form.zip.trim()))
  const showZip = !addressMode && (!result || (result.zipOnly && result.district != null))
  const canSubmit = validAddress || isAtLargeState(form.state) || isDelegateJurisdiction(form.state)

  // A lookup that ends after the reader left the page shows and counts nothing.
  useEffect(() => {
    left.current = false
    return () => { left.current = true }
  }, [])

  useEffect(() => {
    if (result) resultsHeading.current?.focus()
  }, [result])

  useEffect(() => {
    if (hash === '#street') setAddressMode(true)
    if (addressMode) document.getElementById('street')?.focus()
  }, [hash, key, addressMode])

  // The people it found are not in office any more once a new Congress begins.
  const congress = useSeatedCongress()
  const over = result && result.congress !== congress

  function showMatch(match, prompted) {
    setResult({ ...match, note: memberListNote(), congress: getSeatedCongress() })
    const type = seatFound(match.members, match.delegate)
    if (type) recordPilotMatch(type, prompted)
    countLookup(match.zipOnly ? 'zip' : 'address', type)
  }

  useEffect(() => {
    if (!request) return
    let cancelled = false
    async function resumeLookup() {
      try {
        const info = await getDistrictFromAddress(zip)
        if (cancelled) return
        if (!info?.state) {
          setError('Check your ZIP code or enter your street address.')
          countLookup('zip', null)
          return
        }
        const { state, city = '' } = info
        filled.current = { zip, city, state }
        setForm({ street: '', city, state, zip })
        const delegate = isDelegateJurisdiction(state)
        const district = delegate || isAtLargeState(state) ? '0' : null
        const members = (await findMembersForDistrict(state, district)).filter(member => member.bioguideId)
        if (!cancelled) showMatch({ state, district, delegate, members, zipOnly: true }, prompted)
      } catch {
        if (cancelled) return
        setError('We could not load your representatives. Please try again.')
        countLookupError('zip')
      } finally {
        if (!cancelled) {
          if (request.resumed) forgetZip()
          setPending(false)
        }
      }
    }
    resumeLookup()
    return () => { cancelled = true }
  }, [request, zip, prompted])

  async function handleSubmit(event) {
    event.preventDefault()
    if (pending || !canSubmit || submitting.current) return
    setAddressMode(true)
    submitting.current = true
    setPending(true)
    setError('')
    setResult(null)
    recordPilotStart()
    const address = Object.fromEntries(Object.entries(form).map(([key, value]) => [key, value.trim()]))

    try {
      const match = validAddress && await getCongressionalDistrict(address.street, address.city, address.state, address.zip)
      const state = match?.state ?? address.state
      const delegate = isDelegateJurisdiction(state)
      const statewide = delegate || isAtLargeState(state)
      const district = statewide ? '0' : match?.district ?? null
      const members = (await findMembersForDistrict(state, district)).filter(member => member.bioguideId)
      if (left.current) return
      showMatch({ state, district, delegate, members, address: address.street && match ? { ...address, state } : null }, prompted)
    } catch {
      if (left.current) return
      setError('We could not load your representatives. Please try again.')
      countLookupError('address')
    } finally {
      submitting.current = false
      setPending(false)
    }
  }

  function saveAddress() {
    if (user) saveUserAddress(result.address)
    else holdAddress(result.address, addressKey)
  }

  const entry = showZip ? (
    <ZipLookup initialZip={zip} pending={pending} error={error}
      onZip={value => {
        setError('')
        setResult(null)
        setPending(true)
        setRequest({ zip: value })
      }}
      onAddress={value => {
        // A territory's ZIP code says which place it is. The people, the city and the state that
        // came from a ZIP code of another place go. What the reader typed stays.
        const { zip: lookedUp, ...theirs } = filled.current
        const next = { ...form, zip: value }
        if (value && lookedUp && territoryForZip(value) !== territoryForZip(lookedUp)) {
          for (const field of Object.keys(theirs)) next[field] = ''
          filled.current = {}
          setResult(null)
        }
        setForm(next)
        setError('')
        setAddressMode(true)
      }}
    />
  ) : (
    <>
      {!result?.district && <div className="lookup-address-note">
        {result?.zipOnly && <h2>Your House Member</h2>}
        <p>{result?.zipOnly ? 'A ZIP code can cross House districts. Your street address finds the exact one.' : 'Enter your street address for an exact House district match.'}</p>
      </div>}
      <RepresentativeAddressForm
        formData={form}
        isLoading={pending}
        lockFields={pending}
        canSubmit={canSubmit}
        loadingLabel="Find my reps"
        error={error && <span role="alert">{error}</span>}
        onChange={event => {
          const { name, value } = event.target
          if (name !== 'zip') delete filled.current[name]
          setForm(current => ({ ...current, [name]: value }))
        }}
        onSubmit={handleSubmit}
      />
      <button type="button" className="btn-text" disabled={pending} onClick={() => {
        setError('')
        setResult(null)
        setRequest(null)
        setAddressMode(false)
      }}>Use a ZIP code</button>
    </>
  )

  const people = over ? (
    <section className="representatives-results"><p role="alert">{LOOK_AGAIN}</p></section>
  ) : result && (
    <section className="representatives-results" aria-labelledby="guest-lookup-results">
      <h2 id="guest-lookup-results" tabIndex={-1} ref={resultsHeading}>{result.zipOnly && !result.district ? 'Your Senators' : 'Your Representatives'}</h2>
      {result.district != null && !result.delegate && (
        <p className="results-subtitle">{result.state} · {result.district === '0' ? 'At-large district' : `District ${result.district}`}</p>
      )}
      {result.note && <p className="results-subtitle">{result.note}</p>}
      {!result.zipOnly && result.district == null && <p>We couldn’t match this address to a House district. Check the address or use the <a href={HOUSE_DIRECTORY}>official House lookup</a>.</p>}
      {result.district != null && !result.members.some(member => member.chamber === 'house') && (
        <p>We couldn’t find a current House member for this district. Check the <a href={HOUSE_DIRECTORY}>official House lookup</a>.</p>
      )}
      {result.members.length > 0 && (
        <ul className="guest-lookup-members">
          {result.members.map(member => (
            <li key={member.bioguideId}>
              <img src={congressImageUrl(member.bioguideId)} width="450" height="550" alt="" onError={(e) => handleMemberPhotoError(e, member.bioguideId, (img) => { img.style.visibility = 'hidden' })} />
              <span><b>{displayName(member.name)}</b> <small>{member.chamber === 'senate' ? 'Senator' : result.state === 'PR' ? 'Resident Commissioner' : result.delegate ? 'House delegate' : 'House representative'}</small></span>
              <RecordLink bioguideId={member.bioguideId} name={displayName(member.name)} onClick={recordPilotRecordClick} />
            </li>
          ))}
        </ul>
      )}
      {result.address && result.members.length > 0 && (
        <Link className="btn-text" to={user ? DEFAULT_SIGNED_IN_PATH : representativesSignupHref(addressKey)}
          onClick={saveAddress}>{user ? 'Save to My Representatives' : 'Create an account to save'}</Link>
      )}
    </section>
  )

  return (
    <div className="my-politician guest-lookup">
      <SEO noindex title="Find My Representative" path={GUEST_LOOKUP_PATH}
        description="Find your House member and senators and read their votes." />
      <div className="page-header sky">
        <h1>Find Your Representatives</h1>
      </div>

      <LookupStudy />

      {/* A ZIP shows its people first; the form below them finds the House member. */}
      {result?.zipOnly ? <>{people}{entry}</> : <>{entry}{pending && <p role="status">Finding your representatives…</p>}{people}</>}
    </div>
  )
}
