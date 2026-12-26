import { US_STATES } from '../services/district'
import { DELEGATE_JURISDICTIONS } from '../../shared/atLargeStates.js'
import { pasteZip } from '../utils/pasteZip'

const jurisdictions = [...US_STATES, ...DELEGATE_JURISDICTIONS]

export default function RepresentativeAddressForm({
  formData, isLoading, loadingLabel = 'Finding',
  lockFields = false, canSubmit = formData.street.trim() && formData.state, error, onChange, onSubmit, onReset,
}) {
  return (
    <div className="address-card">
      <form onSubmit={onSubmit} className="address-form">
        <div className="form-group full-width">
          <label htmlFor="street">Street address</label>
          <input
            disabled={lockFields}
            id="street"
            name="street"
            type="text"
            value={formData.street}
            onChange={onChange}
            placeholder="123 Main St"
            className="form-input field"
            autoComplete="address-line1"
          />
        </div>

        <div className="form-row">
          <div className="form-group">
            <label htmlFor="city">City</label>
            <input
              disabled={lockFields}
              id="city"
              name="city"
              type="text"
              value={formData.city}
              onChange={onChange}
              placeholder="City"
              className="form-input field"
              autoComplete="address-level2"
            />
          </div>

          <div className="form-group small">
            <label htmlFor="state">State</label>
            <select
              disabled={lockFields}
              id="state"
              name="state"
              value={formData.state}
              onChange={onChange}
              className="form-input field"
              autoComplete="address-level1"
            >
              <option value="">State</option>
              {jurisdictions.map(s => (
                <option key={s.abbr} value={s.abbr}>{s.abbr}</option>
              ))}
            </select>
          </div>

          <div className="form-group small">
            <label htmlFor="zip">ZIP code</label>
            <input
              disabled={lockFields}
              id="zip"
              name="zip"
              type="text"
              value={formData.zip}
              onChange={onChange}
              onPaste={(event) => pasteZip(event, (zip) => onChange({ target: { name: 'zip', value: zip } }))}
              placeholder="12345"
              className="form-input field"
              maxLength={5}
              autoComplete="postal-code"
            />
          </div>
        </div>

        {error && <div className="error-message">{error}</div>}

        <div className="form-actions">
          <button type="submit" className="btn-primary" disabled={isLoading || !canSubmit}>
            {isLoading ? loadingLabel : 'Find my reps'}
          </button>
          {onReset && (
            <button type="button" className="btn-outline" onClick={onReset}>
              Clear
            </button>
          )}
        </div>
      </form>
    </div>
  )
}
