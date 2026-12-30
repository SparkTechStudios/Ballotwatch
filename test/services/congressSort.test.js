import axios from 'axios'
import { expect, it } from 'vitest'
import { LAST_UPDATED_FIRST } from '../../src/services/apiProxy'

// Regression: "updateDate+desc" went out as "updateDate%2Bdesc". Congress.gov
// answers that without an error and in another order (December 25, 2026).
it('reaches Congress.gov as sort=updateDate+desc', () => {
  expect(axios.getUri({ url: '/bill/119', params: { sort: LAST_UPDATED_FIRST } })).toBe('/bill/119?sort=updateDate+desc')
})
