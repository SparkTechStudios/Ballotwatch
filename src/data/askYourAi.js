// What /ask-your-ai says, and the example on the home page.

export const MCP_URL = 'https://www.ballotwatch.io/mcp'

// Real questions, put to Claude (Opus 5.6) on this day with nothing connected
// but our MCP server, and told to answer briefly and plainly. The answers are
// word for word, in the Markdown it wrote: never edit them. For a new example
// ask again, check every number against the official record and change the date.
// `looked` says in plain words which records it opened on the way.
export const ASKED_ON = 'December 27, 2026'

export const HOME_EXAMPLE = {
  question: "I live in 30309. How did my two senators vote on the farm bill this month? Short answer, please.",
  looked: ['who represents 30309', 'the Senate’s votes on the farm bill', 'how both senators voted'],
  answer: `Both of your Georgia senators, **Jon Ossoff** and **Raphael Warnock**, voted **yes** on the farm bill (H.R. 11270). The Senate passed it 88 to 9 on December 18, 2026.

They also both voted yes on the two earlier votes, on December 14 and 17, that moved the bill toward that final vote.

Sources: [BallotWatch](https://www.ballotwatch.io/vote/119/senate/2/317), [official Senate record](https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00317.htm)`,
}

export const EXAMPLES = [
  {
    question: "How did Bernie Moreno vote on the last bill to keep the government open, and did it pass? Two sentences, please.",
    looked: ['Bernie Moreno', 'the Senate’s spending votes', 'the vote on H.R. 1520'],
    answer: `Bernie Moreno, a Republican senator from Ohio, voted yes on December 11, 2026, on the final Senate vote for [H.R. 1520](https://www.ballotwatch.io/bill/119/hr/1520), the most recent government funding bill the Senate voted on. It passed the Senate 82 to 14 and is now law ([vote record](https://www.ballotwatch.io/vote/119/senate/2/305), [official Senate record](https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00305.htm)).`,
  },
  {
    question: "How often do Jon Ossoff and Raphael Warnock vote the same way? Two sentences, please.",
    looked: ['Jon Ossoff', 'Raphael Warnock', 'the two side by side'],
    answer: `Georgia's two Democratic senators, [Jon Ossoff](https://www.ballotwatch.io/politician/O000174-jon-ossoff) and [Raphael Warnock](https://www.ballotwatch.io/politician/W000790-raphael-warnock), have voted the same way about 96% of the time since January 2025: 885 of the 921 votes where both said yes or no. Seven of their 10 most recent splits were on one college sports bill, the Protect College Sports Act, which [Ossoff voted for and Warnock voted against](https://www.ballotwatch.io/vote/119/senate/2/250) on final Senate passage ([official Senate record](https://www.senate.gov/legislative/LIS/roll_call_votes/vote1192/vote_119_2_00250.htm)).`,
  },
  {
    question: "What did the House vote on this week? One line for each vote, in plain English.",
    looked: ['the House’s latest votes', 'what each bill does'],
    answer: `The House held three recorded votes this week, all on Monday, December 21:

- **Computer chip exports: passed, 331-0.** Tightens the rules on selling certain computer chips to countries of concern and raises fines for violations. ([S. 6088](https://www.ballotwatch.io/vote/119/house/2/382), [official record](https://clerk.house.gov/Votes/2026382))
- **Texas wildfire relief: failed, 182-150.** Would have given special tax treatment to certain relief payments from two 2024 Texas fires, Smokehouse Creek and Windy Deuce. ([H.R. 6504](https://www.ballotwatch.io/vote/119/house/2/383), [official record](https://clerk.house.gov/Votes/2026383))
- **Mississippi forest land: failed, 159-173.** Would have sold about 311 acres of national forest in Franklin County to the Scenic Rivers Development Alliance at market price, for public recreation and wildlife habitat. ([S. 2440](https://www.ballotwatch.io/vote/119/house/2/381), [official record](https://clerk.house.gov/Votes/2026381))

The wildfire bill failed even though more members voted yes than no. All three votes used a fast-track process that needs two-thirds support, not just a majority.

This covers only votes where each member's choice was recorded, using data updated December 26. The House can also approve things by voice vote, which wouldn't show up here.`,
  },
]

// How to connect, from each maker's own guide, read on December 27, 2026. The
// two commands were run that day and connected.
export const CONNECT = [
  {
    title: 'Claude',
    steps: [
      'Open [Connectors](https://claude.ai/customize/connectors), choose Add, then Add custom connector. Paste the address, continue, leave the sign-in method on No sign-in and choose Add.',
      'In a chat, press the plus button, open Connectors and switch BallotWatch on.',
      'It works on every plan. The free one has room for one custom connector. On Team and Enterprise an owner adds it first; in Enterprise they can let others do it too.',
    ],
    guide: 'https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp',
  },
  {
    title: 'ChatGPT',
    steps: [
      'Open [Plugins](https://chatgpt.com/plugins) on the web, press the plus button and choose Add custom MCP server. Name it BallotWatch, paste the address under Connection and choose No authentication. Accept the notice and choose Create as a plugin.',
      'Install it. In a chat, type @ and pick BallotWatch.',
      'OpenAI offers this in Business, Enterprise and Edu workspaces. An admin or owner adds it there; in Enterprise and Edu they can let others do it too.',
    ],
    guide: 'https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt',
  },
  {
    title: 'Claude Code And Codex',
    steps: ['Run one line in a terminal.'],
    code: [
      `claude mcp add --transport http ballotwatch ${MCP_URL}`,
      `codex mcp add ballotwatch --url ${MCP_URL}`,
    ],
  },
  {
    title: 'Any Other Assistant',
    steps: ['If it speaks MCP, add a remote server with the address above. The transport is Streamable HTTP and there is no sign-in.'],
    code: [MCP_URL],
    more: { label: 'For developers', to: '/developers#mcp' },
  },
]

// The server's tools in plain words (api/mcp.js).
export const LOOKS_UP = [
  ['Who represents you', 'Two senators and a House member, or a delegate. A ZIP code can lie in several House districts; a street address finds the exact one.'],
  ['How they voted', 'On one bill, on a topic or lately, with the count and how each party split.'],
  ['A member’s record', 'The votes they cast and missed in this Congress, and the ten latest.'],
  ['What a bill does', 'How far it has come, and an explanation in plain English where there is one, written by AI from the bill’s text or its official summary.'],
  ['Bills on a topic', 'By words in the title, by number, by sponsor, or only those that reached a vote.'],
  ['What they wrote', 'The bills a member sponsored or cosponsored since January 2025.'],
  ['Two members side by side', 'How often two senators, or two House members, vote the same way, and where they last split.'],
  ['This week in the House', 'What is scheduled, and what was just voted on.'],
]
