/**
 * Load Module - Supabase Data Loading
 *
 * Loads transformed data into Supabase using the service role key.
 * Handles upserts for politicians and bills, and inserts for votes.
 *
 * Order of operations is critical:
 * 1. Politicians (required by votes foreign key)
 * 2. Bills (required by votes foreign key)
 * 3. Votes
 *
 * All operations use upserts where appropriate to handle idempotency.
 */

import { createClient, SupabaseClient } from '@supabase/supabase-js';
import type {
  Politician,
  Bill,
  Vote,
  RollCall,
  BillCommitteeRouting,
  BillCosponsor,
  TransformedData,
  LoadResult,
  ETLConfig,
  SenateWords,
} from './types.js';
import { logger, chunk, MAX_VOTE_TEXT, preferRealTitle } from './utils.js';
import { answerWord } from './clerkBallot.js';
import { succeeded } from '../api/_lib/rollCallResult.js';
// @ts-ignore -- untyped JS module
import { isNamedBallot } from '../shared/namedBallot.js';

// =============================================================================
// SUPABASE CLIENT
// =============================================================================

let supabaseClient: SupabaseClient | null = null;

/**
 * Gets or creates the Supabase client.
 */
function getSupabaseClient(config: ETLConfig): SupabaseClient {
  if (!supabaseClient) {
    supabaseClient = createClient(config.supabaseUrl, config.supabaseServiceKey, {
      auth: {
        autoRefreshToken: false,
        persistSession: false,
      },
    });
  }
  return supabaseClient;
}

// =============================================================================
// MAIN LOAD FUNCTION
// =============================================================================

/**
 * Loads all transformed data into Supabase.
 *
 * Performs operations in the correct order to respect foreign key constraints.
 */
export async function loadToSupabase(
  data: TransformedData,
  config: ETLConfig
): Promise<LoadResult> {
  const result: LoadResult = {
    politiciansUpserted: 0,
    billsUpserted: 0,
    rollCallsUpserted: 0,
    votesInserted: 0,
    billCommitteeRoutingsUpserted: 0,
    billCosponsorsUpserted: 0,
    unknownCommitteeCodesLogged: 0,
    errors: [],
  };

  if (config.dryRun) {
    logger.info('DRY RUN MODE - No data will be written to Supabase');
    result.politiciansUpserted = data.politicians.size;
    result.billsUpserted = data.bills.size;
    result.rollCallsUpserted = data.rollCalls.size;
    result.votesInserted = data.votes.length;
    result.billCommitteeRoutingsUpserted = data.billCommitteeRoutings?.length ?? 0;
    result.billCosponsorsUpserted = data.billCosponsors?.length ?? 0;
    result.unknownCommitteeCodesLogged = data.unknownCommitteeCodes?.length ?? 0;
    return result;
  }

  const supabase = getSupabaseClient(config);

  // Order is critical for foreign keys:
  //   politicians → bills → roll_calls (FK to bills) → votes (FK to politicians + bills)
  // Roll calls must be upserted before votes so the soft join from
  // votes.roll_call_id → roll_calls.id always finds a row.

  logger.info(`Loading ${data.politicians.size} politicians...`);
  const politicianResult = await upsertPoliticians(
    supabase,
    Array.from(data.politicians.values())
  );
  result.politiciansUpserted = politicianResult.count;
  result.errors.push(...politicianResult.errors);

  logger.info(`Loading ${data.bills.size} bills...`);
  const billResult = await upsertBills(supabase, Array.from(data.bills.values()));
  result.billsUpserted = billResult.count;
  result.errors.push(...billResult.errors);

  // First, because it also settles the words of the Senate votes loaded next.
  if (data.senateWords) {
    const saved = await saveSenateWords(supabase, data.senateWords, data.rollCalls);
    if (saved.count > 0) logger.info(`Corrected what ${saved.count} Senate votes were about`);
    for (const message of saved.errors) logger.warn(message);
  }

  logger.info(`Loading ${data.rollCalls.size} roll calls...`);
  const rollCallResult = await upsertRollCalls(
    supabase,
    Array.from(data.rollCalls.values())
  );
  result.rollCallsUpserted = rollCallResult.count;
  result.errors.push(...rollCallResult.errors);

  logger.info(`Loading ${data.votes.length} votes...`);
  const voteResult = await upsertVotes(supabase, data.votes, rollCallResult.failed);
  result.votesInserted = voteResult.count;
  result.errors.push(...voteResult.errors);

  // Votes are insert-only, so a vote keeps the bill_id it was first loaded
  // with. When a roll call names its bill only on a later run, copy that bill
  // onto the roll call's votes that have none. The API and /mcp already read
  // the roll call's bill, so a failure here is a warning, not a failed run.
  const linkResult = await fillVoteBillIds(supabase, Array.from(data.rollCalls.values()));
  if (linkResult.count > 0) logger.info(`Linked ${linkResult.count} votes to their roll call's bill`);
  for (const message of linkResult.errors) logger.warn(message);

  // Without its official result a vote says only what its count proves, and
  // the next run tries again: a warning too.
  if (data.officialResults) {
    const saved = await saveOfficialResults(supabase, data.officialResults);
    if (saved.count > 0) logger.info(`Saved the official result of ${saved.count} roll calls`);
    for (const message of saved.errors) logger.warn(message);
  }

  // Bill enrichment (sponsor/routings/cosponsors) — strict order per eng-review D19.
  // bills upsert above must complete BEFORE we touch routings or cosponsors,
  // because both FK back to bills(id). The sequential awaits enforce this.
  if (data.billCommitteeRoutings && data.billCommitteeRoutings.length > 0) {
    logger.info(`Loading ${data.billCommitteeRoutings.length} bill_committee_routings...`);
    const routingResult = await upsertBillCommitteeRoutings(supabase, data.billCommitteeRoutings);
    result.billCommitteeRoutingsUpserted = routingResult.count;
    result.errors.push(...routingResult.errors);
  }

  if (data.billCosponsors && data.billCosponsors.length > 0) {
    logger.info(`Loading ${data.billCosponsors.length} bill_cosponsors...`);
    const cospResult = await upsertBillCosponsors(supabase, data.billCosponsors);
    result.billCosponsorsUpserted = cospResult.count;
    result.errors.push(...cospResult.errors);
  }

  if (data.unknownCommitteeCodes && data.unknownCommitteeCodes.length > 0) {
    logger.info(`Logging ${data.unknownCommitteeCodes.length} unknown committee codes...`);
    const unkResult = await upsertUnknownCommitteeCodes(supabase, data.unknownCommitteeCodes);
    result.unknownCommitteeCodesLogged = unkResult.count;
    result.errors.push(...unkResult.errors);
  }

  logger.info('Load complete', {
    politiciansUpserted: result.politiciansUpserted,
    billsUpserted: result.billsUpserted,
    rollCallsUpserted: result.rollCallsUpserted,
    votesInserted: result.votesInserted,
    billCommitteeRoutingsUpserted: result.billCommitteeRoutingsUpserted,
    billCosponsorsUpserted: result.billCosponsorsUpserted,
    unknownCommitteeCodesLogged: result.unknownCommitteeCodesLogged,
    errorCount: result.errors.length,
  });

  return result;
}

// =============================================================================
// INDIVIDUAL LOAD FUNCTIONS
// =============================================================================

interface LoadOperationResult {
  count: number;
  errors: string[];
}

interface RollCallResult extends LoadOperationResult {
  /** The roll calls that were not saved. */
  failed: Set<string>;
}

/**
 * Upserts politicians to Supabase.
 *
 * Uses the BioGuide ID as the primary key for conflict resolution.
 */
async function upsertPoliticians(
  supabase: SupabaseClient,
  politicians: Politician[]
): Promise<LoadOperationResult> {
  const result: LoadOperationResult = { count: 0, errors: [] };

  if (politicians.length === 0) {
    return result;
  }

  // Process in batches to avoid hitting request size limits
  const batches = chunk(politicians, 100);

  for (const batch of batches) {
    try {
      const { data, error } = await supabase
        .from('politicians')
        .upsert(
          batch.map((p) => ({
            id: p.id,
            name: p.name,
            chamber: p.chamber,
            state: p.state,
            district: p.district,
            party: p.party,
            photo_url: p.photo_url,
          })),
          {
            onConflict: 'id',
            ignoreDuplicates: false, // Update existing records
          }
        )
        .select();

      if (error) {
        result.errors.push(`Politicians upsert error: ${error.message}`);
        logger.error('Politicians upsert error', error);
      } else {
        result.count += data?.length || batch.length;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`Politicians batch error: ${message}`);
      logger.error('Politicians batch error', error);
    }
  }

  return result;
}

/**
 * Merges an introduced-bills feed record onto a vote-derived record for the
 * same bill before loading. The feed knows sponsor and stage; the vote record
 * usually only knows the number, so its stub title never wins over a real one.
 */
export function mergeIntroducedBill(existing: Bill, incoming: Bill): Bill {
  return {
    ...existing,
    title: preferRealTitle(existing.title, incoming.title),
    introduced_at: existing.introduced_at || incoming.introduced_at || null,
    policy_area: existing.policy_area || incoming.policy_area || null,
    sponsor_bioguide_id: incoming.sponsor_bioguide_id ?? existing.sponsor_bioguide_id ?? null,
    sponsor_name: incoming.sponsor_name ?? existing.sponsor_name ?? null,
    sponsor_party: incoming.sponsor_party ?? existing.sponsor_party ?? null,
    sponsor_state: incoming.sponsor_state ?? existing.sponsor_state ?? null,
    legislative_stage: incoming.legislative_stage ?? existing.legislative_stage ?? null,
  };
}

/**
 * Builds the upsert row for one bill. A vote-derived record carries a stub
 * title ("HR 4795") and no introduced date; those must never overwrite the
 * real title and date an earlier run got from Congress.gov. The weekly
 * 30-day re-run stamped 283 real titles with stubs on 2026-09-06 before this
 * rule existed.
 */
export function mergeBillRow(
  b: Bill,
  existing: Partial<Bill> | undefined
): Record<string, unknown> {
  const row: Record<string, unknown> = {
    id: b.id,
    // Incoming wins when it is real; a stub never replaces a real title.
    title: preferRealTitle(b.title, existing?.title) || b.title,
    introduced_at: b.introduced_at || existing?.introduced_at || null,
    crs_summary: b.crs_summary || existing?.crs_summary || null,
    policy_area: b.policy_area || existing?.policy_area || null,
    source_url: b.source_url,
  };
  if (b.sponsor_bioguide_id != null) row.sponsor_bioguide_id = b.sponsor_bioguide_id;
  if (b.sponsor_name != null) row.sponsor_name = b.sponsor_name;
  if (b.sponsor_party != null) row.sponsor_party = b.sponsor_party;
  if (b.sponsor_state != null) row.sponsor_state = b.sponsor_state;
  // 'unknown' (no recognizable latest action) carries no information, so it
  // is written only for a new bill. For a stored one it is left out, which
  // keeps whatever stage is stored when the upsert lands, including one the
  // sponsor backfill wrote after this run read the row.
  if (b.legislative_stage != null && !(b.legislative_stage === 'unknown' && existing)) {
    row.legislative_stage = b.legislative_stage;
  }
  return row;
}

/**
 * Splits upsert rows into groups that each have the same columns.
 *
 * PostgREST upserts a batch with the union of its rows' columns and writes
 * NULL where a row lacks one. mergeBillRow leaves sponsor and stage out when
 * this run does not know them (a list-only bill, a failed detail fetch), so
 * such a bill batched with one that has a sponsor used to have its stored
 * sponsor erased. Upserted in its own group, it never names those columns,
 * so the stored values stay as they are, even if another job wrote them
 * after this run read the row.
 */
export function groupByColumns(rows: Record<string, unknown>[]): Record<string, unknown>[][] {
  const groups = new Map<string, Record<string, unknown>[]>();
  for (const row of rows) {
    const key = Object.keys(row).sort().join(',');
    const group = groups.get(key);
    if (group) group.push(row);
    else groups.set(key, [row]);
  }
  return [...groups.values()];
}

/**
 * Upserts bills to Supabase.
 *
 * Uses the bill ID as the primary key for conflict resolution. Preserves an
 * existing real title, introduced date, and official summary when the incoming
 * record lacks them (see mergeBillRow). The one way bills are written, here and
 * in backfillBills.ts.
 */
export async function upsertBills(
  supabase: SupabaseClient,
  bills: Bill[]
): Promise<LoadOperationResult> {
  const result: LoadOperationResult = { count: 0, errors: [] };

  if (bills.length === 0) {
    return result;
  }

  // Process in batches. The existing-row read happens per batch: PostgREST
  // caps a single response at 1,000 rows, and a daily run's 8,000+ ids in one
  // .in() overflow the request so the server drops the connection. (That is
  // how the old one-shot read silently came back empty and let each run null
  // out crs_summary and policy_area on every bill it touched.) A failed read
  // fails closed for stored rows: without their titles we cannot tell a stub
  // from the truth, so nothing is written over them. New ids are still
  // inserted with ON CONFLICT DO NOTHING so the roll calls and votes that
  // reference them can land, and the error is reported.
  const batches = chunk(bills, 100);

  for (const batch of batches) {
    const existingBills = new Map<string, Partial<Bill>>();
    const { data: existing, error: readError } = await supabase
      .from('bills')
      .select('id, title, introduced_at, crs_summary, policy_area, sponsor_bioguide_id, sponsor_name, sponsor_party, sponsor_state, legislative_stage')
      .in('id', batch.map((b) => b.id));
    if (readError) {
      result.errors.push(`Bills read error (existing rows left untouched, new ids inserted only): ${readError.message}`);
      logger.error('Bills read error; inserting new ids only', readError);
      const { data: inserted, error: insertError } = await supabase
        .from('bills')
        .upsert(
          batch.map((b) => mergeBillRow(b, undefined)),
          { onConflict: 'id', ignoreDuplicates: true }
        )
        .select();
      if (insertError) {
        result.errors.push(`Bills insert error: ${insertError.message}`);
        logger.error('Bills insert error', insertError);
      } else {
        result.count += inserted?.length || 0;
      }
      continue;
    }
    for (const bill of existing || []) {
      existingBills.set(bill.id, bill as Partial<Bill>);
    }

    try {
      // One upsert per column set, so a bill this run knows no sponsor or
      // stage for keeps the stored ones (see groupByColumns).
      const rows = batch.map((b) => mergeBillRow(b, existingBills.get(b.id)));
      for (const group of groupByColumns(rows)) {
        const { data, error } = await supabase
          .from('bills')
          .upsert(group, {
            onConflict: 'id',
            ignoreDuplicates: false,
          })
          .select();

        if (error) {
          result.errors.push(`Bills upsert error: ${error.message}`);
          logger.error('Bills upsert error', error);
        } else {
          result.count += data?.length || group.length;
        }
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`Bills batch error: ${message}`);
      logger.error('Bills batch error', error);
    }
  }

  return result;
}

/**
 * Upserts roll calls to Supabase.
 *
 * Roll calls are NOT immutable — a row may exist (created during the
 * migration's pre-population step) without question/description, and a
 * later ETL run fills those fields in. So we use ON CONFLICT UPDATE.
 *
 * Data preservation rules:
 *   - The payload only includes columns whose new value is non-null.
 *     Postgres' UPDATE ... SET col = EXCLUDED.col only fires for keys present
 *     in the INSERT row, so omitting null keys leaves the existing column
 *     untouched. This prevents a transient empty Congress.gov response from
 *     wiping a previously-populated question or bill_id. One request names its
 *     columns once, for all its rows, and would write null where a row lacks one:
 *     so only rows with the same columns go together.
 *   - Rows where every enrichable column is null become a no-op (the
 *     pre-existing row keeps its data; the new id-only row is harmless).
 */
async function upsertRollCalls(
  supabase: SupabaseClient,
  rollCalls: RollCall[]
): Promise<RollCallResult> {
  const result: RollCallResult = { count: 0, errors: [], failed: new Set() };

  if (rollCalls.length === 0) {
    return result;
  }

  // Build each upsert payload with only the columns we have data for.
  // Omitted keys preserve the existing value on conflict.
  const byColumns = new Map<string, Array<Partial<RollCall> & { id: string; updated_at: string }>>();
  for (const { id, bill_id, question, description, voted_at } of rollCalls) {
    const known = Object.entries({ bill_id, question, description, voted_at }).filter(([, value]) => value != null);
    const names = known.map(([name]) => name).join();
    byColumns.set(names, [...(byColumns.get(names) ?? []), { id, updated_at: new Date().toISOString(), ...Object.fromEntries(known) }]);
  }

  for (const batch of [...byColumns.values()].flatMap((rows) => chunk(rows, 100))) {
    const failed = () => batch.forEach((r) => result.failed.add(r.id));
    try {
      const { data, error } = await supabase
        .from('roll_calls')
        .upsert(batch, {
          onConflict: 'id',
          ignoreDuplicates: false, // Update question/description if they arrive
        })
        .select();

      if (error) {
        failed();
        if (error.code === '23503') {
          result.errors.push(`Roll calls FK error: ${error.message}`);
          logger.error('Roll calls foreign key error', error);
        } else {
          result.errors.push(`Roll calls upsert error: ${error.message}`);
          logger.error('Roll calls upsert error', error);
        }
      } else {
        result.count += data?.length || batch.length;
      }
    } catch (error) {
      failed();
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`Roll calls batch error: ${message}`);
      logger.error('Roll calls batch error', error);
    }
  }

  return result;
}

/**
 * Saves how each roll call ended, in the chamber's own word, where the stored
 * word is missing or another one. The lists cover the whole Congress, so a
 * vote loaded earlier gets its word too, and a correction by the chamber
 * arrives by itself.
 */
export async function saveOfficialResults(
  supabase: SupabaseClient,
  officialResults: Map<string, string>
): Promise<LoadOperationResult> {
  const result: LoadOperationResult = { count: 0, errors: [] };
  const byWord = new Map<string, string[]>();
  const elections = new Set<string>();
  for (const batch of chunk([...officialResults.keys()], 100)) {
    const { data, error } = await supabase.from('roll_calls').select('id, question, official_result').in('id', batch);
    if (error) {
      result.errors.push(`Official results: reading roll calls: ${error.message}`);
      continue;
    }
    for (const { id, question, official_result } of data ?? []) {
      if (isNamedBallot(question)) elections.add(id);
      const word = officialResults.get(id)!;
      if (word !== official_result) byWord.set(word, [...(byWord.get(word) ?? []), id]);
    }
  }
  for (const [word, ids] of byWord) {
    // An election of the Speaker has "Elected Speaker Name" here, which says
    // nothing about who won: the votes by name do. Any other word the site does
    // not know has to be sorted by a person: until then the count decides.
    const unsorted = succeeded(word) === null ? ids.filter((id) => !elections.has(id)) : [];
    if (unsorted.length) logger.warn(`Official result "${word}" (${unsorted.join(', ')}) is not in SUCCEEDED or FAILED, api/_lib/rollCallResult.js`);
    for (const batch of chunk(ids, 100)) {
      const { count, error } = await supabase
        .from('roll_calls')
        .update({ official_result: word }, { count: 'exact' })
        .in('id', batch);
      if (error) result.errors.push(`Official results: saving "${word}": ${error.message}`);
      else result.count += count ?? 0;
    }
  }
  return result;
}

/**
 * The list's words, unless they are only the beginning of what is stored: then the
 * list lacks something, such as the number of an amendment.
 */
const fuller = (listed: string, stored: string | null) => (stored?.startsWith(listed.slice(0, MAX_VOTE_TEXT)) ? stored : listed.slice(0, MAX_VOTE_TEXT) || null);

/**
 * Keeps the question and the description of every Senate vote of this Congress
 * as the Senate's list has them. The list covers votes loaded earlier too:
 * until December 2026 the question of 173 votes on amendments was lost,
 * because it holds a tag of its own (shared/senateVoteList.js). The roll calls
 * this run is about to write (`loading`) get the same words.
 */
export async function saveSenateWords(
  supabase: SupabaseClient,
  words: Map<string, SenateWords>,
  loading: ReadonlyMap<string, RollCall> = new Map()
): Promise<LoadOperationResult> {
  const result: LoadOperationResult = { count: 0, errors: [] };
  for (const batch of chunk([...words.keys()], 100)) {
    const { data, error } = await supabase.from('roll_calls').select('id, question, description').in('id', batch);
    if (error) {
      result.errors.push(`Senate votes: reading roll calls: ${error.message}`);
      // Nobody can compare now, so what is stored stays. The next run looks again.
      for (const id of batch) Object.assign(loading.get(id) ?? {}, { question: null, description: null });
      continue;
    }
    for (const row of data ?? []) {
      const listed = words.get(row.id)!;
      const right = { question: fuller(listed.question, row.question), description: fuller(listed.description, row.description) };
      Object.assign(loading.get(row.id) ?? {}, right);
      if (right.question === row.question && right.description === row.description) continue;
      const { error } = await supabase.from('roll_calls').update(right).eq('id', row.id);
      if (error) result.errors.push(`Senate votes: saving ${row.id}: ${error.message}`);
      else result.count += 1;
    }
  }
  return result;
}

/**
 * Sets bill_id on the votes of this run's roll calls, only where the vote has
 * none. The bill comes from the stored roll_calls row, not this run's copy:
 * if this run's roll-call upsert failed, its bill was never saved and must
 * not reach the votes. Never overwrites a vote's existing bill. Runs that
 * write roll_calls share the etl-pipeline concurrency group, so a roll
 * call's bill cannot change between the read and the update.
 */
export async function fillVoteBillIds(
  supabase: SupabaseClient,
  rollCalls: RollCall[]
): Promise<LoadOperationResult> {
  const result: LoadOperationResult = { count: 0, errors: [] };
  // Every roll call in the run: the stored row decides whether it has a bill,
  // even when this run's copy arrived without one.
  const ids = [...new Set(rollCalls.map((r) => r.id))];
  if (ids.length === 0) return result;

  const byBill = new Map<string, string[]>();
  for (const batch of chunk(ids, 100)) {
    try {
      const { data, error } = await supabase
        .from('roll_calls')
        .select('id, bill_id')
        .in('id', batch)
        .not('bill_id', 'is', null);
      if (error) {
        result.errors.push(`Vote bill links: reading roll calls: ${error.message}`);
        continue;
      }
      for (const rc of (data ?? []) as { id: string; bill_id: string | null }[]) {
        if (rc.bill_id) byBill.set(rc.bill_id, [...(byBill.get(rc.bill_id) ?? []), rc.id]);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`Vote bill links: reading roll calls: ${message}`);
    }
  }

  for (const [billId, rollCallIds] of byBill) {
    for (const batch of chunk(rollCallIds, 100)) {
      try {
        const { count, error } = await supabase
          .from('votes')
          .update({ bill_id: billId }, { count: 'exact' })
          .in('roll_call_id', batch)
          .is('bill_id', null);
        if (error) result.errors.push(`Vote bill links for ${billId}: ${error.message}`);
        else result.count += count ?? 0;
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        result.errors.push(`Vote bill links for ${billId}: ${message}`);
      }
    }
  }

  return result;
}

/**
 * Batches of 100, except that each ballot by name goes in one statement. Who
 * was elected is counted from its rows, so a page read between two batches
 * would name the wrong winner (and be cached). For the same reason a ballot
 * is only ever stored whole: see ballotOnRecord.
 */
export function voteBatches(votes: Vote[]): Vote[][] {
  const ballots = new Map<string | null | undefined, Vote[]>();
  for (const v of votes) if (v.position === 'Candidate') ballots.set(v.roll_call_id, []);
  const rest = votes.filter((v) => {
    const ballot = ballots.get(v.roll_call_id);
    ballot?.push(v);
    return !ballot;
  });
  return [...chunk(rest, 100), ...ballots.values()];
}

/**
 * What is stored of a ballot by name before it is saved: nothing, the same
 * answers, or why it must be left alone. Saving over other rows would keep
 * them (votes are insert-only) and add the missing ones, a mix of two
 * readings that can name the wrong winner.
 */
async function ballotOnRecord(supabase: SupabaseClient, ballot: Vote[]): Promise<{ stored: 'none' | 'same' } | { problem: string }> {
  const id = ballot[0].roll_call_id;
  const { data, error } = await supabase
    .from('votes')
    .select('politician_id, position, candidate')
    .eq('roll_call_id', id)
    .limit(1000);
  if (error) return { problem: `Votes: ${id} was not saved, what is stored could not be read: ${error.message}` };
  const rows = (data ?? []) as Array<{ politician_id: string; position: string; candidate: string | null }>;
  if (rows.length === 0) return { stored: 'none' };
  const answers = new Map(rows.map((r) => [r.politician_id, answerWord(r)]));
  const right = ballot.filter((v) => answers.get(v.politician_id) === answerWord(v)).length;
  if (right === ballot.length && rows.length === ballot.length) return { stored: 'same' };
  return {
    problem:
      `Votes: ${id} was not saved, ${rows.length} rows are stored already and ${right} of them match this reading of ${ballot.length}. ` +
      `Nothing was changed. To compare with the Clerk's record: npx tsx --env-file=.env etl/repairSpeakerBallots.ts ${id}`,
  };
}

/**
 * Upserts votes to Supabase.
 *
 * Uses the canonical roll-call/member key for deduplication.
 * Votes are considered immutable facts - we don't overwrite existing votes.
 */
async function upsertVotes(
  supabase: SupabaseClient,
  votes: Vote[],
  unsavedRollCalls: Set<string> = new Set()
): Promise<LoadOperationResult> {
  const result: LoadOperationResult = { count: 0, errors: [] };

  if (votes.length === 0) {
    return result;
  }

  for (const batch of voteBatches(votes)) {
    // Sent only with votes by name, so other votes load without the column.
    const byName = batch.some((v) => v.position === 'Candidate');
    try {
      if (byName) {
        // Without its roll call a ballot is on no page, and the one before it
        // would look like the last. The next run saves both.
        const id = batch[0].roll_call_id;
        if (id && unsavedRollCalls.has(id)) {
          const problem = `Votes: ${id} was not saved, because its roll call was not`;
          result.errors.push(problem);
          logger.error(problem);
          continue;
        }
        const before = await ballotOnRecord(supabase, batch);
        if ('problem' in before) {
          result.errors.push(before.problem);
          logger.error(before.problem);
          continue;
        }
        if (before.stored === 'same') continue;
      }
      const rows = batch.map((v) => ({
        politician_id: v.politician_id,
        bill_id: v.bill_id,
        roll_call_id: v.roll_call_id,
        position: v.position,
        ...(byName ? { candidate: v.candidate ?? null } : {}),
        voted_at: v.voted_at,
        source_url: v.source_url,
      }));
      // Use a conflict resolution strategy that doesn't overwrite
      // We use ON CONFLICT DO NOTHING for votes since they're immutable facts.
      // A ballot by name is a plain insert: if any of its rows is there after
      // all, the whole statement fails and nothing is mixed.
      const { data, error } = await (byName
        ? supabase.from('votes').insert(rows)
        : supabase.from('votes').upsert(rows, {
            // Migration 003 promotes this to the canonical UNIQUE constraint.
            onConflict: 'roll_call_id,politician_id',
            ignoreDuplicates: true, // Don't update existing votes
          })
      ).select();

      if (error) {
        // Handle specific error cases
        if (error.code === '23503') {
          // Foreign key violation
          result.errors.push(`Votes FK error: ${error.message}`);
          logger.error('Votes foreign key error', error);
        } else {
          result.errors.push(`Votes upsert error: ${error.message}`);
          logger.error('Votes upsert error', error);
        }
      } else {
        result.count += data?.length || batch.length;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`Votes batch error: ${message}`);
      logger.error('Votes batch error', error);
    }
  }

  return result;
}

/**
 * Upserts bill_committee_routings to Supabase.
 *
 * Primary key is (bill_id, committee_code, COALESCE(subcommittee_code, '')).
 * Caller is responsible for ensuring bills are loaded FIRST (FK constraint).
 */
export async function upsertBillCommitteeRoutings(
  supabase: SupabaseClient,
  routings: BillCommitteeRouting[]
): Promise<LoadOperationResult> {
  const result: LoadOperationResult = { count: 0, errors: [] };
  if (routings.length === 0) return result;

  // What a row does not know (null) stays as it is stored (see groupByColumns). Only the code says something with null: no subcommittee.
  const known = (row: object = {}) => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null));
  const batchesOf = (rows: BillCommitteeRouting[], onlyNew: boolean) => groupByColumns(rows.map(({ guess, ...r }) => ({
    ...(onlyNew && known(guess)), ...known(r), subcommittee_code: r.subcommittee_code, updated_at: new Date().toISOString(),
  }))).flatMap((group) => chunk(group, 100).map((batch) => ({ batch, onlyNew })));
  // First the guesses, for the rows we do not have. Then what we know, for all.
  for (const { batch, onlyNew } of [...batchesOf(routings.filter((r) => r.guess), true), ...batchesOf(routings, false)]) {
    try {
      const { data, error } = await supabase
        .from('bill_committee_routings')
        .upsert(
          batch,
          {
            // PK is composite (bill_id, committee_code, COALESCE(subcommittee_code, '')).
            // Supabase upsert only accepts a comma-separated column list for
            // onConflict; the COALESCE expression in the migration handles the null
            // case at the DB level. We pass the three columns directly.
            onConflict: 'bill_id,committee_code,subcommittee_code',
            ignoreDuplicates: onlyNew,
          }
        )
        .select();

      if (error) {
        if (error.code === '23503') {
          result.errors.push(`Routings FK error (bills not loaded first?): ${error.message}`);
          logger.error('Routings FK error', error);
        } else {
          result.errors.push(`Routings upsert error: ${error.message}`);
          logger.error('Routings upsert error', error);
        }
      } else {
        if (!onlyNew) result.count += data?.length || batch.length;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`Routings batch error: ${message}`);
      logger.error('Routings batch error', error);
    }
  }
  return result;
}

/**
 * Upserts bill_cosponsors to Supabase.
 *
 * Primary key is (bill_id, bioguide_id). Caller ensures bills loaded first.
 */
export async function upsertBillCosponsors(
  supabase: SupabaseClient,
  cosponsors: BillCosponsor[]
): Promise<LoadOperationResult> {
  const result: LoadOperationResult = { count: 0, errors: [] };
  if (cosponsors.length === 0) return result;

  // A day that a row leaves out stays as it is stored (see groupByColumns).
  const rows = cosponsors.map((c) => Object.fromEntries(Object.entries(c).filter(([, value]) => value !== undefined)));
  const batches = groupByColumns(rows).flatMap((group) => chunk(group, 100));
  for (const batch of batches) {
    try {
      const { data, error } = await supabase
        .from('bill_cosponsors')
        .upsert(
          batch,
          {
            onConflict: 'bill_id,bioguide_id',
            ignoreDuplicates: false,
          }
        )
        .select();

      if (error) {
        if (error.code === '23503') {
          result.errors.push(`Cosponsors FK error (bills not loaded first?): ${error.message}`);
          logger.error('Cosponsors FK error', error);
        } else {
          result.errors.push(`Cosponsors upsert error: ${error.message}`);
          logger.error('Cosponsors upsert error', error);
        }
      } else {
        result.count += data?.length || batch.length;
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      result.errors.push(`Cosponsors batch error: ${message}`);
      logger.error('Cosponsors batch error', error);
    }
  }
  return result;
}

/**
 * Logs committee codes that aren't in our static glossary to
 * unknown_committee_codes. Increments occurrence_count on conflict.
 *
 * Quarterly review picks up the top entries to add to committees.ts.
 */
export async function upsertUnknownCommitteeCodes(
  supabase: SupabaseClient,
  codes: Array<{ committee_code: string; subcommittee_code: string | null }>
): Promise<LoadOperationResult> {
  const result: LoadOperationResult = { count: 0, errors: [] };
  if (codes.length === 0) return result;

  const now = new Date().toISOString();
  // Try insert; on conflict bump last_seen_at + occurrence_count.
  // Supabase JS doesn't have native "increment" via upsert payload, so we use
  // an RPC-free approach: fetch existing, then insert OR update individually.
  // At realistic volumes (a handful of unknowns per day) this is fine.
  for (const code of codes) {
    try {
      const subKey = code.subcommittee_code ?? '';
      const { data: existing } = await supabase
        .from('unknown_committee_codes')
        .select('occurrence_count')
        .eq('committee_code', code.committee_code)
        .filter('subcommittee_code', code.subcommittee_code == null ? 'is' : 'eq', code.subcommittee_code ?? null)
        .maybeSingle();

      if (existing) {
        const { error } = await supabase
          .from('unknown_committee_codes')
          .update({
            last_seen_at: now,
            occurrence_count: ((existing as any).occurrence_count || 0) + 1,
          })
          .eq('committee_code', code.committee_code)
          .filter('subcommittee_code', code.subcommittee_code == null ? 'is' : 'eq', code.subcommittee_code ?? null);
        if (error) {
          result.errors.push(`Unknown committee code update error (${code.committee_code}/${subKey}): ${error.message}`);
        } else {
          result.count++;
        }
      } else {
        const { error } = await supabase
          .from('unknown_committee_codes')
          .insert({
            committee_code: code.committee_code,
            subcommittee_code: code.subcommittee_code,
            first_seen_at: now,
            last_seen_at: now,
            occurrence_count: 1,
          });
        if (error) {
          result.errors.push(`Unknown committee code insert error (${code.committee_code}/${subKey}): ${error.message}`);
        } else {
          result.count++;
        }
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      result.errors.push(`Unknown committee codes batch error: ${message}`);
      logger.error('Unknown committee codes batch error', err);
    }
  }
  return result;
}

// =============================================================================
// UTILITY FUNCTIONS
// =============================================================================

/**
 * Checks if required tables exist in Supabase.
 */
export async function checkTablesExist(config: ETLConfig): Promise<boolean> {
  const supabase = getSupabaseClient(config);

  const tables = ['politicians', 'bills', 'roll_calls', 'votes'];

  for (const table of tables) {
    try {
      const { error } = await supabase.from(table).select('id').limit(1);

      if (error) {
        logger.error(`Table '${table}' check failed: ${error.message}`);
        return false;
      }
    } catch (error) {
      logger.error(`Table '${table}' check error`, error);
      return false;
    }
  }

  return true;
}

/**
 * Gets counts of existing records in each table.
 */
export async function getExistingCounts(
  config: ETLConfig
): Promise<{ politicians: number; bills: number; votes: number }> {
  const supabase = getSupabaseClient(config);

  const counts = { politicians: 0, bills: 0, votes: 0 };

  try {
    const [politiciansRes, billsRes, votesRes] = await Promise.all([
      supabase.from('politicians').select('id', { count: 'exact', head: true }),
      supabase.from('bills').select('id', { count: 'exact', head: true }),
      supabase.from('votes').select('id', { count: 'exact', head: true }),
    ]);

    counts.politicians = politiciansRes.count || 0;
    counts.bills = billsRes.count || 0;
    counts.votes = votesRes.count || 0;
  } catch (error) {
    logger.error('Failed to get existing counts', error);
  }

  return counts;
}
