import { useState } from 'react'
import { useAuth } from '../context/AuthContext'
import { forgetZip } from '../services/lookupZip'

/**
 * Counts how often an account has ended while the site was open: its owner
 * signed out, here or in another tab, or somebody else signed in. The page is
 * keyed by it (App.jsx) and starts anew, so nothing that was typed or found for
 * one account, or is still on its way, is there for the next. Signing in ends
 * nothing: a visitor's letter goes on.
 */
export function useReaderTurn() {
  const id = useAuth().user?.id ?? null
  const [turn, setTurn] = useState({ id, count: 0 })
  if (turn.id === id) return turn.count
  if (turn.id) forgetZip()
  const next = { id, count: turn.count + (turn.id ? 1 : 0) }
  setTurn(next)
  return next.count
}
