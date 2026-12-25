import { useEffect, useState } from 'react'
import { TERM_START } from '../data/newCongress'

// True once the 120th Congress has begun. A page left open over the moment
// updates itself: a timer for the moment, and a check when the tab is shown
// again (timers sleep with the computer, and cannot be longer than 24 days).
const LONGEST = 2 ** 31 - 1

export function useTermStarted() {
  const [started, setStarted] = useState(() => Date.now() >= TERM_START)
  useEffect(() => {
    if (started) return undefined
    const check = () => { if (Date.now() >= TERM_START) setStarted(true) }
    const timer = setTimeout(check, Math.min(TERM_START - Date.now(), LONGEST))
    document.addEventListener('visibilitychange', check)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', check) }
  }, [started])
  return started
}
