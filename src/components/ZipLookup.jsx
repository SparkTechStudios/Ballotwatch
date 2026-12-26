import { useState } from 'react'
import { CTA_LABEL } from '../config/cta'
import { recordPilotStart } from '../services/lookupPilot'
import { pasteZip } from '../utils/pasteZip'

export default function ZipLookup({ onZip, onAddress, pending, error, initialZip }) {
  const [invalid, setInvalid] = useState(false)

  function submit(event) {
    event.preventDefault()
    if (pending) return
    const input = event.currentTarget.elements.zip
    const zip = input.value.trim()
    if (!/^[0-9]{5}$/.test(zip)) {
      setInvalid(true)
      input.focus()
      return
    }
    recordPilotStart()
    onZip(zip)
  }

  return (
    <form className="address-form zip-entry" onSubmit={submit}>
      <div className="form-group">
        <label htmlFor="zip">ZIP code</label>
        <input className="form-input field" id="zip" name="zip" inputMode="numeric" maxLength={5}
          placeholder="12345" autoComplete="postal-code" defaultValue={initialZip} disabled={pending} aria-invalid={invalid}
          onChange={() => setInvalid(false)}
          onPaste={(event) => pasteZip(event, (zip) => { event.currentTarget.value = zip; setInvalid(!zip) })} />
      </div>
      {(invalid || error) && <div className="error-message" role="alert">
        {invalid ? 'Enter a five-digit ZIP code.' : error}
      </div>}
      <button className="btn-primary" type="submit" disabled={pending}>{CTA_LABEL}</button>
      <button className="btn-text" type="button" disabled={pending} onClick={event => onAddress(event.currentTarget.form.elements.zip.value.trim())}>Use a street address</button>
    </form>
  )
}
