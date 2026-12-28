import { supabase } from '../lib/supabase'
import { nameWords, readingName } from '../../shared/memberNames.js'
import { politicianMatches } from '../utils/politicianMatch'
import { toStateAbbr } from '../utils/states'

/**
 * Whom in Congress a typed name means: `name` and `state` of the one member it fits. With them the FEC finds the Mike Johnson of
 * Louisiana, and not one of the hundreds of other Johnsons. `isSeveral` when it fits more than one, or is a last name alone that
 * nobody in Congress has. `isUnread` when the list of members could not be read. Neither can be compared with anybody.
 */
export async function typedMember(typed) {
  const last = nameWords(typed.includes(',') ? typed.split(',')[0] : typed).at(-1)
  if (!last) return { isSeveral: true }
  try {
    const { data, error } = await supabase.from('politicians').select('id, name, state').ilike('name', `%${last}%`).limit(100)
    if (error) return { isUnread: true }
    const found = (data || []).filter((member) => politicianMatches(member, typed))
    if (found.length === 1) return { name: readingName(found[0].name), state: toStateAbbr(found[0].state) || '' }
    return { isSeveral: found.length > 1 || nameWords(typed).length < 2 }
  } catch {
    return { isUnread: true }
  }
}
