// Value: protects=the official result of every vote on the site; fails_when=the import drops it, reads another session's list as this one's,
//   or writes votes that did not change; why_new=the result used to be worked out from the count; seam=the two chambers' lists and the database client;
//   no_claim=the live lists themselves
import { afterEach, describe, expect, it, vi } from 'vitest'

const { warn } = vi.hoisted(() => ({ warn: vi.fn() }))
vi.mock('../../etl/utils.js', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  sleep: () => Promise.resolve(),
  logger: { info: () => {}, warn, error: () => {}, debug: () => {} },
}))
const { extractRecentVotes } = await import('../../etl/extractHouseVotes.js')
const { saveOfficialResults, saveSenateWords } = await import('../../etl/load.js')

afterEach(() => { vi.unstubAllGlobals(); warn.mockReset() })

describe('reading the official results', () => {
  const vote = (roll: number, day: string, result: string) => `<vote><vote_number>${String(roll).padStart(5, '0')}</vote_number><vote_date>${day}</vote_date><question>On the Amendment <measure>S.Amdt. ${roll}</measure></question><result>${result}</result><title>An amendment</title></vote>`
  const enBloc = '<vote><vote_number>00003</vote_number><vote_date>07-Feb</vote_date><en_bloc><matter><result>Confirmed</result></matter><matter><result>Confirmed</result></matter></en_bloc></vote>'
  const list = (session: number, ...votes: string[]) => `<vote_summary><congress>119</congress><session>${session}</session><votes>${votes.join('')}</votes></vote_summary>`

  it('takes them from both chambers\' lists, also outside the days being loaded, and never from another session\'s', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL) => {
      const url = String(input)
      const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } })
      if (url.includes('/house-vote/119')) return json({ houseRollCallVotes: [
        { congress: 119, sessionNumber: 1, rollCallNumber: 2, startDate: '2025-01-03T12:00:00Z', result: 'Elected Speaker Name' },
        { congress: 119, sessionNumber: 2, rollCallNumber: 383, startDate: '2026-03-21T12:00:00Z', result: 'Agreed to' },
      ] })
      if (url.includes('/member')) return json({ members: [] })
      // senate.gov answers for a list that does not exist yet with the newest one it has.
      if (url.includes('vote_menu_')) return new Response(list(1, vote(1, '09-Jan', 'Agreed to'), vote(2, '20-Jan', 'Rejected'), enBloc))
      return new Response('', { status: 404 })
    }))
    const report = { skippedForTime: 0, cutShort: [], officialResults: new Map<string, string>(), senateWords: new Map<string, { question: string; description: string }>() }
    const config = { congressApiKey: 'k', supabaseUrl: 'u', supabaseServiceKey: 's', daysBack: 7, maxVotesPerRun: 10, dryRun: true }
    await extractRecentVotes(config as never, new Date('2026-06-01T06:00:00Z'), undefined, report)
    expect(Object.fromEntries(report.officialResults)).toEqual({
      'house-119-1-2': 'Elected Speaker Name', 'house-119-2-383': 'Agreed to',
      'senate-119-1-1': 'Agreed to', 'senate-119-1-2': 'Rejected', 'senate-119-1-3': 'Confirmed',
    })
    expect(Object.fromEntries(report.senateWords)).toEqual({
      'senate-119-1-1': { question: 'On the Amendment S.Amdt. 1', description: 'An amendment' },
      'senate-119-1-2': { question: 'On the Amendment S.Amdt. 2', description: 'An amendment' },
      'senate-119-1-3': { question: '', description: '' },
    })
  })
})

describe('saving them', () => {
  // stored: roll_calls as saved in the database, id -> official_result.
  function client(stored: Record<string, string | null>, failing: { read?: string; save?: string } = {}, questions: Record<string, string> = {}) {
    const saved: unknown[] = []
    return {
      saved,
      from: () => ({
        select: () => ({ in: async (_: string, ids: string[]) => (failing.read
          ? { data: null, error: { message: failing.read } }
          : { data: ids.filter((id) => id in stored).map((id) => ({ id, question: questions[id] ?? 'On Passage', official_result: stored[id] })), error: null }) }),
        update: (values: unknown) => ({ in: async (_: string, ids: string[]) => {
          if (failing.save) return { count: null, error: { message: failing.save } }
          saved.push([values, ids])
          return { count: ids.length, error: null }
        } }),
      }),
    }
  }
  const save = (db: unknown, results: Record<string, string>) => saveOfficialResults(db as never, new Map(Object.entries(results)))

  it('fills what is missing, follows a correction, and leaves the rest and votes we do not hold alone', async () => {
    const db = client({ 'senate-119-1-1': null, 'senate-119-1-2': 'Rejected', 'senate-119-1-3': 'Agreed to', 'house-119-1-3': null })
    const out = await save(db, { 'senate-119-1-1': 'Agreed to', 'senate-119-1-2': 'Rejected', 'senate-119-1-3': 'Rejected', 'house-119-1-3': 'Agreed to', 'house-119-1-4': 'Passed' })
    expect(db.saved).toEqual([[{ official_result: 'Agreed to' }, ['senate-119-1-1', 'house-119-1-3']], [{ official_result: 'Rejected' }, ['senate-119-1-3']]])
    expect(out).toEqual({ count: 3, errors: [] })
    expect(warn).not.toHaveBeenCalled()
  })

  it('says so when a word is new, once: the night it is saved', async () => {
    await save(client({ 'senate-119-1-1': null }), { 'senate-119-1-1': 'Postponed' })
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/^Official result "Postponed" \(senate-119-1-1\) is not in SUCCEEDED or FAILED/)]])
    await save(client({ 'senate-119-1-1': 'Postponed' }), { 'senate-119-1-1': 'Postponed' })
    expect(warn).toHaveBeenCalledTimes(1)
  })

  // What Congress.gov's list says of every election of the Speaker, also where nobody was elected.
  it('expects "Elected Speaker Name" on an election of the Speaker, and warns about it on any other vote', async () => {
    const word = 'Elected Speaker Name'
    const election = { 'house-119-1-2': 'Election of the Speaker' }
    const db = client({ 'house-119-1-2': null }, {}, election)
    expect(await save(db, { 'house-119-1-2': word })).toEqual({ count: 1, errors: [] })
    expect(db.saved).toEqual([[{ official_result: word }, ['house-119-1-2']]])
    expect(warn).not.toHaveBeenCalled()
    await save(client({ 'house-119-1-2': null, 'house-119-1-3': null }, {}, election), { 'house-119-1-2': word, 'house-119-1-3': word })
    expect(warn.mock.calls).toEqual([[expect.stringMatching(/^Official result "Elected Speaker Name" \(house-119-1-3\) is not in/)]])
  })

  it('reports what it could not read or save', async () => {
    expect((await save(client({}, { read: 'down' }), { 'house-119-1-3': 'Passed' })).errors).toEqual(['Official results: reading roll calls: down'])
    expect((await save(client({ 'house-119-1-3': null }, { save: 'denied' }), { 'house-119-1-3': 'Passed' })).errors).toEqual(['Official results: saving "Passed": denied'])
  })
})

describe('saving what the Senate voted on', () => {
  const words = new Map([
    ['senate-119-2-246', { question: 'On the Amendment S.Amdt. 6758', description: 'Paul Amdt. No. 6758; To improve the bill.' }],
    ['senate-119-2-251', { question: 'On the Motion to Proceed', description: 'Medicare & Medicaid' }],
    ['senate-119-2-252', { question: 'On the Nomination', description: '' }],
    ['senate-119-2-253', { question: 'On the Nomination', description: 'Not loaded yet' }],
  ])
  function client(rows: Array<{ id: string; question: string | null; description: string | null }>, failing: { read?: string; save?: string } = {}) {
    return {
      rows,
      from: () => ({
        select: () => ({ in: async (_: string, ids: string[]) => (failing.read ? { data: null, error: { message: failing.read } } : { data: rows.filter((row) => ids.includes(row.id)).map((row) => ({ ...row })), error: null }) }),
        update: (values: object) => ({ eq: async (_: string, id: string) => {
          if (failing.save) return { error: { message: failing.save } }
          Object.assign(rows.find((row) => row.id === id)!, values)
          return { error: null }
        } }),
      }),
    }
  }
  const stored = () => [
    { id: 'senate-119-2-246', question: null, description: 'Paul Amdt. No. 6758; To improve the bill.' },
    { id: 'senate-119-2-251', question: 'On the Motion to Proceed', description: 'Medicare &amp; Medicaid' },
    { id: 'senate-119-2-252', question: 'On the Nomination', description: 'Somebody, to be a judge' },
  ]

  // A tag without its number, or without anything, is a gap in the list.
  it('never puts the beginning of a text in the place of the whole, not even for a vote that is loaded again', async () => {
    const db = client([{ id: 'senate-119-2-246', question: 'On the Amendment S.Amdt. 6758', description: 'Paul Amdt. No. 6758; To improve the bill.' }])
    const loading = new Map([['senate-119-2-246', { id: 'senate-119-2-246', question: 'On the Amendment', description: null }], ['senate-119-2-247', { id: 'senate-119-2-247', question: 'On the Amendment', description: null }]])
    const gaps = new Map([...loading.keys()].map((id) => [id, { question: 'On the Amendment', description: '' }]))
    expect(await saveSenateWords(db as never, gaps, loading as never)).toEqual({ count: 0, errors: [] })
    expect(loading.get('senate-119-2-246')).toEqual(db.rows[0])
    // Nothing better is known of a new vote.
    expect(loading.get('senate-119-2-247')!.question).toBe('On the Amendment')
  })

  it('fills the question of a vote loaded earlier, corrects a text, and forgets nothing', async () => {
    const db = client(stored())
    expect(await saveSenateWords(db as never, words)).toEqual({ count: 2, errors: [] })
    expect(db.rows).toEqual([
      { id: 'senate-119-2-246', question: 'On the Amendment S.Amdt. 6758', description: 'Paul Amdt. No. 6758; To improve the bill.' },
      { id: 'senate-119-2-251', question: 'On the Motion to Proceed', description: 'Medicare & Medicaid' },
      { id: 'senate-119-2-252', question: 'On the Nomination', description: 'Somebody, to be a judge' },
    ])
    expect(await saveSenateWords(db as never, words)).toEqual({ count: 0, errors: [] })
  })

  it('stores no more of a text than the loader of votes does, once', async () => {
    const long = new Map([['senate-119-2-246', { question: 'On the Amendment S.Amdt. 6758', description: 'x'.repeat(5000) }]])
    const db = client(stored().slice(0, 1))
    expect(await saveSenateWords(db as never, long)).toEqual({ count: 1, errors: [] })
    expect(db.rows[0].description).toBe('x'.repeat(4000))
    expect(await saveSenateWords(db as never, long)).toEqual({ count: 0, errors: [] })
  })

  it('reports what it could not read or save, and then leaves the words of the votes being loaded to the next run', async () => {
    const loading = new Map([['senate-119-2-246', { id: 'senate-119-2-246', question: 'On the Amendment', description: 'x' }], ['house-119-2-1', { id: 'house-119-2-1', question: 'On Passage', description: 'y' }]])
    expect((await saveSenateWords(client(stored(), { read: 'down' }) as never, words, loading as never)).errors).toEqual(['Senate votes: reading roll calls: down'])
    expect([...loading.values()]).toEqual([{ id: 'senate-119-2-246', question: null, description: null }, { id: 'house-119-2-1', question: 'On Passage', description: 'y' }])
    expect((await saveSenateWords(client(stored(), { save: 'denied' }) as never, words)).errors).toEqual(['Senate votes: saving senate-119-2-246: denied', 'Senate votes: saving senate-119-2-251: denied'])
  })
})
