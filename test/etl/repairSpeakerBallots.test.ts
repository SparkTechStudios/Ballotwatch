// @vitest-environment node
// Value: protects=the one-off write to 434 votes and as many totals: the approved roll call only, whole or not at all, and nothing when anything is off;
//   fails_when=half a ballot can be stored, a correct row or another member's totals move, or a second run writes;
//   why_new=etl/repairSpeakerBallots.ts is new; seam=the real supabase-js client on a real Postgres (speakerDatabase.ts), and a stand-in for clerk.house.gov
import { createClient } from '@supabase/supabase-js'
import type { PGlite } from '@electric-sql/pglite'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { clerkXmlUrl, parseClerkBallot } from '../../etl/clerkBallot'
import { parseArgs, repairSpeakerBallot } from '../../etl/repairSpeakerBallots'
import { DATABASE_START, MIGRATION, openDatabase, postgrest, query, resetTables, type Sent } from './speakerDatabase'

const ID = 'house-119-1-2'
const ANSWERS: Array<[string, string]> = [
  ['A000001', 'Johnson (LA)'], ['A000002', 'Jeffries'], ['A000003', 'Johnson (LA)'], ['A000004', 'Emmer'], ['A000005', 'Johnson (LA)'], ['A000006', 'Johnson (LA)'], ['A000007', 'Not Voting'], ['A000008', 'Present'],
]
const NAMED = ANSWERS.slice(0, 6).map(([id]) => id)
const count = (answers: Array<[string, string]>) => {
  const out: Record<string, number> = { Present: 0, 'Not Voting': 0 }
  for (const [, a] of answers) out[a] = (out[a] ?? 0) + 1
  return out
}
function clerk(answers = ANSWERS, { totals = Object.entries(count(answers)) as Array<[string, number | string]>, roll = 2, session = '1st', question = 'Election of the Speaker' } = {}) {
  return `<?xml version="1.0"?><rollcall-vote><vote-metadata><congress>119</congress><session>${session}</session><rollcall-num>${roll}</rollcall-num><vote-question>${question}</vote-question><vote-result>Jeffries</vote-result>
    <vote-totals>${totals.map(([c, n]) => `<totals-by-candidate><candidate>${c}</candidate><candidate-total>${n}</candidate-total></totals-by-candidate>`).join('')}</vote-totals></vote-metadata>
    <vote-data>${answers.map(([id, a]) => `<recorded-vote><legislator name-id="${id}" party="R" state="TX" role="legislator">Name</legislator><vote>${a}</vote></recorded-vote>`).join('\n')}</vote-data></rollcall-vote>`
}

describe('the Clerk\'s record', () => {
  it('is found by year and roll number, for the House only', () => {
    expect(clerkXmlUrl(ID)).toBe('https://clerk.house.gov/evs/2025/roll002.xml')
    expect(clerkXmlUrl('house-118-1-521')).toBe('https://clerk.house.gov/evs/2023/roll521.xml')
    expect(clerkXmlUrl('senate-119-1-2')).toBeNull()
  })

  it('is read by member, with entities decoded', () => {
    const ballot = parseClerkBallot(clerk([['A000001', 'O&#39;Neill'], ['A000002', 'Smith &amp; Co'], ['A000003', 'Present']]), ID)
    expect([...ballot.answers.values()]).toEqual([{ position: 'Candidate', candidate: "O'Neill" }, { position: 'Candidate', candidate: 'Smith & Co' }, { position: 'Present', candidate: null }])
  })

  const right = Object.entries(count(ANSWERS))
  it.each([
    ['another roll call', clerk(ANSWERS, { roll: 3 }), /another vote/],
    ['another session', clerk(ANSWERS, { session: '2nd' }), /another vote/],
    ['another question', clerk(ANSWERS, { question: 'On Passage' }), /not an election of the Speaker/],
    ['totals that do not add up', clerk(ANSWERS, { totals: right.map(([c, n]) => [c, c === 'Johnson (LA)' ? 5 : n]) }), /Johnson \(LA\): total 5, listed 4/],
    // The last one would win, and 4 is what the list adds up to.
    ['a candidate named twice in the totals', clerk(ANSWERS, { totals: [['Johnson (LA)', 214], ...right] }), /totals name "Johnson \(LA\)" twice/],
    ['a total that is not a number', clerk(ANSWERS, { totals: right.map(([c, n]) => [c, c === 'Emmer' ? '' : n]) }), /a line that cannot be read \("Emmer", ""\)/],
    ['a member without an answer', clerk([...ANSWERS, ['A000009', '']], { totals: right }), /A000009 has no answer/],
    ['a member listed twice', clerk([...ANSWERS, ['A000001', 'Jeffries']]), /A000001 is in the Clerk's list twice/],
    ['an empty list', clerk([]), /does not add up/],
  ])('is refused for %s', (_name, xml, message) => {
    expect(() => parseClerkBallot(xml, ID)).toThrow(message)
  })
})

describe('the command line', () => {
  it('changes only the approved roll call, and only when it is named', () => {
    expect(parseArgs([])).toEqual({ mode: 'dry', rollCallId: ID })
    expect(parseArgs(['--execute', ID])).toEqual({ mode: 'execute', rollCallId: ID })
    expect(parseArgs(['--execute'])).toEqual({ error: expect.stringContaining('--execute needs the roll call') })
    expect(parseArgs(['--execute', 'house-118-1-15'])).toEqual({ error: expect.stringContaining('REFUSED: only house-119-1-2 is approved') })
    expect(parseArgs(['--execute', 'house-118-1-15', '--also-approved'])).toEqual({ mode: 'execute', rollCallId: 'house-118-1-15' })
    expect(parseArgs(['house-118-1-15'])).toEqual({ mode: 'dry', rollCallId: 'house-118-1-15' })
    expect(parseArgs(['--official', ID])).toEqual({ mode: 'official', rollCallId: ID })
  })

  it.each([[['--exectue', ID]], [['--execute', ID, 'house-118-1-15']], [['--execute', '--official', ID]], [['--execute', 'senate-119-1-2']], [['all']]])('does not guess: %j', (argv) => {
    expect(parseArgs(argv)).toEqual({ error: expect.any(String) })
  })
})

describe('the run', () => {
  let db: PGlite
  let sent: Sent[]
  beforeAll(async () => { db = await openDatabase() }, DATABASE_START)
  afterAll(() => db.close())
  beforeEach(async () => {
    sent = []
    await resetTables(db)
    await db.exec(MIGRATION)
    const everyone = [...ANSWERS.map(([id]) => id), 'A000009']
    await db.exec(`
      INSERT INTO politicians (id, name, chamber, state, party) VALUES ${everyone.map((id) => `('${id}', 'Member', 'house', 'TX', 'R')`).join(', ')};
      INSERT INTO bills VALUES ('119-hr-1', 'A bill');
      INSERT INTO roll_calls (id, question) VALUES ('${ID}', 'Election of the Speaker'), ('house-119-1-3', 'On Passage'), ('house-119-2-9', 'On the Speaker''s ruling, election of no one');
      INSERT INTO votes (politician_id, roll_call_id, position, bill_id, voted_at, source_url) VALUES
        ${ANSWERS.map(([id, a]) => `('${id}', '${ID}', '${a === 'Present' ? a : 'Not Voting'}', '119-hr-1', '2025-01-03', 'https://clerk.house.gov/${id}')`).join(', ')},
        ${everyone.map((id, i) => `('${id}', 'house-119-1-3', '${['Yea', 'Nay', 'Not Voting'][i % 3]}', NULL, '2025-01-04', 'u')`).join(', ')},
        ('A000001', 'senate-119-2-7', 'Not Voting', NULL, '2026-01-04', 'u'), ('A000002', 'house-118-2-7', 'Not Voting', NULL, '2024-01-04', 'u');
      INSERT INTO member_stats (politician_id, congress, total_votes, yea_count, nay_count, present_count, not_voting_count, party_loyalty_pct, updated_at)
        SELECT v.politician_id, split_part(v.roll_call_id, '-', 2)::int, count(*), count(*) FILTER (WHERE position = 'Yea'), count(*) FILTER (WHERE position = 'Nay'), count(*) FILTER (WHERE position = 'Present'),
          count(*) FILTER (WHERE position = 'Not Voting'), 88, '2026-12-01' FROM votes v GROUP BY 1, 2;`)
  })

  const tables = async () => ({
    votes: await query(db, 'SELECT * FROM votes ORDER BY id'),
    totals: await query(db, 'SELECT * FROM member_stats ORDER BY politician_id, congress'),
  })
  const answers = async () => (await query(db, `SELECT coalesce(candidate, position) AS a FROM votes WHERE roll_call_id = '${ID}' ORDER BY id`)).map((r) => r.a)
  const run = async (execute: boolean, { xml = clerk(), status = 200, rollCallId = ID } = {}) => {
    const log: string[] = []
    sent.length = 0
    const client = createClient('https://x.supabase.co', 'k', { auth: { autoRefreshToken: false, persistSession: false }, global: { fetch: postgrest(db, sent) } })
    const code = await repairSpeakerBallot({ client, rollCallId, execute, log: (l) => log.push(l), fetcher: vi.fn(async () => new Response(xml, { status })) as never })
    return { code, text: log.join('\n'), writes: sent.filter((s) => s.method !== 'GET') }
  }

  it('is a dry run unless told otherwise: the plan in full, and no writes', async () => {
    const before = await tables()
    const { code, text, writes } = await run(false)
    expect(code).toBe(0)
    expect(text).toMatch(/Johnson \(LA\)\s+4\n\s+Emmer\s+1\n\s+Jeffries\s+1\n\s+Present\s+1\n\s+Not Voting\s+1\n\s+result:\s+Johnson \(LA\) elected/)
    expect(text).toContain('8, 2 right already, 6 to correct')
    expect(text).toContain('totals, Congress 119: 8 members, 6 with one missed vote too many')
    expect(text).toMatch(/missed votes\s+10 -> 4\n/)
    expect(text).toContain('Dry run: 6 votes and 6 members\' totals would change. Nothing was written.')
    expect(text).toContain('--execute house-119-1-2')
    expect(writes).toEqual([])
    expect(await tables()).toEqual(before)
  })

  it('saves the whole ballot in one statement, then turns one missed vote of each of those members into a vote cast. A second run writes nothing', async () => {
    const before = await tables()
    const { code, text, writes } = await run(true)
    expect(text).toContain('read back, all 8 rows equal the Clerk\'s list (Johnson (LA) 4, Emmer 1, Jeffries 1)')
    expect(text).toContain('BACKUP, votes that were "Not Voting" (id): [1,2,3,4,5,6]')
    expect(code).toBe(0)
    expect(writes.map((w) => [w.table, w.rows.length])).toEqual([['votes', 8], ['member_stats', 6]])

    const after = await tables()
    expect(await answers()).toEqual(ANSWERS.map(([, a]) => a))
    // Same rows: id, bill, date and source stay. Other roll calls are untouched.
    expect(after.votes.map(({ position: _p, candidate: _c, ...rest }) => rest)).toEqual(before.votes.map(({ position: _p, candidate: _c, ...rest }) => rest))
    expect(after.votes.filter((v) => v.roll_call_id !== ID)).toEqual(before.votes.filter((v) => v.roll_call_id !== ID))
    // Totals: one missed vote fewer for the six who named somebody. No other number, member or Congress moves.
    expect(after.totals.map(({ updated_at: _u, ...t }) => t)).toEqual(before.totals.map(({ updated_at: _u, ...t }) => (
      t.congress === 119 && NAMED.includes(t.politician_id) ? { ...t, not_voting_count: t.not_voting_count - 1 } : t)))
    expect(after.totals.filter((t) => !NAMED.includes(t.politician_id) || t.congress !== 119)).toEqual(before.totals.filter((t) => !NAMED.includes(t.politician_id) || t.congress !== 119))

    const again = await run(true)
    expect(again).toMatchObject({ code: 0, writes: [], text: expect.stringContaining('Nothing to do: the votes and the totals are right already. Nothing was written.') })
    expect(await tables()).toEqual(after)
  })

  it('never leaves half a ballot: a row that fails takes the whole statement with it', async () => {
    await db.exec(`CREATE FUNCTION stop() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.politician_id = 'A000005' THEN RAISE EXCEPTION 'connection lost'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER stop BEFORE UPDATE ON votes FOR EACH ROW EXECUTE FUNCTION stop();`)
    const before = await tables()
    const { code, text } = await run(true)
    expect(code).toBe(1)
    expect(text).toContain('STOPPED: the ballot was not saved: connection lost. It is one statement, so all of it is in or none.')
    expect(await tables()).toEqual(before)
  })

  it('finishes the totals when an earlier run stopped before them', async () => {
    await db.exec(`CREATE FUNCTION stop() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'timeout'; END $$; CREATE TRIGGER stop BEFORE UPDATE ON member_stats FOR EACH ROW EXECUTE FUNCTION stop();`)
    const stopped = await run(true)
    expect(stopped).toMatchObject({ code: 1, text: expect.stringContaining('STOPPED: the totals were not saved: timeout. The names are in.') })
    expect(await answers()).toEqual(ANSWERS.map(([, a]) => a))

    await db.exec('DROP TRIGGER stop ON member_stats')
    const finished = await run(true)
    expect(finished.code).toBe(0)
    expect(finished.writes.map((w) => w.table)).toEqual(['member_stats'])
    expect((await run(true)).writes).toEqual([])
  })

  it('leaves the totals alone when the daily update got there first', async () => {
    await db.exec(`UPDATE member_stats SET not_voting_count = not_voting_count - 1 WHERE congress = 119 AND politician_id IN ('${NAMED.join("','")}')`)
    const { code, writes } = await run(true)
    expect(code).toBe(0)
    expect(writes.map((w) => w.table)).toEqual(['votes'])
  })

  it.each([
    ['a stored Yea', "UPDATE votes SET position = 'Yea' WHERE id = 2", 'A000002 is stored as "Yea", officially "Jeffries"'],
    ['another name', "UPDATE votes SET position = 'Candidate', candidate = 'Emmer' WHERE id = 2", 'A000002 is stored as "Emmer", officially "Jeffries"'],
    ['a name for a member who did not vote', "UPDATE votes SET position = 'Candidate', candidate = 'Emmer' WHERE id = 7", 'A000007 is stored as "Emmer", officially "Not Voting"'],
    ['a missing row', 'DELETE FROM votes WHERE id = 8', 'A000008 voted in the official record but has no stored row'],
    ['a row for someone else', `INSERT INTO votes (politician_id, roll_call_id, position, voted_at, source_url) VALUES ('A000009', '${ID}', 'Not Voting', '2025-01-03', 'u')`, 'A000009 has a stored row but is not in the official record'],
    ['totals that are two votes off', "UPDATE member_stats SET not_voting_count = 9 WHERE politician_id = 'A000004' AND congress = 119", 'A000004 has 9 missed votes in the totals, but 0 in the votes'],
    ['totals already short of a missed vote', "UPDATE member_stats SET not_voting_count = 0 WHERE politician_id = 'A000007' AND congress = 119", 'A000007 has 0 missed votes in the totals, but 1 in the votes'],
    ['no totals', "DELETE FROM member_stats WHERE politician_id = 'A000004'", 'A000004 has no totals for this Congress'],
  ])('writes nothing at all when it finds %s', async (_name, change, problem) => {
    await db.exec(change)
    const before = await tables()
    const { code, text, writes } = await run(true)
    expect(code).toBe(1)
    expect(text).toContain(`PROBLEM: ${problem}`)
    expect(text).toContain('REFUSED')
    expect(writes).toEqual([])
    expect(await tables()).toEqual(before)
  })

  it('compares what is stored with the Clerk\'s list after the write', async () => {
    await db.exec(`CREATE FUNCTION other() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN IF NEW.politician_id = 'A000002' THEN NEW.candidate := 'Emmer'; END IF; RETURN NEW; END $$;
      CREATE TRIGGER other BEFORE UPDATE ON votes FOR EACH ROW EXECUTE FUNCTION other();`)
    const { code, text, writes } = await run(true)
    expect(code).toBe(1)
    expect(text).toContain('STOPPED: the stored rows are not the Clerk\'s list: A000002 is stored as "Emmer", officially "Jeffries".')
    expect(writes.map((w) => w.table)).toEqual(['votes'])
  })

  it('will not write before the migration, but still shows the dry run', async () => {
    await db.exec('ALTER TABLE votes DROP COLUMN candidate')
    expect(await run(false)).toMatchObject({ code: 0, text: expect.stringContaining('Apply 20261226110000_named_ballots.sql before --execute') })
    expect(await run(true)).toMatchObject({ code: 1, writes: [], text: expect.stringContaining('REFUSED: votes.candidate does not exist') })
  })

  it('refuses a roll call that is no election of the Speaker, or is not stored', async () => {
    expect(await run(true, { rollCallId: 'house-119-2-9' })).toMatchObject({ code: 1, writes: [], text: expect.stringContaining('not an election of the Speaker') })
    expect(await run(true, { rollCallId: 'house-119-1-4' })).toMatchObject({ code: 1, writes: [], text: expect.stringContaining('is not in roll_calls') })
  })

  it('fails without writing when the Clerk is down or a read fails', async () => {
    await expect(run(true, { status: 503 })).rejects.toThrow('answered 503')
    expect(sent.filter((s) => s.method !== 'GET')).toEqual([])
    await db.exec('ALTER TABLE member_stats RENAME TO gone')
    await expect(run(true)).rejects.toThrow('member_stats could not be read')
    expect(sent.filter((s) => s.method !== 'GET')).toEqual([])
  })
})
