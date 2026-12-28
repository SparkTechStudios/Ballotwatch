import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import VoteDashboard from '../../src/components/VoteDashboard.jsx';

// Mock the dashboard data service so we can drive different vote shapes.
vi.mock('../../src/services/supabaseVotes', () => ({
  getMemberDashboardData: vi.fn(),
}));

vi.mock('../../src/services/congress', () => ({
  getMemberVotes: vi.fn(),
  explainBillFromOfficialSummary: vi.fn(),
}));

import { getMemberDashboardData } from '../../src/services/supabaseVotes';

function renderDashboard() {
  return render(
    <MemoryRouter>
      <VoteDashboard bioguideId="A000001" />
    </MemoryRouter>
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('VoteDashboard procedural card rendering', () => {
  it('renders question text from roll_call instead of "Procedural Vote" placeholder', async () => {
    getMemberDashboardData.mockResolvedValue({
      votes: [
        {
          politician_id: 'A000001',
          bill_id: null,
          roll_call_id: 'house-119-1-247',
          position: 'Yea',
          voted_at: '2026-04-15',
          source_url: 'https://congress.gov/x',
          bill: null,
          roll_call_stats: null,
          roll_call: {
            id: 'house-119-1-247',
            bill_id: null,
            question: 'On Motion to Recommit the Healthcare Bill',
            description: null,
          },
        },
      ],
      stats: null,
      lastRun: new Date(),
      isStale: false,
    });

    renderDashboard();

    // The question gets split into text nodes around glossary-term spans, so
    // find a contiguous chunk that lands in a single element.
    expect(await screen.findByText('Motion to Recommit')).toBeInTheDocument();
    expect(screen.getByText(/the Healthcare Bill/)).toBeInTheDocument();
    // The literal placeholder must not appear when we have question text.
    expect(screen.queryByText('Procedural Vote')).not.toBeInTheDocument();
  });

  it('annotates glossary terms inside the procedural question with tooltip triggers', async () => {
    getMemberDashboardData.mockResolvedValue({
      votes: [
        {
          politician_id: 'A000001',
          bill_id: null,
          roll_call_id: 'senate-119-1-18',
          position: 'Nay',
          voted_at: '2026-04-15',
          source_url: 'https://congress.gov/x',
          bill: null,
          roll_call_stats: null,
          roll_call: {
            id: 'senate-119-1-18',
            bill_id: null,
            question: 'On the Cloture Motion',
            description: null,
          },
        },
      ],
      stats: null,
      lastRun: new Date(),
      isStale: false,
    });

    renderDashboard();

    const cloture = await screen.findByText('Cloture');
    expect(cloture).toHaveClass('glossary-term');
    fireEvent.click(cloture);
    expect(await screen.findByText(/Senate procedure to end debate/)).toBeInTheDocument();
  });

  it('falls back to bill title when procedural question is empty (E4)', async () => {
    getMemberDashboardData.mockResolvedValue({
      votes: [
        {
          politician_id: 'A000001',
          bill_id: '119-hr-1234',
          roll_call_id: 'house-119-1-300',
          position: 'Yea',
          voted_at: '2026-04-15',
          source_url: 'https://congress.gov/x',
          bill: { id: '119-hr-1234', title: 'Test Bill', source_url: 'x' },
          roll_call_stats: null,
          roll_call: {
            id: 'house-119-1-300',
            bill_id: '119-hr-1234',
            question: '',
            description: null,
          },
        },
      ],
      stats: null,
      lastRun: new Date(),
      isStale: false,
    });

    renderDashboard();
    expect(await screen.findByText('Test Bill')).toBeInTheDocument();
  });

  it('renders gracefully when roll_call data is missing (PR 1 forward-compat)', async () => {
    getMemberDashboardData.mockResolvedValue({
      votes: [
        {
          politician_id: 'A000001',
          bill_id: null,
          roll_call_id: 'house-119-1-401',
          position: 'Yea',
          voted_at: '2026-04-15',
          source_url: 'https://congress.gov/x',
          bill: null,
          roll_call_stats: null,
          roll_call: null, // pre-backfill state
        },
      ],
      stats: null,
      lastRun: new Date(),
      isStale: false,
    });

    renderDashboard();

    // No question text → falls back to "Vote on {date}" via getProceduralTitle.
    expect(await screen.findByText(/Vote on/)).toBeInTheDocument();
    // No console errors / React crash.
  });
});

// Value: protects=the member page's vote list and totals after an election of the Speaker; fails_when=the name is not shown, or that vote reads as missed; why_new=votes by name are new; seam=the mocked services above
describe('VoteDashboard and a vote by name', () => {
  const vote = { politician_id: 'J000299', bill_id: null, roll_call_id: 'house-119-1-2', voted_at: '2025-01-03', source_url: null, bill: null, roll_call_stats: null, roll_call: { id: 'house-119-1-2', bill_id: null, question: 'Election of the Speaker', description: null } };

  it('shows who the member named, and totals that add up', async () => {
    getMemberDashboardData.mockResolvedValue({
      votes: [{ ...vote, position: 'Candidate', candidate: 'Johnson (LA)' }, { ...vote, roll_call_id: 'house-119-1-3', position: null, candidate: null }],
      stats: { total_votes: 581, yea_count: 466, nay_count: 113, present_count: 1, not_voting_count: 0, party_loyalty_pct: 100 }, lastRun: new Date(), isStale: false,
    });
    const { container } = renderDashboard();
    expect(await screen.findByLabelText('Voted for Johnson (LA)')).toHaveTextContent('Johnson (LA)');
    expect(screen.getByLabelText('Vote not recorded')).toHaveTextContent('Not recorded');
    // The totals stand once on the page, in The Record, Up Front (VotingRecordSummary.jsx).
    expect(container.textContent).not.toMatch(/466|581|attendance|match/);
    expect(screen.getByText('All 2 recorded votes, newest first')).toBeInTheDocument();
  });

  it('says when only the newest votes are here', async () => {
    getMemberDashboardData.mockResolvedValue({ votes: [2, 3].map((roll) => ({ ...vote, roll_call_id: `house-119-1-${roll}`, position: 'Yea' })), complete: false, stats: null, lastRun: new Date(), isStale: false });
    renderDashboard();
    expect(await screen.findByText('The newest 2 recorded votes, newest first')).toBeInTheDocument();
  });

  // Two votes on one bill looked the same: only the date and the position were different.
  it('tells two votes on one bill apart', async () => {
    const bill = { id: '119-s-4668', title: 'Protect College Sports Act', source_url: 'x' };
    const on = (roll, question) => ({ ...vote, bill_id: bill.id, bill, position: 'Yea', roll_call_id: `senate-119-2-${roll}`, roll_call: { id: `senate-119-2-${roll}`, bill_id: bill.id, question, description: null } });
    getMemberDashboardData.mockResolvedValue({ votes: [on(305, 'On Passage of the Bill'), on(304, 'On the Cloture Motion')], stats: null, lastRun: new Date(), isStale: false });
    const { container } = renderDashboard();
    await screen.findAllByText('Protect College Sports Act');
    expect([...container.querySelectorAll('.dash-card-question')].map((each) => each.textContent)).toEqual(['On Passage of the Bill', 'On the Cloture Motion']);
  });
});
