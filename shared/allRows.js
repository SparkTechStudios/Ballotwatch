// Supabase answers with at most 1,000 rows, and says nothing about the rest.
const PAGE = 1000

/**
 * Every row of a query. `query` makes it anew for each page. `orderBy` must
 * settle the order, or pages repeat some rows and miss others.
 */
export async function allRows(query, orderBy) {
  const rows = []
  for (let offset = 0; ; offset += PAGE) {
    const { data, error } = await query().order(orderBy).range(offset, offset + PAGE - 1)
    if (error) throw new Error(error.message)
    rows.push(...(data || []))
    if (!data || data.length < PAGE) return rows
  }
}
