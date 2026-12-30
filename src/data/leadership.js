import { getSeatedCongress } from '../../shared/congressCalendar.js'

// Leadership titles, keyed by Congress and bioguideId. Used by the Members
// Register to (a) show a leadership label on a member card and (b) power the
// "Leadership" filter chip. There's no leadership flag in the Congress.gov
// member feed, so this small curated map fills the gap. Update it when
// leadership changes; an entry that no longer matches a loaded member is simply
// ignored.
//
// A title belongs to one Congress. The page reads the list of the one that sits,
// so the next list takes over by itself at noon Eastern on January 3.
// The iPhone app has a copy: MembersLeadership in
// ios/BallotWatch/Features/Members/MembersData.swift.
const LEADERSHIP_TITLES = {
  119: {
    J000299: 'Speaker of the House',        // Mike Johnson (LA-4)
    S001176: 'House Majority Leader',       // Steve Scalise (LA-1)
    E000294: 'House Majority Whip',         // Tom Emmer (MN-6)
    J000294: 'House Minority Leader',       // Hakeem Jeffries (NY-8)
    C001101: 'House Minority Whip',         // Katherine Clark (MA-5)
    T000250: 'Senate Majority Leader',      // John Thune (SD)
    B001261: 'Senate Majority Whip',        // John Barrasso (WY)
    S000148: 'Senate Minority Leader',      // Chuck Schumer (NY)
    D000563: 'Senate Minority Whip',        // Dick Durbin (IL)
    G000386: 'President pro tempore',       // Chuck Grassley (IA)
  },
  // The parties chose these in November and December 2026. The House elects its
  // Speaker and the Senate its president pro tempore on January 3, 2027: add
  // both once they are elected, not before.
  120: {
    C001101: 'House Majority Leader',       // Katherine Clark (MA-5)
    A000371: 'House Majority Whip',         // Pete Aguilar (CA-33)
    J000289: 'House Minority Leader',       // Jim Jordan (OH-4)
    E000294: 'House Minority Whip',         // Tom Emmer (MN-6)
    S000148: 'Senate Majority Leader',      // Chuck Schumer (NY)
    S001194: 'Senate Majority Whip',        // Brian Schatz (HI)
    T000250: 'Senate Minority Leader',      // John Thune (SD)
    B001261: 'Senate Minority Whip',        // John Barrasso (WY)
  },
}

export function getLeadershipTitle(bioguideId, now = new Date()) {
  return LEADERSHIP_TITLES[getSeatedCongress(now)]?.[bioguideId] || null
}

export function isLeadership(bioguideId, now = new Date()) {
  return Boolean(getLeadershipTitle(bioguideId, now))
}

// False for a Congress nobody has made a list for yet: no "Leadership" chip then.
export function hasLeadership(now = new Date()) {
  return Boolean(LEADERSHIP_TITLES[getSeatedCongress(now)])
}

export default LEADERSHIP_TITLES
