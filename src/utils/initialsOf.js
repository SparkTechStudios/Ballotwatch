import { isSuffix } from '../../shared/memberNames.js'

/** The name somebody signed up with. Whoever used an email address and a password has none. */
export const nameOf = (user) => String(user?.user_metadata?.full_name || user?.user_metadata?.name || '').trim()

/** What stands in the profile picture: "SH" for a name, "S" for an email address. */
export function initialsOf(user) {
  const words = nameOf(user).split(/\s+/).filter((word) => /\p{L}/u.test(word) && !isSuffix(word))
  const letters = words.length ? [words[0], words.length > 1 && words.at(-1)] : [user?.email]
  return letters.filter(Boolean).map((word) => /[\p{L}\p{N}]/u.exec(word)?.[0] ?? '').join('').toUpperCase()
}
