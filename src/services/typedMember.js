import { supabase } from '../lib/supabase'
import { haveOtherSuffix, nameWords, readingName, readName, sameGivenName, suffixOf } from '../../shared/memberNames.js'
import { toStateAbbr } from '../utils/states'
import { hasNamesake } from './donations'

/**
 * How these words are this member's name: "written" as in our record, "short" with a short form of the first name ("Chuck" for
 * Charles), or not at all. They stand in the order of the name, each a whole word of it or an initial, and the last one is no
 * initial. "Ryan Zink" is not Ryan Zinke, "Angela Angel" not Angela Alsobrooks and "Coleman Watson" not Bonnie Watson Coleman.
 */
function howNamed(words, name) {
  const parts = nameWords(readingName(name))
  let place = -1, isShort = false
  for (const [n, word] of words.entries()) {
    const isLast = n === words.length - 1
    place = parts.findIndex((part, at) => at > place && (part === word
      || (!isLast && ((word.length === 1 && part[0] === word) || (at === 0 && sameGivenName(part, word))))))
    if (place < 0) return null
    isShort ||= word.length > 1 && parts[place] !== word
  }
  return isShort ? 'short' : 'written'
}

/**
 * Whom in Congress a typed name means: `name` and `state` of the one member it fits. With them the FEC finds the Mike Johnson of
 * Louisiana, and not one of the hundreds of other Johnsons. `isSeveral` when it fits more than one, or is a last name alone that
 * nobody in Congress has. With `member` it is a short form of that member's name and the name of somebody else who has run: "Jamie
 * Jordan". `isUnread` when the lists could not be read. None of these can be compared with anybody.
 */
export async function typedMember(typed) {
  const words = readName(readingName(typed)).tokens
  if (!words.length) return { isSeveral: true }
  try {
    // All of them, about 550: the database would not find Velázquez under "Velazquez".
    const { data, error } = await supabase.from('politicians').select('id, name, state').limit(1000)
    if (error || !data?.length) return { isUnread: true }
    const by = { written: [], short: [] }
    for (const member of data) if (!haveOtherSuffix(typed, member.name)) by[howNamed(words, member.name)]?.push(member)
    const found = by.written.length ? by.written : by.short
    if (found.length !== 1) return { isSeveral: found.length > 1 || words.length < 2 }
    // Our record leaves most of these out, and the FEC knows whose "Sr." it is.
    const name = readingName(found[0].name), added = suffixOf(name) ? null : suffixOf(typed), state = toStateAbbr(found[0].state) || ''
    if (!by.written.length && await hasNamesake(typed, state)) return { isSeveral: true, member: name }
    return { name: added ? `${name} ${added}` : name, state }
  } catch {
    return { isUnread: true }
  }
}
