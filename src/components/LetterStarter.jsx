import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FEATURED_VOTE, senatorsToWrite } from '../data/featuredVote'
import { dropLetter, keepLetter, letterInHand } from '../utils/letterInHand'
import { toStateName } from '../utils/states'
import { useTermStarted } from '../utils/useTermStarted'
import { congressImageUrl, handleMemberPhotoError } from '../utils/memberImage'
import { measure } from '../utils/measure'
import { voteRef } from '../utils/tellYourRepDraft'

// The start of a message to a senator about the featured vote. It states the
// recorded vote; the reader picks the side and writes the reason. Nothing is
// sent from here: the text is copied and the senator's own contact page opens.
const DID = { yes: 'Voted yes', no: 'Voted no', absent: 'Did not vote' }

function parts(v, view) {
  return {
    hello: `Dear Senator ${v.last},`,
    home: `I live in ${toStateName(v.state)}.`,
    act: v.vote === 'absent' ? `On ${FEATURED_VOTE.date} you did not vote on` : `On ${FEATURED_VOTE.date} you voted ${v.vote} on`,
    stance: v.vote === 'absent'
      ? (view === 'agree' ? 'I support this bill because' : 'I oppose this bill because')
      : `I ${view} with your vote because`,
  }
}
// What BallotWatch writes, up to the reader's own words.
const opening = (p) => `${p.hello}\n\n${p.home} ${p.act} ${FEATURED_VOTE.billName}.\n\n${p.stance} `
const letter = (p) => `${opening(p)}[your reason].\n\nThank you for your time.`
const START_NOTE = 'You send it yourself, on the senator’s official page.'
// Counted like a message started from a vote page (TellYourRep.jsx).
const [chamber, congress, session, roll] = FEATURED_VOTE.id.split('-')
const REF = voteRef({ congress, chamber, session, roll })

// `first`: whom to begin with, when one of them is on the list (a signed-in reader's own senators; undefined while nobody knows them).
// `keep`: this one is a visitor's, and whoever signs in goes on with it under My reps (letterInHand.js).
export default function LetterStarter({ first, keep = false }) {
  const started = useTermStarted()
  const senators = useMemo(() => senatorsToWrite(started ? Infinity : undefined).sort((a, b) => toStateName(a.state).localeCompare(toStateName(b.state)) || a.last.localeCompare(b.last)), [started])
  const usual = () => senators.find((s) => first?.includes(s.id)) || senators.find((s) => s.id === 'C001088') || senators[0]
  const [begun] = useState(() => (keep ? null : letterInHand()))
  const [who, setWho] = useState(() => begun?.who || usual())
  const [view, setView] = useState(begun?.view || 'agree')
  const [text, setText] = useState(() => begun?.text ?? letter(parts(who, 'agree')))
  const [note, setNote] = useState(START_NOTE)
  const box = useRef(null)
  const drafts = useRef(begun?.drafts || {}) // senator id -> the message as the reader left it
  const counted = useRef(begun?.counted || new Set())
  const newest = useRef(null)
  newest.current = { who, view, text, drafts: drafts.current, counted: counted.current }
  useEffect(() => {
    dropLetter() // it is here now, or a new one begins
    return () => { if (keep && counted.current.size) keepLetter(newest.current) }
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  function countStart(member) {
    if (counted.current.has(member)) return
    counted.current.add(member)
    measure('draft_opened', { ref: REF, member })
  }

  // Once typed in, a message is kept as it is, even when it was put back.
  function write(next) {
    setText(next)
    drafts.current[who.id] = { who, text: next, view }
  }

  // The other side of the same vote: only that sentence changes.
  function changeView(next) {
    setText(text.replace(parts(who, view).stance, parts(who, next).stance))
    setView(next)
    setNote(START_NOTE)
  }

  // Every senator keeps their own message. A new one takes over the reader's
  // reason only when the sentences before it are still the ones BallotWatch
  // wrote: a changed one may state the last senator's vote.
  function changeWho(next) {
    const start = opening(parts(who, view))
    const untouched = text.startsWith(start)
    if (drafts.current[who.id] || text !== letter(parts(who, view))) drafts.current[who.id] = { who, text, view }
    const draft = drafts.current[next.id]
    if (draft) {
      setText(draft.text)
      setView(draft.view)
    } else {
      setText(untouched ? opening(parts(next, view)) + text.slice(start.length) : letter(parts(next, view)))
    }
    setWho(next)
    setNote(draft || untouched ? START_NOTE : `This is a new message. Your edited one is kept: choose ${who.name} again to see it.`)
  }

  // Whoever has done something here keeps their senator and their message.
  useEffect(() => {
    if (first && !counted.current.size) changeWho(usual())
  }, [first?.join()]) // eslint-disable-line react-hooks/exhaustive-deps

  // On January 3 some senators leave. An untouched message moves on to a sitting
  // senator; an edited one stays, with its senator still on the list.
  const gone = (senator) => !senators.some((s) => s.id === senator.id)
  useEffect(() => {
    if (!gone(who)) return
    if (text === letter(parts(who, view))) changeWho(usual())
    setNote(`${who.name} has left the Senate. Choose who to write to.`)
  }, [senators]) // eslint-disable-line react-hooks/exhaustive-deps
  const edited = Object.values(drafts.current).filter((d) => d.text !== letter(parts(d.who, d.view)))
  const kept = [who, ...edited.map((d) => d.who)].filter((s, i, all) => gone(s) && all.findIndex((x) => x.id === s.id) === i)

  useLayoutEffect(() => {
    const fit = () => { const el = box.current; if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px` } }
    fit()
    window.addEventListener('resize', fit)
    document.fonts?.ready?.then(fit)
    return () => window.removeEventListener('resize', fit)
  }, [text])

  async function submit(e) {
    e.preventDefault()
    let copied = true
    try { await navigator.clipboard.writeText(text) } catch {
      box.current?.select()
      try { copied = document.execCommand('copy') } catch { copied = false }
    }
    window.open(who.contact, '_blank', 'noopener')
    measure('contact_page_opened', { ref: REF, member: who.id })
    setNote(copied ? 'Copied. Paste it into the page that just opened.' : 'Select the message and copy it, then paste it into the page that just opened.')
  }

  return (
    <div className="letter">
      <figure className="letter-who">
        <img key={who.id} src={congressImageUrl(who.id)} width="450" height="550" alt={who.name} loading="lazy" onError={(e) => handleMemberPhotoError(e, who.id, (img) => { img.style.visibility = 'hidden' })} />
        <figcaption><b>{who.name}</b><br />{who.party}, {toStateName(who.state)}<br />{DID[who.vote]}</figcaption>
      </figure>
      <form className="letter-form" onSubmit={submit}>
        <div className="letter-row">
          <label className="letter-to">To <select value={who.id} aria-label="Senator" onChange={(e) => { countStart(e.target.value); changeWho([...senators, ...kept].find((s) => s.id === e.target.value)) }}>
            {senators.map((s) => <option key={s.id} value={s.id}>{s.name}, {toStateName(s.state)}</option>)}
            {kept.map((s) => <option key={s.id} value={s.id}>{s.name} (left the Senate)</option>)}
          </select></label>
          <div className="segment" role="radiogroup" aria-label="Your view of this vote">
            {[['agree', 'I agree'], ['disagree', 'I disagree']].map(([value, label]) => (
              <label key={value}><input type="radio" name="letter-view" value={value} checked={view === value} onChange={() => { countStart(who.id); changeView(value) }} /><span>{label}</span></label>
            ))}
          </div>
        </div>
        <textarea ref={box} rows={10} spellCheck aria-label="Your message" value={text} onChange={(e) => { countStart(who.id); write(e.target.value) }} />
        <div className="letter-send">
          <button className="btn-primary" type="submit">Copy and open contact page</button>
          <p role="status">{note}</p>
        </div>
      </form>
    </div>
  )
}
