// One House roll call as extractHouseVotes.ts hands it on. A ballot by name
// comes with each member's answer in the Clerk's record, the same unless a
// test says otherwise.
export function rollCall(rollNumber: number, answers: string[], options: { question?: string; date?: string; clerk?: string[] | null } = {}) {
  const { question = 'Election of the Speaker', date = '2023-01-03T12:00:00-05:00', clerk = answers } = options
  const officialAnswers = clerk && /speaker/i.test(question) ? Object.fromEntries(clerk.map((a, i) => [`T${100000 + i}`, a])) : undefined
  return {
    vote: { congress: 118, chamber: 'House', session: 1, rollNumber, date, updateDate: date, question, description: '', voteType: 'Yea-and-Nay', result: answers[0], bill: undefined, votes: [], ...(officialAnswers ? { officialAnswers } : {}) },
    memberVotes: answers.map((votePosition, i) => ({ member: { bioguideId: `T${100000 + i}`, name: `Member ${i}`, party: i % 2 ? 'D' : 'R', state: 'TX' }, votePosition })),
    rawResponse: '',
  } as never
}
