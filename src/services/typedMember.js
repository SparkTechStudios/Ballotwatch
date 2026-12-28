import { supabase } from '../lib/supabase'
import { nameWords } from '../../shared/memberNames.js'
import { politicianMatches } from '../utils/politicianMatch'
import { toStateAbbr } from '../utils/states'

/**
 * The state of the one member of Congress whom a typed name means, or '' when it can be several people or nobody.
 * With it the FEC finds the Mike Johnson of Louisiana, and not one of the hundreds of other Johnsons.
 */
export async function stateOfTypedMember(typed) {
  const last = nameWords(typed.includes(',') ? typed.split(',')[0] : typed).at(-1)
  if (!last) return ''
  try {
    const { data } = await supabase.from('politicians').select('id, name, state').ilike('name', `%${last}%`).limit(100)
    const found = (data || []).filter((member) => politicianMatches(member, typed))
    return found.length === 1 ? toStateAbbr(found[0].state) || '' : ''
  } catch {
    return ''
  }
}
