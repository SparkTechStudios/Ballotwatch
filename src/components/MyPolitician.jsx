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
  saveSeat,
  getLastLookup,
  getSeat,
  isSame
} from '../services/userService'
import { countLookup, countLookupError } from '../services/lookupCount'
import { LOOK_AGAIN, useSeatedCongress } from '../utils/useSeatedCongress'
import { getSeatedCongress } from '../../shared/congressCalendar.js'
import '../styles/MyPolitician.css'
import Term from './Term'

// The state and district that an address lies in; the district is null when nobody can tell.
async function districtOf({ street, city, state, zip }) {
  const found = await getCongressionalDistrict(street, city, state, zip)
  if (found?.district) return { state: found.state, district: found.district }
  // Montana has two districts since 2023; see shared/atLargeStates.js.
  // The Census misses many streets in the territories: there the ZIP code
  // settles it, when it says the same as the address.
  return { state, district: isAtLargeState(state) || territoryForZip(zip) === state ? '0' : null }
}

export default function MyPolitician() {
  const owner = useAuth().user?.id
  const { hash, key, search, state } = useLocation()
  // "Change address" (AccountSheet.jsx). It is in the address itself, so it counts in a new tab too.
  const isEditing = hash === '#address'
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
  const about = useRef(savedAddress) // the saved address that this page is about
  const seat = useRef(null) // the seat whose people it shows
  const asking = useRef(false) // whether the Census is looking for it
  const congress = useSeatedCongress()
  const lookedUpIn = useRef(congress)
  const change = useRef(null)

  // It opens the form, also a second time.
  useEffect(() => {
    if (isEditing && change.current) change.current.open = true
  }, [isEditing, key])

  // A message stands in the form, and submitting it closed the form.
  useEffect(() => {
    if (error && change.current) change.current.open = true
  }, [error])

  useEffect(() => {
    setFavorites(getFavorites(owner))
  }, [owner])

  useEffect(() => {
    if (!favorites.length) return undefined
    let ended = false
    getServices(favorites.map((fav) => fav.bioguideId)).then((found) => { if (!ended) setServices(found) })
    return () => { ended = true }
  }, [favorites, congress])

  // The people it found are not in office any more once a new Congress begins,
  // and the district can have other lines. That ends a lookup too.
  const isLoading = loadingHouse || loadingSenators
  useEffect(() => {
    if (lookedUpIn.current === congress) return
    lookedUpIn.current = congress
    if (!isLoading && !place) return
    forget()
    setError(LOOK_AGAIN)
  }, [congress, isLoading, place])

  useEffect(() => {
    if (savedAddress?.street && savedAddress?.state) {
      // Whoever only opened the site (Home.jsx) has not asked for a lookup, also
      // when they come back to that page or load it again: the seat that the
      // last one found is enough, and the address stays here. Whoever wants to
      // change the address has not asked for one either.
      const known = state?.arrived || isEditing ? getSeat(congress, owner) : null
      if (known || !isEditing) findRepresentatives(savedAddress, known)
    }
    return () => { lookup.current += 1 }
  }, [])

  // Another tab can clear the address, save a different one, or look the same
  // one up again. This page goes along at once.
  useEffect(() => {
    const follow = () => {
      const saved = getUserAddress(owner)
      if (!isSame(saved, about.current)) beginAgain(saved)
      const kept = getLastLookup(lookedUpIn.current, owner)
      // That it found no district matters only to a page that shows somebody.
      const isNew = kept && (seat.current ? kept.state !== seat.current.state || kept.district !== seat.current.district : kept.district !== null)
      // While this page asks the Census itself, saveSeat says which answer is newer.
      if (isNew && !asking.current) findRepresentatives(saved, kept)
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

    forget()
    about.current = data
    asking.current = !known
    const mine = lookup.current
    const asked = Date.now()
    // Also when a new Congress began and this page has not heard of it yet.
    const ended = () => lookup.current !== mine || getSeatedCongress() !== lookedUpIn.current

    setLoadingHouse(true)
    setLoadingSenators(true)
    setError(null)
    setHasSearched(true)

    try {
      // Opening the page only reads the saved address: writing it back could
      // undo a newer one that another tab is saving.
      if (!addressData) saveUserAddress(data, owner)
      const own = known || await districtOf(data)
      if (ended()) return
      asking.current = false
      // Another tab can have asked later and know better.
      const { state: resolvedState, district: resolvedDistrict } = seat.current =
        known || saveSeat({ ...own, congress: lookedUpIn.current, asked }, data, owner)
      if (resolvedDistrict === null) {
        // Can't determine district: just load senators
        setLoadingHouse(false)
        setError(`We couldn't determine your House district from your address. Visit house.gov/representatives/find-your-representative to find your district number.`)
      }

      setPlace({ ...data, state: resolvedState })
      let found = null
      let failed = false

      // Fetch House rep and Senators in parallel
      const housePromise = resolvedDistrict !== null
        ? getHouseRepForDistrict(resolvedState, resolvedDistrict)
            .then(rep => {
              if (ended()) return
              setHouseRep(rep)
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

    } catch (err) {
      if (ended()) return
      asking.current = false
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

  // Nobody is shown, and a lookup that is running shows nobody any more.
  const forget = () => {
    lookup.current += 1
    seat.current = null
    asking.current = false
    setLoadingHouse(false)
    setLoadingSenators(false)
    setPlace(null)
    setHouseRep(null)
    setSenators([])
  }

  // Nobody has been looked up for this address on this page, or there is none.
  const beginAgain = (address) => {
    forget()
    about.current = address
    setFormData({ street: address?.street || '', city: address?.city || '', state: address?.state || '', zip: address?.zip || '' })
    setHasSearched(Boolean(address?.state))
    setError(null)
  }

  const handleReset = () => {
    clearUserAddress(owner)
    beginAgain(null)
  }

  const note = hasSearched && !isLoading ? memberListNote() : ''
  const hasResults = place && (houseRep || senators.length > 0 || note)
  // The District of Columbia and the territories send a delegate and no senators.
  const hasSenators = !isDelegateJurisdiction(place?.state)
  // The people come first. The form is the page only until it has somebody to
  // show, or when there is something to put right in it.
  const where = place || formData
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
            <p>Representing {where.street}{where.city ? `, ${where.city}` : ''}, {where.state} {where.zip}</p>
            {note && <p>{note}</p>}
          </div>
          <div className="address-line">
            <details className="address-change" id="address" ref={change} open={Boolean(error) || isEditing}>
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
        <LetterStarter first={isLoading ? undefined : senators.map((senator) => senator.bioguideId)} />
      </section>
    </div>
  )
}
