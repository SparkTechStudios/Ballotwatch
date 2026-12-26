import { Fragment } from 'react'
import { useSeatedCongress } from '../utils/useSeatedCongress'

// Members, their offices and their districts change with the Congress, at noon
// Eastern on January 3 of an odd year. What is in here starts again then,
// whatever it had read or had open, so no page names yesterday's people.
export default function EachCongress({ children }) {
  return <Fragment key={useSeatedCongress()}>{children}</Fragment>
}
