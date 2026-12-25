import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { memberPath } from '../../shared/memberSlug.js'
import { toStateName } from '../utils/states'
import { congressImageUrl, congressThumbUrl, handleMemberPhotoError } from '../utils/memberImage'
import '../styles/VoteCrowd.css'

// A Senate vote as a crowd: every senator is one portrait of one size, so the
// two groups are the count. One crowd rises, then each senator walks to a side.
// It plays once, in under two seconds, and is simply there with reduced motion.
//
// votes: [{ id, name, last?, party, state, vote: 'yes' | 'no' | 'absent', position? }]

const DID = { yes: 'Voted yes', no: 'Voted no', absent: 'Did not vote' }
const didText = (v) => (v.position === 'Present' ? 'Answered present' : DID[v.vote])
const lastName = (v) => v.last || v.name.replace(/,? (Jr|Sr|II|III|IV)\.?$/, '').split(' ').pop()
const byLast = (a, b) => lastName(a).localeCompare(lastName(b))
const COLUMNS = 17

// Two alternating row lengths, the second one shifted by half a portrait.
function seat(i, wide, odd) {
  const k = i % (wide + odd)
  const second = k >= wide
  return [second ? k - wide + 0.5 : k, Math.floor(i / (wide + odd)) * 2 + (second ? 1 : 0)]
}
const rowsFor = (count, wide, odd) => (count ? seat(count - 1, wide, odd)[1] + 1 : 0)

export function crowdLayout(yes, no) {
  // Both sides end up about as tall as each other, and neither gets narrower
  // than its own number, even when that number is 0.
  const wide = Math.min(COLUMNS - 5, Math.max(5, Math.round((COLUMNS * yes) / (yes + no || 1))))
  const noWide = COLUMNS - wide
  const noPhone = no > 35 ? [7, 6] : [5, 4]
  return {
    yes: { desktop: [wide, wide], phone: [7, 6] },
    no: { desktop: [noWide, noWide - 1], phone: noPhone },
    columns: [wide + 0.5, noWide],
    rows: {
      yes: [rowsFor(yes, wide, wide), rowsFor(yes, 7, 6)],
      no: [rowsFor(no, noWide, noWide - 1), rowsFor(no, ...noPhone)],
    },
  }
}

export default function VoteCrowd({ votes, yesLine, noLine, absentLine, terms = {} }) {
  const root = useRef(null)
  const pop = useRef(null)
  const faces = useRef([])
  const [open, setOpen] = useState(null)
  const [current, setCurrent] = useState(0)
  const [waiting, setWaiting] = useState(false)

  const groups = useMemo(() => Object.fromEntries(['yes', 'no', 'absent'].map((side) => [side, votes.filter((v) => v.vote === side).sort(byLast)])), [votes])
  const all = useMemo(() => [...groups.yes, ...groups.no, ...groups.absent], [groups])
  const layout = crowdLayout(groups.yes.length, groups.no.length)

  useEffect(() => {
    const box = root.current
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    if (!box || calm || !('IntersectionObserver' in window) || !box.animate) return undefined
    setWaiting(true)
    let live = true
    const seen = new IntersectionObserver(async (entries) => {
      if (!entries.some((e) => e.isIntersecting)) return
      seen.disconnect()
      const nodes = faces.current.filter(Boolean)
      // Wait for the portraits, but never leave the reader with an empty space.
      await Promise.race([
        Promise.all(nodes.map((n) => n.firstChild.decode?.().catch(() => {}))),
        new Promise((done) => { setTimeout(done, 1500) }),
      ])
      if (!live) return
      walk(box, nodes)
      setWaiting(false)
    }, { rootMargin: '0px 0px -25% 0px' })
    seen.observe(box)
    return () => { live = false; seen.disconnect() }
  }, [all])

  useEffect(() => {
    if (open === null) return undefined
    const away = (e) => { if (!e.target.closest?.('.crowd-face, .crowd-pop')) setOpen(null) }
    document.addEventListener('click', away)
    return () => document.removeEventListener('click', away)
  }, [open])

  useLayoutEffect(() => {
    const card = pop.current
    const face = faces.current[open]
    if (!card || !face) return undefined
    const place = () => {
      const c = root.current.getBoundingClientRect()
      const r = face.getBoundingClientRect()
      const left = Math.max(0, Math.min(r.left - c.left + r.width / 2 - card.offsetWidth / 2, c.width - card.offsetWidth))
      const above = r.top - card.offsetHeight - 12 > 72
      card.style.left = `${left}px`
      card.style.top = `${above ? r.top - c.top - card.offsetHeight - 12 : r.bottom - c.top + 12}px`
    }
    place()
    window.addEventListener('resize', place) // a phone turned on its side moves every portrait
    return () => window.removeEventListener('resize', place)
  }, [open])

  function onKeyDown(e) {
    if (e.key === 'Escape' && open !== null) {
      setOpen(null)
      faces.current[current]?.focus()
      return
    }
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step || !e.target.closest('.crowd-face')) return
    e.preventDefault()
    const next = (current + step + all.length) % all.length
    setOpen(null)
    setCurrent(next)
    faces.current[next]?.focus()
  }

  const draw = (side, offset) => groups[side].map((v, i) => {
    const n = offset + i
    // The absent row is laid out by the browser, so it wraps at any width.
    const [x, y] = side === 'absent' ? [0, 0] : seat(i, ...layout[side].desktop)
    const [px, py] = side === 'absent' ? [0, 0] : seat(i, ...layout[side].phone)
    return (
      <button key={v.id} type="button" className="crowd-face" ref={(el) => { faces.current[n] = el }}
        tabIndex={n === current ? 0 : -1} aria-expanded={open === n}
        aria-label={`${v.name}, ${v.party}, ${toStateName(v.state)}. ${didText(v)}.`}
        style={{ '--x': x, '--y': y, '--px': px, '--py': py }}
        onClick={() => { setCurrent(n); setOpen(open === n ? null : n) }}>
        <img src={`/faces/${v.id}.webp`} width="144" height="144" alt="" loading="lazy" draggable="false"
          onError={(e) => {
            const el = e.currentTarget
            if (!el.dataset.big) { el.dataset.big = '1'; el.src = congressThumbUrl(v.id) } else handleMemberPhotoError(e, v.id, (img) => { img.style.visibility = 'hidden' })
          }} />
      </button>
    )
  })

  const chosen = open === null ? null : all[open]
  const [yesCols, noCols] = layout.columns
  return (
    <div className={`crowd ${waiting ? 'is-waiting' : ''} ${Math.max(groups.yes.length, groups.no.length) > 99 ? 'is-hundred' : ''}`} ref={root} role="group" aria-label={`All ${all.length} senators, grouped by vote`}
      onKeyDown={onKeyDown}
      style={{ '--yes-cols': yesCols, '--no-cols': noCols, '--yes-rows': layout.rows.yes[0], '--yes-rows-phone': layout.rows.yes[1], '--no-rows': layout.rows.no[0], '--no-rows-phone': layout.rows.no[1] }}>
      <div className="crowd-side crowd-yes">
        <p className="crowd-count"><span>{groups.yes.length}</span> <span className="crowd-word">Yes{terms.yes}</span></p>
        {yesLine && <p className="crowd-who">{yesLine}{terms.split}</p>}
        {groups.yes.length > 0 && <div className="crowd-faces">{draw('yes', 0)}</div>}
      </div>
      <div className="crowd-side crowd-no">
        <p className="crowd-count"><span>{groups.no.length}</span> <span className="crowd-word">No{terms.no}</span></p>
        {noLine && <p className="crowd-who">{noLine}</p>}
        {groups.no.length > 0 && <div className="crowd-faces">{draw('no', groups.yes.length)}</div>}
      </div>
      {groups.absent.length > 0 && (
        <div className="crowd-side crowd-absent">
          <div className="crowd-faces">{draw('absent', groups.yes.length + groups.no.length)}</div>
          <p>{absentLine || `${groups.absent.length} did not vote`}{terms.absent}</p>
        </div>
      )}
      {chosen && (
        <div className="crowd-pop" ref={pop} role="status">
          <img src={congressImageUrl(chosen.id)} width="450" height="550" alt="" onError={(e) => handleMemberPhotoError(e, chosen.id, (img) => { img.hidden = true })} />
          <p>
            <b>{chosen.name}</b>{chosen.party}, {toStateName(chosen.state)}<br />
            <strong>{didText(chosen)}</strong>
            <Link to={memberPath(chosen.id, chosen.name)}>See the record</Link>
          </p>
        </div>
      )}
    </div>
  )
}

function walk(box, faces) {
  if (!faces.length) return
  const phone = window.matchMedia('(max-width: 900px)').matches
  const at = faces.map((f) => {
    let x = 0; let y = 0; let n = f
    while (n && n !== box) { x += n.offsetLeft; y += n.offsetTop; n = n.offsetParent }
    return [x, y]
  })
  const c = faces[0].offsetWidth
  const r = c * 0.9
  const cols = phone ? 7 : 15
  const rows = Math.ceil(faces.length / cols)
  const sideRows = Math.round((Math.max(...at.map((p) => p[1])) - at[0][1]) / r)
  const top = at[0][1] + (phone ? 0 : ((Math.min(sideRows, 6) - rows) * r) / 2)
  // The same shuffle every time, so the crowd is mixed before it splits.
  const order = [...faces.keys()]
  let s = 7
  for (let i = order.length - 1; i; i -= 1) {
    s = (s * 16807) % 2147483647
    const j = s % (i + 1);
    [order[i], order[j]] = [order[j], order[i]]
  }
  faces.forEach((f, i) => {
    const col = order[i] % cols
    const row = Math.floor(order[i] / cols)
    const dx = (box.offsetWidth - (cols + (phone ? 0 : 0.5)) * c) / 2 + (col + (row % 2 && !phone ? 0.5 : 0)) * c - at[i][0]
    const dy = top + row * r - at[i][1]
    f.animate([
      { transform: `translate(${dx}px, ${dy + 130}px)`, opacity: 0, easing: 'cubic-bezier(.16,.8,.3,1)' },
      { transform: `translate(${dx}px, ${dy}px)`, opacity: 1, offset: 0.42, easing: 'cubic-bezier(.6,0,.15,1)' },
      { transform: 'none', opacity: 1 },
    ], { duration: 1650, delay: (row / rows) * 190 + (order[i] % 5) * 12, fill: 'backwards' })
  })
  box.querySelectorAll('.crowd-count, .crowd-who, .crowd-absent > p').forEach((n) => n.animate(
    [{ opacity: 0, transform: 'translateY(14px)' }, { opacity: 1, transform: 'none' }],
    { duration: 650, delay: 1150, easing: 'cubic-bezier(.2,.6,.2,1)', fill: 'backwards' },
  ))
}
