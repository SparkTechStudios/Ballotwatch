#!/usr/bin/env npx ts-node
/**
 * ETL Pipeline Runner
 *
 * Main entry point for the vote tracking ETL pipeline.
 * Orchestrates the Extract → Transform → Load workflow.
 *
 * Usage:
 *   npx ts-node etl/run.ts                    # Run full pipeline
 *   npx ts-node etl/run.ts --dry-run          # Preview without writing to DB
 *   npx ts-node etl/run.ts --days 30          # Fetch last 30 days of votes
 *
 * Environment Variables:
 *   CONGRESS_API_KEY         - Required: Congress.gov API key
 *   SUPABASE_URL             - Required: Supabase project URL
 *   SUPABASE_SERVICE_ROLE_KEY - Required: Supabase service role key
 *   OPENAI_API_KEY           - Optional: For the explanations written from a bill's text
 *   ETL_DAYS_BACK            - Optional: Days of history to fetch (default: 7)
 *   ETL_MAX_VOTES            - Optional: Max votes per run (default: 100)
 *   ETL_DRY_RUN              - Optional: Set to 'true' for dry run mode
 */

import { getCurrentCongress, getSeatedCongress } from '../shared/congressCalendar.js';
import type { ETLRunResult, ETLConfig, TransformedData, Bill } from './types.js';
import type { LoadResult } from './types.js';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createClient } from '@supabase/supabase-js';
import { extractRecentVotes, type VoteExtractReport } from './extractHouseVotes.js';
import { extractIntroducedBills, listBills, type ListedBills } from './extractIntroducedBills.js';
import { transformVoteData, validateTransformedData, getTransformStats } from './transform.js';
import { loadToSupabase, checkTablesExist, getExistingCounts, mergeIntroducedBill } from './load.js';
import { preWarmBillExplanations } from './preWarmBillExplanations.js';
import { computeMemberStats, type ComputeStatsResult } from './computeStats.js';
import { fetchCRSSummaries } from './fetchCRS.js';
import { syncMemberTerms } from './memberTerms.js';
import { isNewCongress, readDates, rememberDates, syncBillFacts, takeOut, type Missing } from './billFacts.js';
import { loadConfig, logger, setLogLevel, LogLevel } from './utils.js';

// =============================================================================
// CLI ARGUMENT PARSING
// =============================================================================

interface CLIOptions {
  dryRun: boolean;
  backfillExplanations: boolean;
  skipPrewarm: boolean;
  days: number;
  verbose: boolean;
}

const OPTIONS = ['--dry-run', '--backfill-explanations', '--skip-prewarm', '--verbose', '-v', '--days'];

export function parseArgs(args = process.argv.slice(2)): CLIOptions {
  // A command from an old note, such as --enrich-only, must not start the whole import.
  const unknown = args.find((a) => a.startsWith('-') && !OPTIONS.includes(a));
  if (unknown) throw new Error(`"${unknown}" is not an option of the import (${OPTIONS.join(', ')}). Nothing was started.`);

  const options: CLIOptions = {
    dryRun: args.includes('--dry-run'),
    backfillExplanations: args.includes('--backfill-explanations'),
    skipPrewarm: args.includes('--skip-prewarm'),
    days: 7,
    verbose: args.includes('--verbose') || args.includes('-v'),
  };

  // Parse --days argument
  const daysIndex = args.indexOf('--days');
  if (daysIndex !== -1 && args[daysIndex + 1]) {
    const days = parseInt(args[daysIndex + 1], 10);
    if (!isNaN(days) && days > 0) {
      options.days = days;
    }
  }

  return options;
}

export function shouldMarkSuccessfulRun(
  loadResult: LoadResult,
  statsResult: ComputeStatsResult | null,
  config: ETLConfig
): boolean {
  return (
    !config.dryRun &&
    loadResult.errors.length === 0 &&
    (statsResult?.errors.length ?? 0) === 0
  );
}

export async function markLastSuccessfulRun(
  config: ETLConfig,
  timestamp: Date = new Date()
): Promise<void> {
  if (config.dryRun) return;

  const supabase = createClient(config.supabaseUrl, config.supabaseServiceKey, {
    auth: {
      autoRefreshToken: false,
      persistSession: false,
    },
  });

  const iso = timestamp.toISOString();
  const { error } = await supabase
    .from('etl_metadata')
    .upsert({
      key: 'last_successful_run',
      value: iso,
      updated_at: iso,
    }, { onConflict: 'key' });

  if (error) {
    throw new Error(`Failed to update last_successful_run: ${error.message}`);
  }
}

/**
 * Minutes after the job deadline before the process ends itself. Work already
 * running at the deadline (a request, a pre-warm bill, a write) finishes in
 * this time; anything still running after it is stopped here, with a log
 * line, rather than by GitHub's cancel at timeout-minutes.
 */
export const WATCHDOG_GRACE_MINUTES = 15;

/** The list of all bills takes about a minute, and so do their bulk files. These are for a slow server. */
const BILL_LIST_BUDGET_MINUTES = 10;
const BILL_FILES_BUDGET_MINUTES = 10;

/**
 * ETL_TIME_LIMITS=off turns every deadline and the watchdog off. For runs
 * whose own workflow limit is hours, like the 600-day procedural backfill.
 */
export function timeLimitsOn(): boolean {
  return process.env.ETL_TIME_LIMITS !== 'off';
}

/** A positive number of minutes from the environment, else the default. */
function minutesFromEnv(name: string, fallback: number): number {
  const value = Number(process.env[name]);
  return Number.isFinite(value) && value > 0 ? value : fallback;
}

/** Validation errors are reported, not fatal: the valid rows still load. */
function reportValidation(data: TransformedData, result: ETLRunResult): void {
  const validationErrors = validateTransformedData(data);
  if (validationErrors.length > 0) {
    logger.error('Validation errors found:', validationErrors);
    result.errors.push(...validationErrors);
  }
}

/**
 * The run's total across the votes load and the introduced-bills load. Bill
 * counts are upserts: a bill both feeds produce is written twice.
 */
export function combineLoadResults(votes: LoadResult, bills: LoadResult): LoadResult {
  return {
    politiciansUpserted: votes.politiciansUpserted + bills.politiciansUpserted,
    billsUpserted: votes.billsUpserted + bills.billsUpserted,
    rollCallsUpserted: votes.rollCallsUpserted + bills.rollCallsUpserted,
    votesInserted: votes.votesInserted + bills.votesInserted,
    billCommitteeRoutingsUpserted:
      (votes.billCommitteeRoutingsUpserted ?? 0) + (bills.billCommitteeRoutingsUpserted ?? 0),
    billCosponsorsUpserted: (votes.billCosponsorsUpserted ?? 0) + (bills.billCosponsorsUpserted ?? 0),
    unknownCommitteeCodesLogged:
      (votes.unknownCommitteeCodesLogged ?? 0) + (bills.unknownCommitteeCodesLogged ?? 0),
    errors: [...votes.errors, ...bills.errors],
  };
}

// =============================================================================
// MAIN ETL PIPELINE
// =============================================================================

async function runETLPipeline(options: CLIOptions): Promise<ETLRunResult> {
  const startTime = new Date();
  const result: ETLRunResult = {
    success: false,
    extractedVotes: 0,
    transformedRecords: { politicians: 0, bills: 0, votes: 0 },
    errors: [],
    startTime,
    endTime: startTime,
  };

  try {
    // Load configuration
    logger.info('Loading configuration...');
    const config = loadConfig();

    // Apply CLI overrides
    config.dryRun = options.dryRun || config.dryRun;
    config.daysBack = options.days;

    logger.info('Configuration loaded', {
      supabaseUrl: config.supabaseUrl.replace(/https:\/\/([^.]+).*/, 'https://$1...'),
      daysBack: config.daysBack,
      maxVotesPerRun: config.maxVotesPerRun,
      dryRun: config.dryRun,
    });

    // Check database connectivity
    logger.info('Checking database connectivity...');
    const tablesExist = await checkTablesExist(config);
    if (!tablesExist) {
      throw new Error('Required database tables do not exist');
    }

    // Log existing counts
    const existingCounts = await getExistingCounts(config);
    logger.info('Existing records in database', existingCounts);

    // Run long-form explanation backfill only (skips extract/transform/load).
    // Used by the etl-backfill-explanations.yml workflow to drain the
    // bill_explanations backlog in a single 6-hour run.
    if (options.backfillExplanations) {
      logger.info('Running explanation backfill only (skipping all other phases)...');
      // Let ETL_PREWARM_MAX override (workflow_dispatch input). Default 100k
      // means "every bill in ETL_EXPLAIN_CONGRESSES" in practice.
      const envCap = parseInt(process.env.ETL_PREWARM_MAX || '', 10);
      const cap = Number.isFinite(envCap) && envCap > 0 ? envCap : 100_000;
      const prewarmResult = await preWarmBillExplanations(config, cap);
      logger.info('Backfill complete', prewarmResult);
      result.success = prewarmResult.errors.length < Math.max(prewarmResult.scanned, 1);
      result.errors = prewarmResult.errors.slice(0, 20);
      result.endTime = new Date();
      return result;
    }

    // Time limits. GitHub kills the daily job at 60 minutes
    // (timeout-minutes in .github/workflows/etl-daily.yml). Every phase that
    // waits on Congress.gov stops starting new work by these deadlines, so a
    // slow Congress.gov shortens the run instead of killing it. On 2026-12-05
    // and 12-06 a failing Congress.gov stretched the bill listing from 5
    // minutes to 43; both runs were cancelled before any vote was written.
    const jobDeadline = timeLimitsOn()
      ? startTime.getTime() + minutesFromEnv('ETL_JOB_BUDGET_MINUTES', 50) * 60_000
      : Number.POSITIVE_INFINITY;

    // ===========================================
    // EXTRACT PHASE
    // ===========================================
    logger.info('=== EXTRACT PHASE ===');
    const votesDeadline = timeLimitsOn()
      ? Math.min(startTime.getTime() + minutesFromEnv('ETL_VOTES_BUDGET_MINUTES', 20) * 60_000, jobDeadline)
      : Number.POSITIVE_INFINITY;
    const votesReport: VoteExtractReport = { skippedForTime: 0, cutShort: [], officialResults: new Map(), senateWords: new Map() };
    const extractedData = await extractRecentVotes(config, startTime, votesDeadline, votesReport);
    result.extractedVotes = extractedData.length;
    // What was fetched still loads. A cut-short fetch fails the run and keeps
    // the freshness marker where it was: the site must not call the day
    // complete while some of its roll calls are missing.
    let votesComplete = votesReport.cutShort.length === 0;
    if (!votesComplete) {
      result.errors.push(
        `Votes: time limit reached in ${votesReport.cutShort.join(', ')}; ` +
        `${votesReport.skippedForTime} roll calls wait for the next run`
      );
    }

    if (votesReport.failed?.length) {
      votesComplete = false;
      result.errors.push(...votesReport.failed);
    }

    if (extractedData.length === 0) {
      logger.warn('No vote events in window — continuing with introduced-bills phase');
    } else {
      logger.info(`Extracted ${extractedData.length} vote events`);
    }

    // ===========================================
    // TRANSFORM PHASE
    // ===========================================
    logger.info('=== TRANSFORM PHASE ===');
    const transformedData = transformVoteData(extractedData, config);
    transformedData.officialResults = votesReport.officialResults;
    transformedData.senateWords = votesReport.senateWords;
    // A House roll call that could not be read right is left out whole, so the
    // day is not complete either.
    if (transformedData.refused?.length) {
      votesComplete = false;
      result.errors.push(...transformedData.refused);
    }
    reportValidation(transformedData, result);
    logger.info('Transform statistics', getTransformStats(transformedData));

    // ===========================================
    // LOAD PHASE (votes)
    // ===========================================
    // The day's roll calls are written first. They take minutes to fetch and
    // are what the site exists to show, so nothing that waits on the
    // Congress.gov bill listing runs ahead of them.
    logger.info('=== LOAD PHASE (votes) ===');
    const loadResult = await loadToSupabase(transformedData, config);
    result.loadResult = loadResult;
    result.errors.push(...loadResult.errors);

    logger.info('Load complete', {
      politiciansUpserted: loadResult.politiciansUpserted,
      billsUpserted: loadResult.billsUpserted,
      votesInserted: loadResult.votesInserted,
    });

    // ===========================================
    // COMPUTE STATS PHASE
    // ===========================================
    // Right after the votes it summarizes: without stats every fresh roll call
    // reads as tally-less on the site. It used to run after the bills, CRS,
    // enrich and pre-warm phases, so on any day the job hit its time limit
    // stats never ran and roll_call_stats stayed at the last lucky run.
    logger.info('=== COMPUTE STATS PHASE ===');
    let statsResult: ComputeStatsResult | null = null;
    try {
      // Refresh older Congresses only when this run also ingested their
      // roll calls, for example during the rollover lookback.
      const current = getCurrentCongress(startTime);
      const congresses = new Set([current, ...extractedData.map(({ vote }) => vote.congress)]);
      statsResult = { membersProcessed: 0, errors: [] };
      for (const congress of congresses) {
        const stats = await computeMemberStats(config, congress);
        statsResult.membersProcessed += stats.membersProcessed;
        statsResult.errors.push(...stats.errors);
      }
      logger.info('Stats computation complete', statsResult);
      if (statsResult.errors.length > 0) {
        result.errors.push(...statsResult.errors.slice(0, 5));
      }
    } catch (statsError) {
      const message = statsError instanceof Error ? statsError.message : String(statsError);
      statsResult = { membersProcessed: 0, errors: [message] };
      result.errors.push(`Stats computation: ${message}`);
      logger.warn('Stats computation failed', statsError);
    }

    // The freshness marker is written as soon as the votes and their stats
    // are in: the bills, CRS, AI and pre-warm phases after this can take the
    // rest of the hour, and the site's "updated" time is about the votes.
    let markerFailed = false;
    if (votesComplete && shouldMarkSuccessfulRun(loadResult, statsResult, config)) {
      const markedAt = new Date();
      try {
        await markLastSuccessfulRun(config, markedAt);
        logger.info('ETL metadata updated', { last_successful_run: markedAt.toISOString() });
      } catch (metadataError) {
        const message = metadataError instanceof Error ? metadataError.message : String(metadataError);
        markerFailed = true;
        result.errors.push(message);
        logger.error('ETL metadata update failed', metadataError);
      }
    } else if (!config.dryRun) {
      logger.warn('Skipping last_successful_run update: the votes were cut short, not read or refused, or the votes load or stats had errors', {
        votesCutShort: votesReport.cutShort,
        votesFailed: votesReport.failed?.length ?? 0,
        votesRefused: transformedData.refused?.length ?? 0,
        loadErrors: loadResult.errors.length,
        statsErrors: statsResult?.errors.length ?? 0,
      });
    }

    // ===========================================
    // MEMBER TERMS PHASE
    // ===========================================
    // Since when each member serves, and until when (memberTerms.ts). It runs
    // after the votes, which it must never hold back: a failure is a warning,
    // and the next run tries again. `politicians` already holds what this run
    // wrote there, and the step leaves it that way.
    logger.info('=== MEMBER TERMS PHASE ===');
    try {
      const db = createClient(config.supabaseUrl, config.supabaseServiceKey, {
        auth: { autoRefreshToken: false, persistSession: false },
      });
      await syncMemberTerms(db, { dryRun: config.dryRun });
    } catch (termsError) {
      const message = termsError instanceof Error ? termsError.message : String(termsError);
      result.errors.push(`Member terms: ${message}`);
      logger.warn(`Member terms not updated: ${message}`);
    }

    // ===========================================
    // BILL FILES PHASE
    // ===========================================
    // The facts of every bill of one Congress: Congress.gov's own list, and then
    // Congress's bulk files (billFacts.ts). A failure is a warning: the next phase
    // then asks Congress.gov as if there were no files, and the next run tries again.
    const within = (minutes: number) => (timeLimitsOn() ? Math.min(Date.now() + minutes * 60_000, jobDeadline) : undefined);
    const billsDb = createClient(config.supabaseUrl, config.supabaseServiceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const updateBills = async (congress: number): Promise<{ list: ListedBills; inFiles?: Set<string>; missing?: Missing[] }> => {
      logger.info(`=== BILL FILES PHASE (Congress ${congress}) ===`);
      const { bills: list, errors } = await listBills(config, { congress, deadline: within(BILL_LIST_BUDGET_MINUTES) });
      result.errors.push(...errors.slice(0, 5));
      try {
        return { list, ...(await syncBillFacts(billsDb, { congress, list, dryRun: config.dryRun, deadline: within(BILL_FILES_BUDGET_MINUTES) })) };
      } catch (filesError) {
        const message = filesError instanceof Error ? filesError.message : String(filesError);
        result.errors.push(`Bill files: ${message}`);
        logger.warn(`Bill files not used: ${message}`);
        return { list };
      }
    };
    // The Congress that sits: the run in the night before noon on January 3 is the last one of the old Congress.
    const billCongress = getSeatedCongress(startTime);
    const { list, inFiles, missing = [] } = await updateBills(billCongress);

    // ===========================================
    // INTRODUCED BILLS PHASE
    // ===========================================
    // What changed since the files saw it: see extractIntroducedBills.ts. A bill the vote
    // feed also produced is merged (sponsor, stage, real title) and written
    // again; the loader keeps any stored title and dates (mergeBillRow). A
    // failure here must not break the vote pipeline, so it's fully isolated.
    logger.info('=== INTRODUCED BILLS PHASE ===');
    let introPayload: TransformedData | null = null;
    let introDates: ReadonlyMap<string, number> = new Map();
    try {
      const introDeadline = timeLimitsOn()
        ? Math.min(Date.now() + minutesFromEnv('ETL_INTRO_BILLS_BUDGET_MINUTES', 25) * 60_000, jobDeadline)
        : Number.POSITIVE_INFINITY;
      const intro = await extractIntroducedBills(config, {
        congress: billCongress,
        list,
        inFiles,
        // Without them nobody can tell an older answer from a newer one, so then this waits for the next night.
        known: await readDates(billsDb, billCongress),
        askAgain: new Set(missing.map(({ row }) => row.bill_id!)),
        deadline: introDeadline,
      });
      const introBills = new Map<string, Bill>();
      for (const bill of intro.bills) {
        const existing = transformedData.bills.get(bill.id);
        // Vote-derived bill already present; merge sponsor + stage onto it
        // and let the feed's real title replace the vote-feed stub.
        const merged = existing ? mergeIntroducedBill(existing, bill) : bill;
        introBills.set(bill.id, merged);
        transformedData.bills.set(bill.id, merged);
      }
      // load.ts persists routings/cosponsors after the bills upsert (FK order).
      introPayload = {
        politicians: new Map(),
        bills: introBills,
        rollCalls: new Map(),
        votes: [],
        billCommitteeRoutings: intro.routings,
        billCosponsors: intro.cosponsors,
        unknownCommitteeCodes: intro.unknownCommitteeCodes,
      };
      introDates = intro.dates;

      logger.info('Introduced bills merged', intro.stats);
      if (intro.stats.errors.length > 0) {
        result.errors.push(...intro.stats.errors.slice(0, 5));
      }
    } catch (introError) {
      const message = introError instanceof Error ? introError.message : String(introError);
      logger.warn('Introduced-bills phase failed, continuing', message);
      result.errors.push(`Introduced bills: ${message}`);
    }

    result.transformedRecords = {
      politicians: transformedData.politicians.size,
      bills: transformedData.bills.size,
      votes: transformedData.votes.length,
    };

    // The bills load is reported like the votes load, but it cannot stop the
    // run or the freshness marker: the votes and stats are already saved.
    let billsLoadErrors = 0;
    if (introPayload) {
      reportValidation(introPayload, result);
      logger.info('=== LOAD PHASE (bills) ===');
      try {
        // First, so that tomorrow's files put nothing older in the place of what gets there.
        if (!config.dryRun) await rememberDates(billsDb, billCongress, introDates, { part: true });
        const billsLoad = await loadToSupabase(introPayload, config);
        billsLoadErrors = billsLoad.errors.length;
        result.loadResult = combineLoadResults(loadResult, billsLoad);
        result.errors.push(...billsLoad.errors);
        logger.info('Load complete', {
          billsUpserted: billsLoad.billsUpserted,
          routingsUpserted: billsLoad.billCommitteeRoutingsUpserted ?? 0,
          cosponsorsUpserted: billsLoad.billCosponsorsUpserted ?? 0,
        });
        // After an error, or when this cannot be saved, they are only asked for again.
        if (!config.dryRun && !billsLoadErrors) {
          await rememberDates(billsDb, billCongress, introDates).catch((error) => logger.warn('Bills: not marked as read', error));
          const { billCosponsors = [], billCommitteeRoutings = [] } = introPayload;
          await takeOut(billsDb, missing, { bill_cosponsors: billCosponsors, bill_committee_routings: billCommitteeRoutings }, introDates)
            .catch((error) => logger.warn('Bills: not everything that Congress took off was taken out', error));
        }
      } catch (billsLoadError) {
        const message = billsLoadError instanceof Error ? billsLoadError.message : String(billsLoadError);
        billsLoadErrors = 1;
        result.errors.push(`Bills load: ${message}`);
        logger.error('Bills load failed, continuing', billsLoadError);
      }
    }

    // The last bills of a Congress are signed in the weeks after it.
    if (isNewCongress(billCongress, startTime)) await updateBills(billCongress - 1);

    // ===========================================
    // CRS SUMMARY PHASE
    // ===========================================
    logger.info('=== CRS SUMMARY PHASE ===');
    try {
      const crsResult = await fetchCRSSummaries(config, undefined, jobDeadline);
      logger.info('CRS summaries complete', crsResult);
      if (crsResult.errors.length > 0) {
        result.errors.push(...crsResult.errors.slice(0, 5));
      }
    } catch (crsError) {
      logger.warn('CRS summary phase failed, continuing', crsError);
    }

    // ===========================================
    // PRE-WARM PHASE (Long-form bill_explanations)
    // ===========================================
    // Last on purpose: it is the only open-ended phase, so it should absorb
    // leftover time rather than spend the budget everything else depends on.
    if (!options.skipPrewarm) {
      logger.info('=== PRE-WARM PHASE ===');
      try {
        const prewarmResult = await preWarmBillExplanations(config, undefined, jobDeadline);
        logger.info('Pre-warm complete', prewarmResult);
        if (prewarmResult.errors.length > 0) {
          result.errors.push(...prewarmResult.errors.slice(0, 5));
        }
      } catch (prewarmError) {
        logger.warn('Pre-warm phase failed, continuing', prewarmError);
      }
    } else {
      logger.info('Skipping explanation pre-warm (--skip-prewarm flag)');
    }

    // ===========================================
    // FINAL SUMMARY
    // ===========================================
    result.endTime = new Date();
    // The exit status reports every load and a cut-short vote fetch; the
    // freshness marker (written after the stats) needed only the votes.
    result.success =
      votesComplete &&
      !markerFailed &&
      loadResult.errors.length === 0 &&
      billsLoadErrors === 0 &&
      (statsResult?.errors.length ?? 0) === 0;

    const duration = (result.endTime.getTime() - result.startTime.getTime()) / 1000;
    logger.info('=== ETL PIPELINE COMPLETE ===', {
      success: result.success,
      duration: `${duration.toFixed(2)}s`,
      extractedVotes: result.extractedVotes,
      transformedRecords: result.transformedRecords,
      loadedRecords: {
        politicians: (result.loadResult ?? loadResult).politiciansUpserted,
        bills: (result.loadResult ?? loadResult).billsUpserted,
        votes: (result.loadResult ?? loadResult).votesInserted,
      },
      errorCount: result.errors.length,
    });

    return result;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    result.errors.push(message);
    result.endTime = new Date();

    logger.error('ETL Pipeline failed', { error: message, stack: (error as Error).stack });

    return result;
  }
}

// =============================================================================
// ENTRY POINT
// =============================================================================

async function main(): Promise<void> {
  const options = parseArgs();

  // Set log level
  if (options.verbose) {
    setLogLevel(LogLevel.DEBUG);
  }

  console.log(`
╔═══════════════════════════════════════════════════════════════╗
║          Political Vote Tracker - ETL Pipeline                ║
╚═══════════════════════════════════════════════════════════════╝
`);

  logger.info('Starting ETL pipeline...', {
    dryRun: options.dryRun,
    skipPrewarm: options.skipPrewarm,
    days: options.days,
    verbose: options.verbose,
  });

  // The daily run ends itself shortly after its deadline (see
  // WATCHDOG_GRACE_MINUTES), so GitHub never cancels it mid-write. The
  // explanation backfill is long by design and has none.
  if (!options.backfillExplanations && timeLimitsOn()) {
    const limitMinutes = minutesFromEnv('ETL_JOB_BUDGET_MINUTES', 50) + WATCHDOG_GRACE_MINUTES;
    setTimeout(() => {
      console.error(`\n✗ ETL pipeline still running ${limitMinutes} minutes in; stopping it before the workflow limit`);
      process.exit(1);
    }, limitMinutes * 60_000).unref();
  }

  try {
    const result = await runETLPipeline(options);

    if (result.success) {
      console.log('\n✓ ETL pipeline completed successfully');
      process.exit(0);
    } else {
      console.log('\n✗ ETL pipeline completed with errors');
      console.log('Errors:', result.errors.slice(0, 10).join('\n  '));
      process.exit(1);
    }
  } catch (error) {
    console.error('\n✗ ETL pipeline failed:', error);
    process.exit(1);
  }
}

// Run if this is the main module.
const isMain = process.argv[1]
  ? fileURLToPath(import.meta.url) === resolve(process.argv[1])
  : false;

if (isMain) {
  main().catch((error) => {
    console.error('Unhandled error:', error);
    process.exit(1);
  });
}

export { runETLPipeline };
