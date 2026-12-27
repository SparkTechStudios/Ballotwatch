import { Navigate, useLocation } from 'react-router-dom'
import { GateLoading } from './AccessGate'
import { useAuth } from '../context/AuthContext'
import { DEFAULT_SIGNED_IN_PATH } from '../config/access'

/**
 * The site's own address, for somebody who is signed in: on to the platform
 * (founder, December 27, 2026: "It's supposed to be a separate portal"). The
 * rest of the address goes along, because a campaign can be in it. Until the
 * stored session is read nobody goes anywhere: when it is over, this is the
 * landing page after all.
 */
export default function Home() {
  const { user } = useAuth()
  const { search, hash } = useLocation()
  return user ? <Navigate to={{ pathname: DEFAULT_SIGNED_IN_PATH, search, hash }} replace /> : <GateLoading />
}
