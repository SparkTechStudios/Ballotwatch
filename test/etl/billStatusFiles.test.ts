// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { committeeRoutings } from '../../etl/billRows'
import { billsIn, factsOf, fetchBillFile } from '../../etl/sources/billStatusFiles'
import { bill, govinfo, numbered, zipOf } from './billFiles'

const routing = (r: any) => [r.committee_code, r.subcommittee_code, r.referred_at, r.activity_type]
const cosponsor = (c: any) => [c.bioguide_id, c.cosponsored_at, c.withdrawn_at]

describe('one bill', () => {
  it('has its sponsor, cosponsors, committee and dates', () => {
    expect(factsOf(bill('ordinary'), 119, 'hr')).toEqual({
      id: '119-hr-3625',
      updated: Date.parse('2026-01-28T09:05:39Z'),
      title: 'To prohibit the allocation of funds to the National Endowment for Democracy.',
      introduced_at: '2025-05-29',
      policy_area: 'International Affairs',
      sponsor_bioguide_id: 'C001132',
      sponsor_name: 'Rep. Crane, Elijah [R-AZ-2]',
      sponsor_party: 'R',
      sponsor_state: 'AZ',
      legislative_stage: 'referred',
      cosponsors: [
        { bill_id: '119-hr-3625', bioguide_id: 'G000603', cosponsored_at: '2025-06-03', withdrawn_at: null },
        { bill_id: '119-hr-3625', bioguide_id: 'G000596', cosponsored_at: '2025-09-03', withdrawn_at: null },
        { bill_id: '119-hr-3625', bioguide_id: 'H001099', cosponsored_at: '2026-01-27', withdrawn_at: null },
      ],
      routings: [{
        bill_id: '119-hr-3625', committee_code: 'HSFA00', committee_name: 'Foreign Affairs Committee', subcommittee_code: null, subcommittee_name: null,
        chamber: 'House', referred_at: '2025-05-29', activity_type: 'referred_to',
      }],
      whole: true,
    })
  })

  it('is not whole when something of it is open, so that the API is asked too', () => {
    const without = (lost: string | RegExp, xml = bill('ordinary')) => factsOf(xml.replace(lost, ''), 119, 'hr').whole
    expect([without('nothing'), without('nothing', bill('committees'))]).toEqual([true, true])
    for (const lost of ['<fullName>Rep. Crane, Elijah [R-AZ-2]</fullName>', '<introducedDate>2025-05-29</introducedDate>', '<bioguideId>H001099</bioguideId>', /<sponsorshipDate>.*?<\/sponsorshipDate>/, '<name>Referred To</name>', '<name>Foreign Affairs Committee</name>']) {
      expect([lost, without(lost)]).toEqual([lost, false])
    }
    expect(without(/<policyArea>[^]*?<\/policyArea>/)).toBe(true)
    // A committee without a step, whose subcommittee held a hearing (S. 1136). Nothing is open when that can be seen.
    const named = (name: string) => factsOf(bill('ordinary').replace(/<activities>[^]*?<\/activities>/, '').replace('<systemCode>hsfa00</systemCode>', `<systemCode>hsfa00</systemCode><subcommittees><item><systemCode>hsfa05</systemCode><name>Europe Subcommittee</name><activities><item><name>${name}</name><date>2025-06-10T16:01:32Z</date></item></activities></item></subcommittees>`), 119, 'hr').whole
    expect([named('Hearings By (subcommittee)'), named('Referred to'), named('')]).toEqual([true, false, false])
  })

  it('keeps a cosponsor who withdrew, with the day', () => {
    const facts = factsOf(bill('withdrawn'), 119, 'sres')
    expect(facts.cosponsors.map(cosponsor)).toEqual([['H000273', '2026-07-13', '2026-07-14'], ['M001242', '2026-07-14', null], ['C001047', '2026-07-29', null]])
    // The words of the bill, not of the related bill that stands before them.
    expect(facts.title).toBe('A resolution supporting the goals and ideals of "Creutzfeldt-Jakob Disease (CJD) Awareness Day".')
  })

  // Senator Wicker is on S. 1383 twice in the published file.
  it('counts the last time when a member withdrew and signed on again', () => {
    const again = bill('withdrawn').replace('<bioguideId>C001047</bioguideId>', '<bioguideId>H000273</bioguideId>')
    expect(factsOf(again, 119, 'sres').cosponsors.map(cosponsor)).toEqual([['H000273', '2026-07-29', null], ['M001242', '2026-07-14', null]])
  })

  it('has a row for each committee and each subcommittee: when it got the bill, and what it did last', () => {
    expect(factsOf(bill('committees'), 119, 'hr').routings.map(routing)).toEqual([
      ['HSII00', null, '2025-06-11', 'markup'],
      ['HSII00', 'HSII10', '2025-12-04', 'discharged_from'],
      ['HSPW00', null, '2025-06-11', 'referred_to'],
      ['HSPW00', 'HSPW13', '2025-06-12', 'referred_to'],
      ['HSSY00', null, '2025-06-11', 'referred_to'],
      ['HSAG00', null, '2025-06-11', 'referred_to'],
    ])
  })

  it('may be a resolution, and may have no policy area yet', () => {
    expect(factsOf(bill('jointResolution'), 119, 'sjres')).toMatchObject({ id: '119-sjres-48', policy_area: 'Congress', sponsor_bioguide_id: 'M001243' })
    expect(factsOf(bill('noPolicyArea'), 119, 's')).toMatchObject({ id: '119-s-5957', policy_area: null, introduced_at: '2026-12-15' })
  })

  it('has the title Congress.gov shows, also when its own <title> is an older one', () => {
    expect(bill('oldTitle')).toContain('\n    <title>A bill to amend titles XI')
    expect(factsOf(bill('oldTitle'), 119, 's').title).toBe('Kidd’s Stuttering Act')
  })
})

describe('what a committee did', () => {
  const did = (...activities: [string | undefined, string | null][]) =>
    committeeRoutings('119-hr-1', [{ systemCode: 'hsii00', activities: activities.map(([name, date]) => ({ name, date })) }]).map(routing)[0]?.slice(2)

  it('is dated by the day in Washington', () => {
    expect(did(['Referred To', '2026-12-12T03:22:07Z'])).toEqual(['2026-12-11', 'referred_to'])
  })
  it('is what moved the bill last; a hearing says nothing about that', () => {
    expect(did(['Hearings By (full committee)', '2026-03-01T15:00:00Z'], ['Reported By', '2026-02-01T15:00:00Z'], ['Markup By', '2026-01-20T15:00:00Z'], ['Referred To', '2026-01-10T15:00:00Z']))
      .toEqual(['2026-01-10', 'reported_by'])
  })
  // H.R. 3426 in December 2025.
  it('is the referral when a committee gets back a bill it had let go', () => {
    expect(did(['Referred to', '2025-12-01T17:00:00Z'], ['Discharged from', '2025-11-19T17:00:00Z'], ['Referred to', '2025-06-13T17:00:00Z'])).toEqual(['2025-06-13', 'referred_to'])
  })
  // The Senate Small Business Committee and H.R. 3174, and some 230 others.
  it('is nothing when a committee only talked or wrote about the bill, because then it never had it', () => {
    expect(did(['Hearings By (full committee)', '2026-05-13T18:30:00Z'])).toBeUndefined()
    expect(did(['Unknown', '2025-12-10T22:24:21Z'], ['Bills of Interest - Exchange of Letters', null])).toBeUndefined()
  })
  // The Senate Homeland Security Committee and S. 1136, which had gone to the Judiciary Committee. And three others.
  it('is nothing for a committee that is only named because a subcommittee of it held a hearing', () => {
    const codes = (name?: string) => committeeRoutings('119-s-1136', [{
      systemCode: 'ssga00', activities: [], subcommittees: [{ systemCode: 'ssga22', activities: [{ name, date: '2025-06-10T16:01:32Z' }] }],
    }]).map((row) => row.subcommittee_code)
    expect(codes('Hearings By (subcommittee)')).toEqual([])
    expect(codes()).toEqual(['SSGA22'])
    expect(codes('Referred to')).toEqual([null, 'SSGA22'])
  })
  it('is open without a list of what it did', () => {
    expect(did()).toEqual([null, null])
  })
  it('is open after a step without a name', () => {
    expect(did([undefined, '2027-01-04T16:15:10Z'])).toEqual(['2027-01-04', null])
    expect(did([undefined, '2026-02-01T15:00:00Z'], ['Markup By', '2026-01-20T15:00:00Z'], ['Referred To', '2026-01-10T15:00:00Z'])).toEqual(['2026-01-10', null])
  })
  it('has an open day when a step without a name can be the referral, and that is another day', () => {
    expect(did(['Reported By', '2026-02-01T15:00:00Z'], [undefined, '2026-01-10T15:00:00Z'])).toEqual(['2026-01-10', 'reported_by'])
    expect(did(['Referred to', '2025-12-01T17:00:00Z'], ['Discharged from', '2025-11-19T17:00:00Z'], [undefined, '2025-06-13T17:00:00Z'])).toEqual([null, 'referred_to'])
    // S. 3044: the hearing was before the referral.
    expect(did([undefined, '2025-10-23T16:29:11Z'], ['Hearings By (full committee)', '2025-09-10T18:15:31Z'])).toEqual([null, null])
  })
  // The import before December 2026 took the first entry of the list, and had no row for a committee with subcommittees.
  it('is what the old import wrote, for a row that we do not have yet and whose list leaves something open', () => {
    const steps = (...all: [string | undefined, string | undefined][]) => all.map(([name, date]) => ({ name, date }))
    const guesses = (activities: any, ...subcommittees: any[]) =>
      committeeRoutings('119-s-3044', [{ systemCode: 'ssev00', activities, subcommittees: subcommittees.map((each, i) => ({ systemCode: `ssev0${i + 1}`, activities: each })) }])
        .map((row) => row.guess && [row.guess.referred_at, row.guess.activity_type])
    expect(guesses(steps([undefined, '2025-10-23T16:29:11Z'], ['Hearings By (full committee)', '2025-09-10T18:15:31Z']))).toEqual([['2025-10-23', 'referred_to']])
    expect(guesses(steps(['Referred To', undefined]))).toEqual([[null, 'referred_to']])
    expect(guesses(null)).toEqual([[null, 'referred_to']])
    const sent = steps(['Referred To', '2027-01-04T15:00:00Z'])
    expect(guesses(sent)).toEqual([undefined])
    expect(guesses(sent, sent, steps(['Referred to', undefined]), undefined)).toEqual([undefined, undefined, ['2027-01-04', 'referred_to'], ['2027-01-04', 'referred_to']])
    expect(guesses(steps([undefined, '2027-01-04T15:00:00Z']), sent)).toEqual([undefined, undefined])
  })
  it('begins with its first day when the committee wrote the bill itself', () => {
    expect(did(['Reported Original Measure', '2026-02-01T15:00:00Z'])).toEqual(['2026-02-01', 'reported_by'])
  })
})

describe('a file', () => {
  const read = (zip: Buffer, unreadable?: string[], congress = 119) => [...billsIn(zip, congress, 'hr', unreadable)].map((b) => b.id)
  const many = (n: number, xml = bill('ordinary')) => Array.from({ length: n }, (_, i) => numbered(xml, i + 1))

  it('hands out its bills one by one, and may be empty', () => {
    expect(read(zipOf(bill('ordinary'), bill('committees')))).toEqual(['119-hr-3625', '119-hr-3924'])
    expect(read(zipOf())).toEqual([])
  })

  it('is refused when it is cut off, damaged or no zip', () => {
    const zip = zipOf(bill('ordinary'), bill('committees'))
    expect(() => read(zip.subarray(0, zip.length - 30))).toThrow('the file is cut off, or no zip')
    expect(() => read(zip.subarray(0, 4000))).toThrow('the file is cut off, or no zip')
    expect(() => read(Buffer.from('<html>Service Unavailable</html>'))).toThrow('the file is cut off, or no zip')
    // Whole at the end, and with a hole in the middle.
    expect(() => read(Buffer.concat([zip.subarray(0, 1000), zip.subarray(1500)]))).toThrow('the list of what is in the zip is damaged')
    const wrongSum = Buffer.from(zip)
    wrongSum.writeUInt32LE(1, zip.indexOf('PK\x01\x02') + 16)
    expect(() => read(wrongSum)).toThrow('BILLSTATUS-1.xml is damaged')
  })

  it('is refused when it holds another Congress or another kind of bill', () => {
    expect(() => read(zipOf(bill('ordinary')), [], 120)).toThrow('it holds a bill of "119 hr", not of "120 hr"')
    expect(() => read(zipOf(bill('noPolicyArea')))).toThrow('it holds a bill of "119 s", not of "119 hr"')
  })

  it('goes on without a bill it cannot read, and stops when there are many', () => {
    // Its number, title and committees are there, and the rest is not.
    const cut = bill('committees').split('<textVersions>')[0]
    const unreadable: string[] = []
    expect(read(zipOf(cut, bill('ordinary')), unreadable)).toEqual(['119-hr-3625'])
    expect(unreadable).toEqual(['BILLSTATUS-1.xml: <bill> is never closed'])
    expect(() => read(zipOf(...Array(11).fill(cut)))).toThrow('more than 10 bills cannot be read, such as BILLSTATUS-1.xml')
    // Six in one file and five in the next are few in each.
    const both: string[] = []
    read(zipOf(...Array(6).fill(cut)), both)
    read(zipOf(...Array(5).fill(cut)), both)
    expect(both).toHaveLength(11)
  })

  it.each([['a cosponsor', '<sponsorshipDate>2025-06-03<', '<sponsorshipDate>2026-02-31<'], ['a committee', /<activities>(\s*)<item>(\s*)<name>Referred To<\/name>(\s*)<date>[^<]*/, '<activities>$1<item>$2<name>Referred To</name>$3<date>2026-02-31T10:00:00Z'], ['the bill', '<introducedDate>2025-05-29<', '<introducedDate>soon<'], ['its last change', /<(updateDate\w*)>2026-01-28T09:05:39Z</g, '<$1><']])('leaves out a bill whose date for %s does not exist', (_, was, is) => {
    const damaged = bill('ordinary').replace(was, is)
    expect(damaged).not.toBe(bill('ordinary'))
    const unreadable: string[] = []
    expect(read(zipOf(damaged, bill('committees')), unreadable)).toEqual(['119-hr-3924'])
    expect(unreadable).toHaveLength(1)
  })

  it('is refused when its bills lack what every bill has, because then its form has changed', () => {
    const renamed = bill('ordinary').replace(/sponsors>/g, 'sponsorship>')
    expect(read(zipOf(...many(10, renamed)))).toHaveLength(10)
    expect(() => read(zipOf(...many(11, renamed)))).toThrow('11 of 11 bills have no sponsor or no date')
  })
})

describe('fetching a file', () => {
  it('finds none before Congress has published one, and fails when the server does', async () => {
    const zip = zipOf(bill('ordinary'))
    expect(await fetchBillFile(119, 'hr', { fetchFile: govinfo({ '119-hr': zip }) })).toEqual(zip)
    expect(await fetchBillFile(120, 'hr', { fetchFile: govinfo({ '119-hr': zip }) })).toBeNull()
    const down = (async () => new Response('', { status: 503 })) as typeof fetch
    await expect(fetchBillFile(119, 'hr', { fetchFile: down, deadline: 0 })).rejects.toThrow('BILLSTATUS-119-hr.zip: HTTP 503')
  })
})
