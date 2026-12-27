// Value: protects=a link shows the page it names from its top, or the part it names, and a keyboard goes on from there;
//   fails_when=a new page opens far below its title, Back loses the reader's place, or the focus stays in a menu that has closed;
//   why_new=the menu made it easy to leave a page from far down, and "My reps" then opened 499 px below its title (review of
//     December 27, 2026); seam=window.scrollTo
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { useRef } from 'react'
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { Link, MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom'
import { useArrival } from '../../src/utils/useArrival'

function Site() {
  const page = useRef(null)
  const navigate = useNavigate()
  useArrival(page)
  return (
    <>
      {['/a', '/b', '/b#part', '/b?x=1', '/form', '/chamber', '/chamber/119/desk/5', '/chamber/methodology'].map((to) => <Link key={to} to={to}>{to}</Link>)}
      <button onClick={() => navigate(-1)}>Back</button>
      <main ref={page} tabIndex={-1}>
        <Routes>
          <Route path="/b" element={<p id="part">B</p>} />
          <Route path="/form" element={<input autoFocus aria-label="Street" />} />
          <Route path="*" element={<p>Another</p>} />
        </Routes>
      </main>
    </>
  )
}

const at = (path) => render(<MemoryRouter initialEntries={[path]}><Site /></MemoryRouter>)
const go = (name) => act(async () => { fireEvent.click(screen.getByText(name)) })
const part = vi.fn()

beforeEach(() => { window.scrollTo = vi.fn(); part.mockClear(); Element.prototype.scrollIntoView = part })
afterEach(() => { cleanup(); delete Element.prototype.scrollIntoView })

it('opens another page at its top and takes the focus along', async () => {
  at('/a')
  expect(window.scrollTo).not.toHaveBeenCalled()
  await go('/b')
  expect(window.scrollTo).toHaveBeenCalledWith({ top: 0, left: 0, behavior: 'instant' })
  expect(document.activeElement).toBe(document.querySelector('main'))
})

it('goes back to the top for a link to the page itself', async () => {
  at('/b?x=1')
  await go('/b?x=1')
  expect(window.scrollTo).toHaveBeenCalledTimes(1)
  expect(document.activeElement).toBe(document.querySelector('main'))
})

it('goes to the part after the #, on another page and on the same one', async () => {
  at('/a')
  await go('/b#part')
  await go('/b#part')
  expect(part.mock.contexts.map((el) => el.id)).toEqual(['part', 'part'])
  expect(document.activeElement).toBe(document.getElementById('part'))
  expect(window.scrollTo).not.toHaveBeenCalled()
})

it('leaves the place alone on Back, for a filter, and among the chamber’s desks', async () => {
  at('/a')
  await go('/b')
  window.scrollTo.mockClear()
  await go('/b?x=1')
  await go('Back')
  await go('Back')
  expect(window.scrollTo).not.toHaveBeenCalled()
  await go('/chamber')
  expect(window.scrollTo).toHaveBeenCalledTimes(1)
  await go('/chamber/119/desk/5')
  expect(window.scrollTo).toHaveBeenCalledTimes(1)
  // The menu leads back to the chamber itself.
  await go('/chamber')
  await go('/chamber')
  expect(window.scrollTo).toHaveBeenCalledTimes(3)
  // A page of its own, although its address says chamber.
  await go('/chamber/methodology')
  expect(window.scrollTo).toHaveBeenCalledTimes(4)
})

it('leaves the focus where the page has put it', async () => {
  at('/a')
  await go('/form')
  expect(document.activeElement).toBe(screen.getByLabelText('Street'))
})
