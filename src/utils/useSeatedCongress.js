import { useEffect, useState } from 'react'
import { congressEnds, getSeatedCongress } from '../../shared/congressCalendar.js'

// Timers cannot be longer than 24 days.
const LONGEST = 2 ** 31 - 1

// The Congress whose members sit now. It changes at noon Eastern on January 3
// of an odd year, also on a page that is open then: there is a timer for the
// moment, and a check when the tab is shown again (timers sleep with the
// computer).
export function useSeatedCongress() {
  const [congress, setCongress] = useState(() => getSeatedCongress())
  useEffect(() => {
    let timer
    const check = () => {
      clearTimeout(timer)
      const seated = getSeatedCongress()
      if (seated !== congress) setCongress(seated)
      else timer = setTimeout(check, Math.min(Math.max(100, congressEnds(congress) - Date.now()), LONGEST))
    }
    check()
    document.addEventListener('visibilitychange', check)
    return () => { clearTimeout(timer); document.removeEventListener('visibilitychange', check) }
  }, [congress])
  return congress
}

/** What a lookup says instead of the people it found before that moment. */
export const LOOK_AGAIN = 'A new Congress has begun. Look again to see who represents you now.'
