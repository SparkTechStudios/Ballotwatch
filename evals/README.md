# Tests of the AI answers

Unit tests show that the code around the AI works. These show whether the AI's
answers are right. The set in `studio.json` asks the product's own AI, with the
product's own prompt and code, a list of questions with known answers.

| Set | What it grades | Questions |
|---|---|---|
| `explanations` | `shared/billExplainer.js`: the explanation of a bill on the website, in the app and for other AI tools | 28 made-up bills |

A bill without a text or an official summary gets no explanation, and the AI is
never asked about it. `npm test` checks that too.

## Run them

```bash
npm test                                          # free: checks the graders with scripted answers
node --import tsx evals/explanations/run.ts       # asks the real AI, about 10 cents, never more than 20
```

The second one needs `OPENAI_API_KEY`. While it runs, OpenAI is the only address
that can be reached: Congress.gov is made up, and nothing is saved. Without a
key, when a question cannot be asked, or before the cost goes over `usd` in
`studio.json`, it stops with an error and gives no score.

It prints every wrong answer in full, then PASSED or FAILED. A failed set ends
with an error. With `STUDIO_EVAL_OUT=result.json` the score also goes to that
file, and then an error only means that there is no score:

```json
{"right": 27, "of": 28, "wrong": ["the question, then what was wrong"], "never": [], "usd": 0.09}
```

`never` lists mistakes that may not happen even once. In every answer that is a
political party or a vote that never was, as far as the usual words for them go.
Some questions add their own (`reverse` in `questions.ts`), such as a voting law
made up from a title. One of them fails the set, whatever the score.

## What the graders miss

They are plain code, so a mistake nobody thought of can slip through, and a right
answer in unusual words can fail. Both happened with answers they had never seen.
Read the full answers of a run now and then. Add a mistake they missed to
`SUBTLE` in `samples.ts`, and a right answer they refused to `LOOSE`.

## Add a question

1. Add it to `explanations/questions.ts`. Write down what a visitor would ask, the
   right answer, and the words in the bill that settle it.
2. Let plain code decide. Look for the number, the direction ("raises", "stops")
   and the limit ("up to", "at least"), and for the mistake you expect. If a bill
   can't be graded that way, change the bill.
3. Add a right and a wrong answer to `samples.ts`.
4. Raise `cases` in `studio.json` and run `npm test`.

When the product switches to another AI, `npm test` asks for its price in
`kit.ts`. Check `usd` in `studio.json` at the same time.
