import { useEffect } from 'react'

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
    // Everything outside the menu, up to <body>: glossary bubbles live there.
    const behind = []
    for (let el = shell; el !== document.body; el = el.parentElement) {
      behind.push(...[...el.parentElement.children].filter((other) => other !== el && !other.inert))
    }
    behind.forEach((el) => { el.inert = true })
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
      behind.forEach((el) => { el.inert = false })
      document.body.classList.remove('nav-sheet-open')
    }
  }, [open, setOpen, button, root, first, wide])
}
