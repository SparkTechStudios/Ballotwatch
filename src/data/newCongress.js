// The 120th Congress begins at noon Eastern on January 3, 2027. The home page's
// "new senators" section and the letter's list of senators read this, so
// neither goes stale on the day.
export const TERM_START = Date.parse('2027-01-03T17:00:00Z')
export const termStarted = () => Date.now() >= TERM_START

// 19 people won Senate seats they did not hold before the 2026 elections. Two
// of them, Sherrod Brown (Ohio) and Kevin Hern (Oklahoma), were already seated
// when the featured vote was held, so 17 seats change hands on the day.
const NEW_SENATORS = 17

export function newSenatorsCopy(now = Date.now()) {
  return now < TERM_START
    ? { title: `${NEW_SENATORS} New Senators Arrive`, body: 'The 120th Congress begins January 3, 2027.', link: 'See who’s joining' }
    : { title: `${NEW_SENATORS} New Senators`, body: 'The 120th Congress began January 3, 2027.', link: 'See who joined' }
}
