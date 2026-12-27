import { useEffect } from 'react'

/** Takes everything around `el`, up to <body>, out of reach. Gives back how to undo it. */
export function quietAround(el) {
  // Up to <body>, because glossary bubbles live there.
  const behind = []
  for (let at = el; at !== document.body; at = at.parentElement) {
    behind.push(...[...at.parentElement.children].filter((other) => other !== at && !other.inert))
  }
  behind.forEach((other) => { other.inert = true })
  return () => behind.forEach((other) => { other.inert = false })
}

/**
 * A menu that covers the page. While it is open the page behind it neither
 * scrolls nor takes focus, and Escape closes it and gives focus back to the
 * button that opened it. On a window where the menu has a place of its own
 * (`wide`) there is no sheet, so it closes there too.
 */
export function useNavSheet(open, setOpen, { button, root, first, wide }) {
  useEffect(() => {
    if (!open) return undefined
    const shell = button.current.closest(root)
    const wake = quietAround(shell)
    shell.querySelector(first).focus()
    const query = window.matchMedia?.(wide)
    const close = () => setOpen(false)
    query?.addEventListener('change', close)
    const onKey = (e) => {
      if (e.key === 'Escape') {
        setOpen(false)
        button.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    document.body.classList.add('nav-sheet-open')
    return () => {
      document.removeEventListener('keydown', onKey)
      query?.removeEventListener('change', close)
      wake()
      document.body.classList.remove('nav-sheet-open')
    }
  }, [open, setOpen, button, root, first, wide])
}
