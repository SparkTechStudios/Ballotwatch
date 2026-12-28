import { useLayoutEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { forgetZip } from '../services/lookupZip'
import { dropLetter } from './letterInHand'
import { isSigningIn } from './usePlatform'

/**
 * Counts how often an account has ended while the site was open: its owner
 * signed out, here or in another tab, or somebody else signed in. The page is
 * keyed by it (App.jsx) and starts anew, so nothing that was typed or found for
 * one account, or is still on its way, is there for the next. Its address is
 * opened anew too: an open menu closes, and the part after the #, which opened
 * something for the last account, is gone.
 *
 * Signing in ends nothing: a visitor's letter goes on. And the sign-in pages
 * are where accounts change: starting /auth/callback anew would use its link
 * up a second time.
 */
export function useReaderTurn() {
  const id = useAuth().user?.id ?? null
  const { pathname, search } = useLocation()
  const navigate = useNavigate()
  const last = useRef(id)
  const [turn, setTurn] = useState(0)
  // Before anything is painted for the next one.
  useLayoutEffect(() => {
    const ended = last.current && last.current !== id
    last.current = id
    if (!ended) return
    forgetZip()
    dropLetter()
    if (isSigningIn(pathname)) return
    navigate({ pathname, search }, { replace: true })
    setTurn((count) => count + 1)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id])
  return turn
}
