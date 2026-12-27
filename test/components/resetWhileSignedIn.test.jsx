import '@testing-library/jest-dom/vitest'
// Value: protects=a reset link still leads to the password form when somebody else is signed in here;
//   fails_when=the page of the link starts anew in the middle, because the account changes there, and finds its link used up;
//   why_new=every other page starts anew when an account ends (useReaderTurn.js); seam=the database client
import { afterEach, expect, it, vi } from 'vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { HelmetProvider } from 'react-helmet-async'
import { MemoryRouter } from 'react-router-dom'

const auth = vi.hoisted(() => ({ session: { user: { id: 'anna', email: 'anna@example.com' } }, tell: null, used: 0, link: null, known: null }))
vi.mock('@vercel/analytics/react', () => ({ Analytics: () => null }))
vi.mock('../../src/lib/supabase', () => {
  const query = new Proxy(() => {}, { get: (_, name) => (name === 'then' ? (done) => done({ data: null, error: null }) : () => query), apply: () => query })
  return {
    supabase: {
      from: () => query,
      auth: {
        getSession: async () => ({ data: { session: auth.session }, error: null }),
        onAuthStateChange: (tell) => { auth.tell = tell; return { data: { subscription: { unsubscribe() {} } } } },
        // A link works once.
        exchangeCodeForSession: async () => {
          await auth.link
          if (auth.used++) return { data: null, error: { message: 'code verifier not found' } }
          auth.session = { user: { id: 'ben', email: 'ben@example.com' } }
          auth.tell('SIGNED_IN', auth.session)
          await auth.known
          return { data: { session: auth.session }, error: null }
        },
      },
    },
  }
})
import App from '../../src/App'
import { AuthProvider, useAuth } from '../../src/context/AuthContext'

const Who = () => <output>{useAuth().user?.id}</output>

afterEach(() => { cleanup(); sessionStorage.clear(); localStorage.clear() })

it('opens the password form for the account of the link', async () => {
  window.scrollTo = vi.fn()
  let open, goOn
  auth.link = new Promise((done) => { open = done })
  auth.known = new Promise((done) => { goOn = done })
  render(<HelmetProvider><MemoryRouter initialEntries={['/auth/callback?code=x&next=%2Fauth%2Freset']}><AuthProvider><App /><Who /></AuthProvider></MemoryRouter></HelmetProvider>)
  // The page knows each account before the link goes on: first the one from before, then the one of the link.
  await screen.findByText('anna')
  open()
  await screen.findByText('ben')
  goOn()
  expect(await screen.findByRole('heading', { name: 'Set A New Password' }, { timeout: 10_000 })).toBeInTheDocument()
  expect(screen.getByLabelText('New password')).toBeInTheDocument()
  expect(auth.used).toBe(1)
})
