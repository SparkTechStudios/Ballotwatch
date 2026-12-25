import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FEATURED_VOTE, senatorsToWrite } from '../data/featuredVote'
import { toStateName } from '../utils/states'
import { useTermStarted } from '../utils/useTermStarted'
import { congressImageUrl, handleMemberPhotoError } from '../utils/memberImage'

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
const letter = (p) => `${p.hello}\n\n${p.home} ${p.act} ${FEATURED_VOTE.billName}.\n\n${p.stance} [your reason].\n\nThank you for your time.`
const KEYS = ['hello', 'home', 'act', 'stance']
const START_NOTE = 'You send it yourself, on the senator’s official page.'

export default function LetterStarter() {
  const started = useTermStarted()
  const senators = useMemo(() => senatorsToWrite(started ? Infinity : undefined).sort((a, b) => toStateName(a.state).localeCompare(toStateName(b.state)) || a.last.localeCompare(b.last)), [started])
  const usual = () => senators.find((s) => s.id === 'C001088') || senators[0]
  const [who, setWho] = useState(usual)
  const [view, setView] = useState('agree')
  const [text, setText] = useState(() => letter(parts(who, 'agree')))
  const [note, setNote] = useState(START_NOTE)
  const box = useRef(null)
  const drafts = useRef({}) // senator id -> an edited message left behind

  // Swap only the sentences BallotWatch wrote; keep what the person typed. If
  // the reader rewrote one of those sentences it may state this senator's
  // vote, so another senator gets a fresh message and the edited one is kept.
  function change(nextWho, nextView) {
    const was = parts(who, view)
    const moved = nextWho.id !== who.id
    const draft = moved && drafts.current[nextWho.id]
    const rewritten = moved && KEYS.some((k) => !text.includes(was[k]))
    if (rewritten) drafts.current[who.id] = { text, view }
    const useView = draft ? draft.view : nextView
    const now = parts(nextWho, useView)
    setText(draft ? draft.text : rewritten ? letter(now) : KEYS.reduce((out, k) => out.replace(was[k], now[k]), text))
    if (draft) delete drafts.current[nextWho.id]
    setWho(nextWho)
    setView(useView)
    setNote(rewritten ? `This is a new message. Your edited one is kept: choose ${who.name} again to see it.` : START_NOTE)
  }

  // On January 3 some senators leave. A message to one of them starts again.
  useEffect(() => {
    if (senators.some((s) => s.id === who.id)) return
    change(usual(), view)
    setNote(`${who.name} has left the Senate, so this message is to ${usual().name}.`)
  }, [senators]) // eslint-disable-line react-hooks/exhaustive-deps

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
          <label className="letter-to">To <select value={who.id} aria-label="Senator" onChange={(e) => change(senators.find((s) => s.id === e.target.value), view)}>
            {senators.map((s) => <option key={s.id} value={s.id}>{s.name}, {toStateName(s.state)}</option>)}
          </select></label>
          <div className="segment" role="radiogroup" aria-label="Your view of this vote">
            {[['agree', 'I agree'], ['disagree', 'I disagree']].map(([value, label]) => (
              <label key={value}><input type="radio" name="letter-view" value={value} checked={view === value} onChange={() => change(who, value)} /><span>{label}</span></label>
            ))}
          </div>
        </div>
        <textarea ref={box} rows={10} spellCheck aria-label="Your message" value={text} onChange={(e) => setText(e.target.value)} />
        <div className="letter-send">
          <button className="btn-primary" type="submit">Copy and open contact page</button>
          <p role="status">{note}</p>
        </div>
      </form>
    </div>
  )
}
