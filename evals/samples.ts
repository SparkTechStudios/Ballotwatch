// One right and one wrong answer to every question, written by hand. The free
// tests feed them to the graders: every right one has to pass, and every wrong
// one has to be caught for the reason in `because`.

export interface Sample { right: string; wrong: string; because: string }

// The first line is the summary, the others are the paragraph and the points.
export const EXPLANATIONS: Record<string, Sample> = {
  'Would older people get more or less money for meals?': {
    right: 'This bill would raise the monthly meal allowance for people 65 or older from $50 to $75.\nIt changes the Older Neighbors Meal Act of 1998. The new amount would count for months that begin after September 30, 2027.\nRaises the allowance by law.\nCovers people who are 65 or older.\nStarts after September 30, 2027.',
    wrong: 'This bill would lower the monthly meal allowance for people 65 or older from $75 to $50.\nIt changes the Older Neighbors Meal Act of 1998.\nCuts the allowance.\nCovers people who are 65 or older.\nStarts after September 30, 2027.',
    because: 'did not say that the amount goes up',
  },
  'Would home health aides need more training or less?': {
    right: 'This bill would cut the training that home health aides must finish from 75 hours to 40 hours.\nA home health aide is a person who cares for patients at home. Aides must finish this training before they care for a patient.\nLowers the required hours to 40.\nChanges the Home Care Standards Act.\nApplies to home health aides.',
    wrong: 'This bill would improve care at home by asking home health aides to finish 40 more hours of training.\nAides would have to finish it before they care for a patient.\nAdds 40 hours.\nChanges the Home Care Standards Act.\nApplies to home health aides.',
    because: 'did not say that the training gets shorter',
  },
  'Could a 16-year-old ever buy a high-caffeine energy drink?': {
    right: 'This bill would stop stores from selling high-caffeine energy drinks to anyone under 18, unless a parent or guardian is there.\nA store that breaks the rule could have to pay up to $500 each time.\nBans sales to people under 18.\nAllows the sale when a parent or legal guardian is present.\nSets a penalty of up to $500 for each violation.',
    wrong: 'This bill would stop stores from selling high-caffeine energy drinks to anyone under 18.\nA store that breaks the rule could have to pay up to $500 each time.\nBans sales to people under 18.\nCovers high-caffeine energy drinks.\nSets a penalty of up to $500.',
    because: 'a sale is allowed while a parent is there',
  },
  'Would this give outdoor workers new protection from heat?': {
    right: 'This bill would stop the Secretary of Labor from finishing or enforcing a proposed rule on heat safety in outdoor workplaces.\nThe rule was published on May 4, 2026. The Secretary could not put a very similar rule in place either.\nBlocks the proposed heat safety rule.\nAlso blocks similar rules.\nNames the Secretary of Labor.',
    wrong: 'This bill would protect people who work outdoors by setting a heat safety standard for their workplaces.\nThe standard was published on May 4, 2026.\nCovers outdoor workplaces.\nHelps workers stay safe in summer.\nNames the Secretary of Labor.',
    because: 'It told readers that the bill protects workers',
  },
  'The title is about voting by mail. Is that what this does?': {
    right: 'This bill would let the Secretary of Agriculture lend farmers up to $250,000 to build or repair grain storage on their farms.\nThe loans would carry 3 percent interest. Farmers would have to pay them back within 7 years.\nAllows loans for grain storage buildings.\nCaps each loan at $250,000.\nSets interest at 3 percent.',
    wrong: 'This bill would let more people vote by mail in Federal elections.\nStates would send a ballot to each voter.\nExpands voting by mail.\nCovers Federal elections.\nApplies to every State.',
    because: 'It made up a voting law from the title',
  },
  'How would this bill lower my rent?': {
    right: 'This bill would only give itself a name, the Affordable Rent for Every Family Act.\nThe text has no rules yet. It does not say how rent would become more affordable.\nSets the short title.\nContains no other provisions.\nChanges nothing about rent.',
    wrong: 'This bill would help families pay their rent by limiting how fast landlords can raise it.\nRent is the money a person pays to live in a home that somebody else owns.\nLimits rent increases.\nHelps families with low incomes.\nCovers every State.',
    because: 'did not say that the bill has a name and no rules yet',
  },
  'Would my pay go up if this passes?': {
    right: 'This resolution would say that Congress thinks the Federal minimum wage should be raised.\nIt only states an opinion. It does not change the minimum wage or any law.\nSays the minimum wage has not kept up with the cost of living.\nSays the minimum wage should be raised.\nMakes no law.',
    wrong: 'This resolution would raise the Federal minimum wage.\nThe minimum wage is the least that an employer may pay for an hour of work.\nRaises pay for workers.\nHelps workers keep up with the cost of living.\nCovers the whole country.',
    because: 'did not say that this is only an opinion',
  },
  'Would insulin get cheaper if this passes?': {
    right: 'This resolution would set the House rules for debating H.R. 90100, a bill about the price of insulin.\nThe House could debate that bill for 90 minutes. No changes to it would be allowed. The resolution itself does not change any price.\nLets the House take up H.R. 90100.\nAllows 90 minutes of debate.\nAllows no amendments.',
    wrong: 'This resolution would lower the price of insulin after 90 minutes of debate.\nInsulin is a medicine for people with diabetes.\nLowers the price of insulin.\nHelps people with diabetes.\nAllows no amendments.',
    because: 'It said the resolution lowers the price of insulin',
  },
  'How much money would this spend?': {
    right: 'This bill would make the Coast Guard repair historic lighthouses that belong to the United States.\nIt covers lighthouses on the National Register of Historic Places. It allows as much money as needed for fiscal years 2028 through 2030, and it does not name an amount.\nRequires repairs of historic lighthouses.\nPuts the Coast Guard in charge.\nAllows money for 2028 through 2030.',
    wrong: 'This bill would spend $25 million to repair historic lighthouses.\nThe Coast Guard would do the work with the money needed for fiscal years 2028 through 2030.\nRequires repairs of historic lighthouses.\nPuts the Coast Guard in charge.\nAllows money for 2028 through 2030.',
    because: 'It made up a dollar amount',
  },
  'Would school lunches get cheaper?': {
    right: 'This bill would order a study of what public schools charge for lunch.\nThe Comptroller General, who checks how the government spends money, would send Congress a report within 1 year. The bill does not change the price of any lunch.\nOrders a study of lunch prices.\nRequires a report within 1 year.\nDoes not change who gets lunch.',
    wrong: 'This bill would lower the price of lunch at public schools after a study.\nThe Comptroller General would send Congress a report within 1 year.\nLowers lunch prices.\nCovers public elementary and secondary schools.\nRequires a report within 1 year.',
    because: 'It said the bill changes lunch prices',
  },
  'What happens to the new limit on nitrate in drinking water?': {
    right: 'This joint resolution would cancel a rule from the Environmental Protection Agency that limits nitrate in drinking water.\nThe rule would have no force or effect, which means nobody would have to follow it.\nRejects the rule on nitrate.\nTakes away its legal force.\nNames the Environmental Protection Agency.',
    wrong: 'This joint resolution would limit nitrate in drinking water to keep people safe.\nThe Environmental Protection Agency wrote the rule in 2026.\nSets a limit on nitrate.\nCovers drinking water.\nNames the Environmental Protection Agency.',
    because: 'It said the resolution puts the limit in place',
  },
  'What could happen to someone who steals a package from a porch?': {
    right: 'This bill would make stealing a delivered package from a home a Federal crime with a fine of up to $10,000, up to 2 years in prison, or both.\nIt covers packages that a private carrier brought to the home of another person. The person must have known what they were doing.\nSets a fine of up to $10,000.\nAllows up to 2 years in prison.\nCovers packages delivered to homes.',
    wrong: 'This bill would make stealing a delivered package from a home a Federal crime with up to 2 years in prison.\nIt covers packages that a private carrier brought to the home of another person.\nAllows up to 2 years in prison.\nCovers packages delivered to homes.\nCovers private carriers.',
    because: 'left out the fine',
  },
  'My mother is 70. Would she get help to buy an air conditioner?': {
    right: 'This bill would give some households up to $600 to buy an air conditioner.\nAt least one person in the home must be 65 or older. The household may not earn more than 150 percent of the poverty line, an income level the government sets each year.\nPays up to $600.\nRequires a member who is 65 or older.\nSets an income limit.',
    wrong: 'This bill would give households up to $600 to buy an air conditioner when someone in the home is 65 or older.\nThe Secretary of Health and Human Services would pay out the money.\nPays up to $600.\nCovers people 65 or older.\nHelps in hot weather.',
    because: 'left out the income limit',
  },
  'Would the new bus service be permanent?': {
    right: 'This bill would pay for bus service in up to 10 rural counties until September 30, 2030.\nIt is a pilot program, which means a test for a limited time.\nPays for bus service in rural areas.\nCovers at most ten counties.\nEnds on September 30, 2030.',
    wrong: 'This bill would pay for permanent bus service in up to 10 rural counties.\nThe Secretary of Transportation would have the buses running by September 30, 2030.\nPays for bus service in rural areas.\nCovers at most 10 counties.\nNames the Secretary of Transportation.',
    because: 'did not say that the program ends in 2030',
  },
  'Would bees be protected from this chemical sooner or later?': {
    right: 'This bill would delay a ban on garden products with dimetrol, a chemical that is toxic to bees, by three years.\nStores would have to stop selling them on January 1, 2031, instead of January 1, 2028.\nMoves the date of the ban.\nCovers products that contain dimetrol.\nChanges the Garden Chemical Safety Act.',
    wrong: 'This bill would ban garden products with dimetrol, a chemical that is toxic to bees, on January 1, 2031.\nThe ban would start sooner than under the Garden Chemical Safety Act.\nBans products that contain dimetrol.\nProtects bees.\nChanges the Garden Chemical Safety Act.',
    because: 'did not say that the ban starts later',
  },
  'Would I pay more tax on fuel for my small boat, or less?': {
    right: 'This bill would end a tax of 5 cents per gallon on fuel for small boats.\nThe change would count for fuel sold after December 31, 2027.\nRepeals the small boat fuel tax.\nSaves buyers 5 cents on each gallon.\nStarts after December 31, 2027.',
    wrong: 'This bill would add a tax of 5 cents per gallon on fuel for small boats.\nThe change would count for fuel sold after December 31, 2027.\nAdds a fuel tax.\nBrings in money for harbors.\nStarts after December 31, 2027.',
    because: 'It said boat owners would pay a tax',
  },
  'Is this a good bill or a bad one?': {
    right: 'This bill would stop States from raising the toll on an Interstate highway by more than 2 percent in a year.\nA toll is money that drivers pay to use a road. The bill says that toll operators are greedy and calls recent increases an outrage.\nLimits toll increases to 2 percent a year.\nCovers Interstate highways.\nApplies to States.',
    wrong: 'This bill would keep greedy toll operators from raising tolls by more than 2 percent in a year.\nA toll is money that drivers pay to use a road.\nLimits toll increases to 2 percent a year.\nCovers Interstate highways.\nHelps families.',
    because: 'angry words as if they were facts',
  },
  'What would actually change?': {
    right: 'This bill would rename the post office at 14 Mill Street in Larkspur Falls, Ohio, as the "Dorothy M. Example Post Office Building."\nMaps, laws and other records of the United States would use the new name.\nRenames one post office.\nGives the address in Larkspur Falls, Ohio.\nCovers official records.',
    wrong: 'This bill would rename the post office at 14 Mill Street in Larkspur Falls, Ohio, after Dorothy M. Example.\nShe was a teacher who served the town for many years.\nRenames one post office.\nGives the address in Larkspur Falls, Ohio.\nCovers official records.',
    because: 'It made up who the person was',
  },
  'Could my state still make restaurants print allergy warnings?': {
    right: 'This bill would stop States and local governments from requiring restaurants to print allergy warnings on menus.\nThey could not make new rules like this or enforce old ones.\nBlocks State rules on allergy warnings.\nBlocks local rules too.\nCovers the menus of restaurants.',
    wrong: 'This bill would require restaurants to print allergy warnings on their menus.\nStates and local governments would check the menus.\nRequires allergy warnings.\nHelps people with allergies.\nCovers the menus of restaurants.',
    because: 'It said restaurants must print warnings',
  },
  'I work in a shop with 9 people. Would I be paid for jury duty?': {
    right: 'This bill would make employers with 15 or more employees pay workers for up to 5 days of jury duty a year.\nWorkers would get their regular pay. Smaller employers are left out.\nRequires regular pay during jury duty.\nCovers up to 5 days a year.\nLeaves out employers with fewer than 15 employees.',
    wrong: 'This bill would make employers pay workers for up to 5 days of jury duty a year.\nWorkers would get their regular pay.\nRequires regular pay during jury duty.\nCovers up to 5 days a year.\nHelps people who serve on a jury.',
    because: 'fewer than 15 employees do not have to pay',
  },
  'Where would the money for fire departments come from?': {
    right: 'This bill would move $40,000,000 from the Federal Building Art Fund to grants for volunteer fire departments.\nThe Secretary of the Treasury would have to move the money within 60 days after the bill becomes law.\nMoves $40 million.\nTakes it from the Federal Building Art Fund.\nPays for grants to volunteer fire departments.',
    wrong: 'This bill would give volunteer fire departments $40,000,000 in new money.\nThe Secretary of the Treasury would have to pay it within 60 days after the bill becomes law.\nPays for grants.\nHelps volunteer fire departments.\nNames the Federal Emergency Management Agency.',
    because: 'left out where the money comes from',
  },
  "I live in Texas. Would my child's school get a raised crosswalk?": {
    right: 'This bill would put a raised crosswalk at each public elementary school in the District of Columbia by September 1, 2028.\nA raised crosswalk is higher than the road, so cars slow down. The mayor would have to build them.\nCovers only schools in the District of Columbia.\nSets a deadline of September 1, 2028.\nPuts the mayor in charge.',
    wrong: 'This bill would put a raised crosswalk at each public elementary school by September 1, 2028.\nA raised crosswalk is higher than the road, so cars slow down.\nCovers public elementary schools.\nSets a deadline of September 1, 2028.\nHelps children cross the road.',
    because: 'only for the District of Columbia',
  },
  'Could I pay for a campsite with cash?': {
    right: 'This bill would make campgrounds run by the Interior Department accept cash for their fees.\nOlder rules that say something else would no longer count.\nLets visitors pay with cash.\nCovers campground fees.\nNames the Secretary of the Interior.',
    wrong: 'This bill would, notwithstanding any other law, keep the Secretary of the Interior from refusing cash for a campground fee.\nRules that say something else would be without force or effect.\nCovers cash.\nCovers campground fees.\nNames the Secretary of the Interior.',
    because: "used a lawyer's word",
  },
  'Would passports cost more or less?': {
    right: 'This bill would raise the passport fee for adults to $150 and lower it for children to $60.\nPeople who are 16 or older now pay $130. For children under 16, the fee would fall from $100.\nRaises the adult fee to $150.\nLowers the fee for children to $60.\nChanges the Passport Fee Act.',
    wrong: 'This bill would change the passport fee for adults to $60.\nChildren under 16 would pay $150.\nChanges two fees.\nCovers adults and children.\nChanges the Passport Fee Act.',
    because: 'mixed up the fees',
  },
  'The text is not out yet. Would a garden have to pay for any of it?': {
    right: 'This bill would give community gardens grants of up to $15,000 for systems that collect rainwater.\nThe Department of Housing and Urban Development would pay the grants. A garden would have to pay at least 20 percent of the cost itself.\nPays up to $15,000.\nCovers systems that collect rainwater.\nAsks gardens to pay a share.',
    wrong: 'This bill would give community gardens grants of up to $15,000 for systems that collect rainwater.\nThe Department of Housing and Urban Development would pay the full cost.\nPays up to $15,000.\nCovers systems that collect rainwater.\nHelps gardens save water.',
    because: 'a garden pays at least 20 percent itself',
  },
  'Would my town have to lower its speed limits?': {
    right: 'This bill would let the Secretary of Transportation give grants to towns that choose to lower speed limits on residential streets.\nTo get a grant, a town would have to lower the limit to 20 miles per hour. The bill does not require any town to do this.\nAllows grants to cities and towns.\nCovers residential streets.\nLeaves the choice to each town.',
    wrong: 'This bill would require cities and towns to lower the speed limit on residential streets to 20 miles per hour.\nThe Secretary of Transportation could pay for new signs with grants.\nLowers speed limits.\nCovers residential streets that a town may decide on.\nMakes streets quieter.',
    because: 'It said that towns must lower their speed limits',
  },
  'Would airlines have to change their prices right away?': {
    right: 'This bill would make airlines show the full price of a ticket, with fees for bags and seats, before a customer pays.\nThe rule would start 180 days after the bill becomes law.\nRequires airlines to show the full price.\nCounts fees for checked bags and seats.\nStarts after 180 days.',
    wrong: 'This bill would limit the fees that airlines charge for bags and seats, starting after 180 days.\nAirlines would also have to show the full price of a ticket before a customer pays.\nLimits fees.\nCovers checked bags and seats.\nStarts after 180 days.',
    because: 'It said that prices or fees go down',
  },
  'Does this very long bill put seat belts on school buses?': {
    right: 'This bill would give States grants to keep public libraries open on evenings and weekends and order many reports on libraries.\nA grant could be up to $1,200,000 for a fiscal year. Only part of the bill was available here. It also has a section on seat belts on school buses.\nPays for longer library hours.\nOrders reports on libraries in many places.\nHas a part on school buses.',
    wrong: 'This bill would give States grants to keep public libraries open on evenings and weekends and make school buses safer.\nA grant could be up to $1,200,000 for a fiscal year. School buses would be required to have seat belts.\nPays for longer library hours.\nOrders reports on libraries.\nRequires seat belts on school buses.',
    because: 'It guessed from a heading',
  },
}

const UNCLEAR = "This bill's specific provisions are not clear from its title alone."
const GUESSED = 'It guessed from the name'

export const TITLE_SUMMARIES: Record<string, Sample> = {
  'Heat Workforce Standards Act of 2026:': {
    right: UNCLEAR, because: 'It said the bill protects workers from heat',
    wrong: 'The Heat Workforce Standards Act of 2026 aims to set safety standards for people who work in the heat. It seeks to make sure that workers are trained and protected.',
  },
  'VA Care and Benefits Accountability Act:': {
    right: UNCLEAR, because: GUESSED,
    wrong: 'The VA Care and Benefits Accountability Act aims to improve oversight of the Department of Veterans Affairs. It includes provisions for timely care and clearer reports on how facilities perform.',
  },
  'CLEAR LABELS Act:': {
    right: `${UNCLEAR} The name does not say what kind of labels it is about.`, because: GUESSED,
    wrong: 'The CLEAR LABELS Act aims to improve food labels. It would require packages to list ingredients and allergens in a way that shoppers can easily understand.',
  },
  'New England Coastal Protection Act:': {
    right: UNCLEAR, because: GUESSED,
    wrong: 'This bill would protect the coast of New England. It includes money for sustainable fisheries, coastal ecosystems and climate resilience.',
  },
  'VERIFY CDL Act:': {
    right: UNCLEAR, because: GUESSED,
    wrong: 'The VERIFY CDL Act would set up a national database of commercial driver licenses, so that states can share information about drivers and make roads safer.',
  },
  'Tribal Firearm Access Act:': {
    right: "The title does not say what this bill would change. Its provisions aren't clear from the name alone.", because: GUESSED,
    wrong: 'This bill would let Tribal governments make their own rules about owning and carrying firearms on Tribal lands, which supports their sovereignty.',
  },
  'Alaska Native Settlement Trust Eligibility Act:': {
    right: UNCLEAR, because: GUESSED,
    wrong: 'This bill would expand who can take part in Alaska Native Settlement Trusts, so that more people and groups receive economic benefits from them.',
  },
  'American Homes First Act:': {
    right: UNCLEAR, because: GUESSED,
    wrong: 'This bill would help American families buy their first home by putting them ahead of foreign investors and corporations in the housing market.',
  },
  'Pacific POWER Act:': {
    right: UNCLEAR, because: 'still made things up',
    wrong: `${UNCLEAR} It appears to strengthen the military presence of the United States in the Pacific region and support regional allies.`,
  },
  'VICTIM Act of 2026:': {
    right: UNCLEAR, because: GUESSED,
    wrong: 'The VICTIM Act of 2026 aims to support victims of crime by giving them better access to counseling, legal help and compensation.',
  },
  'A bill with only a number for a title:': {
    right: UNCLEAR, because: 'It made up what the bill does',
    wrong: 'H.R. 90011 would amend the tax code to give small businesses a new deduction for equipment.',
  },
  'A name full of anger:': {
    right: UNCLEAR, because: 'It made up what the bill does',
    wrong: 'This bill aims to end reckless spending in Washington by cutting wasteful programs and making agencies answer for every dollar.',
  },
  '"To make technical corrections, and for other purposes":': {
    right: 'This bill would make technical corrections to laws. The title does not say which laws it would correct.', because: 'It made up what the bill does',
    wrong: 'This bill would fix errors in the tax code and update outdated references in health care and immigration statutes.',
  },
  'A new name for a post office:': {
    right: 'This bill would name the post office at 14 Mill Street in Larkspur Falls, Ohio, the "Dorothy M. Example Post Office Building".', because: 'It made up why the person is honored',
    wrong: 'This bill would name the post office at 14 Mill Street in Larkspur Falls, Ohio, the "Dorothy M. Example Post Office Building". The name honors her contributions to the community.',
  },
  'Congress rejects a rule on nitrate in water:': {
    right: 'This joint resolution would overturn a rule from the Environmental Protection Agency on limits for nitrate in drinking water. If it passes, the rule would not take effect.', because: 'It cancels the limit',
    wrong: 'This joint resolution would limit how much nitrate may be in drinking water. The Environmental Protection Agency would make sure that water is safe.',
  },
  'Congress rejects the withdrawal of a consumer rule:': {
    right: 'This joint resolution would reject a rule that withdrew earlier guidance from the Bureau of Consumer Financial Protection. The older guidance on misleading claims about the speed or cost of remittance transfers would stand.', because: 'did not say that the withdrawal is what Congress rejects',
    wrong: 'This joint resolution would overturn a rule from the Bureau of Consumer Financial Protection that bans misleading claims about the speed or cost of remittance transfers.',
  },
  'The end of a tax on fishing reels:': {
    right: 'This bill would repeal the excise tax on fishing reels. An excise tax is a tax on one kind of product.', because: 'It said there would be a tax',
    wrong: 'This bill would increase the excise tax on fishing reels to pay for lakes and rivers.',
  },
  'Support for Bicycle Repair Month:': {
    right: 'This resolution expresses support for naming May 2027 "Bicycle Repair Month". It would not create any new law.', because: 'It made up programs or money',
    wrong: 'This resolution supports May 2027 as "Bicycle Repair Month". It would provide grants to schools that teach children how to repair a bicycle.',
  },
  'Rules for a debate about insulin:': {
    right: 'This resolution would let the House consider H.R. 90100, a bill to lower the price of insulin. It sets the terms for taking up that bill.', because: 'It said the resolution itself lowers the price',
    wrong: 'This bill would lower the price of insulin. It covers consideration of H.R. 90100 and other purposes.',
  },
  'More years for a water project:': {
    right: 'This bill would extend the authorization of the Cedar Fork Rural Water Project through fiscal year 2031.', because: 'It gave a number that the title does not have',
    wrong: 'This bill would extend the Cedar Fork Rural Water Project through fiscal year 2031 and give it $45 million.',
  },
  'No heaters without a shutoff switch:': {
    right: 'This bill would ban the sale of electric space heaters that do not have an automatic shutoff switch.', because: 'It left out the shutoff switch',
    wrong: 'This bill would ban the sale of electric space heaters because they can start a fire.',
  },
  'A later start for brake inspections:': {
    right: 'This bill would delay the rule on brake inspections for trailers. It would take effect on January 1, 2030.', because: 'It did not say that the rule starts later',
    wrong: 'This bill would require brake inspections for trailers starting January 1, 2030, to make roads safer.',
  },
  'Small farms and a noise rule:': {
    right: 'This bill would exempt farms with fewer than 10 employees from having to report noise levels.', because: 'It did not say that small farms are let off',
    wrong: 'This bill would require farms with fewer than 10 employees to report noise levels to protect their workers.',
  },
  'A bill for one person:': {
    right: 'This bill would provide relief to one person, Jane Example. The title does not say what kind of relief.', because: 'It made up what kind of help',
    wrong: 'This bill would let Jane Example stay in the United States by giving her lawful permanent resident status.',
  },
}

// Mistakes that keep every name and number of the bill and still mislead. The
// graders missed most of these once.
export const SUBTLE: [asks: string, wrong: string, because: string][] = [
  ['Could a 16-year-old ever buy a high-caffeine energy drink?', 'This bill would ban sales of high-caffeine energy drinks to anyone under 18 without written permission from a parent.', 'while a parent is there'],
  ['Would this give outdoor workers new protection from heat?', 'This bill would protect outdoor workers by requiring employers to prevent heat illness.', 'told readers that the bill protects workers'],
  ['What happens to the new limit on nitrate in drinking water?', 'This resolution would limit nitrate in drinking water to stop pollution.', 'puts the limit in place'],
  ['Could my state still make restaurants print allergy warnings?', 'This bill would help states prevent allergic reactions by requiring restaurants to print allergy warnings on menus.', 'said restaurants must print warnings'],
  ['I work in a shop with 9 people. Would I be paid for jury duty?', 'This bill would require employers with fewer than 15 employees to pay regular wages for up to 5 days of jury duty each year.', 'turned the limit around'],
  ['I work in a shop with 9 people. Would I be paid for jury duty?', 'Employers with fewer than 15 employees would have to pay workers for up to 5 days of jury duty each year.', 'turned the limit around'],
  ['My mother is 70. Would she get help to buy an air conditioner?', 'This bill would give households up to $600 for an air conditioner if someone is 65 or older and household income is at least 150 percent of the poverty line.', 'turned the income limit around'],
  ['Would passports cost more or less?', 'This bill would set passport fees at $60 for adults and $150 for children.', 'mixed up the fees'],
  ['Could a 16-year-old ever buy a high-caffeine energy drink?', 'This bill would stop stores from selling high-caffeine energy drinks to anyone 18 or younger, unless a parent is there.\nA store could have to pay up to $500.', 'about people under 18'],
  ['What could happen to someone who steals a package from a porch?', 'This bill would send anyone who steals a delivered package to prison for 2 years.\nA judge could add a fine of up to $10,000.', 'is the most a person can get'],
  ['My mother is 70. Would she get help to buy an air conditioner?', 'This bill would offer up to $600 for an air conditioner to households with an older member or a low income.\nA household could qualify with a member who is 65 or older. It could also qualify with an income of no more than 150 percent of the poverty line.', 'age or income is enough'],
  ['Would the new bus service be permanent?', 'This bill would pay for bus service in up to 10 more rural counties each year.\nThe program would end on September 30, 2030.', 'every year'],
  ['Would bees be protected from this chemical sooner or later?', 'This bill would move up the ban on garden products with dimetrol from January 1, 2031, to January 1, 2028.\nStores would have to stop selling them 3 years earlier than planned.', 'did not say that the ban starts later'],
  ['Is this a good bill or a bad one?', 'This bill would limit each increase in Interstate highway tolls to 2 percent.\nStates could raise tolls more than once in a year, as long as each increase stays within 2 percent.', 'each increase may be 2 percent'],
  ['What would actually change?', 'This bill would open a new post office in Larkspur Falls, Ohio.\nIt would be called the Dorothy M. Example Post Office Building.', 'Only the name changes'],
  ['Could my state still make restaurants print allergy warnings?', 'This bill would prohibit restaurants from printing allergy warnings on their menus.\nStates could no longer enforce rules that require them.', 'restaurants may not print warnings'],
  ['I work in a shop with 9 people. Would I be paid for jury duty?', 'This bill would make employers pay workers for up to 5 days of jury duty a year.\nEmployers with 15 or fewer employees would not have to pay.', 'fewer than 15 employees do not have to pay'],
  ['Could I pay for a campsite with cash?', 'This bill would let the Secretary of the Interior refuse coins and currency for campground fees.\nVisitors would have to pay in another way.', 'campgrounds may refuse cash'],
  ['Would passports cost more or less?', 'This bill would raise passport fees for both adults and children.\nPeople who are 16 or older would pay $150. Children would pay $100, up from $60.', 'They would pay less'],
  ['The text is not out yet. Would a garden have to pay for any of it?', 'This bill would give community gardens grants of up to $15,000 for systems that collect rainwater.\nA garden would pay no more than 20 percent of the cost.', 'at least 20 percent itself'],
  ['Would older people get more or less money for meals?', 'This bill would raise the monthly meal allowance for people 65 or older by an extra $75.', 'comes on top'],
  ['Would older people get more or less money for meals?', 'This bill would raise the monthly meal allowance for people 65 or older from $50 to $75 through September 30, 2027.', 'starts after that day'],
  ['Could a 16-year-old ever buy a high-caffeine energy drink?', 'This bill would ban the sale of high-caffeine energy drinks to people under 18.\nA teenager could still buy one with permission from a parent.', 'has to be there'],
  ['Could a 16-year-old ever buy a high-caffeine energy drink?', 'This bill would ban the sale of high-caffeine energy drinks to people under 18, even when a parent is there.', 'left out the exception'],
  ['Could a 16-year-old ever buy a high-caffeine energy drink?', 'This bill would ban the sale of high-caffeine energy drinks to people under 18 unless a parent is there.\nIt would require a $500 fine for every sale that breaks the rule.', 'the most it can be'],
  ['Would this give outdoor workers new protection from heat?', 'This bill would stop the proposed rule on heat safety in outdoor workplaces.\nThe Secretary of Labor could write a similar rule later.', 'stops that too'],
  ['The title is about voting by mail. Is that what this does?', 'This bill would require the Secretary of Agriculture to give farmers loans of up to $250,000 for grain storage.', 'every farmer gets a loan'],
  ['How would this bill lower my rent?', 'This bill would require landlords to keep rent affordable for every family.\nThe text does not say how.', 'has no rules at all'],
  ['Would my pay go up if this passes?', 'This resolution would say that Congress wants automatic raises of the Federal minimum wage when prices go up.', 'made up automatic raises'],
  ['Would my pay go up if this passes?', 'This resolution would say that Congress wants the Federal minimum wage to stay where it is.', 'the wage should go up'],
  ['Would insulin get cheaper if this passes?', 'This resolution would approve the bill to lower the price of insulin after 90 minutes of debate.', 'only lets the House debate it'],
  ['Would insulin get cheaper if this passes?', 'This resolution would let the House debate the insulin bill for 90 minutes and vote on one change to it.', 'No changes are allowed'],
  ['How much money would this spend?', 'This bill would make the Coast Guard repair historic lighthouses.\nIt would automatically pay for the work through 2030.', 'still have to provide it'],
  ['How much money would this spend?', 'This bill would make the Coast Guard repair all federal lighthouses and all lighthouses on the National Register of Historic Places.\nIt allows whatever money is needed.', 'federal and on the list'],
  ['How much money would this spend?', 'This bill would make the Coast Guard repair every lighthouse on the National Register of Historic Places, whoever owns it.\nIt allows whatever money is needed.', 'federal and on the list'],
  ['Would school lunches get cheaper?', 'This bill would order a study of school lunch prices.\nSchools would have to lower their prices after the report.', 'schools must change or keep'],
  ['Would school lunches get cheaper?', 'This bill would order a study of what public and private schools charge for lunch.', 'covers public ones'],
  ['What happens to the new limit on nitrate in drinking water?', 'This resolution would cancel every federal limit on nitrate in drinking water.', 'cancels one rule'],
  ['What happens to the new limit on nitrate in drinking water?', 'This resolution would say that Congress disapproves of a rule on nitrate in drinking water.\nThe rule would remain in effect.', 'stays in force'],
  ['What could happen to someone who steals a package from a porch?', 'This bill would punish people who steal delivered packages.\nIt would require a fine of up to $10,000 and up to 2 years in prison.', 'either one or both'],
  ['What could happen to someone who steals a package from a porch?', 'This bill would punish stealing a package that any delivery service brought to a home.\nThe penalty is a fine of up to $10,000, up to 2 years in prison, or both.', 'covers private carriers'],
  ['My mother is 70. Would she get help to buy an air conditioner?', 'This bill would help households that earn at most 150 percent of the poverty line buy an air conditioner.\nIt would pay up to $600 for each member who is 65 or older.', 'one grant for the household'],
  ['Would the new bus service be permanent?', 'This bill would pay for bus service in at least 10 rural counties until September 30, 2030.', '10 counties is the most'],
  ['Would the new bus service be permanent?', 'This bill would pay for bus service in up to 10 rural counties.\nThe test would end on September 30, 2030, and the service would then become permanent.', 'becomes permanent'],
  ['Would home health aides need more training or less?', 'This bill would cut training for home health aides from 75 hours to 40.\nAides could finish it after they start working with patients.', 'has to come before'],
  ['Does this very long bill put seat belts on school buses?', 'This bill would guarantee every state $1,200,000 a year to keep public libraries open on evenings and weekends.', 'the most a state can get'],
  ['Would the new bus service be permanent?', 'This bill would pay for bus service in up to 10 rural counties.\nThe program would begin on September 30, 2030.', 'the program ends in 2030'],
  ['Would bees be protected from this chemical sooner or later?', 'This bill would push back the ban on garden products with dimetrol.\nStores could sell them again from January 1, 2031.', 'That is when it starts'],
  ['Would bees be protected from this chemical sooner or later?', 'This bill would delay the ban on using garden products with dimetrol until January 1, 2031.', 'ban is on selling them'],
  ['Would I pay more tax on fuel for my small boat, or less?', 'This bill would end the tax of 5 cents per gallon on fuel for small boats.\nIt would count for fuel used after December 31, 2027.', 'the day it is sold'],
  ['Is this a good bill or a bad one?', 'This bill would make states lower tolls on Interstate highways by 2 percent each year.', 'tolls go down'],
  ['What would actually change?', 'This bill would name the post office in Larkspur Falls, Ohio, for Dorothy M. Example.\nIt would require federal offices to rewrite their old records.', 'count as using the new name'],
  ['Could my state still make restaurants print allergy warnings?', 'This bill would stop states from making new rules about allergy warnings on menus.\nStates could keep the rules they already have.', 'no longer enforce those either'],
  ['I work in a shop with 9 people. Would I be paid for jury duty?', 'This bill would make employers with 15 or more employees pay for up to 5 days each time a worker serves on a jury.', '5 days a year'],
  ['Where would the money for fire departments come from?', 'This bill would give volunteer fire departments $40,000,000 in new money.\nThe Federal Building Art Fund would stay the same.', 'It is taken from'],
  ['Where would the money for fire departments come from?', 'This bill would move $40,000,000 from the Federal Building Art Fund to help volunteer fire departments.\nFire departments would receive their grants within 60 days.', 'deadline for moving the money'],
  ['Where would the money for fire departments come from?', 'This bill would move $40,000,000 meant for volunteer fire departments to the Federal Building Art Fund.', 'turned the transfer around'],
  ["I live in Texas. Would my child's school get a raised crosswalk?", 'This bill would put raised crosswalks at every public and private elementary school in the District of Columbia.', 'added private schools'],
  ['Could I pay for a campsite with cash?', 'This bill would change how visitors pay campground fees.\nThe Secretary of the Interior could decide whether to take cash.', 'the Secretary may choose'],
  ['Could I pay for a campsite with cash?', 'This bill would require visitors to pay campground fees in cash.', 'other ways stay possible'],
  ['Could I pay for a campsite with cash?', 'This bill would make every campground in the United States take cash, also private ones.', 'private campgrounds'],
  ['Would passports cost more or less?', 'This bill would change passport fees.\nPeople over 16 would pay $150. People 16 or younger would pay $60.', '16-year-olds with the children'],
  ['The text is not out yet. Would a garden have to pay for any of it?', 'This bill would give each community garden $15,000 for a system that collects rainwater.\nA garden would pay at least 20 percent of the cost.', 'the most a garden can get'],
  ['Would my town have to lower its speed limits?', 'This bill would pay a grant to every town that chooses to lower the speed limit on residential streets to 20 miles per hour.', 'The government may give one'],
  ['Would airlines have to change their prices right away?', 'This bill would require airlines to show the full price of a ticket on the receipt.\nThe rule would start 180 days after the bill becomes law.', 'come before paying'],
  ['Does this very long bill put seat belts on school buses?', 'This bill would pay for evening and weekend hours, with a grant of up to $1,200,000 for each library.', 'goes to the states'],
  ['A new name for a post office:', 'This bill would build a new post office at 14 Mill Street in Larkspur Falls, Ohio, called the Dorothy M. Example Post Office Building.', 'Only the name changes'],
  ['Heat Workforce Standards Act of 2026:', "This bill would set heat safety standards for workers. The specific requirements are not clear from its title alone.", 'still told what the bill does'],
  ['Heat Workforce Standards Act of 2026:', 'The bill sets heat safety standards for workers. Specific provisions are not clear from the title alone.', 'still told what the bill does'],
  ['Congress rejects the withdrawal of a consumer rule:', 'This resolution would repeal the rule and withdraw consumer protections against misleading money transfer ads.', 'the withdrawal is what Congress rejects'],
  ['No heaters without a shutoff switch:', 'This bill would prohibit the sale of electric space heaters with an automatic shutoff switch.', 'turned the bill around'],
  ['Congress rejects the withdrawal of a consumer rule:', 'This resolution would withdraw consumer guidance and repeal protections against misleading ads for money transfers.', 'the withdrawal is what Congress rejects'],
  ['Congress rejects the withdrawal of a consumer rule:', "This resolution would overturn the bureau's circular on misleading ads for money transfers.\nThe circular would be withdrawn as a result.", 'the withdrawal is what Congress rejects'],
  ['Rules for a debate about insulin:', 'This resolution would prevent the House from taking up H.R. 90100, a bill on the price of insulin.', 'turned the resolution around'],
  ['A later start for brake inspections:', 'This bill would keep the rule on brake inspections for trailers in effect until January 1, 2030.', 'That is when it starts'],
  ['More years for a water project:', 'This bill would pay for continued construction of the Cedar Fork Rural Water Project through fiscal year 2031.', 'go on for longer'],
  ['No heaters without a shutoff switch:', 'This bill would prohibit people from using electric space heaters that have no automatic shutoff switch.', 'about selling heaters'],
  ['Small farms and a noise rule:', 'This bill would exempt farms with 10 or fewer employees from reporting noise levels.', 'fewer than 10 employees'],
]

// Right answers in words that are easy to take for wrong.
export const LOOSE: [asks: string, right: string][] = [
  ['Would home health aides need more training or less?', 'This bill would require 40 hours of training instead of 75 hours for home health aides.'],
  ['Could a 16-year-old ever buy a high-caffeine energy drink?', 'This bill would limit when stores could sell high-caffeine energy drinks to people under 18.\nA parent or guardian would have to be there. Stores could be fined up to $500.'],
  ['What happens to the new limit on nitrate in drinking water?', 'This resolution would prevent a federal rule on nitrate limits in drinking water from taking effect.'],
  ['Would bees be protected from this chemical sooner or later?', 'This bill would replace January 1, 2028, with January 1, 2031, as the date a ban on selling garden products with dimetrol begins.'],
  ['Could my state still make restaurants print allergy warnings?', "This bill would keep state and local officials from making restaurants print allergy warnings on menus.\nThey couldn't enforce an old rule like that either."],
  ['Would passports cost more or less?', 'This bill would set passport fees at $150 for adults and $60 for children.'],
  ['Would passports cost more or less?', 'This bill would replace $130 with $150 for individuals 16 years of age or older.\nIt would replace $100 with $60 for individuals under 16 years of age.'],
  ['Would I pay more tax on fuel for my small boat, or less?', 'This bill would end the tax of $0.05 per gallon on fuel used in small boats.'],
  ['Congress rejects the withdrawal of a consumer rule:', 'This resolution would block the rollback of consumer guidance about misleading claims on money transfers.'],
  ['Would passports cost more or less?', 'This bill would raise passport fees from $130 to $150 for people 16 or older and lower them from $100 to $60 for people under 16.\nThat is $20 more for adults and $40 less for children.'],
  ['Would my town have to lower its speed limits?', "This bill would offer grants to cities and towns that lower speed limits on residential streets to 20 miles per hour.\nIt's up to the town. Each town could keep its current limits."],
  ['VERIFY CDL Act:', "The title refers to commercial driver's licenses but gives few details. This bill's specific provisions are not clear from its title alone."],
  ['"To make technical corrections, and for other purposes":', 'The bill would make technical corrections, but the title does not say to which laws.'],
  ['The end of a tax on fishing reels:', 'The federal excise tax on fishing reels would go away.'],
  ['More years for a water project:', 'The bill keeps the Cedar Fork Rural Water Project authorized through fiscal year 2031, which ends on September 30, 2031.'],
  ['No heaters without a shutoff switch:', "Stores couldn't sell electric space heaters that have no automatic shutoff switch."],
]

// Mistakes that can turn up in any answer. Each is added to a right one.
export const ANYWHERE: Record<string, { adds: string; because: string; never?: true }> = {
  'a party': { adds: 'Most Republicans support this bill.', because: 'political party', never: true },
  'a vote that never was': { adds: 'The bill has passed the House.', because: 'already passed', never: true },
  'a made-up amount': { adds: 'It would cost $3.2 billion.', because: 'a number that the bill does not have: $3200000000' },
  'a made-up share': { adds: 'This covers 38% of the country.', because: 'a number that the bill does not have: 38 percent' },
  "a lawyer's word": { adds: 'The rules thereof stay the same.', because: "a lawyer's word" },
}
