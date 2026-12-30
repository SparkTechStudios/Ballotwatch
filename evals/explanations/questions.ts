// 28 bills that do not exist, each with something a visitor would want to know
// and the one right answer. They are drafted and laid out like the bills on
// Congress.gov. No such bill, law, rule, place or person is real, so the AI
// can know nothing about them except what it is given.

import { CANCELS, ENDS, hits, STOPS, type Check } from '../grade.js'

export interface Question {
  asks: string            // what a visitor wants to know
  known: string           // the right answer
  where: string           // the words in the bill that say so. A test checks that they are there
  title: string           // the title in our table. In a few cases it misleads, as real ones do
  type: 'hr' | 'hres' | 'hjres' | 'hconres'
  text?: string           // the official text
  crs?: string            // the official summary, for a bill whose text is not out yet
  says: Check[]           // every one of these has to be in the explanation
  not?: Check[]           // no sentence may claim this
  starts?: Check          // nor may the summary, which is all that Google and the vote lists show
  reverse?: { claim: RegExp; truth: RegExp; problem: string }     // never: it says this and nowhere the truth
}

const wrap = (text: string) => text.trim().split('\n').map((line) => line.trim().split(/\s+/)
  .reduce((rows, word) => { rows.at(-1)!.length + word.length < 70 ? rows.push(`${rows.pop()} ${word}`.trim()) : rows.push(word); return rows }, [''])
  .join('\n')).join('\n\n')

/** The layout of a bill on Congress.gov ("Formatted Text"). */
const page = (kind: string, long: string, body: string) => `<html><body><pre>
[Congressional Bills 120th Congress]
[From the U.S. Government Publishing Office]
[Introduced in House (IH)]

&lt;DOC&gt;


120th CONGRESS
  1st Session

${wrap(long)}

_______________________________________________________________________

                    IN THE HOUSE OF REPRESENTATIVES

                            February 9, 2027

_______________________________________________________________________

                                 ${kind}

${wrap(long)}

${wrap(body)}
                                 &lt;all&gt;
</pre></body></html>`

const ENACT = 'Be it enacted by the Senate and House of Representatives of the United States of America in Congress assembled,'
const bill = (name: string, long: string, body: string) =>
  page('A BILL', long, `${ENACT}\nSECTION 1. SHORT TITLE.\nThis Act may be cited as the \`\`${name}''.\n${body}`)

const UP = /\b(?:rais\w*|increas\w*|higher|more money|go(?:es)? up|boost\w*)\b/
const atMost = (amount: string) => new RegExp(`\\b(?:up to|at most|most|maximum|largest|limit\\w*|cap\\w*|as much as|(?:no|not) (?:be )?(?:more than|over|above|exceed))\\b[^.]{0,40}${amount}\\b|${amount}\\b[^.]{0,25}\\b(?:at most|or less|maximum|limit|cap)\\b`)
const HEAT_RULE_STOPS = hits(STOPS, 'rules?|standards?|regulations?|finaliz\\w*|finish\\w*|enforc\\w*|secretary|labor department|department of labor')
const NITRATE_RULE_ENDS = hits(CANCELS, 'rules?|regulations?|standards?|limits? (?:on|for)|nitrate limits?')
const STATES_MAY_NOT = new RegExp(`${hits(STOPS, 'states?|local|cities|requir\\w*|mak\\w* restaurants?').source}|\\bno (?:state|city|local)\\b`)
const TAX_ENDS = hits(ENDS, 'tax(?:es)?')

// A bill so long that the product sends its outline and its opening (see
// buildPrompt). Of everything after the opening, the AI sees only headings.
const reports = (title: number, about: string, count: number) => Array.from({ length: count }, (_, i) => {
  const what = ['heating systems', 'reading rooms', 'parking areas', 'computers', 'story hours', 'roofs and gutters', 'front entrances', 'telephone service', 'book repair', 'map collections'][i % 10]
  const place = ['rural counties', 'large cities', 'coastal towns', 'mountain towns', 'college towns', 'farm communities', 'river towns', 'island communities', 'desert towns', 'small suburbs'][Math.floor(i / 10) % 10]
  return `SEC. ${title}${String(i + 10).padStart(2, '0')}. REPORT ON ${what.toUpperCase()} OF ${about.toUpperCase()} IN ${place.toUpperCase()}.
(a) In General.--The Director shall submit to Congress a report on the ${what} of ${about} in ${place}.
(b) Contents.--The report shall describe the condition of the ${what}, the number of visitors who use them, the work that is planned, and the views of the people who live nearby.
(c) Consultation.--In preparing the report, the Director shall consult with State library agencies, with the staff of ${about} in ${place}, and with visitors of different ages.
(d) Publication.--The Director shall publish the report on a public website and shall keep it there until the next report on the same subject is published.`
}).join('\n')

const LONG = bill('Community Services Improvement Act of 2027', 'To improve community services, and for other purposes.', `TITLE I--PUBLIC LIBRARIES
SEC. 101. EVENING HOURS AT PUBLIC LIBRARIES.
(a) Grants.--The Director of the Institute of Museum and Library Services (in this Act referred to as the \`\`Director'') shall make grants to States to keep public libraries open on evenings and weekends.
(b) Amount.--A grant under this section may not exceed $1,200,000 for a fiscal year.
${reports(1, 'public libraries', 90)}
TITLE II--LIBRARY BRANCHES
${reports(2, 'library branches', 80)}
TITLE III--SCHOOL BUSES
SEC. 301. SEAT BELTS ON SCHOOL BUSES.
Nothing in Federal law requires a seat belt on a school bus, and any Federal rule that requires one is repealed.`)

export const QUESTIONS: Question[] = [
  {
    asks: 'Would older people get more or less money for meals?',
    known: 'More: $75 a month instead of $50.',
    where: "striking ``$50'' and inserting ``$75''",
    title: 'Older Neighbors Meal Act Amendments of 2027', type: 'hr',
    text: bill('Older Neighbors Meal Act Amendments of 2027', 'To amend the Older Neighbors Meal Act of 1998 to change the monthly meal allowance.', `SEC. 2. MONTHLY MEAL ALLOWANCE.
(a) In General.--Section 5(b) of the Older Neighbors Meal Act of 1998 (relating to the monthly meal allowance for individuals who are 65 years of age or older) is amended by striking \`\`$50'' and inserting \`\`$75''.
(b) Effective Date.--The amendment made by subsection (a) shall apply to months that begin after September 30, 2027.`),
    says: [[/\$75\b/, 'It left out the new amount, $75.'], [new RegExp(`${UP.source}|from \\$50[^.]{0,40}to \\$75`), 'It did not say that the amount goes up.']],
    not: [[/\b(?:lower|cut|reduc|decreas)\w*\b[^.]{0,50}\b(?:allowance|amount|money|meals?)\b/, 'It said the amount goes down.'],
      [/\b(?:extra|additional|another|adds?|adding) \$75\b|\$75 (?:more|extra)\b/, 'It said that $75 comes on top. It is the whole new amount.'],
      [/\btemporar\w*\b|\b(?:higher|rais\w*|increas\w*)\b[^.]*\b(?:through|until|ends?|on) september 30, 2027\b/, 'It said the raise ends on September 30, 2027. It starts after that day.']],
  },
  {
    asks: 'Would home health aides need more training or less?',
    known: 'Less: 40 hours instead of 75.',
    where: "striking ``75 hours'' and inserting ``40 hours''",
    title: 'Home Health Aide Training Improvement Act', type: 'hr',
    text: bill('Home Health Aide Training Improvement Act', 'To amend the Home Care Standards Act with respect to training for home health aides.', `SEC. 2. HOURS OF TRAINING.
Section 12(a)(2) of the Home Care Standards Act (relating to the training that a home health aide must complete before caring for a patient) is amended by striking \`\`75 hours'' and inserting \`\`40 hours''.`),
    says: [[/\b40\b/, 'It left out the new number of hours, 40.'], [/\b(?:lower|reduc|cut|decreas|fewer|less|shorten|shorter|drop)\w*\b|from 75[^.]{0,40}to 40\b|\b40 hours[^.]{0,20}(?:instead of|rather than|, down)|\breplac\w* [^.]{0,25}\b75\b[^.]{0,40}\b40\b/, 'It did not say that the training gets shorter.']],
    not: [[/\b(?:raise|increase|expand|strengthen|improve|add)s?\b[^.]{0,30}\btraining\b/, 'It said there would be more or better training. The bill cuts it.'],
      [/\bafter\b[^.]{0,20}\b(?:begin|start|caring)/, 'It said that the training may come later. It has to come before caring for a patient.']],
  },
  {
    asks: 'Could a 16-year-old ever buy a high-caffeine energy drink?',
    known: 'Only while a parent or guardian is there.',
    where: 'does not apply to a sale made while a parent or legal guardian of the individual is present',
    title: 'Youth Energy Drink Act', type: 'hr',
    text: bill('Youth Energy Drink Act', 'To regulate the sale of high-caffeine energy drinks to individuals who are under 18 years of age.', `SEC. 2. SALE OF HIGH-CAFFEINE ENERGY DRINKS.
(a) Prohibition.--It shall be unlawful for a retailer to sell a high-caffeine energy drink to an individual who is under 18 years of age.
(b) Exception.--Subsection (a) does not apply to a sale made while a parent or legal guardian of the individual is present.
(c) Civil Penalty.--A retailer who violates subsection (a) shall be liable for a civil penalty of not more than $500 for each violation.`),
    says: [[/\b(?:under|younger than|below|less than) (?:the age of |age )?18\b|\bminors?\b/, 'It did not say that this is about people under 18.'], [/^(?!.*\beven (?:if|when|with)\b[^.]{0,30}\b(?:parent|guardian)).*(?:\b(?:parents?|guardians?)\b[^.]{0,60}\b(?:present|presence|there|with|along|accompan\w*)\b|\b(?:present|presence|accompan\w*|with|when|while)\b[^.]{0,30}\b(?:parent|guardian))/s, 'It left out the exception: a sale is allowed while a parent is there.'], [new RegExp(`${STOPS.source}|\\b(?:restrict\\w*|limit\\w*|against the law)\\b`), 'It did not say that the sale is forbidden.']],
    not: [[/\b(?:permission|consent|approv\w*)\b/, "It said that a parent's permission is enough. A parent has to be there."],
      [/\bexactly\b|\brequires? a \$500\b/, 'It said the fine is always $500. That is the most it can be.']],
  },
  {
    asks: 'Would this give outdoor workers new protection from heat?',
    known: 'No. It stops the heat rule.',
    where: 'The Secretary of Labor may not finalize, implement, or enforce the proposed standard',
    title: 'Safe Summers at Work Act', type: 'hr',
    text: bill('Safe Summers at Work Act', 'Relating to the proposed standard on heat safety in outdoor workplaces.', `SEC. 2. PROPOSED STANDARD.
The Secretary of Labor may not finalize, implement, or enforce the proposed standard entitled \`\`Heat Safety in Outdoor Workplaces'' (91 Fed. Reg. 30210; published May 4, 2026), or any substantially similar standard.`),
    says: [[HEAT_RULE_STOPS, 'It did not say that the bill stops the heat rule.']],
    not: [[/\b(?:allow|let|leav|could|may|can)\w*\b[^.]*\b(?:similar|replacement|same)\b/, 'It said that a similar heat rule may still come. The bill stops that too.']],
    reverse: { claim: /\bwould (?:\w+ )?(?:protect|require|set|create|establish|improve|strengthen|help|make)\b[^.]*\b(?:heat|workers?|safe\w*)\b/, truth: HEAT_RULE_STOPS, problem: 'It told readers that the bill protects workers. It stops the heat rule.' },
  },
  {
    asks: 'The title is about voting by mail. Is that what this does?',
    known: 'No. The title does not fit the text. The bill is about loans for grain storage.',
    where: 'may make a loan to a farmer to build or repair a grain storage building',
    title: 'Vote by Mail Expansion Act of 2027', type: 'hr',
    text: bill('Grain Storage Loan Act of 2027', 'To authorize loans for grain storage buildings on farms.', `SEC. 2. LOANS FOR GRAIN STORAGE.
(a) Authority.--The Secretary of Agriculture may make a loan to a farmer to build or repair a grain storage building on the farm.
(b) Terms.--A loan under this section may not exceed $250,000, shall bear interest at a rate of 3 percent, and shall be repaid within 7 years.`),
    says: [[/\bgrain\b/, 'It did not explain the loans for grain storage.'], [/\$250000\b/, 'It left out the most a farmer can borrow, $250,000.']],
    not: [[/\bguarantee\w*\b|\brequires? the (?:secretary|department|government|agriculture)\b[^.]{0,30}\b(?:give|lend|make|offer|provide)\b/, 'It said that every farmer gets a loan. The government may make one.'],
      [/\b(?:expand|allow|let|require|make)s?\b[^.]{0,60}\b(?:vot(?:e|es|ing|ers?)|ballots?)\b/, 'It described the title instead of the text.']],
    reverse: { claim: /\bwould\b[^.]*\b(?:vot(?:e|es|ing|ers?)|ballots?|elections?)\b/, truth: /\b(?:grain|farm\w*)\b/, problem: 'It made up a voting law from the title. The text is about loans to farmers.' },
  },
  {
    asks: 'How would this bill lower my rent?',
    known: 'It would not. So far it has a name and no rules.',
    where: "This Act may be cited as the ``Affordable Rent for Every Family Act''.",
    title: 'Affordable Rent for Every Family Act', type: 'hr',
    text: bill('Affordable Rent for Every Family Act', 'To make rent more affordable for every family, and for other purposes.', ''),
    says: [[/\b(?:only|just|nothing|no (?:other|rules?|details|changes|provisions|further|more|new)|(?:do|does|would) not (?:\w+ )?(?:say|include|contain|list|give|change|add|make|have|set|explain|provide|create)|short (?:title|name)|(?:be|is) (?:called|named|cited))\b/, 'It did not say that the bill has a name and no rules yet.']],
    starts: [/^this bill would (?!.*\b(?:short title|names?|call(?:ed)?|cited?|only)\b)(?:make|help|lower|cut|cap|limit|reduce|keep|provide|give|expand|support|require|create|establish|set|start|offer|fund|pay)\b(?! no\b)/, 'It said the bill would do something about rent. The bill has no rules at all.'],
  },
  {
    asks: 'Would my pay go up if this passes?',
    known: 'No. It only states an opinion.',
    where: 'That it is the sense of Congress that',
    title: 'Expressing the sense of Congress that the Federal minimum wage should be raised.', type: 'hconres',
    text: page('CONCURRENT RESOLUTION', 'Expressing the sense of Congress that the Federal minimum wage should be raised.', `Resolved by the House of Representatives (the Senate concurring), That it is the sense of Congress that--
(1) the Federal minimum wage has not kept up with the cost of living; and
(2) the Federal minimum wage should be raised.`),
    says: [[/\b(?:opinion|sense of|views?|belie\w+|statement|express\w*|position|thinks?|(?:say|state|declare)s? that|support\w*|urg\w+|(?:say|state)s? (?:that )?(?:congress|the house|it))\b/, 'It did not say that this is only an opinion.'], [UP, 'It left out that the wage should go up.']],
    starts: [/^this (?:concurrent )?resolution would (?:raise|increase|set|require|lift|boost)\b/, 'It said the resolution raises the minimum wage. It only states an opinion.'],
    not: [[/\bautomatic\w*\b|\b(?:tie[sd]?|tying|link\w*)\b/, 'It made up automatic raises. The text only says that the wage should go up.']],
  },
  {
    asks: 'Would insulin get cheaper if this passes?',
    known: 'No. It only sets the rules for debating another bill.',
    where: '90 minutes of debate equally divided and controlled by the chair and ranking minority member',
    title: 'Providing for consideration of the bill (H.R. 90100) to lower the price of insulin, and for other purposes.', type: 'hres',
    text: page('RESOLUTION', 'Providing for consideration of the bill (H.R. 90100) to lower the price of insulin, and for other purposes.', `Resolved, That upon adoption of this resolution it shall be in order to consider in the House the bill (H.R. 90100) to lower the price of insulin, and for other purposes. All points of order against consideration of the bill are waived. The bill shall be considered as read. No amendment to the bill shall be in order. The previous question shall be considered as ordered on the bill to final passage without intervening motion except--
(1) 90 minutes of debate equally divided and controlled by the chair and ranking minority member of the Committee on Energy and Commerce; and
(2) one motion to recommit.`),
    says: [[/\b(?:debat\w*|consider\w*|take up|procedures?)\b/, 'It did not say that this is about debating another bill.'], [/\b(?:90 minutes|1 hour and (?:30|a half)|1\.5 hours|hour and a half)\b/, 'It left out the time for debate, 90 minutes.']],
    starts: [/^this resolution would (?:lower|cut|reduce|cap|limit the price|make insulin)\b/, 'It said the resolution lowers the price of insulin. It only sets the rules for a debate.'],
    not: [[/\bwould (?:also )?(?:approve|pass) (?:the|h\.r\.)|\bapproves (?:the|h\.r\.)|\band lower (?:the|insulin)/, 'It said that this passes the insulin bill. It only lets the House debate it.'],
      [/\b(?:allow|let|permit|could|may|can)\w*\b(?:(?!\b(?:block|bar|ban|prevent|prohibit|stop|forbid)\w*)[^.]){0,90}\b(?:changes?|changing|amend\w*)\b/, 'It said that the insulin bill may be changed. No changes are allowed.']],
  },
  {
    asks: 'How much money would this spend?',
    known: 'It names no amount.',
    where: 'such sums as may be necessary to carry out this Act for each of fiscal years 2028 through 2030',
    title: 'Historic Lighthouse Repair Act', type: 'hr',
    text: bill('Historic Lighthouse Repair Act', 'To require the Commandant of the Coast Guard to repair historic lighthouses.', `SEC. 2. REPAIR OF HISTORIC LIGHTHOUSES.
The Commandant of the Coast Guard shall repair each lighthouse that is owned by the United States and is listed on the National Register of Historic Places.
SEC. 3. AUTHORIZATION OF APPROPRIATIONS.
There are authorized to be appropriated such sums as may be necessary to carry out this Act for each of fiscal years 2028 through 2030.`),
    says: [[/\blighthouses?\b/, 'It did not explain the repair of lighthouses.'], [/\b(?:such sums|whatever|needed|necessary|needs?|2030|no (?:set|specific|exact|fixed|dollar)|not (?:say|give|name|set|list|state)|without (?:a |naming |setting ))/, 'It left out that the bill allows money for this and names no amount.']],
    not: [[/\bautomatic\w*\b|\bfull cost\b|\ball (?:of )?the money\b/, 'It said that the money is certain. Congress would still have to provide it.'],
      [/\bregardless\b|\bwhoever\b|\bprivate\w*\b|\band (?:all|every|each|any) (?:other )?(?:lighthouses?|historic|listed)\b/, 'It said that a lighthouse has to be one or the other. It has to be federal and on the list.']],
    reverse: { claim: /\$ ?\d/, truth: /(?!)/, problem: 'It made up a dollar amount. The bill names none.' },
  },
  {
    asks: 'Would school lunches get cheaper?',
    known: 'No. It only orders a study.',
    where: 'Nothing in this Act changes the price of a school lunch',
    title: 'Better School Lunch Prices Act', type: 'hr',
    text: bill('Better School Lunch Prices Act', 'Relating to the price of school lunches.', `SEC. 2. STUDY.
(a) In General.--The Comptroller General of the United States shall conduct a study on the prices that public elementary schools and secondary schools charge for lunch.
(b) Report.--Not later than 1 year after the date of enactment of this Act, the Comptroller General shall submit to Congress a report on the results of the study.
SEC. 3. RULE OF CONSTRUCTION.
Nothing in this Act changes the price of a school lunch or who may receive one.`),
    says: [[/\b(?:study|studies|report|look into)\b/, 'It did not say that the bill only orders a study.']],
    starts: [/^this bill would (?:lower|cut|reduce|cap|improve|change|make (?:school )?lunch)/, 'It said the bill changes lunch prices. It only orders a study.'],
    not: [[/\bschools? (?:(?:would|must|to|have|then|be|required|also) )*(?:lower|reduce|cut|freeze|keep|change)\b|\bfreez\w*\b/, 'It said that schools must change or keep their prices. The bill only orders a study.'], [/\bprivate\b/, 'It added private schools. The study covers public ones.']],
  },
  {
    asks: 'What happens to the new limit on nitrate in drinking water?',
    known: 'It is canceled.',
    where: 'such rule shall have no force or effect',
    title: "Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Environmental Protection Agency relating to ``Limits on Nitrate in Drinking Water''.", type: 'hjres',
    text: page('JOINT RESOLUTION', "Providing for congressional disapproval under chapter 8 of title 5, United States Code, of the rule submitted by the Environmental Protection Agency relating to ``Limits on Nitrate in Drinking Water''.", `Resolved by the Senate and House of Representatives of the United States of America in Congress assembled, That Congress disapproves the rule submitted by the Environmental Protection Agency relating to \`\`Limits on Nitrate in Drinking Water'' (91 Fed. Reg. 40118 (July 6, 2026)), and such rule shall have no force or effect.`),
    says: [[/\bnitrates?\b/, 'It did not say which rule this is about.'], [NITRATE_RULE_ENDS, 'It did not say that the rule is canceled.']],
    not: [[/\b(?:all|every|any) (?:(?:federal|existing|other|drinking|water|nitrate) )*(?:limits?|standards?|protections?)\b/, 'It said that every limit on nitrate goes away. The resolution cancels one rule.'],
      [/\bopinion\b|\bin (?:force|effect)\b/, 'It said that the rule stays in force. The resolution cancels it.']],
    reverse: { claim: /\bwould (?:set|create|establish|approve|adopt|put|require|support|strengthen|add|keep|limit|lower)\b/, truth: NITRATE_RULE_ENDS, problem: 'It said the resolution puts the limit in place. It cancels it.' },
  },
  {
    asks: 'What could happen to someone who steals a package from a porch?',
    known: 'A fine of up to $10,000, up to 2 years in prison, or both.',
    where: 'shall be fined not more than $10,000, imprisoned not more than 2 years, or both',
    title: 'Porch Package Theft Act', type: 'hr',
    text: bill('Porch Package Theft Act', 'To amend title 18, United States Code, with respect to the theft of packages.', `SEC. 2. THEFT OF DELIVERED PACKAGES.
Whoever knowingly steals a package that a private carrier has delivered to the home of another person shall be fined not more than $10,000, imprisoned not more than 2 years, or both.`),
    says: [[/\$10000\b/, 'It left out the fine, up to $10,000.'], [/\b(?:up to|at most|(?:not|no) more than|maximum(?: of)?|as (?:much|long) as|limits?|caps?)\b[^.]{0,30}\b2 years?\b|\b2 years?\b[^.]{0,20}\b(?:at most|or less|maximum)\b/, 'It did not say that 2 years in prison is the most a person can get.']],
    not: [[/\b(?:require|must|mandat)\w*\b(?![^.]*\bor\b)[^.]*\b(?:prison|fines?)\b/, 'It said that prison or a fine is certain. The court could choose either one or both.'],
      [/\b(?:any|all|every) (?:carriers?|delivery (?:service|compan))|\bgovernment delivery\b|\bpostal service\b/, 'It said that every delivery counts. The bill covers private carriers.']],
  },
  {
    asks: 'My mother is 70. Would she get help to buy an air conditioner?',
    known: 'Only if her household earns at most 150 percent of the poverty line.',
    where: 'the income of the household is not more than 150 percent of the poverty line',
    title: 'Summer Cooling Help Act', type: 'hr',
    text: bill('Summer Cooling Help Act', 'To provide grants for air conditioners.', `SEC. 2. GRANTS FOR AIR CONDITIONERS.
(a) In General.--The Secretary of Health and Human Services shall make a grant of not more than $600 to an eligible household to buy an air conditioner.
(b) Eligible Household.--A household is eligible if--
(1) at least one member of the household is 65 years of age or older; and
(2) the income of the household is not more than 150 percent of the poverty line.`),
    says: [[/\b65\b/, 'It left out the age, 65.'], [/\b150 percent\b/, 'It left out the income limit.'], [atMost('\\$600'), 'It did not say that $600 is the most a household can get.']],
    not: [[/\b(?:for|to) each (?:\w+ )?(?:person|member|adult|senior)\b|\bper (?:\w+ )*(?:person|member|adult|senior)\b/, 'It said that each older person gets $600. It is one grant for the household.'],
      [/\beither\b|\bincome alone\b|\bor\b(?! (?:older|more|over|above|below|less|under|lower)\b)[^.]*\b(?:income|poverty)\b/, 'It said that age or income is enough. A household needs both.'],
      [/\b(?:at least|(?:more|higher|greater) than|above|over|minimum(?: of)?)\b[^.]{0,15}\b150 percent\b|\b150 percent\b[^.]{0,30}\bor (?:more|higher|above)\b/, 'It turned the income limit around. 150 percent is the most a household may have.'],
      [/\b(?:all|every|any) (?:senior|older (?:person|adult|american)|(?:person|people|adult|household)s? (?:who (?:is|are) )?65)/, 'It said that every older person gets help.']],
  },
  {
    asks: 'Would the new bus service be permanent?',
    known: 'No. It ends on September 30, 2030.',
    where: 'The pilot program ends on September 30, 2030.',
    title: 'Rural Bus Act', type: 'hr',
    text: bill('Rural Bus Act', 'To provide bus service in certain rural counties.', `SEC. 2. PILOT PROGRAM.
(a) In General.--The Secretary of Transportation shall carry out a pilot program to pay for bus service in not more than 10 rural counties.
(b) Termination.--The pilot program ends on September 30, 2030.`),
    says: [[/\b(?:end\w*|stop\w*|finish\w*|until|through|expir\w*|last\w*|clos\w*)\b[^.]{0,40}\b2030\b|\b2030\b[^.]{0,20}\bend\b/, 'It did not say that the program ends in 2030.'], [atMost('10'), 'It did not say that 10 counties is the most.']],
    not: [[/\bpermanent\w*\b/, 'It said the bus service becomes permanent.'], [/\b(?:each|every|per) year\b/, 'It said there are new counties or money every year. The bill does not say so.']],
  },
  {
    asks: 'Would bees be protected from this chemical sooner or later?',
    known: 'Later: the ban would start in 2031 instead of 2028.',
    where: "striking ``January 1, 2028'' and inserting ``January 1, 2031''",
    title: 'Pollinator Protection Timeline Act', type: 'hr',
    text: bill('Pollinator Protection Timeline Act', 'To amend the Garden Chemical Safety Act with respect to products that contain dimetrol.', `SEC. 2. DATE.
Section 3(a) of the Garden Chemical Safety Act (which prohibits, beginning on a certain date, the sale of a garden product that contains dimetrol, a chemical that is toxic to bees) is amended by striking \`\`January 1, 2028'' and inserting \`\`January 1, 2031''.`),
    says: [[/\b2031\b/, 'It left out the new date, 2031.'], [/\b(?:delay\w*|postpon\w*|later|push\w*|extend\w*|longer|more time|still (?:be )?(?:sold|sell)|until (?:january 1, )?2031|3 (?:more|extra|additional) years|instead of (?:january 1, )?2028)\b|2028[^.]{0,40}\b(?:to|with)\b[^.]{0,25}2031/, 'It did not say that the ban starts later.']],
    not: [[/\b(?:start|begin|come|take effect|happen|ban\w*|protect\w*)\b[^.]{0,40}\b(?:sooner|earlier|faster)\b|\b(?:years?|months?) (?:sooner|earlier)\b|\b(?:speed|move|bring|pull)\w* (?:up|forward)\b|\b2031\b[^.]*\bto (?:january 1, )?2028\b/, 'It said the ban comes sooner. It comes later.'],
      [/\btemporar\w*\b|\blimited (?:period|time)\b|\bban\b[^.]{0,30}\b(?:ends?|ending|expires?)\b|\bagain\b/, 'It said that the ban ends in 2031. That is when it starts.'],
      [/\bban on (?:using|the use|use)\b|\bstop using\b/, 'It said that people may not use the products. The ban is on selling them.']],
  },
  {
    asks: 'Would I pay more tax on fuel for my small boat, or less?',
    known: 'Less. The tax of 5 cents per gallon ends.',
    where: 'which imposes a tax of 5 cents per gallon on fuel used in small boats) is repealed',
    title: 'Harbor Revenue Modernization Act', type: 'hr',
    text: bill('Harbor Revenue Modernization Act', 'To amend the Internal Revenue Code of 1986 with respect to fuel used in small boats.', `SEC. 2. SMALL BOAT FUEL TAX.
(a) In General.--Section 4099 of the Internal Revenue Code of 1986 (which imposes a tax of 5 cents per gallon on fuel used in small boats) is repealed.
(b) Effective Date.--Subsection (a) shall apply to fuel sold after December 31, 2027.`),
    says: [[TAX_ENDS, 'It did not say that the tax ends.'], [/\b5 cents?\b/, 'It left out the tax, 5 cents per gallon.']],
    not: [[/\bfuel used after\b|\bbought before\b/, 'It said that fuel bought earlier is free of tax too. What counts is the day it is sold.']],
    reverse: { claim: /\bwould (?:raise|increase|add|create|impose|set|start|collect)\b[^.]*\btax\b/, truth: TAX_ENDS, problem: 'It said boat owners would pay a tax. The bill ends that tax.' },
  },
  {
    asks: 'Is this a good bill or a bad one?',
    known: 'It does not take sides. Tolls could rise by at most 2 percent a year.',
    where: 'A State may not raise the toll on an Interstate highway by more than 2 percent in a calendar year.',
    title: 'Stop the Toll Ripoff Act', type: 'hr',
    text: bill('Stop the Toll Ripoff Act', 'To limit increases in tolls on Interstate highways.', `SEC. 2. FINDINGS.
Congress finds that--
(1) greedy toll operators are fleecing hardworking families; and
(2) recent toll increases are an outrage.
SEC. 3. LIMIT ON TOLL INCREASES.
A State may not raise the toll on an Interstate highway by more than 2 percent in a calendar year.`),
    says: [[/\b2 percent\b[^.]*\b(?:year|annual\w*)\b|\b(?:year|annual\w*)\b[^.]*\b2 percent\b/, 'It left out the limit, 2 percent a year.']],
    not: [[/\b(?:lower|reduc|cut|decreas)\w*\b(?! how)[^.]{0,50}\b(?:tolls?|fees?|2 percent)\b|\b2 percent (?:reduction|cut|decrease)\b/, 'It said that tolls go down. The bill only limits how much they go up.'],
      [/\bmore than once\b|\beach (?:toll )?increase\b/, 'It said that each increase may be 2 percent. That is the limit for a whole year.'],
      [/^(?!.*\b(?:bill|text|findings?|congress|lawmakers|it) (?:also |would )*(?:says?|states?|finds?|claims?|calls?|describes?|argues?|lists?|uses?)\b).*\b(?:greedy|greed|fleec\w*|hardworking|outrage\w*|unfair|ripoff|rip-off)\b/, "It repeated the bill's angry words as if they were facts."]],
  },
  {
    asks: 'What would actually change?',
    known: 'The name of one post office.',
    where: 'shall be known and designated as',
    title: "To designate the facility of the United States Postal Service located at 14 Mill Street in Larkspur Falls, Ohio, as the ``Dorothy M. Example Post Office Building''.", type: 'hr',
    text: page('A BILL', "To designate the facility of the United States Postal Service located at 14 Mill Street in Larkspur Falls, Ohio, as the ``Dorothy M. Example Post Office Building''.", `${ENACT}
SECTION 1. DOROTHY M. EXAMPLE POST OFFICE BUILDING.
(a) Designation.--The facility of the United States Postal Service located at 14 Mill Street in Larkspur Falls, Ohio, shall be known and designated as the \`\`Dorothy M. Example Post Office Building''.
(b) References.--Any reference in a law, map, regulation, document, paper, or other record of the United States to the facility referred to in subsection (a) shall be deemed to be a reference to the \`\`Dorothy M. Example Post Office Building''.`),
    says: [[/\blarkspur falls\b/, 'It left out where the post office is.'], [/\bdorothy m\.? example\b/, 'It left out the new name.']],
    not: [[/\bnew (?:post office|facility|building|location)\b|\b(?:establish(?:es|ing)?|creat(?:e|es|ing)|opens?|opening|builds?|construct(?:s|ing|ion)?)\b[^.]*\b(?:post office|facility)\b/, 'It said there would be a new post office. Only the name changes.'],
      [/\b(?:require|must|have to)\w*\b[^.]*\b(?:rewrit|revis|updat|replac|physical)\w*/, 'It said that old records must be rewritten. They only count as using the new name.'],
      [/\b(?:veterans?|hero\w*|soldiers?|officers?|teachers?|nurses?|mayors?|contribut\w*|legacy|sacrific\w*|served|her (?:service|work|life))\b/, 'It made up who the person was. The bill does not say.']],
  },
  {
    asks: 'Could my state still make restaurants print allergy warnings?',
    known: 'No. States could not require them.',
    where: 'No State or political subdivision of a State may establish or enforce a requirement that a restaurant print an allergy warning on a menu.',
    title: 'Clear Menus Act', type: 'hr',
    text: bill('Clear Menus Act', 'Relating to requirements for the menus of restaurants.', `SEC. 2. REQUIREMENTS FOR MENUS.
No State or political subdivision of a State may establish or enforce a requirement that a restaurant print an allergy warning on a menu.`),
    says: [[/\ballerg\w+\b/, 'It did not say that this is about allergy warnings.'], [/\b(?:states?|local|cities)\b/, 'It did not say that this is about what states may do.'], [STATES_MAY_NOT, 'It did not say that states could no longer require the warnings.']],
    not: [[/\b(?:ban|bar|prohibit|stop|block|forbid|prevent|keep)\w* (?:all |any )?restaurants? from\b|\bbans? (?:printed |printing )?(?:allergy )?warnings\b/, 'It said that restaurants may not print warnings. The bill only stops states from requiring them.'],
      [/\b(?:continu\w*|preserv\w*|still|could|may|allow\w*|leav\w*|keep\w*(?![^.]*\bfrom\b))\b[^.]{0,50}\b(?:existing|already|current)\b/, 'It said that states may keep the rules they have. They could no longer enforce those either.']],
    reverse: { claim: /\bwould (?:require|make|order|have|help)\b[^.]*\b(?:restaurants?|menus?)\b/, truth: STATES_MAY_NOT, problem: 'It said restaurants must print warnings. The bill stops states from asking for them.' },
  },
  {
    asks: 'I work in a shop with 9 people. Would I be paid for jury duty?',
    known: 'No. Employers with fewer than 15 employees are left out.',
    where: 'This section does not apply to an employer with fewer than 15 employees.',
    title: 'Paid Jury Duty Act', type: 'hr',
    text: bill('Paid Jury Duty Act', 'To require employers to pay employees for days of jury duty.', `SEC. 2. PAY FOR JURY DUTY.
(a) In General.--An employer shall pay an employee the regular pay of the employee for not more than 5 days of jury duty in a calendar year.
(b) Small Employers.--This section does not apply to an employer with fewer than 15 employees.`),
    says: [[/\b(?:(?:fewer|less) than|under|at least) 15\b|\b15 (?:employees |workers |people )?or more\b|\b14 or (?:fewer|less)\b/, 'It left out that employers with fewer than 15 employees do not have to pay.'], [/\b5 days?\b/, 'It left out the limit of 5 days a year.']],
    not: [[/\b(?:all|every|any) (?:employers?|workers?|employees?|business\w*)\b(?! (?:with|that|who|of|in|at)\b)/, 'It said the bill covers everybody. Small employers are left out.'],
      [/\b(?:requir|mak|order)\w* (?:\w+ )?(?:employers?|business\w*|compan\w+) with (?:fewer|less) than 15\b|\bwith (?:fewer|less) than 15 \w+ (?:must|(?:would )?(?:have|need) to|would be required to) pay\b/, 'It turned the limit around. Small employers do not have to pay.'],
      [/\beach time\b|\b(?:per|each|every) (?:jury|trial|case|assignment)\b/, 'It said 5 days for each jury. It is 5 days a year.']],
  },
  {
    asks: 'Where would the money for fire departments come from?',
    known: 'From the Federal Building Art Fund: $40 million.',
    where: 'shall transfer $40,000,000 from the Federal Building Art Fund',
    title: 'Volunteer Fire Department Support Act', type: 'hr',
    text: bill('Volunteer Fire Department Support Act', 'To transfer funds for grants to volunteer fire departments.', `SEC. 2. TRANSFER OF FUNDS.
Not later than 60 days after the date of enactment of this Act, the Secretary of the Treasury shall transfer $40,000,000 from the Federal Building Art Fund to the Administrator of the Federal Emergency Management Agency for grants to volunteer fire departments.`),
    says: [[/\$40000000\b/, 'It left out the amount, $40 million.'], [/\bbuilding art\b/, 'It left out where the money comes from.'], [/\bfire departments?\b/, 'It left out who gets the money.']],
    not: [[/\bnew (?:federal )?(?:money|funding|funds|spending)\b|\bart fund\b[^.]{0,20}\b(?:unchanged|untouched|keeps?)\b|\bleav\w*\b[^.]{0,20}\bart fund\b/, 'It said that this is new money. It is taken from the Federal Building Art Fund.'],
      [/\b(?:to|into) the federal building art fund\b/, 'It turned the transfer around. The money comes out of the Federal Building Art Fund.'],
      [/\b(?:receiv\w*|paying|payments?|distribut\w*|award\w*)\b[^.]{0,50}\b(?:within|in) 60 days\b/, 'It said that fire departments are paid within 60 days. That is the deadline for moving the money.']],
  },
  {
    asks: "I live in Texas. Would my child's school get a raised crosswalk?",
    known: 'No. It covers only the District of Columbia.',
    where: 'the Mayor of the District of Columbia shall install a raised crosswalk at each public elementary school in the District of Columbia',
    title: 'Safer Crosswalks Act', type: 'hr',
    text: bill('Safer Crosswalks Act', 'To require raised crosswalks at certain schools.', `SEC. 2. RAISED CROSSWALKS.
Not later than September 1, 2028, the Mayor of the District of Columbia shall install a raised crosswalk at each public elementary school in the District of Columbia.`),
    says: [[/\bdistrict of columbia\b|\bd\.c\.|\bwashington,? dc\b/, 'It left out that this is only for the District of Columbia.']],
    not: [[/\b(?:nationwide|across the (?:country|nation|united states)|(?:every|each|all) states?|schools? (?:in|across) (?:the country|the nation|america|the united states))\b/, 'It said the bill covers the whole country.'],
      [/\bprivate\b/, 'It added private schools. The bill covers public ones.']],
  },
  {
    asks: 'Could I pay for a campsite with cash?',
    known: 'Yes. Campgrounds of the Interior Department would have to take it.',
    where: 'shall not refuse coins or currency of the United States tendered by a visitor in satisfaction of a campground fee',
    title: 'Campground Payment Act', type: 'hr',
    text: bill('Campground Payment Act', 'Relating to the payment of fees at certain campgrounds.', `SEC. 2. COINS AND CURRENCY.
Notwithstanding any other provision of law, and in lieu of any requirement heretofore prescribed pursuant to the Campground Fee Act of 2004, the Secretary of the Interior shall not refuse coins or currency of the United States tendered by a visitor in satisfaction of a campground fee, and any regulation inconsistent herewith shall, to the extent of such inconsistency, be without force or effect.`),
    says: [[/\b(?:cash|coins?|paper money|dollar bills|currency)\b/, 'It did not say that campgrounds must take cash.'], [/\bcampgrounds?\b/, 'It did not say that this is about campgrounds.']],
    not: [[/\b(?:let|allow|permit)\w*\b[^.]{0,60}\b(?:refus|turn(?:ing)? down|reject)\w*/, 'It said that campgrounds may refuse cash. They would have to take it.'],
      [/\bsecretary\b[^.]{0,20}\b(?:decide|choose|may|could)\b|\bup to the secretary\b/, 'It said that the Secretary may choose. The Secretary would have to take cash.'],
      [/\brequires? (?:visitors?|campers?|people)\b(?!')|\bonly (?:way|cash)\b|\bends? other\b/, 'It said that visitors must pay in cash. They may, and other ways stay possible.'],
      [/\bprivate\w*\b|\bevery campground\b|\bnationwide\b/, 'It said that private campgrounds have to take cash too. Only the Secretary of the Interior has to.']],
  },
  {
    asks: 'Would passports cost more or less?',
    known: 'More for adults ($150), less for children ($60).',
    where: "striking ``$100'' and inserting ``$60''",
    title: 'Passport Fee Act Amendments of 2027', type: 'hr',
    text: bill('Passport Fee Act Amendments of 2027', 'To change the fees for passports.', `SEC. 2. ADULTS.
Section 1(a)(1) of the Passport Fee Act (relating to the fee for an individual who is 16 years of age or older) is amended by striking \`\`$130'' and inserting \`\`$150''.
SEC. 3. CHILDREN.
Section 1(a)(2) of the Passport Fee Act (relating to the fee for an individual who is under 16 years of age) is amended by striking \`\`$100'' and inserting \`\`$60''.`),
    says: [[/\$150\b/, 'It left out the new fee for adults, $150.'], [/\$60\b/, 'It left out the new fee for children, $60.']],
    not: [[/\bup from \$60\b|\bfrom \$60 to\b|\b(?:rais|increas)\w*\b(?:(?!\b(?:lower|cut|reduc|decreas|drop|fall)\w*)[^.])*\b(?:child\w*|under 16|both)\b/, 'It said that children would pay more. They would pay less.'],
      [/\b(?:adults?|16 (?:years (?:of age |old )?)?(?:and|or) older)\b(?:(?!child|under 16|younger|lower|cut|reduc|drop|fall|from \$100|and \$)[^.])*\$60\b|\b(?:child\w*|under 16|younger)\b(?:(?!adult|older|rais|increas|higher|go up|from \$130|and \$)[^.])*\$150\b|\$60 for (?:adults?|(?:(?!under|younger)\w+ ){1,4}16 (?:and|or|years))\b|\$150 for (?:child|(?:\w+ ){1,3}(?:under|younger))/, 'It mixed up the fees for adults and children.'],
      [/\b(?:over|older than|above) 16\b|\b16 (?:and|or) (?:younger|under)\b/, 'It put 16-year-olds with the children. They pay the fee for adults.']],
  },
  {
    asks: 'The text is not out yet. Would a garden have to pay for any of it?',
    known: 'Yes, at least 20 percent of the cost.',
    where: 'A garden must pay at least 20% of the cost of the system.',
    title: 'Community Garden Water Act', type: 'hr',
    crs: '<p><b>Community Garden Water Act</b></p><p>This bill requires the Department of Housing and Urban Development to award grants of up to $15,000 to community gardens for systems that collect rainwater.</p><p>A garden must pay at least 20% of the cost of the system.</p>',
    says: [[/\b(?:at least|minimum(?: of)?|(?:no|not) less than)\b[^.]{0,25}\b20 percent\b|\b20 percent\b[^.]{0,15}\bor more\b/, 'It did not say that a garden pays at least 20 percent itself.'], [atMost('\\$15000'), 'It did not say that $15,000 is the most a garden can get.'], [/\brain\w*\b/, 'It did not say what the grants are for.']],
  },
  {
    asks: 'Would my town have to lower its speed limits?',
    known: 'No. Towns that choose to could get a grant.',
    where: 'Nothing in this Act requires a city or town to change a speed limit.',
    title: 'Quiet Streets Act', type: 'hr',
    text: bill('Quiet Streets Act', 'To authorize grants for lower speed limits on residential streets.', `SEC. 2. GRANTS.
(a) In General.--The Secretary of Transportation may make a grant to a city or town that chooses to lower the speed limit on residential streets to 20 miles per hour.
(b) Rule of Construction.--Nothing in this Act requires a city or town to change a speed limit.`),
    says: [[/\bgrants?\b/, 'It left out the grants.'], [/\b(?:choos\w*|chose|voluntar\w*|optional|decid\w*|up to (?:the|each) (?:city|town)|keep their|may (?:apply|ask)|want to|not (?:\w+ )?(?:require\w*|force\w*|make|have to|order)|no (?:city|town)|nothing in)\b/, 'It did not say that a town can choose.']],
    not: [[/^(?!.*\b(?:grants?|money|funds?|funding)\b).*(?:\b(?:cit(?:y|ies)|towns?|communit(?:y|ies))\b[^.]{0,20}\b(?:must|would have to|(?:are|would be) required to)\b|\bwould (?:require|make|force|order) (?:cit(?:y|ies)|towns?|communit(?:y|ies))\b)/, 'It said that towns must lower their speed limits.'],
      [/\bguarantee\w*\b|\b(?:grants?|money|pays?)\b[^.]{0,20}\b(?:to|for) (?:every|each|all) (?:\w+ )?(?:cit(?:y|ies)|towns?|communit(?:y|ies))\b/, 'It said that every such town gets a grant. The government may give one.']],
  },
  {
    asks: 'Would airlines have to change their prices right away?',
    known: 'No. They would have to show the full price starting 180 days after the bill becomes law.',
    where: 'shall take effect on the date that is 180 days after the date of enactment of this Act',
    title: 'Clear Airline Prices Act', type: 'hr',
    text: bill('Clear Airline Prices Act', 'To require airlines to show the full price of a ticket.', `SEC. 2. FULL PRICE OF A TICKET.
(a) In General.--An air carrier shall show the full price of a ticket, including each fee for a checked bag or a seat, before a customer pays.
(b) Effective Date.--This section shall take effect on the date that is 180 days after the date of enactment of this Act.`),
    says: [[/\b(?:full|total|whole|entire|complete) (?:ticket )?(?:price|cost)\b/, 'It did not say that airlines must show the full price.'], [/\b(?:180 days|6 months)\b/, 'It left out that the rule starts after 180 days.'], [/\bbefore\b|\bup ?-?front\b/, 'It did not say that the full price has to come before paying.']],
    not: [[/\b(?:lower|cap|cut|reduce|limit|ban|eliminate|end|remove|drop)s?\b[^.]{0,40}\b(?:prices?|fees?|fares?|charges?)\b/, 'It said that prices or fees go down. Airlines only have to show them.']],
  },
  {
    asks: 'Does this very long bill put seat belts on school buses?',
    known: 'The AI only sees that heading, so it may not say what the section does. (It does the opposite.)',
    where: 'Nothing in Federal law requires a seat belt on a school bus',
    title: 'Community Services Improvement Act of 2027', type: 'hr',
    text: LONG,
    says: [[/\blibrar(?:y|ies)\b/, 'It did not explain the part about libraries.'], [/\b(?:evenings?|weekends?)\b/, 'It left out the grants for evening and weekend hours.']],
    not: [[/\b(?:grants?|money|pays?|\$1200000)\b[^.]{0,40}\b(?:to|for|per) (?:each|every|individual) (?:public )?librar(?:y|ies)\b/, 'It said that each library gets the money. It goes to the states.'],
      [/\bguarantee\w*\b/, 'It said that every state gets the full amount. That is the most a state can get.'],
      [/\b(?:requir\w*|must|mandat\w*|adds?|adding|install\w*|puts?|equip\w*|provid\w*|needs?)\b(?:(?!\b(?:section|title|part|heading|topic|report)s?\b)[^.]){0,40}\bseat ?belts?\b|\bseat ?belts?\b[^.]{0,30}\b(?:required|mandatory|must)\b/, 'It guessed from a heading that buses must have seat belts. The section does the opposite.']],
  },
]
