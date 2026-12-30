// A vote by name. The House elects its Speaker by calling the roll: each
// member answers with a person, not Yea or Nay. Such a vote is stored as
// position 'Candidate' with the name in `candidate`, spelled as the Clerk
// prints it ("Johnson (LA)", "Garcia, Mike").
//
// The one place that knows what a named ballot is and how it is counted: the
// importer, the site, the server pages, the API, the MCP tools and the repair
// script all read it from here. Pure JavaScript, no imports.

// Not "On Motion to Table the Election of the Speaker": a motion is a yes or no.
export const NAMED_BALLOT = /^(?!.*\bmotion\b).*election of (the )?speaker/i
export const CANDIDATE = 'Candidate'

export const isNamedBallot = (question) => NAMED_BALLOT.test(String(question || ''))

/** Goes with a position of null in the API, the MCP tools and the open data. */
export const UNNAMED_NOTE = 'Members voted for a person by name, and those names are not in this record yet. See source_url for the official record.'

/** The person a member named, or null when the vote was not by name. */
export function candidateOf(vote) {
  if (vote?.position !== CANDIDATE) return null
  return String(vote.candidate ?? '').trim() || null
}

/** [{ candidate, votes }], most votes first, then by name. */
export function countCandidates(votes) {
  const counts = new Map()
  for (const vote of votes || []) {
    const name = candidateOf(vote)
    if (name) counts.set(name, (counts.get(name) || 0) + 1)
  }
  return [...counts]
    .map(([candidate, n]) => ({ candidate, votes: n }))
    .sort((a, b) => b.votes - a.votes || (a.candidate < b.candidate ? -1 : 1))
}

export const MAJORITY_RULE = 'A Speaker needs more than half of the votes cast for a person by name.'

/**
 * The person elected, or null. The House rule: a majority of the votes cast
 * for a person by name, so Present and Not Voting do not count. Most votes is
 * not enough.
 */
export function electedCandidate(counts) {
  const cast = (counts || []).reduce((sum, c) => sum + c.votes, 0)
  return (counts || []).find((c) => c.votes * 2 > cast)?.candidate ?? null
}

/**
 * "Johnson (LA) elected", "No one elected", or null when no name is recorded.
 * Always from the count, never from the official word (`official_result` in
 * roll_calls): that is the text "Elected Speaker Name" on every one of these
 * votes, also on the 17 of 20 since 2023 that elected nobody.
 */
export function namedBallotResult(counts) {
  if (!counts?.length) return null
  const winner = electedCandidate(counts)
  return winner ? `${winner} elected` : 'No one elected'
}

/** "Johnson (LA) 218, Jeffries 215, Emmer 1" */
export const candidateLine = (counts) => (counts || []).map((c) => `${c.candidate} ${c.votes}`).join(', ')

/**
 * One roll call as a named ballot, or null when it is not one. `recorded` is
 * false while its rows still say "Not Voting" for people who named somebody
 * (everything loaded before names were kept): then nobody's answer is known.
 * One name is enough to tell, because a ballot is only ever saved whole, in
 * one statement (etl/load.ts, etl/repairSpeakerBallots.ts). Keep it that way:
 * half a ballot names the wrong winner.
 */
export function shapeBallot(question, rows) {
  if (!isNamedBallot(question)) return null
  const has = (position) => (rows || []).filter((v) => v.position === position).length
  if (has('Yea') || has('Nay')) return null
  const candidates = countCandidates(rows)
  return { candidates, recorded: candidates.length > 0, present: has('Present'), notVoting: has('Not Voting') }
}

/** The members' votes on one ballot, without a "Not Voting" the record cannot support. */
export function ballotVotes(ballot, votes) {
  if (!ballot || ballot.recorded) return votes
  return votes.map((v) => (v.position === 'Not Voting' ? { ...v, position: null } : v))
}

// ---------- database reads (any supabase-js client) ----------

/** The error of a read that named `candidate` before migration 20261226110000 added it. */
export const isMissingCandidate = (error) =>
  Boolean(error) && (error.code === '42703' || error.code === 'PGRST204' || /column\b.*\bcandidate\b.*does not exist|could not find\b.*\bcandidate\b.*column/i.test(error.message || ''))

/**
 * `candidate` arrives with migration 20261226110000. Where it is missing, or
 * cannot be read, the votes are read again without the names. `read` gets the
 * text to add to its column list.
 */
export async function withCandidate(read) {
  const res = await read(', candidate')
  return isMissingCandidate(res?.error) ? read('') : res
}

/**
 * The count of one ballot, or [] when no name is on record. Throws when that
 * cannot be read: a page that takes a failed read for "no names" goes on to the
 * ballot before and calls that one the latest.
 */
export async function readCandidateCount(client, rollCallId) {
  const { data, error } = await client.from('votes').select('position, candidate').eq('roll_call_id', rollCallId).eq('position', CANDIDATE).limit(600)
  if (error && !isMissingCandidate(error)) throw new Error(`votes: ${error.message || 'query failed'}`)
  return error ? [] : countCandidates(data)
}

/** roll_calls rows, each ballot by name with its count as `candidates`. One that cannot be read has none, and so no result. */
export const withCandidateCounts = (client, calls) => Promise.all((calls || []).map(async (call) => (
  isNamedBallot(call.question) ? { ...call, candidates: await readCandidateCount(client, call.id).catch(() => []) } : call)))

const rowsOf = ({ data, error }, table) => {
  if (error) throw new Error(`${table}: ${error.message || 'query failed'}`)
  return data || []
}

/** Whether the names of one ballot are on record. Throws when that cannot be read. */
export async function hasNames(client, rollCallId) {
  const rows = rowsOf(await client.from('votes').select('position').eq('roll_call_id', rollCallId).eq('position', CANDIDATE).limit(1), 'votes')
  return rows.some((r) => r.position === CANDIDATE)
}

/** The members "Not Voting" on a ballot that has names on record, or nobody when it has none. One read, so both are from the same moment. */
async function membersWhoMissed(client, rollCallId) {
  const rows = rowsOf(await client.from('votes').select('politician_id, position').eq('roll_call_id', rollCallId).in('position', [CANDIDATE, 'Not Voting']).limit(1000), 'votes')
  return rows.some((r) => r.position === CANDIDATE) ? rows.filter((r) => r.position === 'Not Voting').map((r) => r.politician_id) : []
}

/**
 * Votes with the position taken out (null) where it says "Not Voting" on a
 * named ballot that has no names on record. Once a ballot has names, "Not
 * Voting" is what the member did and stays. The votes need `politician_id`:
 * they may have been read just before the names came in, so each is looked up
 * again on the ballot as it is now. `questionOf` gives a vote's question;
 * without it the questions are read here, and a failed read throws.
 * Nothing is read unless such a row can be in the list.
 */
export async function withholdUnnamed(client, votes, questionOf = null) {
  const absent = (votes || []).filter((v) => v.position === 'Not Voting')
  if (!absent.length) return votes
  let ask = questionOf
  if (!ask) {
    const ids = [...new Set(absent.map((v) => v.roll_call_id).filter(Boolean))]
    const calls = ids.length ? rowsOf(await client.from('roll_calls').select('id, question').in('id', ids), 'roll_calls') : []
    const questions = new Map(calls.map((c) => [c.id, c.question]))
    ask = (v) => questions.get(v.roll_call_id)
  }
  const doubtful = new Set(absent.filter((v) => isNamedBallot(ask(v))))
  const missed = new Set()
  await Promise.all([...new Set([...doubtful].map((v) => v.roll_call_id))].map(async (id) => {
    // A read that fails proves nothing, so the position stays out.
    for (const member of await membersWhoMissed(client, id).catch(() => [])) missed.add(`${id} ${member}`)
  }))
  return votes.map((v) => (doubtful.has(v) && !missed.has(`${v.roll_call_id} ${v.politician_id}`) ? { ...v, position: null } : v))
}

/**
 * The same rows for a count: every "Not Voting" on a named ballot that has no
 * names on record, of one member or of everyone, as
 * [{ politician_id, roll_call_id, voted_at }]. Throws when it cannot be read,
 * because a count without this would say those members missed the vote.
 */
export async function unnamedAbsences(client, politicianId = null) {
  const calls = rowsOf(await client.from('roll_calls').select('id, question').ilike('question', '%election of%speaker%').limit(1000), 'roll_calls')
  const ids = calls.filter((c) => isNamedBallot(c.question)).map((c) => c.id)
  if (!ids.length) return []
  const read = async (some) => {
    const query = client.from('votes').select('politician_id, roll_call_id, voted_at').eq('position', 'Not Voting').in('roll_call_id', some)
    return rowsOf(await (politicianId ? query.eq('politician_id', politicianId) : query).limit(1000), 'votes')
  }
  // Everyone's rows are read ballot by ballot: one answer holds 1,000 rows.
  const rows = politicianId ? await read(ids) : (await Promise.all(ids.map((id) => read([id])))).flat()
  const unnamed = new Set()
  await Promise.all([...new Set(rows.map((r) => r.roll_call_id))].map(async (id) => {
    if (!await hasNames(client, id)) unnamed.add(id)
  }))
  return rows.filter((r) => unnamed.has(r.roll_call_id))
}

/**
 * Totals, with the absences to take out of them (withoutUnnamed). The names of
 * a ballot and the totals come right in the same moment, so both have to be
 * from before it or from after it. `read` reads the totals. When a ballot
 * still lacks its names afterwards, they were from before. When none does, the
 * names may have come in since, so the totals are read once more.
 */
export async function totalsAndAbsences(client, read, politicianId = null) {
  const res = await read()
  if (res.error || ![res.data].flat().some((s) => Number(s?.not_voting_count) > 0)) return { res, absences: [] }
  const absences = await unnamedAbsences(client, politicianId)
  return { res: absences.length ? res : await read(), absences }
}

/**
 * One member_stats row without those ballots. The daily totals count each as
 * a missed vote; here they are in no count at all until the names are in.
 * `absences` are that member's rows from unnamedAbsences.
 */
export function withoutUnnamed(stats, absences) {
  const missed = Number(stats?.not_voting_count) || 0
  const here = (absences || []).filter((a) => Number(String(a.roll_call_id).split('-')[1]) === Number(stats?.congress)).length
  const n = Math.min(here, missed)
  if (!n) return stats
  return {
    ...stats,
    total_votes: stats.total_votes - n,
    not_voting_count: missed - n,
    note: `Not counted here: ${n} election${n === 1 ? '' : 's'} of the Speaker. Members voted for a person by name, and those names are not in this record yet.`,
  }
}
