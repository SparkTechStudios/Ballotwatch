import { useState, useEffect } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { isFavorite, toggleFavorite } from '../services/userService'
import { resolveMemberImageUrl, handleMemberPhotoError } from '../utils/memberImage'
import RecordLink from './RecordLink'
import { displayName as readingName } from '../utils/tellYourRepDraft'
import { memberPath } from '../../shared/memberSlug.js'
import { recordSeatTitle, seatOf, seatPlace } from '../../shared/memberRecord.js'
import '../styles/PoliticianCard.css'
import { InfoDot } from './Term'

function PoliticianCard({ politician, showFavorite = false, onFavoriteChange }) {
  const navigate = useNavigate()
  const owner = useAuth().user?.id
  const [favorited, setFavorited] = useState(false)

  useEffect(() => {
    if (showFavorite && politician.bioguideId) {
      setFavorited(isFavorite(politician.bioguideId, owner))
    }
  }, [politician.bioguideId, showFavorite, owner])

  const getPartyAbbr = (party) => {
    if (party === 'Democrat' || party === 'Democratic') return 'D'
    if (party === 'Republican') return 'R'
    if (party === 'Independent') return 'I'
    return party?.charAt(0) || '?'
  }

  const displayName = readingName(politician.name) || `${politician.firstName || ''} ${politician.lastName || ''}`.trim()
  const bioguideId = politician.bioguideId || politician.bioguide_id
  // High-res unitedstates portrait, with the congress.gov thumbnail as an
  // onError fallback (see handleMemberPhotoError).
  const imageUrl = politician.imageUrl || resolveMemberImageUrl(bioguideId)

  // A favorite carries `service` (shared/memberService.js): it may have been
  // saved years ago. The members a lookup finds all serve.
  const { service } = politician
  const { chamber, state, district } = service ? seatOf(politician, service) : politician
  const title = recordSeatTitle({ chamber, state, service }) || (chamber === 'senate' ? 'U.S. Senate' : 'U.S. House')
  const partyAbbr = getPartyAbbr(politician.party || politician.partyName || '')
  const partyClass = partyAbbr === 'D' ? 'dem' : partyAbbr === 'R' ? 'rep' : 'ind'

  const handleClick = () => {
    if (bioguideId) {
      navigate(memberPath(bioguideId, displayName))
    }
  }

  const handleFavoriteClick = (e) => {
    e.stopPropagation()
    const newStatus = toggleFavorite(politician, owner)
    setFavorited(newStatus)
    if (onFavoriteChange) {
      onFavoriteChange(newStatus)
    }
  }

  return (
    <div className="politician-card" onClick={handleClick}>
      <div className="card-content">
        <div className="card-photo">
          {imageUrl ? (
            <img
              src={imageUrl}
              alt={displayName}
              onError={(e) => handleMemberPhotoError(e, bioguideId, (el) => {
                el.style.display = 'none'
                el.nextSibling.style.display = 'flex'
              })}
            />
          ) : null}
          <div
            className="photo-placeholder"
            style={{
              display: imageUrl ? 'none' : 'flex',
            }}
          >
            <span>{displayName.split(' ').map(n => n[0]).join('').slice(0, 2)}</span>
          </div>
        </div>

        <div className="card-info">
          {/* The whole card opens the profile for a mouse; the name is the link for everybody else. */}
          <h3 className="card-name">
            {bioguideId ? <Link to={memberPath(bioguideId, displayName)} onClick={(e) => e.stopPropagation()}>{displayName}</Link> : displayName}
          </h3>
          <p className="card-role">{title}</p>
          <p className="card-location">{seatPlace({ chamber, state, district })}</p>
          <RecordLink bioguideId={bioguideId} name={displayName} className="card-record-link" />
        </div>

        <div className="card-actions">
          <div
            className={`card-party ${partyClass}`}
            title={partyAbbr === 'D' ? 'Democrat' : partyAbbr === 'R' ? 'Republican' : partyAbbr === 'I' ? 'Independent' : partyAbbr}
          >
            {partyAbbr}
          </div>
          <InfoDot id="party" />

          {showFavorite && (
            <button
              className={`favorite-btn btn-icon ${favorited ? 'active' : ''}`}
              onClick={handleFavoriteClick}
              type="button"
              aria-label={favorited ? 'Remove from favorites' : 'Add to favorites'}
              aria-pressed={favorited}
              title={favorited ? 'Remove from favorites' : 'Add to favorites'}
            >
              <svg viewBox="0 0 24 24" fill={favorited ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="2">
                <polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2" />
              </svg>
            </button>
          )}
        </div>
      </div>
    </div>
  )
}

export default PoliticianCard
