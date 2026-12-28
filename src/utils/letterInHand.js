// A letter that a visitor has begun on the landing page (LetterStarter.jsx). Signing in, here or in another tab, takes that page away,
// and the letter goes on under My reps. It is in the memory of this tab only, and goes when the account ends (useReaderTurn.js).
let letter = null
export const keepLetter = (begun) => { letter = begun }
export const letterInHand = () => letter
export const dropLetter = () => { letter = null }
