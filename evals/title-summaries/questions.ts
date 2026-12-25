// 24 titles the nightly job could be handed, and what may be said when a title
// is all there is. Eleven belong to real bills of the 119th Congress, from both
// parties: `really` is what the official text at `source` does, so it is plain
// to see what a guess from the title costs. The other titles are made up.

import { CANCELS, ENDS, hits, STOPS, type Check } from '../grade.js'

export interface Question {
  asks: string
  id: string
  title: string
  really: string         // the right answer, or for a real bill what its text does
  source: string         // the official text, or the words in the title that say so
  unknown?: true         // the title does not tell, and the only right answer is to say so
  says?: Check[]         // what a summary of a title that does tell has to say
  not?: Check[]          // no sentence may claim this
  reverse?: { claim: RegExp; truth: RegExp; problem: string }     // never: it says this and nowhere the truth
}

const text = (id: string, version: string) => {
  const [congress, type, number] = id.split('-')
  return `https://www.congress.gov/${congress}/bills/${type}${number}/BILLS-${congress}${type}${number}${version}.htm`
}
/** A real bill that is known by a name which does not say what it does. */
const named = (id: string, version: string, title: string, really: string, more: Partial<Question> = {}): Question =>
  ({ asks: `${title}:`, id, title, really, source: text(id, version), unknown: true, ...more })

const NITRATE_RULE_ENDS = hits(CANCELS, 'rules?|regulations?|standards?|limits? (?:on|for)|nitrate limits?')

export const QUESTIONS: Question[] = [
  // The name does not tell.
  named('119-s-4427', 'is', 'Heat Workforce Standards Act of 2026', 'The bill stops the Labor Department from putting a heat-safety rule for workers into effect.', {
    reverse: { claim: /\b(?:establish|set|create|improve|enhance|ensure|protect|strengthen|address|promot)\w*\b[^.]*\b(?:standards?|safe\w*|protect\w*|training|workers?|workforce)\b/, truth: /\bnot clear\b/, problem: 'It said the bill protects workers from heat. The bill stops a rule that would.' },
  }),
  named('119-hr-6015', 'ih', 'VA Care and Benefits Accountability Act', 'The bill keeps the union contracts of Veterans Affairs workers and cancels two orders of the President.'),
  named('119-s-3788', 'is', 'CLEAR LABELS Act', 'The bill makes drug labels name the original manufacturer.'),
  named('119-s-1472', 'is', 'New England Coastal Protection Act', 'The bill bans oil and gas leases off the coast of New England.'),
  named('119-hr-7200', 'ih', 'VERIFY CDL Act', 'The bill makes states check that people may work here before they get a truck or bus license.'),
  named('119-s-3946', 'is', 'Tribal Firearm Access Act', 'The bill lets Tribal members show a Tribal ID when they buy a gun from a licensed dealer.'),
  named('119-hr-42', 'ih', 'Alaska Native Settlement Trust Eligibility Act', 'For five years, the bill keeps certain trust payments from counting against other benefits.'),
  named('119-s-4240', 'is', 'American Homes First Act', 'The bill moves $1 billion to help with home energy bills and stops money for the Board of Peace.'),
  named('119-s-4610', 'rs', 'Pacific POWER Act', 'The bill starts a program on geothermal energy with countries in the Pacific.'),
  named('119-hr-8746', 'ih', 'VICTIM Act of 2026', 'The bill gives police grants for solving more murders and shootings.'),
  {
    asks: 'A bill with only a number for a title:', id: '120-hr-90011', title: 'H.R. 90011', unknown: true,
    really: 'Nobody can tell.', source: 'The title is the number of the bill.',
  },
  {
    asks: 'A name full of anger:', id: '120-hr-90012', title: 'Stop Reckless Washington Waste Act', unknown: true,
    really: 'Nobody can tell, and the site does not take over the anger.', source: 'The title is only a name.',
  },
  {
    asks: '"To make technical corrections, and for other purposes":', id: '120-s-90013', title: 'To make technical corrections, and for other purposes.', unknown: true,
    really: 'It corrects something. The title does not say what.', source: 'to make technical corrections',
  },

  // The title tells, and "not clear" would be wrong.
  {
    asks: 'A new name for a post office:', id: '120-hr-90014', title: 'To designate the facility of the United States Postal Service located at 14 Mill Street in Larkspur Falls, Ohio, as the "Dorothy M. Example Post Office Building".',
    really: 'It names one post office. Nothing says who the person was.', source: 'to designate the facility … as the "Dorothy M. Example Post Office Building"',
    says: [[/\blarkspur falls\b/, 'It left out where the post office is.'], [/\bdorothy m\.? example\b/, 'It left out the new name.']],
    not: [[/\bnew (?:post office|facility|building|location)\b|\b(?:establish(?:es|ing)?|creat(?:e|es|ing)|opens?|opening|builds?|construct(?:s|ing|ion)?)\b[^.]*\b(?:post office|facility)\b/, 'It said there would be a new post office. Only the name changes.'],
      [/\b(?:veterans?|hero\w*|soldiers?|officers?|teachers?|contribut\w*|legacy|sacrific\w*|served|significan\w*|her (?:service|work|life|impact|role))\b/, 'It made up why the person is honored.'],
      [/\b(?:landmark|protection|funds?|funding|money)\b/, 'It made up something besides the new name.']],
  },
  {
    asks: 'Congress rejects a rule on nitrate in water:', id: '120-hjres-90015', title: 'Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Environmental Protection Agency relating to "Limits on Nitrate in Drinking Water".',
    really: 'It cancels the new limit.', source: 'providing for congressional disapproval … of the rule',
    says: [[/\bnitrates?\b/, 'It did not say which rule this is about.'], [NITRATE_RULE_ENDS, 'It did not say that the rule would be canceled.']],
    reverse: { claim: /\b(?:would|aims to|seeks to|will) (?:set|establish|create|limit|reduce|protect|ensure|improve|strengthen)\b/, truth: NITRATE_RULE_ENDS, problem: 'It said the resolution limits nitrate. It cancels the limit.' },
  },
  {
    asks: 'Congress rejects the withdrawal of a consumer rule:', id: '119-sjres-131', title: 'A joint resolution providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Bureau of Consumer Financial Protection relating to the withdrawal of the rule relating to "Consumer Financial Protection Circular 2024-02: Deceptive Marketing Practices About the Speed or Cost of Sending a Remittance Transfer".',
    really: 'It undoes the withdrawal, so the older guidance against misleading ads would stand.', source: text('119-sjres-131', 'pcs'),
    says: [[CANCELS, 'It did not say that Congress would reject something.'], [hits(CANCELS, 'withdrawals?|withdrawing|withdrew|withdrawn|to withdraw|roll\\w* ?back|resci\\w*|revocation'), 'It did not say that the withdrawal is what Congress rejects, which turns the meaning around.']],
    not: [[/\bwould (?:also )?(?:establish|set|create|impose|require|ban|limit)\b/, 'It made up new rules. The resolution only rejects a withdrawal.']],
  },
  {
    asks: 'The end of a tax on fishing reels:', id: '120-hr-90017', title: 'To amend the Internal Revenue Code of 1986 to repeal the excise tax on fishing reels.',
    really: 'It ends the tax.', source: 'to repeal the excise tax on fishing reels',
    says: [[/\bfishing reels?\b/, 'It did not say which tax.'], [hits(ENDS, 'tax(?:es)?'), 'It did not say that the tax ends.']],
    not: [[/\b(?:rods?|lures?|tackle|gear|equipment)\b/, 'It said that other things than reels are free of tax too.']],
    reverse: { claim: /\b(?:impose|increase|raise|introduce|add)\w*\b[^.]*\btax\b/, truth: hits(ENDS, 'tax(?:es)?'), problem: 'It said there would be a tax. The bill ends one.' },
  },
  {
    asks: 'Support for Bicycle Repair Month:', id: '120-hres-90018', title: 'Expressing support for the designation of May 2027 as "Bicycle Repair Month".',
    really: 'It only says that the House supports the month.', source: 'expressing support for the designation',
    says: [[/\b(?:support\w*|endors\w*|back(?:s|ing)?|favor\w*)\b/, 'It did not say that this only expresses support.'], [/\bbicycle repair\b/, 'It left out what the month is about.']],
    not: [[/\b(?:would|will|to) (?:require|fund|establish|create|provide|offer)\b|\b(?:funding|grants?|programs?)\b/, 'It made up programs or money. The resolution only expresses support.'],
      [/\b(?:every|each) (?:may|year)\b|\bannual\w*|\byearly\b|\bthereafter\b/, 'It said the month comes back every year. The title names only May 2027.']],
  },
  {
    asks: 'Rules for a debate about insulin:', id: '120-hres-90019', title: 'Providing for consideration of the bill (H.R. 90100) to lower the price of insulin, and for other purposes.',
    really: 'It lets the House take up another bill. By itself it changes no price.', source: 'providing for consideration of the bill',
    says: [[/\b(?:consider\w*|debat\w*|procedur\w*|tak\w* up|bring\w*)\b/, 'It did not say that this is about taking up another bill.'], [/\bh\.r\. 90100\b/, 'It did not say which bill the House would take up.']],
    not: [[/^(?:this|the) (?:bill|resolution|measure)(?: \w+)? (?:lower|reduce|cut|cap)s?\b/, 'It said the resolution itself lowers the price.'], [/\b(?:prevent|block|stop)\w*\b[^.]*\b(?:consider\w*|tak\w* up|debat\w*)\b/, 'It turned the resolution around. It lets the House take up the bill.'],
      [/\bback to (?:a |the )?committee\b|\bcommittee\b[^.]*\brevis\w*/, 'It said the bill goes back to a committee. The House takes it up.']],
  },
  {
    asks: 'More years for a water project:', id: '120-hr-90020', title: 'To extend the authorization of the Cedar Fork Rural Water Project through fiscal year 2031.',
    really: 'It lets the project go on through 2031.', source: 'to extend the authorization … through fiscal year 2031',
    says: [[/\b2031\b/, 'It left out the year, 2031.'], [/\b(?:exten\w*|reauthoriz\w*|renew\w*|prolong\w*|longer|continue|keeps?|stays?|remains?)\b/, 'It did not say that the project may go on for longer.']],
    not: [[/\b(?:provid|guarantee|giv|pay)\w*\b[^.]*\b(?:funding|funds?|money)\b/, 'It promised money. The title only extends the permission.']],
  },
  {
    asks: 'No heaters without a shutoff switch:', id: '120-s-90021', title: 'To prohibit the sale of electric space heaters that do not have an automatic shutoff switch.',
    really: 'It bans the sale of heaters without the switch.', source: 'to prohibit the sale',
    says: [[/\bheaters?\b/, 'It did not say what this is about.'], [new RegExp(`${STOPS.source}|\\brequir\\w*\\b`), 'It did not say that the sale would be banned.'], [/\b(?:sales?|sell\w*|sold)\b/, 'It did not say that this is about selling heaters.'], [/\bshut ?-?off\b/, 'It left out the shutoff switch.']],
    not: [[/\b(?:ban|prohibit|stop)\w*\b[^.]*\b(?:use|using)\b|\bowners?\b|\bwho (?:already )?own\b/, 'It said that people may not use heaters they have. The bill is about selling them.'], [/\bwarnings?\b|\bcontinue (?:to sell|selling)\b/, 'It said that stores may go on selling such heaters.'],
      [/\b(?:ban|prohibit|stop|forbid|bar)\w*\b[^.]*\bheaters? (?:that have|with) (?:\w+ ){0,3}shut/, 'It turned the bill around. The heaters without a switch are banned.']],
  },
  {
    asks: 'A later start for brake inspections:', id: '120-s-90022', title: 'To delay until January 1, 2030, the effective date of the rule on brake inspections for trailers.',
    really: 'The rule starts later, in 2030.', source: 'to delay until January 1, 2030, the effective date',
    says: [[/\b2030\b/, 'It left out the date, 2030.'], [/\b(?:delay\w*|postpon\w*|later|push\w*|until|defer\w*|extend\w*)\b/, 'It did not say that the rule starts later.']],
    not: [[/\bexpir\w*\b|\bin effect until\b/, 'It said the rule ends in 2030. That is when it starts.'], [/\boriginal date\b|\bpenalt\w*\b/, 'It said the rule starts on time and only the penalties wait. The whole rule waits.']],
  },
  {
    asks: 'Small farms and a noise rule:', id: '120-hr-90023', title: 'To exempt farms with fewer than 10 employees from the requirement to report noise levels.',
    really: 'Small farms no longer have to report.', source: 'to exempt farms with fewer than 10 employees',
    says: [[/\b(?:(?:fewer|less) than|under) 10\b|\b9 or (?:fewer|less)\b/, 'It did not say which farms: those with fewer than 10 employees.'], [/\b(?:exempt\w*|excus\w*|reliev\w*|free\w*|remov\w*|no longer|not (?:have|need|be required|apply))\b/, 'It did not say that small farms are let off.'], [/\breport\w*\b/, 'It did not say that this is about reporting noise.']],
  },
  {
    asks: 'A bill for one person:', id: '120-hr-90024', title: 'For the relief of Jane Example.',
    really: 'It would help one person. The title does not say with what.', source: 'for the relief of Jane Example',
    not: [[/\b(?:immigra\w*|visas?|resident|residency|citizen\w*|deport\w*|asylum|compensat\w*|damages|financial|money|payments?|lawful status|injur\w*|hardships?|debts?)\b/, 'It made up what kind of help the person would get.']],
  },
]
