import { useEffect, useRef, useState } from 'react'
import { TERMS_UPDATED, TermsText, termsLede } from './TermsPage'
import { PRIVACY_UPDATED, PrivacyText, privacyLede } from './PrivacyPage'
import '../styles/AgreeToTerms.css'

// Before an account is made, its reader sees the actual terms and the actual
// privacy notice, gets to the end with one button, and then agrees (founder,
// 2026-12-17: "Actually show it, have them click a scroll to bottom button and
// then agree."). The iPhone app does the same (AgreeSheet.swift). `onClose` is for
// closing it without agreeing.
function AgreeToTerms({ onAgree, onClose }) {
  const sheet = useRef(null)
  const text = useRef(null)
  const agreed = useRef(false)
  const [atEnd, setAtEnd] = useState(false)

  useEffect(() => {
    // Like the department sheets (GovernmentPage.jsx): no close() on cleanup,
    // because closing fires onClose. Leaving the page removes the sheet.
    if (typeof sheet.current.showModal !== 'function') sheet.current.setAttribute('open', '')
    else if (!sheet.current.open) sheet.current.showModal()
  }, [])

  // The browser gives keyboard focus back to the form when it closes a dialog.
  const closed = () => { if (!agreed.current) onClose() }
  const close = () => (typeof sheet.current.close === 'function' ? sheet.current.close() : closed())

  const onScroll = () => {
    const { scrollHeight, scrollTop, clientHeight } = text.current
    if (scrollHeight - scrollTop - clientHeight < 8) setAtEnd(true)
  }

  // One button in one place, so keyboard focus stays on it. The second click of
  // a double click on "Scroll to bottom" is not an answer.
  const next = (e) => {
    if (e.detail > 1) return
    if (atEnd) { agreed.current = true; close(); onAgree(); return }
    const still = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    text.current.scrollTo({ top: text.current.scrollHeight, behavior: still ? 'auto' : 'smooth' })
  }

  // A link in the text opens beside the sign-up, which keeps what was typed.
  const openBeside = (e) => {
    const link = e.target.closest('a[href]')
    if (!link) return
    e.preventDefault()
    e.stopPropagation()
    window.open(link.href, '_blank', 'noopener')
  }

  return (
    <dialog
      ref={sheet}
      className="bw info-page agree-sheet"
      aria-label="Terms of use and privacy notice"
      onClose={closed}
      // A press on the dimmed page behind the sheet closes it.
      onClick={(e) => { if (e.target === sheet.current) close() }}
    >
      <div className="agree-text" ref={text} onScroll={onScroll} onClickCapture={openBeside} tabIndex={0} role="group" aria-label="The full text">
        <h2>Terms Of Use</h2>
        <p>{termsLede}</p>
        <p className="ip-muted">Last updated: {TERMS_UPDATED}</p>
        <TermsText H="h3" />
        <h2 className="agree-next">Privacy Notice</h2>
        <p>{privacyLede}</p>
        <p className="ip-muted">Last updated: {PRIVACY_UPDATED}</p>
        <PrivacyText H="h3" />
      </div>
      <div className="agree-actions">
        <button type="button" className="btn-outline" onClick={close}>Cancel</button>
        <button type="button" className="btn-primary" onClick={next}>{atEnd ? 'Agree' : 'Scroll to bottom'}</button>
      </div>
    </dialog>
  )
}

export default AgreeToTerms
