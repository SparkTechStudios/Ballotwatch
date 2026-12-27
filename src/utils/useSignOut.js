import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'

// Leave the page first: signing out on a gated page would otherwise bounce the
// reader to /auth while the session clears.
export function useSignOut() {
  const navigate = useNavigate()
  const { signOut } = useAuth()
  return async () => {
    navigate('/')
    // Dark is chosen in the account sheet; signed out there is no control to undo it.
    document.documentElement.removeAttribute('data-theme')
    try { localStorage.removeItem('bw-theme') } catch { /* storage unavailable */ }
    try { await signOut() } catch { /* the session is cleared either way */ }
  }
}
