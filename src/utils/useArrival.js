import { useEffect, useRef } from 'react'
import { useLocation, useNavigationType } from 'react-router-dom'

// The desks and moments of the chamber open over it, so nothing moves among them.
// /chamber itself is where the menu leads.
const inChamber = (path) => /^\/chamber(\/(?!methodology)|$)/i.test(path)
const overChamber = (path) => /^\/chamber\/./i.test(path) && inChamber(path)

/**
 * A link leads to the top of the page it names, or to the part after the #;
 * left alone, the browser keeps the place where the reader was on the last page.
 * That goes for a link to the same page too.
 * Back and forward are the browser's own. The focus goes along, so a keyboard
 * goes on from there, unless the page has put it somewhere itself.
 */
export function useArrival(page) {
  const { pathname, hash, key } = useLocation()
  const type = useNavigationType()
  const last = useRef(pathname)
  useEffect(() => {
    const from = last.current
    last.current = pathname
    if (type === 'POP') return
    const part = hash && document.getElementById(hash.slice(1))
    // At once: the smooth scrolling of App.css is for a move within a page.
    if (part) part.scrollIntoView?.({ behavior: 'instant' })
    else if (inChamber(from) && overChamber(pathname)) return
    else window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    if (page.current.contains(document.activeElement) && !part) return
    const target = part || page.current
    if (!target.matches('a[href], button, input, [tabindex]')) target.tabIndex = -1
    target.focus({ preventScroll: true })
  }, [pathname, hash, key, type, page])
}
