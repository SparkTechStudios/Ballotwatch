import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import '../styles/AskYourAi.css'

const SITE = 'https://www.ballotwatch.io'

/** The little Markdown an assistant writes in a sentence: **bold** and [links](address). */
export function rich(text) {
  return text.split(/(\*\*.+?\*\*|\[.+?\]\(.+?\))/g).filter(Boolean).map((part, n) => {
    const bold = /^\*\*(.+)\*\*$/.exec(part)
    if (bold) return <strong key={n}>{bold[1]}</strong>
    const link = /^\[(.+)\]\((.+)\)$/.exec(part)
    if (!link) return part
    const [, label, href] = link
    return href.startsWith(SITE)
      ? <Link key={n} to={href.slice(SITE.length)}>{label}</Link>
      : <a key={n} href={href} target="_blank" rel="noopener noreferrer">{label}</a>
  })
}

function Answer({ text }) {
  return text.split('\n\n').map((block, n) => {
    const style = { '--n': n + 2 }
    if (!block.startsWith('- ')) return <p key={n} style={style}>{rich(block)}</p>
    return <ul key={n} style={style}>{block.split('\n').map((line) => <li key={line}>{rich(line.slice(2))}</li>)}</ul>
  })
}

/**
 * A question somebody asked an assistant and its answer, as in a chat. With
 * `play` the parts arrive one after the other when the reader gets there, once;
 * with reduced motion they are simply there.
 */
export default function AskExchange({ example, play = false }) {
  const root = useRef(null)
  const [waiting, setWaiting] = useState(false)

  useEffect(() => {
    if (!play || !('IntersectionObserver' in window) || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return undefined
    setWaiting(true)
    const seen = new IntersectionObserver((entries) => {
      if (!entries.some((entry) => entry.isIntersecting)) return
      seen.disconnect()
      setWaiting(false)
    }, { rootMargin: '0px 0px -25% 0px' })
    seen.observe(root.current)
    return () => seen.disconnect()
  }, [play])

  return (
    <div ref={root} className={`ask-chat ${play ? 'plays' : ''} ${waiting ? 'is-waiting' : ''}`}>
      <p className="ask-question"><span className="visually-hidden">The question: </span>{example.question}</p>
      <div className="ask-answer">
        <p className="ask-looked" style={{ '--n': 1 }}>Claude looked up {example.looked.join(', ').replace(/, ([^,]+)$/, ' and $1')} in BallotWatch.</p>
        <Answer text={example.answer} />
      </div>
    </div>
  )
}
