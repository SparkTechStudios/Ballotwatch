import { supabase } from '../lib/supabase'
import { haveOtherSuffix, nameWords, readingName, readName, sameGivenName, suffixOf } from '../../shared/memberNames.js'
import { toStateAbbr } from '../utils/states'

/**
 * Whether these words are this member's name. The last one is a whole word of it, and not the first name unless it stands alone.
 * Each of the others is another word of it, a short form of the first name, or an initial. "Ryan Zink" is not Ryan Zinke, and
 * "Angela Angel" not Angela Alsobrooks.
 */
function isNameOf(words, name) {
  const [given, ...rest] = nameWords(readingName(name)), last = words.at(-1)
  if (words.length === 1) return last === given || rest.includes(last)
  if (!rest.includes(last)) return false
  const left = [given, ...rest.toSpliced(rest.lastIndexOf(last), 1)]
  return words.slice(0, -1).every((word) => {
    const at = left.findIndex((each) => each === word || (each === given && sameGivenName(given, word)) || (word.length === 1 && each[0] === word))
    if (at >= 0) left.splice(at, 1)
    return at >= 0
  })
}

/**
 * Whom in Congress a typed name means: `name` and `state` of the one member it fits. With them the FEC finds the Mike Johnson of
 * Louisiana, and not one of the hundreds of other Johnsons. `isSeveral` when it fits more than one, or is a last name alone that
 * nobody in Congress has. `isUnread` when the list of members could not be read. Neither can be compared with anybody.
 */
export async function typedMember(typed) {
  const words = readName(readingName(typed)).tokens
  if (!words.length) return { isSeveral: true }
  try {
    // All of them, about 550: the database would not find Velázquez under "Velazquez".
    const { data, error } = await supabase.from('politicians').select('id, name, state').limit(1000)
    if (error || !data?.length) return { isUnread: true }
    const found = data.filter((member) => isNameOf(words, member.name) && !haveOtherSuffix(typed, member.name))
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
