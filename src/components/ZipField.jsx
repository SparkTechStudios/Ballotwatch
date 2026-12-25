import { useId, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { CTA_LABEL, lookupHref } from '../config/cta'
import { recordPilotStart } from '../services/lookupPilot'
import { rememberZip } from '../services/lookupZip'

// The ZIP field on the sky. It checks the five digits, keeps them in this
// browser (never in a URL) and opens the lookup, which reads them back.
export default function ZipField() {
  const { user } = useAuth()
  const { search } = useLocation()
  const navigate = useNavigate()
  const [note, setNote] = useState('')
  const id = useId()

  function submit(event) {
    event.preventDefault()
    const input = event.currentTarget.elements.zip
    const zip = input.value.trim()
    if (!/^[0-9]{5}$/.test(zip)) {
      setNote('Enter a five-digit ZIP code.')
      input.focus()
      return
    }
    recordPilotStart()
    rememberZip(zip)
    navigate(lookupHref(user, search, { zip: true }))
  }

  return (
    <>
      <form className="zip-field" onSubmit={submit} noValidate>
        <label className="visually-hidden" htmlFor={id}>ZIP code</label>
        <input id={id} name="zip" inputMode="numeric" autoComplete="postal-code" maxLength={5} placeholder="ZIP code"
          aria-invalid={Boolean(note)} aria-describedby={`${id}-note`} onChange={() => setNote('')} />
        <button className="btn-primary" type="submit">{CTA_LABEL}</button>
      </form>
      <p className="zip-field-note" id={`${id}-note`} role="status">{note}</p>
    </>
  )
}
