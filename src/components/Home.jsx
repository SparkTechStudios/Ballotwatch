import { Navigate, useLocation } from 'react-router-dom'
import { GateLoading } from './AccessGate'
import { useAuth } from '../context/AuthContext'
import { DEFAULT_SIGNED_IN_PATH, GUEST_LOOKUP_PATH } from '../config/access'
import { lookupPilotInvite } from '../services/lookupPilot'

/**
 * The site's own address, for somebody who is signed in: on to the platform
 * (founder, December 27, 2026: "It's supposed to be a separate portal"). The
 * rest of the address goes along, because a campaign can be in it. An
 * invitation to the lookup study leads to the lookup that can accept it. Until
 * the stored session is read nobody goes anywhere: when it is over, this is the
 * landing page after all.
 */
export default function Home() {
  const { user } = useAuth()
  const { search, hash } = useLocation()
  if (!user) return <GateLoading />
  const pathname = lookupPilotInvite(search) ? GUEST_LOOKUP_PATH : DEFAULT_SIGNED_IN_PATH
  // `arrived`: they opened the site and asked for no lookup (MyPolitician.jsx).
  return <Navigate to={{ pathname, search, hash }} state={{ arrived: true }} replace />
}
