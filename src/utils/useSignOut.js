import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { LEAVING } from './usePlatform'

// Leave the page first: signing out on a gated page would otherwise bounce the
// reader to /auth while the session clears.
export function useSignOut() {
  const navigate = useNavigate()
  const { signOut } = useAuth()
  return async () => {
    navigate('/', { state: LEAVING })
    // Dark is chosen in the account panel; signed out there is no control to undo it.
    document.documentElement.removeAttribute('data-theme')
    try { localStorage.removeItem('bw-theme') } catch { /* storage unavailable */ }
    try { await signOut() } catch { /* the session is cleared either way */ }
  }
}
