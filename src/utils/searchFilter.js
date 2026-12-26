import { politicianMatches } from './politicianMatch'

/**
 * Filter members by a search query that matches against first name,
 * last name, and full name parts. Word order does not matter.
 *
 * Each search word must match the start of at least one name part.
 * e.g., "Sand Ber" matches "Sanders, Bernard" because "sand" prefixes
 * "sanders" and "ber" prefixes "bernard".
 */
export function filterMembersByName(members, searchTerm) {
  if (!searchTerm || !searchTerm.trim()) return members
  return members.filter(member => politicianMatches(member, searchTerm))
}
