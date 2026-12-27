import { readFileSync } from 'node:fs'
import postcss from 'postcss'

// jsdom applies a stylesheet but knows no window: rules inside @media never
// count. This hands it the site's own rules the way a window of one size uses
// them, so a test can ask what a reader has on the screen there.
const FILES = ['Navigation', 'Platform', 'App', 'broadsheet', 'Sky']
const css = FILES.map((name) => readFileSync(`src/styles/${name}.css`, 'utf8')).join('\n')

function fits(query, size) {
  return query.split(',').some((one) => one.split(/\band\b/).every((part) => {
    const [, bound, side, px] = /^\s*\((min|max)-(width|height):\s*([\d.]+)px\)\s*$/.exec(part) || []
    return bound === 'min' ? size[side] >= Number(px) : bound === 'max' ? size[side] <= Number(px) : false
  }))
}

/** Dresses the document for a window of this size. Gives back how to undo it. */
export function dressFor(width, height = 900) {
  const root = postcss.parse(css)
  root.walkAtRules((rule) => {
    if (rule.name === 'media' && fits(rule.params, { width, height })) rule.replaceWith(rule.nodes)
    else rule.remove()
  })
  const style = document.head.appendChild(document.createElement('style'))
  style.textContent = root.toString()
  return () => style.remove()
}

/** True when nothing around it, and nothing on it, takes it off the screen or out of reach. */
export function onScreen(el) {
  if (!el || getComputedStyle(el).visibility === 'hidden') return false
  for (let at = el; at; at = at.parentElement) {
    if (at.inert || getComputedStyle(at).display === 'none') return false
  }
  return true
}
