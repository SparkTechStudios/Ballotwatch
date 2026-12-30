// Types for billSummary.js, for the nightly import.

export interface StoredExplanation { bill_title?: string | null; explanation?: string | null; source_kind?: string | null }

export function explanationHolds(bill: { title?: string | null; crs_summary?: string | null } | null | undefined, row: StoredExplanation | null | undefined): boolean
