// The Senate's own list of the votes of one session:
// senate.gov/legislative/LIS/roll_call_lists/vote_menu_119_2.xml
//
// A field can hold a tag of its own, as every vote on an amendment does:
//   <question>On the Amendment <measure>S.Amdt. 6758</measure></question>
// A vote on many nominations at once has its fields inside <en_bloc><matter>, a
// number for each nomination and so none for the vote. Each field is looked for by
// itself, and a missing one is ''.

const SIGNS = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" }
const plain = (xml) => xml
  .replace(/<[^>]*>/g, ' ')
  .replace(/&(?:#(\d+|x[\da-f]+)|(\w+));/gi, (sign, code, name) => (code ? String.fromCodePoint(Number(code.replace(/^x/i, '0x'))) : SIGNS[name] ?? sign))
  .replace(/\s+/g, ' ')
  .replace(/ ;/g, ';')
  .trim()

/** The first `tag` in a piece of the list, as plain text. */
export const senateField = (xml, tag) => plain(new RegExp(`<${tag}>([\\s\\S]*?)</${tag}>`).exec(xml)?.[1] ?? '')

/** Every vote in the list, in its order: the newest first. `number` is "00246", `date` is "28-Sep". */
export const senateVotes = (xml) => [...xml.matchAll(/<vote>([\s\S]*?)<\/vote>/g)].map(([, vote]) => ({
  number: senateField(vote, 'vote_number'),
  date: senateField(vote, 'vote_date'),
  issue: vote.includes('<en_bloc>') ? '' : senateField(vote, 'issue'),
  question: senateField(vote, 'question'),
  result: senateField(vote, 'result'),
  title: senateField(vote, 'title'),
}))
