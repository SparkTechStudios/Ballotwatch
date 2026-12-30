import { Fragment } from 'react'
import { useSeatedCongress } from '../utils/useSeatedCongress'

// Members, their offices and their districts change with the Congress, at noon
// Eastern on January 3 of an odd year. A page in here starts again then, so it
// names nobody from before. Only for pages that hold nothing the reader typed
// and count nothing when they open; the others follow useSeatedCongress.
export default function EachCongress({ children }) {
  return <Fragment key={useSeatedCongress()}>{children}</Fragment>
}
