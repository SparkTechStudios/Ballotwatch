// One House roll call as extractHouseVotes.ts hands it on. A ballot by name
// comes with the official count of its answers, right unless a test says so.
export function rollCall(rollNumber: number, answers: string[], options: { question?: string; date?: string; answerTotals?: Record<string, number>; officialAnswers?: Record<string, string> } = {}) {
  const { question = 'Election of the Speaker', date = '2023-01-03T12:00:00-05:00' } = options
  const counted: Record<string, number> = { Present: 0, 'Not Voting': 0 }
  for (const a of answers) counted[a] = (counted[a] ?? 0) + 1
  const answerTotals = 'answerTotals' in options ? options.answerTotals : /speaker/i.test(question) ? counted : undefined
  return {
    vote: { congress: 118, chamber: 'House', session: 1, rollNumber, date, updateDate: date, question, description: '', voteType: 'Yea-and-Nay', result: answers[0], bill: undefined, votes: [], ...(answerTotals ? { answerTotals } : {}), ...(options.officialAnswers ? { officialAnswers: options.officialAnswers } : {}) },
    memberVotes: answers.map((votePosition, i) => ({ member: { bioguideId: `T${100000 + i}`, name: `Member ${i}`, party: i % 2 ? 'D' : 'R', state: 'TX' }, votePosition })),
    rawResponse: '',
  } as never
}
