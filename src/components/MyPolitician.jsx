import { useState, useEffect, useRef } from 'react'
import { Link, useLocation } from 'react-router-dom'
import LetterStarter from './LetterStarter'
import PoliticianCard from './PoliticianCard'
import RepresentativeAddressForm from './RepresentativeAddressForm'
import SEO from './SEO'
import { YourMessages } from './YouWrote'
import { useAuth } from '../context/AuthContext'
import { lookupHref } from '../config/cta'
import { FEATURED_VOTE } from '../data/featuredVote'
import { isAtLargeState, isDelegateJurisdiction, territoryForZip } from '../../shared/atLargeStates.js'
import {
  getHouseRepForDistrict,
  getSenatorsForState,
  getCongressionalDistrict,
  memberListNote
} from '../services/district'
import { getServices } from '../services/memberTerms'
import {
  saveUserAddress,
  getUserAddress,
  clearUserAddress,
  getFavorites,
  saveRepresentatives,
  getRepresentatives,
  isSame
} from '../services/userService'
import { countLookup, countLookupError } from '../services/lookupCount'
import { LOOK_AGAIN, useSeatedCongress } from '../utils/useSeatedCongress'
import '../styles/MyPolitician.css'
import Term from './Term'

export default function MyPolitician() {
  const owner = useAuth().user?.id
  const { hash, key, search, state } = useLocation()
  const savedAddress = getUserAddress(owner)

  const [formData, setFormData] = useState({
    street: savedAddress?.street || '',
    city: savedAddress?.city || '',
    state: savedAddress?.state || '',
    zip: savedAddress?.zip || ''
  })
  const [houseRep, setHouseRep] = useState(null)
  const [senators, setSenators] = useState([])
  const [loadingHouse, setLoadingHouse] = useState(false)
  const [loadingSenators, setLoadingSenators] = useState(false)
  const [error, setError] = useState(null)
  const [hasSearched, setHasSearched] = useState(!!savedAddress?.state)
  const [place, setPlace] = useState(null) // the address looked up, in the state it lies in
  const [favorites, setFavorites] = useState([])
  const [services, setServices] = useState(new Map()) // which favorites still serve
  // The newest lookup. Clearing the address or leaving the page ends the one
  // that is running: it shows nothing and is not counted.
  const lookup = useRef(0)
  const asked = useRef(null) // the address of the newest lookup
  const congress = useSeatedCongress()
  const lookedUpIn = useRef(congress)
  const change = useRef(null)

  // "Change address" in the account panel opens the form, also a second time.
  useEffect(() => {
    if (hash === '#address' && change.current) change.current.open = true
  }, [hash, key])

  useEffect(() => {
    setFavorites(getFavorites(owner))
  }, [owner])

  useEffect(() => {
    if (!favorites.length) return undefined
    let ended = false
    getServices(favorites.map((fav) => fav.bioguideId)).then((found) => { if (!ended) setServices(found) })
    return () => { ended = true }
  }, [favorites, congress])

  // The people it found are not in office any more once a new Congress begins.
  useEffect(() => {
    if (lookedUpIn.current === congress) return
    lookedUpIn.current = congress
    if (!houseRep && !senators.length) return
    setHouseRep(null)
    setSenators([])
    setError(LOOK_AGAIN)
  }, [congress, houseRep, senators])

  useEffect(() => {
    if (savedAddress?.street && savedAddress?.state) {
      // Whoever only opened the site (Home.jsx) has not asked for a lookup, also
      // when they come back to that page or load it again: the seat that the
      // last one found is enough, and the address stays here.
      findRepresentatives(savedAddress, state?.arrived ? getRepresentatives(congress, owner) : null)
    }
    return () => { lookup.current += 1 }
  }, [])

  // Another tab can clear the address, or look up a different one. This page
  // goes along: at once with "Clear", and else when that tab has found somebody.
  useEffect(() => {
    const follow = () => {
      const saved = getUserAddress(owner)
      if (isSame(saved, asked.current)) return
      if (!saved) return beginAgain()
      const found = getRepresentatives(lookedUpIn.current, owner)
      if (!found) return
      setFormData({ street: saved.street || '', city: saved.city || '', state: saved.state || '', zip: saved.zip || '' })
      findRepresentatives(saved, found)
    }
    window.addEventListener('storage', follow)
    return () => window.removeEventListener('storage', follow)
  }, [owner])

  const refreshFavorites = () => {
    setFavorites(getFavorites(owner))
  }

  const handleChange = (e) => {
    setFormData(prev => ({ ...prev, [e.target.name]: e.target.value }))
  }

  // `known`: the seat of this address from an earlier lookup. With it nobody
  // is asked where the address lies, and it is not counted as a lookup.
  const findRepresentatives = async (addressData, known) => {
    const data = addressData || formData
    const by = addressData ? 'saved' : 'address'
    if (!data.street || !data.state) {
      setError('Enter your street address and select a state.')
      return
    }

    asked.current = data
    const mine = lookup.current += 1
    const ended = () => lookup.current !== mine

    setLoadingHouse(true)
    setLoadingSenators(true)
    setError(null)
    setHasSearched(true)
    setPlace(null)
    setHouseRep(null)
    setSenators([])

    try {
      // Opening the page only reads the saved address: writing it back could
      // undo a newer one that another tab is saving.
      if (!addressData) saveUserAddress(data, owner)
      const stateAbbr = data.state

      const districtInfo = known || await getCongressionalDistrict(
        data.street, data.city, stateAbbr, data.zip
      )
      if (ended()) return

      let resolvedState = stateAbbr
      let resolvedDistrict = null

      if (districtInfo?.district) {
        resolvedState = districtInfo.state
        resolvedDistrict = districtInfo.district
      } else {
        // Montana has two districts since 2023; see shared/atLargeStates.js.
        // The Census misses many streets in the territories: there the ZIP code
        // settles it, when it says the same as the address.
        if (isAtLargeState(stateAbbr) || territoryForZip(data.zip) === stateAbbr) {
          resolvedDistrict = '0'
        } else {
          // Can't determine district: just load senators
          resolvedDistrict = null
          setLoadingHouse(false)
          setError(`We couldn't determine your House district from your address. Visit house.gov/representatives/find-your-representative to find your district number.`)
        }
      }

      setPlace({ ...data, state: resolvedState })
      let found = null
      let failed = false
      const people = []

      // Fetch House rep and Senators in parallel
      const housePromise = resolvedDistrict !== null
        ? getHouseRepForDistrict(resolvedState, resolvedDistrict)
            .then(rep => {
              if (ended()) return
              setHouseRep(rep)
              if (rep) people.push(rep)
              setLoadingHouse(false)
              if (rep) found = isDelegateJurisdiction(resolvedState) ? 'delegate' : 'house'
            })
            .catch(err => {
              if (ended()) return
              failed = true
              console.error('[MyPolitician] Error fetching House rep:', err)
              setLoadingHouse(false)
            })
        : Promise.resolve()

      const senatePromise = getSenatorsForState(resolvedState)
        .then(sens => {
          if (ended()) return
          setSenators(sens)
          people.push(...sens)
          setLoadingSenators(false)
          if (sens.length) found ??= 'senate'
        })
        .catch(err => {
          if (ended()) return
          failed = true
          console.error('[MyPolitician] Error fetching Senators:', err)
          setLoadingSenators(false)
        })

      await Promise.all([housePromise, senatePromise])
      if (ended()) return
      if (!found && failed) {
        setError('We could not load your representatives. Please try again.')
        if (!known) countLookupError(by)
        return
      }
      if (!found && resolvedDistrict !== null && !memberListNote()) setError('We found nobody in office for this address. The seat can be empty right now.')
      if (!known) countLookup(by, found)
      // Also without a lookup: somebody else can hold the seat by now.
      if (!failed) saveRepresentatives({ people, congress, state: resolvedState, district: resolvedDistrict }, data, owner)

    } catch (err) {
      if (ended()) return
      if (!known) countLookupError(by)
      console.error('[MyPolitician] Error:', err)
      setError('We could not load your representatives. Please try again.')
      setLoadingHouse(false)
      setLoadingSenators(false)
    }
  }

  const handleSubmit = (e) => {
    e.preventDefault()
    // "Change address" closes over a lookup, not over what is missing in it.
    if (formData.street && formData.state) e.currentTarget.closest('details')?.removeAttribute('open')
    findRepresentatives()
  }

  const beginAgain = () => {
    lookup.current += 1
    asked.current = null
    setLoadingHouse(false)
    setLoadingSenators(false)
    setFormData({ street: '', city: '', state: '', zip: '' })
    setPlace(null)
    setHouseRep(null)
    setSenators([])
    setHasSearched(false)
    setError(null)
  }

  const handleReset = () => {
    clearUserAddress(owner)
    beginAgain()
  }

  const isLoading = loadingHouse || loadingSenators
  const note = hasSearched && !isLoading ? memberListNote() : ''
  const hasResults = place && (houseRep || senators.length > 0 || note)
  // The District of Columbia and the territories send a delegate and no senators.
  const hasSenators = !isDelegateJurisdiction(place?.state)
  // The people come first. The form is the page only until it has somebody to
  // show, or when there is something to put right in it.
  const about = place || formData
  const showPeople = isLoading || Boolean(hasResults)
  const form = (
    <RepresentativeAddressForm
      formData={formData}
      isLoading={isLoading}
      error={error}
      onChange={handleChange}
      onSubmit={handleSubmit}
      onReset={hasSearched ? handleReset : undefined}
    />
  )

  // The visitors' lookup, which takes a ZIP code alone and saves nothing unasked.
  const anotherPlace = <Link className="another-place" to={lookupHref(search)}>Look up a ZIP code or another address</Link>

  return (
    <div className="my-politician">
      <SEO
        title="Find My Representative"
        description="Look up your U.S. senators and house representative by address. Find out who represents you in Congress."
        path="/my-representative"
      />
      {showPeople ? (
        <>
          <div className="page-header">
            <h1>Your Representatives</h1>
            <p>Representing {about.street}{about.city ? `, ${about.city}` : ''}, {about.state} {about.zip}</p>
            {note && <p>{note}</p>}
          </div>
          <div className="address-line">
            <details className="address-change" id="address" ref={change} open={Boolean(error) || hash === '#address'}>
              <summary>Change address</summary>
              {form}
            </details>
            {anotherPlace}
          </div>
        </>
      ) : (
        <>
          <div className="page-header">
            <h1>Find Your Representatives</h1>
            <p>Enter your address to find the people who represent you in <span style={{ whiteSpace: 'nowrap' }}><Term id="congress">Congress</Term>:</span> one House representative for your area and two senators for your state, or one delegate in the District of Columbia and the territories.</p>
          </div>
          {form}
          {anotherPlace}
        </>
      )}

      {loadingHouse && !houseRep && senators.length === 0 && (
        <div className="loading-container rep-grid" role="status" aria-label="Finding your representatives">
          {[1, 2, 3].map((n) => <span key={n} className="rep-skeleton skeleton" />)}
        </div>
      )}

      {hasResults && (
        <div className="representatives-results">
          {houseRep && (
            <div className="rep-section">
              <h3><Term id="house">House of Representatives</Term></h3>
              <div className="rep-grid">
                <PoliticianCard politician={houseRep} showFavorite onFavoriteChange={refreshFavorites} />
              </div>
            </div>
          )}

          {hasSenators && (senators.length > 0 || !note) && <div className="rep-section">
            <h3><Term id="senate">U.S. Senate</Term></h3>
            {loadingSenators ? (
              <div className="senators-loading">
                <div className="loading-spinner small"></div>
                <p>Loading senators. This can take a minute.</p>
              </div>
            ) : senators.length > 0 ? (
              <div className="rep-grid">
                {senators.map(senator => (
                  <PoliticianCard key={senator.bioguideId} politician={senator} showFavorite onFavoriteChange={refreshFavorites} />
                ))}
              </div>
            ) : !loadingHouse && (
              <p className="no-senators-message">No senators found for your state. Check the address above and search again.</p>
            )}
          </div>}
        </div>
      )}

      {hasSenators && loadingSenators && houseRep && (
        <div className="senators-loading-standalone">
          <div className="loading-spinner small"></div>
          <p>Loading senators. This can take a minute.</p>
        </div>
      )}

      {favorites.length > 0 && (
        <div className="favorites-section">
          <h2>Your Favorites</h2>
          <div className="rep-grid">
            {favorites.map(fav => (
              <PoliticianCard
                key={fav.bioguideId}
                politician={{ ...fav, service: services.get(fav.bioguideId) ?? { status: 'unknown' } }}
                showFavorite
                onFavoriteChange={refreshFavorites}
              />
            ))}
          </div>
        </div>
      )}

      <YourMessages />

      {/* There during a lookup too: somebody may be writing. */}
      <section className="reps-write" aria-labelledby="reps-write-h">
        <h2 id="reps-write-h">Write To A Senator</h2>
        <p>About the {FEATURED_VOTE.chamber} vote of {FEATURED_VOTE.date}: <Link to={FEATURED_VOTE.path}>{FEATURED_VOTE.title}</Link>. BallotWatch starts the message. You make it yours.</p>
        <LetterStarter first={senators.map((senator) => senator.bioguideId)} />
      </section>
    </div>
  )
}
