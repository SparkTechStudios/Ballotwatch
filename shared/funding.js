// What the shutdown page knows about federal funding. Kept by hand, because no public feed says when a stopgap ends.
// scripts/check-funding.mjs runs every day and fails when this needs a new look.
//
// Sources: Congress.gov for the laws (H.R. 6500 and H.R. 1520), and the Senate Appropriations Committee's
// section-by-section summary of the second stopgap for March 19.
export const FUNDING = {
  fiscalYear: 2027,
  congress: 119,
  lastUpdated: '2026-12-25',
  // The newest spending law this page takes into account.
  latestLaw: '119-163',
  // The last day covered. Funding runs out when that day ends.
  deadlines: [
    {
      date: '2026-09-30',
      description: 'FY2026 funding ended. A stopgap signed September 2 (Public Law 119-103) kept the government open.',
    },
    {
      date: '2026-12-11',
      description: 'The first FY2027 stopgap ended. The law signed December 12 (Public Law 119-163) extended it, and funded the Legislative Branch, Military Construction and Veterans Affairs for the whole year.',
    },
    {
      date: '2027-03-19',
      description: 'The second FY2027 stopgap ends. It covers the 10 yearly spending bills that are not law yet.',
    },
    {
      date: '2027-09-30',
      description: 'End of FY2027. All funding for the year ends.',
    },
  ],
}

export const deadlineEnd = (date) => new Date(`${date}T23:59:59`)

/** The first deadline after the last update. Once it has passed, nobody has checked what happened next. */
export const nextDeadline = ({ deadlines, lastUpdated }) => deadlines.find((d) => d.date > lastUpdated) || null
