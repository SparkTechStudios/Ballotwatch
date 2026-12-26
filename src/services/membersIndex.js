import { supabase } from '../lib/supabase'
import { loadMembersIndex, groupMembers } from '../../shared/membersIndex.js'
import { getSeatedCongress } from '../../shared/congressCalendar.js'

export function getMembersIndex(now = new Date()) {
  return loadMembersIndex(supabase, now)
}

// The prerendered page embeds its list as #__bw_page.
export function membersFromPrerender(pageData) {
  if (!pageData || pageData.kind !== 'members' || !Array.isArray(pageData.members)) return null
  // A copy from the Congress before lists who served in that one.
  if (pageData.seated !== getSeatedCongress()) return null
  return { congress: pageData.congress, members: pageData.members, total: pageData.total ?? pageData.members.length, note: pageData.note }
}

export { groupMembers }
