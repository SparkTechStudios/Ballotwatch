import { supabase } from '../lib/supabase'
import { haveOtherSuffix, nameWords, plainName, readingName, readName, suffixOf } from '../../shared/memberNames.js'
import { politicianMatches } from '../utils/politicianMatch'
import { toStateAbbr } from '../utils/states'

/**
 * Whom in Congress a typed name means: `name` and `state` of the one member it fits. With them the FEC finds the Mike Johnson of
 * Louisiana, and not one of the hundreds of other Johnsons. `isSeveral` when it fits more than one, or is a last name alone that
 * nobody in Congress has. `isUnread` when the list of members could not be read. Neither can be compared with anybody.
 */
export async function typedMember(typed) {
  const words = readName(typed).tokens
  if (!words.length) return { isSeveral: true }
  try {
    // All of them, about 550: the database would not find Velázquez under "Velazquez".
    const { data, error } = await supabase.from('politicians').select('id, name, state').limit(1000)
    if (error || !data?.length) return { isUnread: true }
    const fitting = data.filter((member) => politicianMatches(member, words.join(' ')) && !haveOtherSuffix(typed, member.name))
    // "John Rose" also begins the name of a John Rosen. Whoever has just these words is meant.
    const whole = fitting.filter((member) => { const has = nameWords(member.name); return words.every((word) => has.includes(plainName(word))) })
    const found = whole.length ? whole : fitting
    if (found.length === 1) {
      // Our record leaves most of these out, and the FEC knows whose "Sr." it is.
      const name = readingName(found[0].name), added = suffixOf(name) ? null : suffixOf(typed)
      return { name: added ? `${name} ${added}` : name, state: toStateAbbr(found[0].state) || '' }
    }
    return { isSeveral: found.length > 1 || words.length < 2 }
  } catch {
    return { isUnread: true }
  }
}
