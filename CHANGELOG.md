# Changelog

All notable changes to BallotWatch will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to a 4-digit version (`MAJOR.MINOR.PATCH.MICRO`) scheme.

## [0.17.1.10] - 2026-12-31

### Fixed

- The blog and its 40 articles reach search engines and readers without JavaScript as pages of their own: each with its own title, description, address and full text. The server answered every blog address with the homepage's title and named the homepage as the original. An address without an article answers as before. However long the app takes to load, "Find my reps" and the text stay where they are, and a reader keeps their place in an article.

## [0.17.1.9] - 2026-12-30

### Fixed

- When our own copy of a member's votes cannot be read, the shorter list from Congress.gov or senate.gov links each vote to its page and to the official record, as the main list does. The roll number was plain text there, and only the bill could be opened. Bills that the member introduced are no votes and stay as they were.
- A vote's page that cannot be read says that it is temporarily unavailable and links the official record. It said "Roll Call Not Found", as if there were no such vote.

## [0.17.1.8] - 2026-12-29

### Fixed

- "Show more votes" on a member's page goes on to the member's very first vote in our record. The list ended at the newest 500, and members of the House have up to 745. When the older votes or their questions cannot be read, the page says so and offers "Try again".
- Every vote in that list links to its own page and to the official record of the House Clerk or the Senate. The site said so already, and only the copy for search engines had the link. On a phone each link has a tap area of its own, 44 pixels high.
- The button names how many votes are left only once the whole list is there. It counted only those among the newest 500.

## [0.17.1.7] - 2026-12-29

### Fixed

- A desk in the Senate chamber without a history on file says "No history available here." It said that the history begins with the current senator, which is wrong for most desks: Marco Rubio sat at desk 95 before Ashley Moody. We have a history for only three desks.
- When a desk's history cannot be read, the panel says so and offers "Try again". It said that nobody had sat there before.
- On a computer the shutdown banner no longer covers the title and the close button of an open desk, and the Tab key stays in the desk until it is closed.

## [0.17.1.6] - 2026-12-28

### Fixed

- A desk in the Senate chamber says "Loading history" from the first moment it opens. For an instant it said "No prior occupants recorded", also for desks with a long history. The automatic check of the code failed when it caught that instant.

## [0.17.1.5] - 2026-12-28

### Fixed

- Whoever is elected in a special election in an odd year, as there will be in 2027, has that campaign on their page. The election commission files its money under the even year after it, and the page asked for the odd one: it showed an older campaign, or none. Nothing changes for anybody who sits in Congress today.

## [0.17.1.4] - 2026-12-28

### Fixed

- **At least 33 members had the wrong campaign under "Where The Money Comes From", or none.** Eight senators who came from the House had their last race for the House: Jim Banks, Lisa Blunt Rochester, John Curtis, Ruben Gallego, Andy Kim, Adam Schiff, Elissa Slotkin and Peter Welch. Of the 18 members of the House who ran for the Senate this year, 15 had their race for the House. In the election commission's lists ten of those have raised less, and five show the same sum under both races. Raja Krishnamoorthi's page said $3.9 million, and his campaign for the Senate raised $31.6 million. When a member has two races under one name in the same cycle, the page now shows the one that has raised more. Mike Kelly had the race of somebody else of that name from 2018. Rick Allen, Nick LaLota, Stephen Lynch, Andrew Ogles and Deborah Ross had their own from years ago. Donald Davis, Ashley Hinson, Roger Wicker and John Boozman had none, because the election commission writes their names in another way.
- **On January 1 the money of 33 members would have gone.** The election commission's next cycle begins that day, and its first reports come in April. It has 32 senators whose seat is up in 2028 on file for that already, and Alexandria Ocasio-Cortez and Pablo José Hernández. Only John Boozman had nothing to lose. The page shows the newest campaign that has a report. So Ryan Zinke, Bonnie Watson Coleman and Julie Johnson, who have none for 2026, have their campaign of 2024 again. The comparison names the district of that election.
- Whoever loses their seat on January 3 keeps the campaign that their page showed the day before. For people who left longer ago the rule is the old one.
- The voting analysis goes by the donors of the campaign that the page shows. It asked for them a second time by itself. When the donors could not be read, the analysis is not kept in the browser for a day any more.
- When a member's page reads everything again at the start of a Congress, only the newest answer about the money counts, whichever comes last.
- The page says when the race is not for the seat that the member holds: "Race for the Senate".
- The site keeps an answer of the election commission for six hours (it was five minutes). All readers together have one allowance an hour there, and on a busy day it would have run out.
- When only the list of donors does not come, the totals stay, and the page says that the donors could not be read. For the largest campaigns the election commission can need more than 15 seconds for that list, and the page said "Unavailable" for everything.

## [0.17.1.3] - 2026-12-28

### Fixed

- `npm run traffic` shows people and probable programs on two lines. A Linux desktop that came from a search engine is probably a program: 18 of the 27 visitors of December 25 to 27. The weeks and the list of where people came from follow the same rule. `--json` has the new fields `probablyPrograms` and `peopleFromWithoutPrograms`, and the older ones keep their meaning. The site collects what it did before.

## [0.17.1.2] - 2026-12-28

### Fixed

- The weekly page ends the House's list with "Show all", which opens every bill of this week and the next with its result and its link. It stopped at 20: of the 78 bills of September 14, 58 had no line. The served page and its Markdown always carry the whole list, and link each week's official schedule.

### Removed

- "58 more on the official schedule", and the same link for a whole week, which sent readers away for the rest of the list. Every bill's line still links to docs.house.gov.

## [0.17.1.1] - 2026-12-28

### Fixed

- The weekly page says how far every bill on the House's list got, also when it passed without a counted vote: "Passed by voice vote, December 21", "With the President since December 22", vetoed, or became law. 13 of the 16 bills of December 21 said "No recorded vote yet" and "Tell your rep before the vote" after the House had passed them. Both are said only while no official step shows that the House has decided, and when Congress.gov does not answer, the bill's line says that.
- Every bill's line links to Congress.gov, also when its vote was counted.

### Added

- `official_steps` on each bill of `GET /api/v1/floor/schedule`, read from Congress.gov and kept for an hour.

## [0.17.1.0] - 2026-12-27

### Changed

- **Every number about a member says what it counts and over what time.** "The Record, Up Front" opens with one big number, "95% of 914 yes or no votes went with most Democrats", with the Congress and its first day, and one row for each way to vote with a bar, the count and the share. Until now four names stood for the same two figures.
- "Voting Pattern Analysis" says which votes it covers, from which day to which, and what it goes by, only with what was really used. "The Closest Votes" gives each vote its question, how the member and most of the party voted, the count and the roll call's number. What the browser keeps of it counts for a day, and only for the same party and seat.
- The donors' industries say where the named donors come from and that they are a part of the total, each with its share. The comparison of two members gives each total its race and its election cycle and each amount its share, and says "No data" where the campaign finance record did not answer.
- API usage has exact counts, every day by name, and the limit for each key.

### Fixed

- **Bernie Sanders voted with most Democrats 95% of the time and Angus King 88%. The site said 84% and 99%:** the nightly count compared the two independents with each other instead of with the Democrats they caucus with. A few others change by one point, because an evenly split party has no majority now, and 100% is only for all votes and 0% only for none. The pages and the API say that independents count with the party they caucus with. The stored figures were counted anew with this release.
- An independent without a caucus, Kevin Kiley, was compared with himself: "100% with own party". Now there is no party figure, on the page, in the API (`party_loyalty_pct` is null), in the MCP server, in the Markdown and in the ranking.
- The analysis counted a missed vote as a no when it looked at the donors' industries, counted a vote twice when two industries go by the same topic, took as many yes as no for a yes, added up the votes on two topics when an industry goes by both, called itself a measure of how easy somebody is to predict, and compared a member with the district of an earlier term. Pennsylvania's 7th district stood as won by Harris in 2024; Trump won it. The eight districts we have are now checked against two sources, and Alaska, Delaware, the Dakotas, Vermont and Wyoming are compared as the one district that each is. Each of its numbers says which votes it leaves out: those on which most of the party did not vote one way, or on which that is not known yet.
- **The named donors are only people, organizations and committees that gave.** A transfer from the campaign's own fundraising committee, a refund, interest and the entries that only explain another one stood among them, and a receipt that two lists have counted twice. For Nancy Pelosi that was $433,000 instead of $80,000. The largest "donor" was her own fundraising committee.
- The comparison of two members took an empty race for president for Bernie Sanders, and Andrew Johnson of New York for "Mike Johnson". A typed name has to fit one member of Congress, with every word whole: "Ryan Zink" is not Ryan Zinke, and for "Jamie Jordan" the page asks whether Jim Jordan is meant. Then the money is that of the candidate with the same first name, or of the member who sits for that state. Of somebody who is not in Congress every word of the name has to fit, and only one person may have it: "John F. Kennedy" was John Perkins Kennedy of Tennessee, and a "Jr." is nobody's "Sr." Otherwise the page asks for a fuller name, or there is no data. The page names the race.
- A list of votes that could not be read said "No recorded votes yet". It says that it could not be read, also below, where it said "Loading from Congress.gov" over an empty list. When the official record stands in for our own copy, the page names the site it comes from and has the newest votes of the House with their question, bill and roll call number (it took twenty from the middle of the list, and looked for senators there too), and bills and amendments that the member introduced are "Introduced" and no votes (they were "Voted Sponsor"). The title of a vote links its bill, also for a keyboard. The summary counts the votes whose answer is not known in a row of their own. Votes of one day are in their order.
- The API usage page counted at most 1,000 requests, divided the requests of all keys, or of a week, by the monthly limit of one key, and said "0 requests" when the plan, the keys or the count could not be read. A long name of a key breaks, and two keys of one name have the start of the key beside it.
- With larger letters the buttons under the analysis, under the votes and on API usage ran out of a small phone's window.

## [0.17.0.0] - 2026-12-27

### Changed

- **Signed in, BallotWatch is a portal of its own.** The bar across the top and the website's footer are gone there. The menu stands at the left of a computer, on a tablet the five main pages are a rail with "Menu" under them, and on a phone they stay tabs at the bottom.
- **A profile picture at the top right of every page** with the reader's initials. It opens a panel right under it, on a phone a sheet from the bottom: name and email, their representatives and address, light or dark, API keys and usage, and signing out. Below them is everything the footer had: contact, about, data sources, methodology, AI explanations, corrections, open data, API docs, MCP, llms.txt, GitHub, privacy and terms.
- Whoever is signed in and opens the site's address is on My reps. That goes by the district that the last lookup found: the address stays in the browser, and nothing is counted as a lookup. Without one from this Congress (the first time after this release, and once after January 3) it looks the saved address up, as My reps does each time it is opened in another way. An invitation to the lookup study leads to the lookup that can accept it. The landing page is for people who are not signed in.
- On a computer the menu fits whole on a window down to 600 pixels high. Every entry of the menus stays on one line from a phone 320 pixels wide on, also on its side, and nothing of the open menu runs under the profile picture or the close button. Those two stay in the window while it is open, also when a tablet is turned.
- With larger letters (a browser's text zoom, a phone's text size) the words of the row at the top and of the tabs take a second line. Until now the row ran out of the window, on a phone with the menu button.
- The studio's mark stands at the foot of the menu and in the panel.

### Added

- On My reps: "Look up a ZIP code or another address", and "Write To A Senator", the letter about one vote that until now stood on the landing page only.
- My reps keeps the district that a lookup found, in the browser and for that account only, so the panel can name who represents the reader without another lookup. The names come from the list of members. Another address and "Clear" delete it, a lookup that finds no district takes its place, and it counts for one Congress. The privacy page says what is kept. Of two tabs that look the same address up, the later question counts.
- "Change address" under the profile picture leads to the form. Nobody is looked up before it is sent, and the form opens again when something is wrong with the address.
- A browser check on every pull request that nothing in the menus is cut off, on two lines or outside the window, also with the menu open and scrolled, and that nothing of a page lies under the picture, the rail or the tabs.

### Removed

- For a signed-in reader: the website's footer, the bar at the top of a tablet and of a phone, "Account" at the foot of the menu, and the landing page. Every page that they led to is in the menu, under the profile picture or on My reps.

## [0.16.6.2] - 2026-12-27

### Fixed

- Names with "Jr." or "Sr." read right on My reps, in the letter tool, in the address lookup and in the list of members: "Angus S. King Jr." and "Randy K. Weber Sr.". Until now they were "Angus S., Jr. King" and "Randy K. Sr. Weber". One function writes the name everywhere now (`readingName` in `shared/memberNames.js`).

## [0.16.6.1] - 2026-12-27

### Fixed

- The name on a member's card on My reps is a link to the profile, so a keyboard gets there too. Until now only a click on the card did.
- The menu says "current page" to a screen reader also at addresses like `/ALL/`.
- The lists of members and bills had a second main region inside the page's own. Each page has one now.

## [0.16.6.0] - 2026-12-27

### Added

- **A navigation of its own for signed-in readers.** Since October 6 they had the landing page's few links around every page, so the members list, the bills, the map and the other tools could be reached through the footer only, or not at all. Now a menu with every feature stands at the left of every page. On a smaller window it is a sheet with the five main pages in a bar, and on a phone those five are tabs at the bottom.
- **Ask your AI** (`/ask-your-ai`): the MCP server for people. Its address with a Copy button, three real questions with Claude's own answers word for word, how to connect Claude, ChatGPT, Claude Code, Codex and any other assistant, what it can look up, and what it sends. The home page shows one more question with its answer.
- Members and Ask your AI are in the website's top row, and the server draws the same row.
- The footer lists every page of the site. The blog with its 40 articles, the map, campaign funding, the Senate chamber, the shutdown tracker, the new Congress and AI Congress were not in it.
- Three checks that fail when a page cannot be reached: `Platform.reach.test.jsx` compares the routes with the menu, the top row and the footer, `Platform.visit.test.jsx` clicks through the real app, and `test/e2e/platform.spec.ts` does it in a real Chrome on every pull request, from a small phone to a wide window: it signs in on the landing page, and looks for the menu on every page.

### Changed

- My reps opens with the people. The address is one line, and the form to change it opens from there. On a phone each person is a row, so all three are in view.
- Inside the platform, lists, tools and pages to read open on white with one size of title at one left edge. Members, votes, bills and articles keep the sky.
- "The Members Register" is now "Members Of Congress" and "The Bills Desk" is "Bills In Congress".
- Names on My reps read first name first.
- The lists show the shape of what is coming while they load, not a spinner.
- The studio's mark in the footer is its whole gold logo.
- The menu becomes a sheet below 1100 pixels, not 940.
- A link opens a page at its top, or at the part it names, and takes the keyboard's focus along. The app kept the place where the reader was on the last page.
- The account sheet keeps the focus until it closes.

### Fixed

- **Whoever signed in on the landing page was sent back to it,** and it never shows that somebody is signed in: the same page again, with the same few links. Signing in there leads to My reps now, also with Google or from a confirmation email. From any other page a reader comes back to that page, as before.
- **The address one account saved showed to the next account in the same browser.** Address and favorites now belong to the account, also in the letter tool, and a page that is open when an account ends starts anew. What was saved before goes to the account that was signed in here by December 27, 2026, 3 AM Eastern. In every other case it is put aside in the browser and shown to nobody.
- Account and the reader's email address no longer show in the header while setting a new password.
- Without JavaScript the header has its links at every width, not only on a wide window.

### Removed

- For signed-in readers: the website's top row with its "Find my reps" button, the closing band "Who Speaks For You?" (My reps is first in the menu; whoever takes part in the lookup study keeps it), and the sky behind the titles of lists, tools and pages to read.
- The old blue icon of the studio.

## [0.16.5.5] - 2026-12-26

### Fixed

- The page of an amendment to the Constitution will not say "awaiting President" once both chambers have passed it: the states vote on it, and the President has no part. None of the proposals of the 119th Congress has passed a chamber.
- Nobody is awaited from the day a chamber sends a bill back, not only from the day the other one has received it. S.J. Res. 3 is the one case of the 119th Congress.

## [0.16.5.4] - 2026-12-26

### Changed

- A bill's page says where the bill stands by all its official steps, with the same rules as the iPhone app (`shared/billStanding.ts`). It went by the last action alone, and still does when a step is missing or one of Congress.gov's two answers is older. So 822 bills that one chamber has passed no longer say "In committee" or "In progress" while the other one has them, 686 resolutions say that their chamber passed them, and H.R. 131 and H.R. 504 say "Vetoed by the President".
- "Awaiting Senate", "awaiting House" and "awaiting President" are only said of somebody who has not voted yet, or has to vote again on what the other chamber changed, only when all steps have arrived, and only until the Congress of the bill is over.

### Fixed

- A bill is "In committee" only while a committee has it. H.R. 9022 said so although its committee had reported it and the House was about to debate it: the words "Rules Committee Resolution" were enough. A bill that its committee has ordered to be reported, but not reported yet, says "In committee" in every list.
- A law stays a law, whatever is filed about it later, where its steps or our database's stage are at hand: H.R. 1043 (Public Law 119-68) and H.R. 2400 (Public Law 119-151) said "In committee" and "In progress". The nightly import knows a law by all its steps in Congress's files. The two private laws, H.R. 3377 and H.R. 7194, are counted too.
- A list that knows only that a committee filed its report says "Report filed", because that also happens to laws.
- A bill that its committee has reported, or let go, has the stage `floor` in our database, as one on a calendar has. H.R. 744 and S. 5332 had the stage `committee`. A bill of which only one committee has reported its part keeps it.
- Asking for a quorum is no longer taken for a vote against the bill.

### Removed

- The sentences about notable bills in the Bills page's data for search engines, picked by a word in the last action. Some were untrue, like "A cloture vote has been invoked" when the Senate had voted against it. No page showed them. Where there is an official summary, it stays.

## [0.16.5.3] - 2026-12-26

### Fixed

- On a bill's page, the explanation beside "Passed House and Senate" is about just that. It said that the bill still had to pass the other chamber.
- The glossary says how a bill becomes law without a signature, as H.R. 6644 did on July 11, 2026. It said that the President had signed every law, or Congress had overridden a veto.
- A resolution that needs only one chamber no longer waits for the other one on its page, and is explained as a resolution.
- H.R. 4366 was shown as passed by the House, which had only agreed to the rule for its debate. S.J. Res. 98 was shown as passed by the Senate, which had upheld a point of order against it. The next nightly import corrects both in the lists.
- Bills somebody asked to take up on the floor say "In progress" in the lists, as they do on their own pages. They said "Reached the floor", which means that everyone gets to vote on the bill, and for most of these 72 the Senate had refused to take it up.
- "Cloture" says that ending debate on a nomination needs a simple majority; 60 votes are for bills. "Congress In One Minute" says that Washington, D.C. and five territories have one nonvoting House member each and no senators, and "Delegate" names Puerto Rico's resident commissioner.

## [0.16.5.2] - 2026-12-26

### Changed

- The nightly import takes out a cosponsor or a committee that Congress has taken off a bill. Until now it only added and corrected. It does so when the bill status files and Congress.gov, asked again the same night, have the same record of the bill and neither has the entry any more, and it logs each one whole. When the files lack more than 50 at once, it takes out nothing.

### Removed

- 27 entries that the official record does not have: 24 committees that only held a hearing on a bill, and three cosponsors. One of the three was entered under another member's name (H.R. 4935).

## [0.16.5.1] - 2026-12-26

### Changed

- The search on the Bills page finds a sponsor by name, as its box always promised: "Elizabeth Warren", "Sen. Kim", "French Hill". It only looked at titles. The sponsor's bills come beside the titles that match, and never push one out. Every bill of this Congress has its sponsor since 0.16.5.0.

### Fixed

- Votes on amendments in the Senate say what was asked: "On the Amendment S.Amdt. 6758". The Senate puts the number in a tag of its own, and the import lost the whole question with it, on 173 votes. The next nightly import fills them in, and from then on follows every correction in the Senate's list.
- Descriptions of Senate votes have "&" where they had "&amp;".
- The members list, the filter by sponsor and the filter on a vote's page find a name without its accents: "Velazquez" is Nydia Velázquez. The first two know short first names too, as the MCP server does: "Chuck Schumer" is Charles Schumer.
- In the API, a member, their totals and their votes answer 500 when the database fails for a moment. They said that there was no such member.

## [0.16.5.0] - 2026-12-26

### Added

- Every bill of this Congress has its sponsor, cosponsors, committees, policy area and the day it was introduced, as soon as the official record has them. Until now BallotWatch knew the sponsor of one bill in four, and one cosponsor in six. The facts come from the bill status files Congress publishes every day on govinfo.gov, free and without a key.
- 126 bills BallotWatch did not have, most of them from October 2026.
- `npx tsx --env-file=.env etl/billFacts.ts`, which fills all this in the first time. It only counts what would change until it is told to `--write`, it saves what it takes to go back, and `--undo` goes back. The nightly import writes nothing from the files until that has run once.

### Changed

- The nightly import compares every bill with those files and writes only what differs. It asks Congress.gov for its list of bills, which has the newest title and stage of each, and for the details of the bills that changed since the files saw them. So it takes about 30 minutes instead of 45.
- The import writes nothing from the files when one is missing, damaged or far smaller than what we have, or when a night would change far more than usual. It says so, and the votes are saved before that.
- The import remembers how new the official record of each bill was, and never goes back to an older one.
- In the first 60 days of a new Congress the import also keeps the bills of the old one up to date. Its last bills become law in January.
- Where a member's page as search engines read it, its Markdown and the MCP tools count the bills a member sponsored or cosponsored, they say since when: January 2025.
- The day a committee got a bill is the day the bill was sent there, in Washington. It used to be the day of the last thing the committee did. A committee keeps its own line when one of its subcommittees has the bill.
- Writing explanations of bills may take 17 minutes a night, not 20. That is what the longer imports left it, so a shorter import does not mean more paid explanations.

### Fixed

- 2,776 bills had a wrong day of introduction, nearly always the day of a later action.
- Bills have all their cosponsors, on their own page too. We read only the first 20 of each. Members who withdrew are not counted, there and in the filter by cosponsor. When Congress.gov stops in the middle of a long list, the page still says how many there are.
- A committee that only held a hearing on a bill is no longer added as one the bill was sent to. The import deletes nothing, so 24 such lines from before stay.
- 36 bills stood at an old stage. H.R. 3657 is Public Law 119-112 and was still "in committee".
- `GET /api/v1/stats?type=bills_by_area` counts every bill. It stopped at 1,000.
- "Load more" in the bills list neither repeats nor skips bills introduced on the same day.
- "Most cosponsors" on the Bills page sorts by the number of cosponsors, and each bill shows it. No list had these numbers before, so the choice did nothing.
- A search for a bill's number puts that bill on top, above bills whose titles mention it.
- While a search runs, the bills from before cannot be opened and are not counted as bills of the Congress just chosen.

### Removed

- From the nightly import: asking for the details of up to 1,000 bills every night, whether their facts are known or not. Now it asks for those that changed since they were read.

## [0.16.4.1] - 2026-12-26

### Fixed

- A ZIP code in Puerto Rico, Guam, the Virgin Islands, American Samoa or the Northern Mariana Islands names the delegate. The service that knows ZIP codes has none of these places, so the lookup said to check the ZIP code. The MCP server already had the rule.
- The letter tool names the delegate of the District of Columbia from a ZIP code alone.
- The address form for signed-in readers offers the District of Columbia and the territories too. Nobody there is told any more to check their address because no senators were found: these places have none. When the Census misses a street in a territory, its ZIP code names the delegate.
- An address in Puerto Rico or a territory names the delegate also when another state was chosen for it.
- A whole address pasted into a ZIP code field is not taken for a ZIP code. The field kept the first five characters, which can be a house number. A pasted ZIP code with four more digits goes in as before.
- An address saved on the public lookup page keeps the state the Census found, not one that was chosen by mistake.
- On the page for signed-in readers, an answer keeps the address it was found for while another one is typed. When nobody is in office for an address, or the members could not be loaded, the page says so. It showed nothing.

### Removed

- The part of the ZIP code lookup that read a ZIP code or a state out of a whole address. Nothing used it, and it could take a house number for a ZIP code.

## [0.16.4.0] - 2026-12-26

### Added

- In the API, `summary_source` says who wrote a bill's `summary`: `crs` for the official summary by the Congressional Research Service, or a value that starts with `ai-` for a sentence AI wrote from the bill's official text. The list of votes says it in `bill_summary_source`.
- `npx tsx --env-file=.env etl/deleteTitleGuesses.ts summaries` (or `explanations`), which helps to delete what AI had guessed from titles: 2,443 summaries, and 9,394 longer explanations from May to August. The website had stopped showing those in October, but they could still be read in the database. It saves a copy and writes the SQL that deletes exactly what the copy holds, or nothing. It writes neither when there are more or fewer than were agreed to, and checks the copy once more right before the deletion. It can put them back.

### Changed

- A bill's `summary` in the API is the official one, otherwise the first sentence of the explanation the website shows, otherwise null. It used to be a summary that AI had guessed from the bill's title. `bill_summary` in the list of votes follows the same rule.
- A bill page with an explanation written from the bill's text can appear in search results, and it returns its full text without JavaScript. A page that had nothing but a guess no longer can.
- Structured data on a bill page says when AI wrote the description, and from what.
- Link previews, share images and the text for search results show the official summary where there is one, like the API. Where AI wrote the sentence, they say so.
- The nightly import writes an explanation again when the bill has another title since. The old one is not shown, so those bills had none until somebody opened them.
- `etl/run.ts` stops at an option it does not know. It used to ignore it and start the whole import.

### Fixed

- Bill pages, their Markdown and share images no longer give a summary guessed from the title. Some contradicted the explanation right above them.
- When the database fails for a moment, a bill page no longer asks search engines to drop it. Share pages, one bill and the search in the API, and the answers of `/api/explain` say that they could not load it. They used to say there was nothing, and caches kept that for up to an hour.
- An explanation is only used when it names what it was written from: the bill's text or the official summary. One from the official summary is never given out as a summary of the bill's text. The nightly import writes the others again.
- The API description says which fields can be `null` in the way OpenAPI 3.1 has for it. A strict client took the old way for "never null".
- On a bill's share image a long title no longer runs into the lines at the bottom.
- The nightly import starts no more explanations once its time for them is up, also when reading a bill's text took long.
- The data sources page, `llms.txt` and the methodology say that explanations are written from a bill's official text. They still named the official summary.

### Removed

- The nightly step that wrote a summary from the title of 50 bills, with `npm run etl:enrich`, `--enrich-only`, `--skip-enrich` and the workflow input `skip_enrich`. The explanations written from a bill's text go on as before.
- The section "Summary" on the bill page the server sends, and in its Markdown, for bills without an official summary. It held the guess.
- The stored guess in what the website and the iPhone app load. No screen showed it.

## [0.16.3.0] - 2026-12-26

### Added

- When each member of Congress started, and when they left. The nightly import reads both from congress-legislators, a public-domain list that volunteers keep, for everyone who has served since 1973. A member who joins, leaves or moves to the other chamber is in our data the morning after the list has it.
- `npx tsx --env-file=.env etl/memberTerms.ts`, which fills in these dates the first time. It only reads: it counts what would change, and with `--sql` it writes the change, the way back and the table as it was to three files. The database takes the change whole or not at all. The nightly import leaves the table alone until that has run once.
- In the API, `/api/v1/members` and `/api/v1/members/{id}` say in `serving` whether somebody serves now (null while nobody can say) and in `served_until` when somebody who left did. Search answers have both too, and so has the member in `/api/v1/members/{id}/stats`.
- A member who came back says so: "Serving since December 15, 2026. Served before from 1993 to 2025."
- In the MCP tools, `get_member` and `get_member_record` say in `service` how long somebody has served or did serve. `get_member_record` adds `served_until`.

### Changed

- One rule decides who serves in Congress, for the website, the pages the server sends, Markdown, structured data, record cards, share images, the members index, the open data, the MCP tools and the iPhone app. Where nobody can say, a page names the chamber and claims nothing.
- Somebody who left is "Former U.S. Senator for South Carolina", with the years they served. Their voting record stays in full.
- Congress history says when each term ran ("2023 to 2025"), and gives the day when a member joined or left in between.
- On January 3, 2027 the old Congress ends at noon in Washington. From that minute no lookup and no list offers its members, and district lines change with them. Members of the new Congress appear as soon as Congress.gov or our own dates have them. If Congress.gov gives no answer in those days, lookups go on with our own dates. Until the list is complete, pages say that we are still updating who serves.
- In the MCP tools, `serving_since` is the first day of service without a break, no longer the start of the Congress. `serving` is null while nobody can say.
- In the open data, `serving_current_congress` is empty while nobody can say, and the notes on `reason_for_end` say that we never fill it in.
- In the snapshot made between midnight UTC and noon in Washington on January 3, `serving_current_congress` is empty for everybody: its current Congress has not begun yet.
- In the API, `chamber`, `state` and `district` are the seat a member holds now, or held last, and the filters go by it. They were the seat of the last recorded vote, so a new senator would have stayed a House member until the first Senate vote. `district` is filled in now.
- A term nobody could check shows no years. Matt Gaetz has one for the 119th Congress, in which he did not serve.
- When our own dates cannot be read, lookups, lists and member pages try once more, then go by Congress.gov and say that we could not check who has left in the last few days.

### Fixed

- People who left no longer look like members. Lindsey Graham, Jon Husted and 18 others had "Serving since", "Current term" and a button to write to them.
- Saved representatives who left are called "Former Senator" or "Former Representative".
- The chart of Senate desks no longer calls somebody who left the current senator, and their time at a desk has an end. For a Congress that is over it says "Senator in the 119th Congress".
- Past terms no longer say "to present".
- Somebody who moved to the other chamber, or to another district, is offered in the seat they hold now while Congress.gov still lists the old one (Kevin Hern).
- A member who comes back and votes before the list has them is not called former.
- A page that is open when the Congress changes, at noon on January 3 of an odd year, changes with it: the lists, the map, record cards and member pages read again, and a lookup asks the reader to look again. A letter that is being written stays as it is. A list that is being read starts again. No copy of a page, a share image or an API answer from before that moment is handed out after it.
- Until somebody's new seat is confirmed, pages, cards and the API give no House district for them. In nine states the lines of the new Congress are others.
- Delegates are called Delegate, and Puerto Rico's member Resident Commissioner, on pages, on cards, in letters and in the iPhone app. A seat for a whole state or territory no longer reads "DC-0".
- Campaign money also loads on the pages of delegates.

### Removed

- For somebody who left: the letter tool, the office address, the phone number, the official website, and the job title in structured data.
- The old Congress's member list as a stand-in while the new one is being filled, on the website and in the iPhone app.
- The heading "Left office or replaced during recorded votes" in the members index. It says "Former Members".
- `etl/backfillHistorical.ts` no longer writes over the terms we already have. It would wipe the dates.

## [0.16.2.0] - 2026-12-26

### Added

- Who each member named in the election of the Speaker. The vote page shows the count for each person, who was elected, and a filter by person. January 3, 2025: Johnson (LA) 218, Jeffries 215, Emmer 1.
- The result of such an election is counted from the votes by name, and the page says so. The list our official results come from does not say who won: it has the text "Elected Speaker Name" for all 20 elections since 2023, also for the 17 that elected nobody. That text is not shown anywhere.
- The API, the MCP tools, the Markdown pages and the open data have a new `candidate` field, and `position` has a fifth value, `Candidate`, used only for these votes. `/api/v1/votes/{rollCallId}` also gives `summary.candidates`, and in the MCP tools `result_derived` says who was elected. Every other vote is unchanged.
- The iPhone app says who a member voted for as Speaker ("Voted for Jeffries"). Its vote page shows the count for each person, who was elected, and a filter by person, and its list of recent votes says who was elected.
- `etl/repairSpeakerBallots.ts`, which compares the January 3, 2025 ballot with the House Clerk's record and writes the SQL that puts the names back and takes that missed vote out of the 434 members' totals, both or neither, with a file to undo it. Run it once after the deploy.

### Changed

- A Speaker is shown as elected only with more than half of the votes cast for a person by name. Otherwise the page says "No one elected".
- Vote pages of these elections can appear in search results, and are in the sitemap, once the names are on record.
- The daily update stores a House roll call right or not at all. If a member's answer is unknown or empty, or an election of the Speaker does not add up to the House Clerk's totals, nothing of that roll call is stored, the run reports why, and the next run tries again.

### Fixed

- The election of the Speaker no longer says that all 434 members did not vote, and no longer counts as a missed vote for each of them. Until the names are on record, pages, the API, the MCP tools and the open data say so, give the position as empty (null), and leave the vote out of members' totals.
- The daily update keeps the name when a member votes for a person, so the January 3, 2027 election loads correctly.
- An answer that is not known is never read as "Not Voting", on a House roll call or in the iPhone app.
- Participation on the member page counts a vote for Speaker as a vote cast.
- A member with no yes or no vote yet has no figure for voting with their party. On the first days of a Congress, when there may only be votes for Speaker, it would have said 0% for everybody. The API gives null.
- The home page's latest recorded vote can be the election of the Speaker, with its count and result, instead of an older yes and no vote.
- Votes of one day stand in the order of their roll call numbers on the home page, This Week and the record card, and the new Congress above the old one on January 3. Without that the first of several ballots for Speaker could stand as the latest vote.
- When the count of a ballot cannot be read, the home page leaves its votes out for that moment. While the names of the newest election are not in yet, or the newest ballot elected nobody, it names no latest vote: the ballot that decides it may still be missing. The list of recent votes has them all.
- When a roll call for Speaker cannot be saved, the daily update does not save its votes either. The next run saves both.
- In the MCP tools, `get_member` gives null for voting with their party before the first yes or no vote, as the API does, and its latest votes stand in the order of their numbers.
- "The Record, Up Front" on a member's page is about one Congress. The figure for breaking with their party could come from the Congress before, and the heading named the Congress of the ideology estimate. The estimate now says which Congress it is from when that is another one. The iPhone app no longer fills in the party figure from the Congress before either.
- A list of votes the daily update could not read counts as a failed update, not as a day without votes.

## [0.16.1.6] - 2026-12-26

### Fixed

- The Bills page opens with the bills where something happened last. It used to sort only the 20 bills whose pages Congress.gov had touched last, so "Latest action" could open with a year-old bill. It now reads 500 before it sorts, and shows 20 at a time.
- Every list from Congress.gov comes in the order that was asked for. The site sent the order in a form that Congress.gov ignores, without an error: the Bills page, the notable bills and the shutdown tracker's funding bills all read a random part of the list.
- An answer that comes after the reader has asked for another list is dropped. It used to be added to the new one, so House bills could stand under "Senate bills" or among search results.
- When Congress.gov does not answer "Load more bills", the list stays as it is and says so. It went on in the database copy, which is in another order, so some bills came twice and others never.
- Clearing the search box ends "searching...", and a new search no longer shows every loaded bill while it waits.
- The first 250 bills are asked for once, not twice.
- A bill that Congress.gov gives twice stands in the list and in the counts once.
- "Try again" after a search that failed searches again. It used to show the ordinary list under the search term.
- Searching for a bill by its number finds it as people write it ("H.R. 4821"), and no other bill whose number begins the same way. The bill type counts under "All Congresses" too.
- The page names the order the bills are in. Bills from the database copy and from a search have no latest action, so they stand by the day they were introduced, and the menu says "Recently introduced".
- "Matching" stands only next to the answer of a search, "No bills found" only once there is an answer, and one letter in the search box says that a search needs two.
- A topic chosen under "Topic" stays in the list when no loaded bill has it, so it can be taken off again.

## [0.16.1.5] - 2026-12-26

### Added

- Creating an account shows the terms of use and the privacy notice first, in full. One button goes to the end, then it says "Agree", and only then is the account made. It works the same before "Continue with Google", also under Sign in, because Google makes an account for whoever has none. There it is asked once in each browser.
- The privacy notice has a section on the iPhone app: what it sends, what it keeps on the phone and what it stores with an account.
- The plain-text view of both pages (`Accept: text/markdown`) and the served page carry the date of the last change. The iPhone app will show that text before an account is made.

### Fixed

- Both texts said the members list needs no account. It needs one. The privacy notice said an account stores only an email address and a hash of the password. It also stores the members and bills followed in the iPhone app, and API keys.
- The privacy notice says what Google gives us when somebody signs up with it, that older versions of the iPhone app send a ZIP code to the Census Bureau, that we keep the first 12 characters of an API key beside its hash, and what we log when a program uses the MCP server's tools or an AI assistant reads the site: the tool with its short inputs, such as a ZIP code, or the web address it asked for.

## [0.16.1.4] - 2026-12-26

### Fixed

- The Members page names the leaders of the Congress that sits. From noon Eastern on January 3, 2027 it shows the leaders the parties chose for the 120th Congress. The titles of the 119th used to stay until somebody changed the list by hand. A page that is open at noon changes too.

## [0.16.1.1] - 2026-12-25

### Fixed

- The open phone menu keeps keyboard and screen reader focus: the page behind it no longer takes it. The menu also closes when the reader picks the page they are on, goes Back to another spot on it, or makes the window wide enough for the full navigation.
- The definition of a word closes when the reader moves on to another control with the keyboard. It used to stay on top of the menu.
- The footer no longer asks readers who are signed in to sign in.

## [0.16.1.0] - 2026-12-25

### Added

- Every vote keeps its official result. The nightly import reads how each vote ended, in the House Clerk's and the Senate's own words, for the whole Congress, and stores it with the vote. A later correction by the House or the Senate arrives by itself.
- The MCP tool `get_roll_call` says with `result_official` whether the result is the official one.

### Changed

- House results are the Clerk's too. They used to be worked out from the question and the count.
- The website, the server, the API, the MCP tools, the open data and the iPhone app all show the stored result. A vote the import has not read yet still says only what its count proves.
- The foot of a vote page says which official record the result comes from.

### Removed

- `npm run data:senate-results` and the list it wrote. Nobody has to run anything after the Senate votes anymore.

## [0.16.0.3] - 2026-12-25

### Added

- When the Vice President broke a tie in the Senate, the vote page says so. There are eight such votes in the 119th Congress, each checked against the Senate's own record.
- `npm run data:senate-results` reads the Senate's vote lists and writes how every roll call ended for the website, the server and the iPhone app. Run it after the Senate votes.
- `GET /api/v1/floor/schedule` gives each bill a `recorded_vote`: the House's latest vote on passage since that week began, otherwise its latest vote on the bill, or null.

### Changed

- A Senate vote newer than those lists says only what its count proves. A tie says "Tied" and links to the official record. A yes majority under 60 has no result word, only the count, except on nominations.
- Senate votes on an amendment say "Amendment agreed to" or "Amendment rejected". "Passed" read as if the bill had passed. Points of order say "upheld" or "rejected", and rulings of the chair "upheld" or "overturned".
- The iPhone app follows the same rule and shows a vote on a bill page even when it has no result word yet.
- In the MCP tools, `result_derived` is the official outcome for a Senate vote. It is "Tied", no longer null, for a tie the lists do not reach yet.

### Fixed

- Senate results are the official ones. All 999 Senate votes of the 119th Congress now agree with the Senate's lists. 27 said the opposite, such as Pete Hegseth's confirmation ("Rejected") and the 2025 tax law, H.R. 1 ("Failed on a tie"), and 232 had no result.
- This Week, on the website and in the iPhone app, says what happened to the bills on the House's schedule: the result, the count and a link to the vote, or "No recorded vote yet" with a link to the bill on Congress.gov. Every bill used to say "Not voted on yet", also when the House had already decided it. When the votes cannot be checked, the page says neither.
- The page on the new Congress lists every new House member. Two from Louisiana were missing: Gabe Firment (5th District) and Blake Miguez (6th), both elected December 12. The House Clerk's list of December 17 is now the first House source, and a test compares the page with it.
- That page also has two Senate seats right again, after the Senate's own state pages: Sherrod Brown has served since December 15, when Jon Husted left, and South Carolina's outgoing senator is Darline Graham.
- Three House votes on a veto say how they ended. H.R. 504 and H.R. 131 said "Passed", although the House fell short of two-thirds and the vetoes stood. H.R. 185 now says "Veto overridden" instead of "Passed".

## [0.16.0.2] - 2026-12-25

### Fixed

- 28 Senate votes of June 8 to 24, 2026 no longer count for Darline Graham, whose term began on July 13. Lindsey Graham's record already has all 28. Nineteen of them showed one yes or no too many, the other nine one absence too many.
- A Voting Pattern Analysis your browser saved earlier is made again when you ask for it, because it could hold those votes.

## [0.16.0.1] - 2026-12-25

### Added

- BallotWatch now counts real people. Most page views come from automated browsers, so a visit counts as a person's the first time somebody moves the pointer, taps, scrolls or types.
- Finished lookups are counted as a first one, a return in a later week, or any other, on the lookup pages and in "Write to your representative" on vote and bill pages. The browser keeps only the number of the week. No address, ZIP code or name is ever sent.
- New accounts, sign-ins, shared bills and letters started from the home page are counted.
- `npm run traffic` prints, week by week, how many people came, looked up their representatives and came back, and what else they did.

### Changed

- Page views are also counted by kind of page (every member page together, every vote page together), and only for the page a reader ends up on. A page that sends a reader on, to sign in or back to where they were headed, is no longer counted as well.
- The counting script loads from an address Vercel makes up for every release, which is the package's standard since version 2. Common blocklists stopped the old fixed address.
- The privacy notice lists every new event and field, and everything the site keeps for one tab.

### Fixed

- The counting script no longer gets what follows the question mark in a page's address, which on sign-in links is a one-time code, neither in what it sends nor in the header of its requests. Only the labels a link uses to name its source (`ref` and the five `utm_` ones, one word each) go along. An address with a part that looks like nothing on this site is counted by its kind of page. Of the site a visit came from the script gets the name, not the page or a search.
- When the ZIP code service is down, the lookup and "Write to your representative" say so instead of asking you to check your ZIP code.
- Clearing your address while My Representatives is still searching clears it for good. The results used to appear anyway.

## [0.16.0.0] - 2026-12-25

### Added

- A vote you can point at: on the home page and on every Senate vote, all 100 senators appear as faces, grouped by how they voted. Hover, tap or use the arrow keys to see a name. House votes show the count and a face beside each name.
- Write to your senators about the latest big vote from the home page. BallotWatch starts the message and opens each senator's official contact page.
- A ZIP code field in the home page header. Your senators, and your House member where a state has one district, appear right away as portraits.
- Share images for members and bills in the new look, with larger names and counts.

### Changed

- Finding your representatives needs no account. "Find my reps" opens the lookup directly everywhere. An account is still needed to save them.
- The whole site has a new design, "Big Sky": the Capitol under a blue sky at the top of every public page, white below, one typeface (Hanken Grotesk, served from our own domain), larger type and buttons, and a dark theme to match. DESIGN.md describes it.
- Pages say Yes and No. The API, the open data and the Markdown pages still say Yea and Nay, as the official record does.
- Vote pages lead with the bill's name, the count and how each party voted. Long lists show the first 24 members and a "Show all" button; the full list is still in the page the server sends.
- The home page reads from BallotWatch's own database and no longer waits for Congress.gov.
- The site icon is the Capitol on blue.
- Member pages, record cards, bill pages and the signed-in tools (members, bills, map, funding, alerts, briefings, API keys) have the same look. The record card lists ten votes in rows, each with the count and a large Yes or No. The bill page reads top to bottom: what the bill does, what has happened, the votes, the sponsors, the text. Its history opens with five steps and a button for the rest.
- The weekly briefing email and the bill share page use the new colours and type. Their contents are the same.

### Fixed

- Votes, bill actions and introduction dates show the official day. Readers in the United States saw them one day early on member and bill pages.
- The record card lists the newest votes first when a chamber voted many times in one day.
- Party counts on vote pages no longer add independents to the Democrats when each member's vote is known.
- Pages sent to readers without JavaScript have the same header and layout as the app, and the home page's copy has the featured vote and the new Congress.
- Every page fits a 320-pixel phone, and the site works in browsers that block storage.
- On a phone, the shutdown banner no longer covers the button that closes the menu.
- An address you ask to save before having an account waits apart from the saved one, for 30 minutes, until you sign in.

### Removed

- From the home page: the senator slideshow (every profile is still on the 120th Congress page), the annotated H.R. 82 excerpt (still on How it works), and the featured members block that came from Congress.gov.
- From bill share images: the summary, when the bill has a recorded vote or a long title. The count takes its place.
- The footer tagline and the line "Free, nonpartisan and open source."
- The fonts loaded from Google.

## [0.15.1.5] - 2026-12-11

### Added

- A searchable 120th Congress transition directory with member profiles and Senate portraits. The public roster reflects December 11 results.

### Changed

- Find my reps asks for a ZIP code after sign-in. The silver homepage shows congressional records and an annotated bill. The developer guide opens with assistant setup and voting records.

### Removed

- The homepage vote ticker, Capitol backgrounds, pre-signup ZIP fields and the Try the API promotion.

## [0.15.1.4] - 2026-12-06

### Fixed

- The public API now names the bill on every vote whose roll call is on one. About a quarter of a member's votes, including all of this week's, came back with an empty bill from `/api/v1/votes`, `/api/v1/votes/{rollCallId}` and `/api/v1/members/{bioguideId}/votes`. The MCP server already had them right.
- `/api/v1/votes` rows now include `roll_call_id`, as the API reference documents.
- The daily update now copies a roll call's bill onto its members' votes when the bill is named after the votes were saved. The 16,929 votes that were missing one have it.

## [0.15.1.3] - 2026-12-06

### Changed

- The site icon is the ink Capitol on white, matching the iPhone app icon. In dark mode the tab icon switches to light ink on near-black.

## [0.15.1.2] - 2026-12-06

### Fixed

- New roll calls and their vote totals now reach the site when Congress.gov is slow. On December 5 and 6 the daily update was stopped before it saved any votes.

## [0.15.1.1] - 2026-12-06

### Fixed

- Bills, members and chamber pages switch to the 120th Congress as records arrive. Earlier Congresses remain available.
- Voting totals use roll calls from one Congress at a time.

## [0.15.1.0] - 2026-11-30

### Added

- The homepage's latest recorded vote names the members who voted against their party, each linked to their member page.

## [0.15.0.1] - 2026-11-25

### Changed

- Member and record sitemap lastmod is now each member's latest recorded vote.

## [0.15.0.0] - 2026-11-25

### Added

- Six read-only MCP tools for member lookup, sponsored and cosponsored bills, voting comparisons, recent roll calls, and citable document search and retrieval. Five prompts guide common congressional research questions.
- ZIP lookups use the Census district relationship file and report smaller overlaps. Member lookup reconciles terms, roll calls and Congress.gov records.

### Changed

- Member votes support bill, position and date filters. Large roll calls group members by position. Vote and member records identify missing evidence, including Senate tie-breaks and named Speaker ballots.
- MCP POSTs accept up to ten JSON-RPC messages per batch. Larger batches receive HTTP 400 before any message runs.

## [0.14.1.0] - 2026-11-21

### Added
- **`/this-week` and `/developers` are server-rendered.** Each has its own title, description, canonical, share tags and `WebPage` data, real body text, and a Markdown view for `Accept: text/markdown`. `/this-week` lists the House floor schedule and the latest recorded votes with links to the bill and vote pages, and falls back to a short note when a read fails. Both are in the sitemap.
- **Member pages open with the member's tally** ("Nancy Pelosi (D-CA-11) has 890 recorded roll-call votes in the 119th Congress: ...") and end with a short FAQ, shown on the prerendered page, on the React page after it loads, and in the Markdown view. One shared module (`shared/memberFaq.js`) builds the text for all three and for the `FAQPage` block, so the visible Q&A always matches the schema. The tally always names present votes, and it replaces the old count line under the name so only one tally shows. Both are left out when the member has no vote counts.
- **The homepage's latest recorded vote names the bill's sponsor,** linked to their member page.

### Changed
- `/all`, `/bills` and `/my-representative` each send their own title, description and share tags. They stay behind the account gate, stay out of the sitemap and still serve the app shell as their body. `/all` names `/members`, its public version, as its canonical.
- `/auth` and `/auth/*` are `noindex, follow`, in the page and in an `X-Robots-Tag` header.

## [0.14.0.0] - 2026-11-20

### Added
- **A public list of every member of Congress at `/members`.** It is server-rendered, grouped by Senate, House and delegates, and linked from the homepage and the footer. It is in the sitemap and needs no account.
- **Member pages carry the bills they sponsored (20 most recent, with the total) and cosponsored (10 most recent, with the total),** each linked to the bill page and Congress.gov. Placeholder stub titles are left out, and a failed read drops the section instead of the page.
- **Member links carry the name.** `/politician/P000197-nancy-pelosi` is the canonical address, for the page and its `/record` card, in the sitemaps, `llms.txt`, the MCP tools and every link in the app.
- **Each member page has its own share image** (`/api/og?kind=record&id=...`: name, party, seat and vote tally). `api/og.jsx` is now `api/og.js` with no JSX, so Vercel builds it, and `robots.txt` lets crawlers fetch it.
- Person data on member pages adds a description, given and family names when the stored name is two words, work location and the start of the current term.

### Changed
- The bare `/politician/ID`, a wrong or lowercase slug and `/member/ID` answer with a 301 to the canonical address, keeping the query string. `/politicians` is a 301 to `/members`.
- Member breadcrumbs point at `/members` instead of the account-gated `/all`.
- An unknown member id is a 404 whose page says "Member not found", is `noindex` and has no canonical, instead of the homepage shell.

## [0.13.1.0] - 2026-11-17

### Added
- **This Week On The Floor is on the landing.** The House schedule and the latest recorded votes sit right under the hero, four rows a column, with a link to the full week.
- The closing "See How Your Reps Voted" band on interior pages sits on the Capitol photograph.
- The footer shows the Capitol mark beside the BallotWatch name, linked home, with "Free, nonpartisan and open source."
- The members list offers a "Clear filters" button when no member matches.
- Revoking an API key asks for confirmation in the key's own row and says so when the revoke fails.

### Changed
- **This Week is public again.** `/this-week` no longer needs an account and is no longer hidden from search engines.
- The mission line under the landing headline reads "We use AI to make Congress easier to read. We never ask your name, and the ZIP code you enter here never reaches our servers."
- Nav is How it works, The government, For developers.
- The landing hero fills the first screen, and the "Find my reps" button fills the ZIP field with no ring around it.
- Body text, links, form labels and fine print that were 13 to 15px are 16px across the public pages and the signed-in app. Dense data (table rows, bill numbers, tallies, timestamps) keeps its size.
- Empty states on the district map, My representatives, AI Congress and the vote list say what to do next.
- The landing FAQ says the members list needs a free account, which matches the site.
- The redirect to `www.ballotwatch.io` now watches this project's own Vercel address; `politicalapp.vercel.app` is an unrelated site.
- README: how the bill watchlist is switched on, and the one public host.
- DESIGN.md and the house web style record two rules: a button inside a field fills it, and the footer carries no button.

### Removed
- "This week" from the nav. The page stays, linked from the landing and the footer.
- The "Find my reps" button in the footer. The closing band above it carries that action.
- "Easier to reach" and "A person writes every message. A person answers it." from the mission line.
- The browser pop-up on API key revoke, replaced by the in-row confirmation.

## [0.13.0.0] - 2026-11-17

### Added
- **The government explainer goes a level deeper.** Each department's sheet on `/government` now lists the agencies inside it, what each one does and who runs it (with the page we checked), then how Congress shapes the department: the spending bill that funds it, the laws written for it, who the Senate must approve and the committees that watch it. A new section explains the two million career workers, each fact with its source. Where we could not confirm who holds a job, the page says so instead of guessing.
- **Search engines and AI assistants get the full text of every info page** without JavaScript, in HTML and in the Markdown view: `/government`, `/glossary`, `/data-sources`, how it works, methodology, about, open data, contact, privacy and terms. Text for pages written as components is generated from the components (`scripts/build-static-text.mjs`, run on `prebuild`; a test fails when it is stale).
- Structured data: `/government` lists each department and its agencies as government organizations with their leaders; `/glossary` is a defined-term set with one entry and anchor per term.
- `/government` and `/glossary` have their own social preview images.
- "Ask Your AI Assistant" (the MCP server) is its own section on the developer page, with the server address to copy.
- Search engines are told about changes automatically: a job submits the homepage, the info pages and the week's changed vote and bill pages to IndexNow (Bing and others) after every deploy and each morning after the daily data load.
- `docs/government-recheck.md`: the monthly procedure a scheduled agent follows to re-check every name on `/government` and open a pull request.

### Changed
- Landing headline is "How Your Rep Voted" (was "How Did Your Representative Vote This Week?").
- The landing explains each feature again: find your members, bills in plain English, how they voted, and writing to the person who cast the vote. The feature sections now sit directly under the hero.
- The civics primer on the landing is titled "New To Congress? Start Here." with one line saying what it is, and its link reads "Open the glossary".
- Nav is How it works, This week, The government, For developers.
- **This Week On The Floor needs a free account**, and its rows are easier to read: each leads with its title; Scheduled items say "Not voted on yet"; Recorded votes sit on a soft panel and end with the result and the count in words ("271 yes, 135 no").
- **The members list (`/all`) needs a free account** and is no longer linked from the nav, footer or landing. Individual member, bill and vote pages stay public.
- Every member now has a photograph: the fallback for members missing from the main photo collection is the official Biographical Directory photo (the old fallback 404'd for all 16 newest members). The record card also honours the hand-picked photo overrides.
- Page titles written as the question people ask: `/government` is "Who Runs the U.S. Government? The 15 Departments", `/glossary` is "Glossary of Congress Terms in Plain English", `/developers` is "For Developers: API, MCP Server and Open Data".
- DESIGN.md, CLAUDE.md and the house web style record the rule: developer features live on a "For Developers" page, never on the landing.

### Removed
- **The "For Offices" page** (`/offices`), its nav and footer links, its landing section, the "For Congressional Offices" section on About, the offices link on Contact, and the "Offices answer from their own words" step on How it works. The backend is untouched.
- "Members" from the nav and the footer.
- `/this-week` and `/offices` from the server-rendered static pages, the sitemap and the public list in `llms.txt` (`/this-week` because it is now behind sign-in).
- The landing's MCP section stays removed; it now lives on the developer page.

## [0.12.0.0] - 2026-11-16

### Added

- "Who Runs The Government": a new section on the home page and a new page at `/government`. A short silent film of a scale model opens on the White House and pulls back to the 15 departments and the offices under them, and three lines light up as the camera reaches each level. The model is an illustration made with AI in Higgsfield, and the page says so.
- The 15 executive departments, each shown as a photograph of its real headquarters. Press a building to see who runs it, what it does, what is inside it, how many people work there and which committees in Congress oversee it. Every sheet links to the official page that was checked, and the page prints the date it was checked (November 16, 2026).
- "Congress In One Minute" shows a real photograph over each of its five facts.
- The questions on the home page open in place, one at a time, and the set is new. It now covers how to find who represents you, what happens to your ZIP code, cost, sources, contacting your representative, who runs the departments, AI and developer access.

### Changed

- A section's link sits at its foot. "Every term, explained" moved from the head of "Congress In One Minute" to the bottom of it.
- The ZIP privacy statement moved from under the hero's ZIP field into the questions, with the same claim.

### Removed

- The breadcrumb line at the top of bill, roll call, member, record card and committee pages ("BallotWatch / H.R. 9497"). The bill number, the chamber and roll number, and the "Full record" link are still on those pages.
- The line under the hero's ZIP field ("No sign-up to look up. Your ZIP code never reaches our servers.").
- Home page sections "Then Write To The Person Who Cast It" and "Ask Your AI Assistant", with their mock message and mock assistant chat. Tell your rep and the MCP server still work, and the footer still links to MCP.
- The "How BallotWatch works" link beside the questions.
- The questions "What is BallotWatch?" and "Is it partisan?" as worded. The second is now "Does BallotWatch take a side?" with the same answer.

## [0.11.0.0] - 2026-11-15

### Added

- Forgot your password: the sign-in page can email a reset link, and the link opens a page to set a new one. The form only opens from a reset link in the same browser tab, so a signed-in session alone can never change a password.
- "Find my reps" opens the create-account form directly, and "Sign in" opens sign-in. Sign-in errors are written in plain words.
- Account sheet: when you are signed in, "Account" in the top bar opens a sheet with your email, a Light or Dark choice and Sign out.
- The Senate chamber shows all 100 desks of the 119th Congress with each senator's name and party colour, drawn from the Senate's own floor plans. The named desks are the real ones. They are the Daniel Webster desk (29), the Jefferson Davis desk (60) and the candy desk (49).
- Public pages end with one "Find my reps" call to action, and the footer carries the same one.
- Long bill summaries open on a short preview with "Show the full summary".

### Changed

- One look across the site: pill buttons, no divider lines, no small labels above headlines, no numbered steps, Title Case headlines, larger body text, and space between sections. The server-rendered pages match. DESIGN.md records the rules as applied here.
- The top bar is simpler and has no dividing line. On phones the menu opens as a full-screen sheet and closes on Escape.
- The site opens light for everyone. Dark is a choice in the account sheet, and signing out returns to light.
- House and Senate party counts are counted from the member list, one dot per member, with no invented vacancies.
- The key and usage pages wait for your session before deciding you are signed out, and return you to the page you asked for after sign-in.
- Local development reads the public API from the live site unless `DEV_API_ORIGIN` is set.

### Fixed

- Bill rows printed a sponsor's party twice ("[D-CO]" in the name and again as a tag). It prints once.
- The shutdown banner no longer shows a deadline that has already passed, and the tracker says its dates are out of date.
- Senate desks sit on their own side of the centre aisle when the two sides hold different numbers of desks.
- Wording corrected: the FAQ and Terms say AI explanations come from a bill's official text or summary, and the Privacy page says Google sign-in is offered "where it is offered".

### Removed

- The theme toggle in the top bar (the choice moved to the account sheet).
- Landing page: the three-row list of recent votes and the recent-bills fallback beside it, the sample API response, and the separate "record" and "agents" feature sections (eight feature sections became six, because they repeated the ticker and each other).
- Developer page: the per-plan request numbers ("10,000", "100,000", "Unlimited"), the "Most Popular" badge and the closing key call to action.
- The shutdown banner's expired state. Once every deadline on file has passed the banner shows nothing.
- Unused components that no page rendered: VotingHistory, BillCard, TrendingBills and TrendingBillCard, with their styles and one test file.
- The three sample Senate desk assignments and ten invented desk-history rows in the database, replaced by the Senate's floor-plan data. The earlier rows are saved in `docs/data-backups/senate-desks-before-2026-11-14/`.

## [0.10.0.0] - 2026-10-22

### Added

- Bills are explained from what they actually say. The plain-English explanation on a bill page is now written by AI from the bill's newest official text on Congress.gov (or Congress's official summary when no text is published yet), names the version it was written from with a link to it, and adds a short "What it does" list. Nothing is written from a title alone; explanations that use guessing words are thrown out. The first reader of a bill waits a few seconds; after that it loads instantly. The same explanation appears on the server-rendered bill pages, their Markdown versions and the MCP `explain_bill` tool.
- Terms with a ⓘ: words like roll call, cloture, district or at-large have a small ⓘ that opens a plain definition, and a new Glossary page collects them, for readers with no political background.
- BallotWatch now records which AI agents visit and what they use: named AI crawlers and assistants on any page, scripts on the API, MCP and data files, and every MCP tool call. Browser visits are never recorded, and IP addresses are never stored in readable form.
- The iOS app can delete your account from More > Account, cancelling any active subscription first.

### Fixed

- The representative lookup names the member who holds the seat today. Census started returning the districts drawn for the November 2026 election, which named the wrong representative in states that redrew their maps (Texas, among others), and at-large states like Delaware could come back with no House member. Lookups now use the current Congress's districts until the new one is sworn in on January 3, 2027.

## [0.9.2.0] - 2026-10-07

### Changed

- The landing page opens over a photograph of the U.S. Capitol: the question, the mission line and the ZIP lookup sit on a darkened still of the real building, with the latest-votes ticker closing the photo. The text stays readable in light and dark themes, the ZIP box stays white in both, and phones load a smaller square crop of the same photo.
- The Capitol logo in the top bar no longer sits in a black square: the building itself is the mark, dark on the light page and white in dark mode.

## [0.9.1.0] - 2026-10-06

### Changed

- The latest-vote card under the ZIP field is now a ticker: the most recent recorded votes roll leftward across the full width of the page, each with its chamber and roll number, bill, subject, tally and result, linking to the roll call. It pauses when you hover or tab into it, and stays still for readers who prefer reduced motion.

## [0.9.0.0] - 2026-10-06

### Added

- A free account now opens the app: your representatives, the Bills browser, the district map, the shutdown tracker, campaign-finance comparison and AI Congress ask you to sign in or create an account first, and bring you back to the page you wanted. Everything that is a public record stays open without an account: the members list, every member profile and record card, every bill and roll call, This week, the API and the MCP server.
- The landing page shows three more things BallotWatch does, each from real data: "Ask your AI assistant" (an MCP transcript built from a real member's latest votes), "Built for agents and developers" (the real JSON for the latest roll call) and a short "For congressional offices" card that leads to the offices page.
- The For offices page has its own design: a two-column opening with a mock office inbox built from the latest recorded vote, three numbered steps, a plain list of what it never does, the House CAO quote, and the sponsorship ask. All of its copy and legal wording is unchanged.

### Changed

- New type across the site: Inter for headlines and text, Geist Mono for numbers and labels. Bricolage Grotesque, Hanken Grotesk and the italic Instrument Serif accents are gone, along with every italic accent word inside a headline.
- The top bar reads like a landing page: the logo sits at the left edge, four public links (How it works, This week, Members, For offices), then Sign in and Find my reps at the right edge. Bills left the bar. The light/dark toggle shows only when you are signed in.
- The landing page dropped the dark "Now / Next / Never" concept band and the blue offices band. Under the ZIP field it now says exactly what is true: "No sign-up to look up. Your ZIP code never reaches our servers."
- The sign-in page was rebuilt: one card, Sign in or Create your account, and a Google button that appears only when Google sign-in is switched on for the project. Signing up when email confirmation is on now tells you to check your email instead of sending you into the app without a session.
- How it works shows its four steps as a 2 by 2 grid. This week opens with the same hero as the other info pages and names the current Congress automatically.
- The FAQ, the privacy page and the terms say the same thing about accounts: what needs one, what never does, and that an account stores only an email and a password hash. The privacy page now describes the ZIP lookup correctly (a ZIP goes from your browser to Zippopotam.us; a street address goes to the Census Bureau; neither passes through our servers).

### Fixed

- The sign-in return path rejects backslash and control-character forms that browsers would have read as an outside address.
- The account gate no longer waits on the profile lookup, so a slow or failed profile read cannot leave a page on "Loading" forever; signing out clears the device even when the network call fails; the sign-in page sends an already signed-in reader straight on.
- The ZIP and street address you type are no longer printed to the browser console during a lookup.
- The server-rendered masthead on member, bill and roll-call pages matches the React one (one button label, the public links, Sign in).
- Landing and offices cards no longer shimmer forever when a fetch fails; they say the data is not available.
- The offices page reuses the landing's recent-votes result instead of fetching it again.
- Roll-call pages lead back to This week and bill pages back to the homepage, instead of to the Bills browser that now asks for an account.
- Opening an email confirmation link on a different device now says the email is confirmed and asks you to sign in there, instead of showing an error. Sign-in tokens are no longer accepted from a link's hash.
- A gated address spelled with percent-encoding or extra slashes no longer slips past the sign-in.

## [0.8.1.1] - 2026-10-06

### Removed

- Bill alerts and email briefings are switched off for now, because neither can send email yet. Their pages, the nav and footer links, the "Know before the vote" section, the "Watch this bill" box on bill pages, and the daily briefing job are gone. Signing in is now only needed for an API key.

## [0.8.1.0] - 2026-10-05

### Changed

- The top navigation lists only pages anyone can use: Members, Bills, This week, How it works, and For offices. "Sign in" sits quietly on the right (it becomes "My alerts" once you're signed in), and the dark announcement strip is gone.
- The latest-vote card on the front page leads with what the vote was about (the bill's own title), says in plain English which step was voted on ("Vote to end debate on taking up the bill"), and shows the yea/nay split as a bar. The "Recorded through" line above the headline is gone.
- Every page now says the same thing about accounts: reading the record, Tell your rep, and the public API need no account; following a bill or getting an API key needs a free one. Links that need sign-in say so before you click.
- Email briefings say plainly that they are not open yet.

### Fixed

- Bills keeps working when Congress.gov is slow or down: the list falls back to our own copy of the current Congress instead of showing an error.
- Checkout for briefings no longer falls back to a payment link that could charge without turning anything on.
- The latest vote's date no longer shows a day early for visitors in U.S. time zones.

## [0.8.0.0] - 2026-10-04

### Added

- A "How we get our data" page at `/data-sources`: every source (Congress.gov, the House Clerk, the U.S. Senate, docs.house.gov, the U.S. Census Bureau, the FEC), what we take from each, how often it refreshes, what we compute, and what AI does.
- The homepage and the info pages now arrive as real HTML for search engines and AI answer engines: the latest roll calls, the features, the FAQ, and structured data (Organization, WebSite, FAQPage, Dataset). AI agents can ask for the homepage as Markdown, the sitemap lists the info pages, and `llms.txt` says plainly what BallotWatch is and how to cite it.

### Changed

- New fonts across the site: Bricolage Grotesque for headlines and Hanken Grotesk for text, with Instrument Serif kept for italic accents.
- The front page is simpler: no small labels above each feature, clearer headlines, the record image shows the member's real profile, "How we use AI" is a dark Now / Next / Never section framed as what we're building toward, and the offices band and FAQ are larger and easier to read. The data-sources strip moved to its own page.
- How it works is now four short steps instead of seven paragraphs; Methodology is a clean list of topics; every explanatory page shares one layout.
- The "How we use AI" list matches what the site does: AI explains bills from the official summary and narrates voting patterns from numbers computed first; procedural terms come from a written glossary.

## [0.7.0.0] - 2026-10-04

### Added

- A new front page that answers "How did your representative vote this week?" with the latest real roll call, a ZIP lookup, and one short section per feature (your representatives, votes, bills in plain English, a member's record in 60 seconds, Tell your rep, bill alerts), each with a small image built from live records, plus how AI is and isn't used, an FAQ, and a band for congressional offices.
- A member's record in 60 seconds at `/politician/{id}/record`: the same one-screen card for every member (votes cast, votes missed, the latest recorded votes), server-rendered for search and link previews, with copy/X/Bluesky/Facebook/email sharing. Linked from the ZIP lookup, member pages, and member cards.
- This week on the floor at `/this-week` and on the front page: the House weekly floor schedule beside the latest recorded votes, also available as `GET /api/v1/floor/schedule` (no key needed).
- Tell your rep on every roll-call, bill, and member page: a message that starts with the facts of the vote and the official source, which you edit, copy, and send through your representative's official contact page. BallotWatch never sends it and never stores the text.
- "You wrote; they voted": mark a message as sent and later see, on the bill and member pages and on My Representatives, every vote that member cast on that bill from the day you wrote. Saved on your device only.
- Two MCP tools for AI assistants: `get_floor_schedule` and `get_member_record`.
- A shared site footer on every page, and new How it works, About, Contact, Privacy, Terms, and For offices pages.

### Changed

- The front page no longer opens with a video; all landing videos are removed.
- One button style across the site: sentence case, softer corners, and arrow text links instead of boxed secondary buttons.
- Congress.gov and FEC requests now go through BallotWatch's server, so the API keys are no longer shipped in the website's code. The proxy accepts only the paths and parameters the site uses and is rate-limited per visitor.
- Bill explanations say plainly that they are written with AI from the official summary.

### Fixed

- Montana is treated as two districts everywhere, including My Representatives, which still had it as at-large; at-large states are defined in one place.
- At-large House members are no longer labeled "Delegate", and no page shows "district 0".
- A temporary database error no longer renders a real member as having no recorded votes; the page falls back instead of caching the wrong record.

## [0.6.1.0] - 2026-09-06

### Fixed

- Bill titles no longer vanish after an ETL run. The vote feeds rarely carry a title, so the loader filled in a stub like "HR 1" and wrote it over the real title an earlier run had fetched from Congress.gov; the weekly 30-day re-run on 2026-09-06 did this to 283 voted-on bills, which then dropped out of the sitemap and lost their titles on member and roll-call pages. The loader now keeps an existing real title when the incoming one is a stub, the introduced-bills feed's title wins over a stub, and vote-derived records no longer claim today as their introduced date.
- The loader's read of existing rows was one request for every bill in the run (8,000+ ids); the server dropped the oversized request, the failure was ignored, and each daily run then wrote NULL over `crs_summary` and `policy_area` for every bill it touched. Production held 51 CRS summaries across 182,646 bills when this was found. The read is now per batch of 100, and if it fails the loader inserts only genuinely new bills (ON CONFLICT DO NOTHING) and reports the error instead of overwriting anything.
- The introduced-bills feed no longer passes a bill's latest action date off as its introduced date for the thousands of bills outside the per-run detail budget, so a real introduced date, once stored, is kept. Undated bills sort last in the public bills list and search rather than first.
- The daily CRS pass now picks placeholder-titled bills first (newest Congress first) instead of 50 arbitrary rows from the archive, and writes the introduced date from the bill detail it already fetches, so a bill first seen through a vote heals on its own.
- A repair script (`etl/repairPlaceholderTitles.ts`) restores title, introduced date, and policy area for affected bills from the Congress.gov bill detail endpoint. It was run against production for every voted-on bill: 476 bills restored, none left with a placeholder title.

## [0.6.0.0] - 2026-09-05

### Added

- Every member, bill, and roll-call page now arrives as real HTML. Search engines, link unfurlers, and AI agents that do not run JavaScript get the record (title, tally, every member's vote, JSON-LD, canonical URL) instead of an empty shell; the app still takes over in the browser. Bills with no recorded vote and no official summary keep the app shell.
- A page for every roll call at `/vote/{congress}/{house|senate}/{session}/{roll}`: the question, the bill, the tally and party split, the derived result, an official-record link, and a filterable table of how each member voted. The landing page's floor feed links to it.
- The API answers GET requests without a key: 60 per minute and 5,000 per day per IP, with `Retry-After` and `X-RateLimit-*` headers when the limit is hit. A free key (sign in, no payment) raises that to 600 per minute with no monthly cap. Every response carries `meta.data_updated_at`; single records carry a `Link: <official source>; rel="canonical"` header and a `source_url`.
- An MCP server at `/mcp` (stateless Streamable HTTP) with `find_representatives`, `get_member`, `get_member_votes`, `get_roll_call`, `search_bills`, `get_bill`, and `explain_bill` (cached explanations only), rate-limited like the API.
- Member, bill, and roll-call URLs answer `Accept: text/markdown` with a compact Markdown record for agents.
- `/llms.txt` (a machine-readable map of the site, URL patterns, limits, and citation format), `/openapi.yaml` at a public URL, and a sitemap generated from the database that lists every member with votes, every roll call with a sane tally, and every bill with a recorded vote. `robots.txt` names the AI crawlers that are welcome.
- A "For developers and AI agents" section on `/developers`, a "Get a free key" action on `/developers/keys`, and API docs that describe the keyless tier.

### Changed

- The old Vercel hostname now redirects permanently to `www.ballotwatch.io`, so there is one indexable copy of the site.
- Social share cards for bills point their canonical URL at the bill page and are marked `noindex`, so a bill has exactly one canonical.
- A roll call's derived result now respects the real thresholds: nomination cloture is a simple majority, legislative cloture needs 60, veto overrides and treaties need two-thirds, and Senate budget waivers need 60. When the threshold cannot be told from the record, no result is asserted.
- Pages that fail a data-quality check (placeholder bill titles, tallies that disagree with member votes, members with no votes) are served with `noindex` and left out of the sitemap.

### Fixed

- The H.R. 1 share card no longer describes the wrong bill. A cached explanation is used only when it was generated for the bill as it is titled now.
- Montana is no longer treated as an at-large state in the district lookup; it has had two districts since 2023.
- House members' districts, missing from the roster table, now come from their current term, so titles read "D-CA-11" rather than "D-CA".
- Delegate and resident-commissioner districts (Census codes 98 and 99) resolve to the state's single seat.

### Security

- The B2B API tables (`organizations`, `api_keys`, `api_usage`) had never existed in production, so no API key could ever have validated. They are created by migration, with column-level grants so a signed-in user cannot set their own plan, subscription status, or monthly limit from the browser, and one organization per owner.
- Anonymous usage rows record an HMAC of the caller's IP (`RATE_LIMIT_SALT`), not the address. Rate limits use Upstash Redis when configured and a bounded in-memory counter otherwise.
- The prerender function inserts record text literally (no `$`-pattern expansion), allows only http(s) URLs into links, and never derives its origin from a client-supplied host in production.

## [0.5.0.0] - 2026-09-02

### Added

- Added the fail-closed data foundation for future congressional vote forecasts: versioned vote-target parsing, deterministic pre-vote feature snapshots, source-revision provenance, and an executable 118th-Congress readiness audit.
- Added a dedicated historical roll-call persistence boundary that verifies member identity, effective terms, source tallies, lease fencing, and checkpoint order in one database transaction.
- Added a 63-assertion PostgreSQL verification suite covering atomic writes, idempotent retries, stale workers, append-only evidence, private access controls, cross-runtime hashes, and snapshot integrity.

### Security

- Forecast training evidence is private by default, append-only even under `TRUNCATE`, and writable only through reviewed service-role paths.
- Forecasting remains disabled while the provenance audit is `NO_GO`; no model, prediction endpoint, market recommendation, or public forecast UI is included in this release.

### Migration

- Added `supabase/migrations/20260901214646_forecast_foundation.sql` with target-parse evidence, atomic feature snapshots, completeness markers, compare-and-swap checkpoints, restrictive RLS, and service-only RPCs.

## [0.4.0.0] - 2026-08-17

### Added

- Signed-in users can watch a bill and review its official committee, floor, and recorded-vote activity in BallotWatch. In-app history has its own durable delivery ledger, so it works independently from email and preserves pause/resume behavior.
- Member profiles now pair current-cycle FEC fundraising with record-based voting analysis and Voteview ideology context. The same finance and voting views are available in the native iOS app.

### Changed

- Bill explanations now use only the official Congress.gov CRS summary. BallotWatch no longer guesses provisions from a title or requires model credits to explain legislation.
- Voting-pattern narration is deterministic and sourced from the recorded vote data, so the analysis remains available when external model services are unavailable.
- The iOS app now includes release privacy metadata, safer secret configuration, stronger authenticated-data handling, and a My Representative lookup aligned with the web experience.

### Fixed

- Campaign-finance totals come from the FEC candidate totals endpoint for the active election cycle. A failed FEC request now reads “Unavailable” instead of making a false `$0` claim, and transient failures are not cached.
- Congress.gov requests no longer log credential-bearing parameters, bill-summary fetching uses the dedicated official endpoint, and search/ZIP controls have accessible names on desktop and mobile.
- Bill alerts no longer disappear behind an unset build flag, and their source polling no longer depends on whether email delivery is enabled.

## [0.3.0.0] - 2026-08-06

### Added

- **BallotWatch for iOS** (`ios/`) — a native SwiftUI app reading the same Supabase data as the web app, so both show the same numbers. Find your representative by ZIP or street address, browse every roll call, search 180,000+ bills, and read any member's record. Ships the web design system natively: Instrument Serif, General Sans and Geist Mono are embedded rather than loaded from a CDN, with the full warm-paper and dark palettes. Watching bills and following members work without an account; signing in only syncs them. 43 tests, including smoke tests that drive the real app against the live backend, because the likeliest breakage is a query shape drifting from the schema.

### Fixed

- Senate votes are attributed to the senator who actually cast them. The voter lookup keyed on surname and state, built only from Congress.gov's *current* members, so when a senator was succeeded by someone sharing their surname the predecessor's whole record collapsed onto the successor. Lindsey Graham's votes were being recorded as Darline Graham's: 823 rows on the wrong senator, and 327 roll calls showing two South Carolina senators at once. Those roll calls then failed the 100-seat sanity check, so their tallies were suppressed and the site showed no vote count at all for 37 Senate votes. The lookup now holds every senator who served a seat during the Congress and picks between them by first name and term dates. This also retires a hardcoded patch that existed for the identical bug on the Mullin/Armstrong succession.
- Vote counts are back on the 37 Senate roll calls that had been showing none, including several cloture votes where the outcome now reads correctly.

### Changed

- The methodology page no longer claims Senate roll calls are missing member-level data. Both chambers are at 100% coverage (881/881 Senate, 645/645 House); the claim was a stale note carried over from an earlier ingest gap. Replaced with an explanation of how seat successions are attributed.

## [0.2.1.0] - 2026-07-25

### Fixed

- Senate votes are recorded again. The senator lookup read only the first page of Congress.gov's member list, and that page happens to be entirely House members, so every Senate member position was discarded before it reached the database. Senate roll calls had been landing with no votes attached.
- Vote tallies stay current. The nightly job ran its statistics step last, behind an open-ended step that consumed the remaining time, so on any slow day the job was cut off before tallies were computed and the site kept showing older numbers.
- "See every vote, with the receipts." on the front page shows real bills and real yea-nay counts instead of grey placeholder bars. Tallies now fall back to counting the recorded votes directly when the summary table is behind.
- The "On the floor" feed no longer drops judicial and executive nominations, which were being filtered out before they could be displayed.
- The opening film starts playing on arrival rather than resting on a still frame, and no longer keeps playing in the background after it hands off to the next shot.
- Aggregation steps that read the database in pages now read in a guaranteed order, so rows can no longer be skipped or counted twice.

### Changed

- The opening film is roughly half as long (about four seconds) and a quarter of the download size, so the page is usable sooner.
- The closing section now looks up your representatives where you are, instead of a button that scrolled back to the top. Results appear beside whichever search box you used.
- Buttons across the site have a softer, rounder shape that reads as pressable, while labels and panels stay square.
- The closing bill clip starts when it scrolls into view rather than playing unseen from page load.

### Removed

- The unfinished state-legislature bill browser, which was unreachable from the site.

## [0.2.0.0] - 2026-07-20

### Added

- Private Bill Watch follows with per-bill committee, floor, and recorded-vote preferences, authenticated management at `/alerts`, pause/resume/stop controls, and a 30-day activity history.
- Official-source alert ingestion for Congress.gov bill actions and committee meetings plus the House weekly floor schedule.
- Lease-fenced, crash-resumable event fan-out; frozen email outbox payloads; retry-safe Resend delivery; signed webhook receipts; correction eligibility; suppression handling; and staged `off`, `shadow`, `internal`, and `public` runtime modes.
- Pinned Bill Watch GitHub Actions scheduling, Dependabot, CODEOWNERS, open-source security guidance, configuration validation, and alert-specific regression coverage.

### Changed

- Hardened existing GitHub Actions by pinning third-party actions to immutable commit SHAs.
- Improved chamber deep links, historical labels, delegate counts, clipboard fallback, photo attribution, public-asset routing, dark-mode documentation contrast, and bill-list request efficiency.
- Aligned local full-stack configuration and Vercel request adapters while making browser-exposed credentials explicit.

### Fixed

- Preserved raw Stripe webhook request bodies for signature verification and added signed-request regression coverage.
- Removed hardcoded frontend API fallbacks and documented provider-owned configuration that must remain outside the open-source repository.

### Migration

- Added `supabase/migrations/20260720203000_add_bill_watch_alerts.sql` with private follows and preferences, immutable evidence and events, fenced source runs, resumable fan-out, delivery queues and receipts, RLS, service-only RPCs, and retention controls.

## [0.1.2.0] - 2026-06-10

### Changed

- Simplified the landing page from nine sections to five: a full-bleed Capitol hero with a word-by-word animated Jefferson quote, a centered ZIP-code representative lookup, a live "On the floor" ticker, a closing call to action, and a one-line colophon footer.
- The ZIP lookup now resolves your state (and district, for at-large states) inline and hands off to the representative page with your location prefilled — no account needed.
- The stats line now shows live counts of members tracked, bills indexed, and roll calls from the database instead of static numbers.
- The floor ticker now streams the latest congressional actions from Congress.gov instead of sample copy.

### Removed

- The landing page's dateline strip, stats ribbon, workbench, data-sources ledger, features matrix, correction desk, and articles sections.

## [0.1.1.1] - 2026-06-04

### Added

- Shared broadsheet chrome with a route-aware masthead, dark-mode toggle, and open-source footer for the redesigned public pages.
- Member Register composition bars, leadership filter, member photo cards, sticky search, quick chips, and load-more paging.
- Bills Desk facets for status, policy area, chamber, and sorting, with clearer source/date/status metadata for each bill row.

### Changed

- Reworked the landing page into a civic front page with a dateline, floor rail, source ledger, readable feature matrix, correction workflow, and open-source calls to action.
- Restyled the Bills and Members indexes around the editorial design system instead of generic card grids and SaaS-style navigation.
- Normalized the redesigned typography to fixed editorial type steps with responsive breakpoints instead of viewport-scaled font sizes.
- Updated the open-source pages to use the same type discipline as the redesigned app surfaces.

### Fixed

- Replaced clickable anchor elements without destinations in redesigned rows, cards, and footer links with semantic buttons or router links.
- Updated sponsor-filter e2e selectors to match the new Bills Desk result list and filter count classes.

## [0.1.1.0] - 2026-06-03

### Added

- **Open-source public hub** at `/open` with contribution paths, public sample data links, methodology links, GitHub entry points, and source-backed correction guidance.
- **Methodology library** at `/methodology` and `/methodology/:slug` covering data sources, AI explanations, committee survival, sponsor activity, campaign-finance matching, and corrections.
- **Open-source repository front door**: MIT license, contribution guide, code of conduct, security policy, governance notes, citation metadata, issue templates, PR template, and OpenSSF Scorecard workflow.
- **Open data artifacts**: OpenAPI 3.1 spec, public Data Package metadata, sample member/bill/roll-call/committee CSVs, and sample vote JSON for no-key prototyping.
- **Public roadmap and starter issues** for docs, data QA, frontend, API, accessibility, and test contributions.

### Changed

- Reframed the landing page around BallotWatch as open-source congressional accountability infrastructure, while preserving the voter-first representative lookup path.
- Updated navigation, footer, API docs, developer portal, and methodology modal so open source, sample data, and methodology are first-class paths through the site.
- Rewrote README to match the current product, design system, API surface, methodology docs, and contribution model.
- Removed stale client-side OpenAI key guidance from `.env.example`; OpenAI keys are server-side only.

## [0.1.0.0] - 2026-05-21

### Added

- **Historical Senate chamber visualization** — interactive 100-desk hemicycle showing every senator at their actual desk, scrubble across Congresses 93rd-119th (1973-now). Click any desk to read its history. Famous-desk lineage (Webster's Desk, Candy Desk, Jefferson Davis's Desk) traces senators back to 1836. Routes: `/chamber`, `/chamber/:congress`, `/chamber/:congress/house`, `/chamber/moment/:slug`, `/chamber/methodology`. Gated behind `VITE_SHOW_CHAMBER=true` until visual QA completes.
- **Honest House composition view** — the U.S. House does not have assigned individual seats, so the chamber renders a hemicycle of 435 party-tinted dots with an explicit editorial disclosure rather than fabricating per-seat data.
- **Historic moments overlay** — curated v1 set (Inflation Reduction Act 2022, Affordable Care Act 2009, Iraq War Authorization 2002) re-tints desks by senator vote outcome (Yea / Nay / Not voting) instead of party tint. Full vote data hydrates when the P5 vote backfill completes.
- **Year/Congress scrubber** — drag or click-to-jump across 27 Congresses. Per-Congress fidelity tier ("full record" / "partial record" / "composition only") surfaces as a subtle colored dot below the track. Editorial hint auto-dismisses after first successful scrub.
- **Mobile chamber rendering** — compact hemicycle scaled for 375px viewports with tap-to-reveal senator names and ≥44px invisible touch hit-area expansion. Preserves the spatial story on every viewport.
- **Methodology page** at `/chamber/methodology` — public disclosure of data sources, fidelity-tier semantics, historic-moments curation criteria, and what the chart explicitly does not show.
- **Voteview ICPSR ↔ bioguide crosswalk ingester** (`etl/sources/voteview.ts`) — pulls the UCSD-maintained CSV and seeds `member_id_aliases` so pre-1993 records resolve to canonical bioguide IDs.
- **Historical-backfill ETL orchestrator** (`etl/backfillHistorical.ts`) — resumable long-running CLI for member backfill across 27 Congresses. Sentinel-locks against the daily ETL. Halts after 3 consecutive Congress 5xx errors. Tier-downgrades a Congress to `partial` or `composition_only` per-source.
- **Bill + vote backfill scaffolds** (`etl/backfillBills.ts`, `etl/backfillVotes.ts`) — runnable with `--dry-run` to preview scope and wall-clock estimates. Full implementations wire into the existing `extractIntroducedBills.ts` / `extractHouseVotes.ts` patterns.
- **Hand-curated 119th Senate desk seed data** for Webster's Desk (Sen. Shaheen, D-NH), Jefferson Davis's Desk (Sen. Wicker, R-MS), and Candy Desk. Lineage rows trace each famous desk back to its first modern-tradition assignment.
- **Test infrastructure for the chamber feature** — 4 new test files (16+ tests): CRITICAL regression test for the politicians-terms sync trigger (1000 random inserts, party-switcher, mid-Congress vacancy + appointment, tiebreaker), `congressUtil` Jan 3 boundary handling + ordinal formatting, `fidelity` tier enum coverage, Voteview CSV parser edge cases. 288/288 tests passing.

### Changed

- **`politicians` table is now a "current snapshot" view of `member_congress_terms`** — a Postgres trigger keeps `politicians.party/state/district/chamber` in sync with the most-recent row for each member. Existing single-Congress queries continue to work unchanged; historical queries route through the new join table. The trigger is the safety invariant for the hybrid SOT pattern; the CRITICAL regression test prevents drift after future schema changes.
- **`backfill_state` extended** with `last_completed_congress` and `current_source` nullable columns to support resumable multi-source historical backfills. The daily ETL ignores these columns; only the historical orchestrator writes them.
- **Editorial visual exception for chamber pages** — party-tinted desk fills (10% opacity blue/red over white + saturated 1px border) are introduced as a chamber-specific override of the DESIGN.md "party is metadata, not identity" principle, on the rationale that the Senate floor itself is spatially divided by party. Documented as a Phase 5 DESIGN.md update.

### Migration

- Added `supabase/migrations/008_historical_chamber_schema.sql` — 9 new tables (`member_congress_terms`, `member_id_aliases`, `senate_desks`, `senate_desk_assignments`, `senate_desk_lineage`, `congress_metadata`, `backfill_errors`, `member_reconciliation_log`) with composite PKs (time-ranged where appropriate), 13 supporting indexes, RLS policies for all public-read tables, and seed data: 27 Congresses' worth of `congress_metadata` rows, 100 `senate_desks` rows with arc/side/position structural layout, 3 famous-desk annotations.
- Added `supabase/migrations/009_politicians_terms_sync_trigger.sql` — the hybrid SOT sync trigger plus a one-time backfill seeding `member_congress_terms` from the existing `politicians` rows as 119th-Congress terms (source `p0_seed_from_politicians`).
- Both migrations applied to live Supabase. Verified: 27 congress_metadata rows, 100 senate_desks rows, 550 member_congress_terms rows, 119th congress shows `fidelity_tier='full'`.
