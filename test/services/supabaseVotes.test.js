import { describe, it, expect, vi, beforeEach } from 'vitest';

// Mock the supabase client.
//
// Each .from(table) returns a chain whose methods return another chain
// (so .select().eq().order().limit().maybeSingle() works), and that chain
// is also a thenable so `await` on any chain step resolves to the canned
// {data, error} response for that table.
//
// tableResponses[table] sets the return value for the next operation on
// that table.
const tableResponses = {};
const fromCalls = [];

function makeChain(table) {
  const respFor = () => tableResponses[table] || { data: null, error: null };
  let inWasCalled = false; // separate response slot for `.in()` if needed

  const chain = {
    select: vi.fn(() => chain),
    eq: vi.fn(() => chain),
    lte: vi.fn(() => chain),
    gt: vi.fn(() => chain),
    in: vi.fn(() => {
      inWasCalled = true;
      return chain;
    }),
    order: vi.fn(() => chain),
    limit: vi.fn(() => chain),
    maybeSingle: vi.fn(() => chain),
    // Make the chain awaitable: await chain → resolves with {data, error}
    then: (resolve) => resolve(respFor()),
  };
  return chain;
}

vi.mock('../../src/lib/supabase', () => ({
  supabase: {
    from: vi.fn((table) => {
      fromCalls.push(table);
      return makeChain(table);
    }),
  },
}));

let getMemberDashboardData;

beforeEach(async () => {
  vi.resetModules();
  for (const k of Object.keys(tableResponses)) delete tableResponses[k];
  fromCalls.length = 0;
  const mod = await import('../../src/services/supabaseVotes.js');
  getMemberDashboardData = mod.getMemberDashboardData;
});

describe('getMemberDashboardData — roll_calls JOIN behavior', () => {
  it('returns null when there are no votes for the politician', async () => {
    tableResponses['votes'] = { data: [], error: null };
    tableResponses['member_stats'] = { data: null, error: null };
    tableResponses['etl_metadata'] = { data: null, error: null };

    const result = await getMemberDashboardData('A000001');
    expect(result).toBeNull();
  });

  it('joins roll_calls onto each vote when roll_call_id is present', async () => {
    const votes = [
      {
        politician_id: 'A000001',
        bill_id: null,
        roll_call_id: 'house-119-1-247',
        position: 'Yea',
        voted_at: '2026-04-15',
        source_url: 'https://congress.gov/x',
        bills: null,
      },
    ];
    const rollCalls = [
      {
        id: 'house-119-1-247',
        bill_id: null,
        question: 'On Motion to Recommit',
        description: 'Healthcare bill',
      },
    ];
    tableResponses['votes'] = { data: votes, error: null };
    tableResponses['member_stats'] = { data: null, error: null };
    tableResponses['etl_metadata'] = { data: null, error: null };
    tableResponses['roll_call_stats'] = { data: [], error: null };
    tableResponses['roll_calls'] = { data: rollCalls, error: null };

    const result = await getMemberDashboardData('A000001');
    expect(result).not.toBeNull();
    expect(result.votes).toHaveLength(1);
    expect(result.votes[0].roll_call).toEqual({
      id: 'house-119-1-247',
      bill_id: null,
      question: 'On Motion to Recommit',
      description: 'Healthcare bill',
    });
  });

  it('returns roll_call=null when no matching roll_calls row exists', async () => {
    const votes = [
      {
        politician_id: 'A000001',
        bill_id: null,
        roll_call_id: 'house-119-1-999',
        position: 'Yea',
        voted_at: '2026-04-15',
        source_url: 'https://congress.gov/x',
        bills: null,
      },
    ];
    tableResponses['votes'] = { data: votes, error: null };
    tableResponses['member_stats'] = { data: null, error: null };
    tableResponses['etl_metadata'] = { data: null, error: null };
    tableResponses['roll_call_stats'] = { data: [], error: null };
    tableResponses['roll_calls'] = { data: [], error: null };

    const result = await getMemberDashboardData('A000001');
    expect(result).not.toBeNull();
    expect(result.votes[0].roll_call).toBeNull();
  });

  it('degrades gracefully when roll_calls table does not exist', async () => {
    const votes = [
      {
        politician_id: 'A000001',
        bill_id: null,
        roll_call_id: 'house-119-1-247',
        position: 'Yea',
        voted_at: '2026-04-15',
        source_url: 'https://congress.gov/x',
        bills: null,
      },
    ];
    tableResponses['votes'] = { data: votes, error: null };
    tableResponses['member_stats'] = { data: null, error: null };
    tableResponses['etl_metadata'] = { data: null, error: null };
    tableResponses['roll_call_stats'] = { data: [], error: null };
    tableResponses['roll_calls'] = { data: null, error: { message: 'relation "roll_calls" does not exist' } };

    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const result = await getMemberDashboardData('A000001');
    expect(result).not.toBeNull();
    expect(result.votes[0].roll_call).toBeNull();
    warn.mockRestore();
  });
});

// Value: protects=the member page's vote list naming who was voted for as Speaker; fails_when=the name is dropped, or an unrepaired row reads "Not voting"; why_new=votes by name are new; seam=the mocked client above
describe('getMemberDashboardData and a vote by name', () => {
  const vote = { politician_id: 'A000001', bill_id: null, roll_call_id: 'house-119-1-2', voted_at: '2025-01-03', source_url: null, bills: null };
  const load = async (row) => {
    tableResponses['votes'] = { data: [{ ...vote, ...row }], error: null };
    tableResponses['roll_calls'] = { data: [{ id: 'house-119-1-2', question: 'Election of the Speaker' }], error: null };
    tableResponses['roll_call_stats'] = { data: [], error: null };
    return (await getMemberDashboardData('A000001')).votes[0];
  };

  it('carries the name, and withholds "Not Voting" while the ballot has none', async () => {
    expect(await load({ position: 'Candidate', candidate: 'Emmer' })).toMatchObject({ position: 'Candidate', candidate: 'Emmer' });
    expect(await load({ position: 'Not Voting', candidate: null })).toMatchObject({ position: null, candidate: null });
    // `select *` on a table without the column simply has no name.
    expect(await load({ position: 'Yea' })).toMatchObject({ position: 'Yea', candidate: null });
  });

  it('calls nobody absent in the House when the questions cannot be read', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    tableResponses['votes'] = { data: [
      { ...vote, position: 'Not Voting' }, { ...vote, roll_call_id: 'house-119-1-3', position: 'Nay' }, { ...vote, roll_call_id: 'senate-119-1-3', position: 'Not Voting' },
    ], error: null };
    tableResponses['roll_calls'] = { data: null, error: { message: 'connection lost' } };
    const { votes } = await getMemberDashboardData('A000001');
    expect(votes.map((v) => [v.roll_call_id, v.position])).toEqual([['house-119-1-3', 'Nay'], ['senate-119-1-3', 'Not Voting'], ['house-119-1-2', null]]);
    warn.mockRestore();
  });
});

// Value: protects=what "the newest votes" are, and that a failed read is no empty record; fails_when=the list ends in the middle of a day, a day is in no
// order, or a page says "No recorded votes yet" while the database is down; why_new=it did all three until December 27, 2026; seam=the mocked client above
describe('getMemberDashboardData and what it could read', () => {
  const vote = (day, roll) => ({ politician_id: 'A000001', bill_id: null, roll_call_id: `house-119-2-${roll}`, voted_at: `2026-12-${day}`, position: 'Yea', bills: null });
  const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => {});

  it('leaves out the oldest day when it reads only a part of it, and puts each day in order', async () => {
    // The mock gives what is there; the page asks for one more than it shows.
    const all = [vote(12, 99), vote(12, 100), vote(11, 98), vote(10, 95), vote(10, 97)];
    const rolls = async (limit) => { tableResponses['votes'] = { data: all.slice(0, limit + 1), error: null }; const { votes, complete } = await getMemberDashboardData('A000001', limit); return [complete, ...votes.map((v) => Number(v.roll_call_id.split('-').at(-1)))]; };
    expect(await rolls(4)).toEqual([false, 100, 99, 98]);
    // The next vote is of the day before, so this one is whole.
    expect(await rolls(3)).toEqual([false, 100, 99, 98]);
    expect(await rolls(5)).toEqual([true, 100, 99, 98, 97, 95]);
    // One long day is still shown.
    expect(await rolls(1)).toEqual([false, 99]);
  });

  it('says that the votes could not be read, and keeps the totals', async () => {
    quiet();
    tableResponses['votes'] = { data: null, error: { message: 'down' } };
    tableResponses['member_stats'] = { data: { congress: 119, total_votes: 3, not_voting_count: 0 }, error: null };
    expect(await getMemberDashboardData('A000001')).toMatchObject({ unread: true, votes: [], stats: { total_votes: 3 } });
  });

  it('says for how many yes and no votes it is not known how the parties voted', async () => {
    quiet();
    const missing = async (data, error = null) => { tableResponses['roll_call_stats'] = { data, error }; return (await getMemberDashboardData('A000001')).splitsMissing; };
    tableResponses['votes'] = { data: [vote(12, 1), vote(12, 2), { ...vote(12, 3), position: 'Not Voting' }], error: null };
    expect(await missing([1, 2].map((n) => ({ roll_call_id: `house-119-2-${n}` })))).toBe(0);
    expect(await missing([{ roll_call_id: 'house-119-2-1' }])).toBe(1);
    expect(await missing([])).toBe(2);
    expect(await missing(null, { message: 'down' })).toBe(2);
  });
});
