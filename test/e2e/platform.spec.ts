// Value: protects=whoever is signed in gets to every tool, on a real screen: each entry of the menu and Account can be scrolled to and
//     pressed, also on a short phone, and its page opens with the focus on it;
//   fails_when=an entry is cut off, covered or cannot be scrolled to, a page does not open, or the focus stays behind;
//   why_new=Platform.visit.test.jsx cannot see where something is: it stayed green with the end of the menu cut off (review of
//     December 27, 2026); seam=network
//
// Needs no database and no account: the session is made up and every answer from outside is written here.
//   npx vite build && npx vite preview --port 4173 &
//   PLAYWRIGHT_BASE_URL=http://localhost:4173 npx playwright test platform
import { expect, test, type Locator, type Page } from '@playwright/test'
import { BEHIND, EVERY_PAGE, FOOTER, LABELS, TABS, TITLES } from '../helpers/platformTitles.js'

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
const expires = Math.floor(Date.now() / 1000) + 3600
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'reader@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const session = { access_token: `${part({ alg: 'HS256' })}.${part({ sub: user.id, exp: expires, role: 'authenticated' })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: expires, user }
const PELOSI = { bioguideId: 'P000197', name: 'Pelosi, Nancy', state: 'California', district: 11, partyName: 'Democratic', terms: { item: [{ chamber: 'House of Representatives', startYear: 1987 }] } }

// The database client names the key after its address: VITE_SUPABASE_URL is http://127.0.0.1:54321 here.
const signIn = (page: Page) => page.addInitScript(([key, value]) => localStorage.setItem(key, value), ['sb-127-auth-token', JSON.stringify(session)])

const BALINT = { bioguideId: 'B001318', name: 'Balint, Becca', state: 'Vermont', district: null, partyName: 'Democratic', terms: { item: [{ chamber: 'House of Representatives', startYear: 2023 }] } }
const BILL = { congress: 119, type: 'HR', number: '4795', title: 'Water Resources Development Act of 2026', originChamber: 'House', updateDate: '2026-09-04', latestAction: { actionDate: '2026-09-03', text: 'Passed House.' } }
const ROLL_CALL = { id: 'house-119-2-295', chamber: 'house', congress: 119, session: 2, roll_number: 295, voted_at: '2026-09-03', question: 'On Passage', result: 'Passed', bill_id: '119-hr-4795' }
// The lists that have to be filled from outside, and the page behind their first line.
const FROM_A_LIST = [['/all', 'Nancy Pelosi', /\/politician\/P000197/], ['/bills', 'H.R. 4795', /\/bill\/119\/hr\/4795$/], ['/this-week', 'House Roll 295', /\/vote\/119\/house\/2\/295$/]] as const

function answer(url: string) {
  if (/\/token/.test(url)) return session
  if (/\/auth\//.test(url)) return user
  if (/\/rest\/v1\/roll_calls/.test(url)) return [ROLL_CALL]
  if (/\/member\/congress\//.test(url)) return { members: [PELOSI, BALINT], pagination: { count: 2 } }
  if (/\/congress\/bill/.test(url)) return { bills: [BILL], pagination: { count: 1 } }
  return /\/rest\//.test(url) ? [] : {}
}

async function answerEverything(page: Page, baseURL = 'http://localhost:4173') {
  await page.route((url) => url.origin !== new URL(baseURL).origin, (route) => route.abort())
  await page.route(/127\.0\.0\.1:54321/, (route) => route.fulfill({ json: answer(route.request().url()), headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }))
  await page.route('**/api/**', (route) => route.fulfill({ json: answer(route.request().url()) }))
  await page.route('**/_vercel/**', (route) => route.abort())
}

// Presses it as a person does. Playwright's own click also scrolls what only a script can scroll, so it would press an entry that
// nobody can get to. Here the wheel turns over the menu until the entry is there, with nothing lying over it.
async function press(page: Page, link: Locator) {
  await expect(link).toBeVisible()
  const { width, height } = page.viewportSize()!
  await page.mouse.move(width < 1100 ? width / 2 : 130, height / 2)
  // Where it is, once nothing moves any more.
  const look = () => link.evaluate(async (el) => {
    const scrolled = () => { let sum = 0; for (let up: Element | null = el; up; up = up.parentElement) sum += up.scrollTop; return sum }
    let last
    do { last = scrolled(); await new Promise((done) => { setTimeout(done, 50) }) } while (scrolled() !== last)
    const box = el.getBoundingClientRect()
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
    return { x, y, scrolled: last, below: y > window.innerHeight / 2, there: el.contains(document.elementFromPoint(x, y)) }
  })
  let at = await look()
  for (let turns = 0; !at.there && turns < 40; turns++) {
    const { scrolled } = at
    await page.mouse.wheel(0, at.below ? 100 : -100)
    await expect.poll(async () => { at = await look(); return at.scrolled }, { message: 'the wheel moves the menu' }).not.toBe(scrolled)
  }
  expect(at.there, 'on the screen, with nothing over it').toBe(true)
  await page.mouse.click(at.x, at.y)
}

// The links that can be seen, with the words that can be read on them.
const inSight = async (page: Page, links: string) => Object.fromEntries(await page.locator(links).evaluateAll((all) => all
  .filter((el) => el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && el.getBoundingClientRect().width > 0)
  .map((el) => [el.getAttribute('href'), (el as HTMLElement).innerText.trim()])))

// The platform's menu is there, on top and with all its entries, and the website's row is not.
async function expectMenu(page: Page, at: string) {
  const { width } = page.viewportSize()!
  await expect(page.locator('.bw-masthead'), at).toHaveCount(0)
  if (width < 1100) {
    expect(await inSight(page, width <= 760 ? '.platform-tabs a' : '.platform-bar-links a'), at).toEqual(TABS)
    await page.getByRole('button', { name: 'Open menu' }).click()
  }
  const first = page.locator('.platform-menu a').first()
  await expect.poll(() => first.evaluate((el) => {
    const box = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
  }), { message: at }).toBe(true)
  expect(await inSight(page, '.platform-menu a'), at).toEqual(LABELS)
  await expect(page.getByRole('button', { name: /^Account/ }), at).toBeVisible()
  if (width < 1100) await page.keyboard.press('Escape')
}

const SIZES = [['a short phone', 390, 600], ['a small phone', 320, 568], ['a tablet', 820, 1180], ['a small laptop', 1100, 640], ['a wide window', 1440, 900]] as const

// Each one goes to many pages, and the machine may be busy.
test.describe.configure({ timeout: 120_000 })

for (const [name, width, height] of SIZES) {
  test.describe(`${name}, ${width} by ${height}`, () => {
    test.use({ viewport: { width, height }, contextOptions: { reducedMotion: 'reduce' } })
    test.beforeEach(({ page, baseURL }) => answerEverything(page, baseURL))

    test('every entry of the menu can be pressed and opens its page', async ({ page }) => {
      await signIn(page)
      await page.goto('/about')
      for (const [to, title] of Object.entries(TITLES)) {
        if (width < 1100) await page.getByRole('button', { name: 'Open menu' }).click()
        await press(page, page.locator(`.platform-menu a[href="${to}"]`))
        await expect(page).toHaveURL(new RegExp(`${to}$`))
        await expect(page.locator('main h1').first()).toHaveText(title)
        await expect(page.locator('main h1').first()).toBeVisible()
        await expect.poll(() => page.evaluate(() => [document.activeElement?.closest('main') !== null, window.scrollY]), { message: to }).toEqual([true, 0])
        // Nothing hangs over the side of the window, the menu button above all.
        expect([to, await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)]).toEqual([to, 0])
        // The page itself, not only its title.
        if (to === '/all') await expect(page.getByRole('link', { name: 'Nancy Pelosi' }).first()).toBeVisible()
      }
    })

    // The founder, December 27, 2026: "I logged into the platform, and the nav of the landing page still is there."
    test('whoever signs in on the landing page is on the platform', async ({ page }) => {
      await page.goto('/')
      if (width < 1100) await page.getByRole('button', { name: 'Open menu' }).click()
      await page.locator(width < 1100 ? '#site-nav' : '.bw-masthead').getByRole('link', { name: 'Sign in', exact: true }).click()
      await page.getByLabel('Email').fill(user.email)
      await page.getByLabel('Password', { exact: true }).fill('secret-1')
      await page.locator('.auth-form button[type="submit"]').click()
      await expect(page).toHaveURL(/\/my-representative$/)
      await expectMenu(page, 'after signing in')
    })

    test('the menu stands on every page', async ({ page }) => {
      await signIn(page)
      await page.goto('/about')
      for (const [to, title] of Object.entries(EVERY_PAGE)) {
        await page.evaluate((path) => { window.history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })) }, to)
        const heading = page.locator('main.main-content').locator('h1, h2, .error-message').filter({ visible: true }).first()
        await expect(heading, to).toHaveText(title)
        await expect(heading, to).toBeVisible()
        await expectMenu(page, to)
        expect(new URL(page.url()).pathname).toBe(to)
      }
    })

    test('the account opens from the menu and gives the focus back', async ({ page }) => {
      await signIn(page)
      await page.goto('/about')
      const menu = page.getByRole('button', { name: 'Open menu' })
      if (width < 1100) await menu.click()
      const account = page.getByRole('button', { name: /^Account/ })
      await press(page, account)
      const sheet = page.getByRole('dialog')
      await expect(sheet).toContainText('reader@example.com')
      for (let n = 0; n < 6; n++) {
        await page.keyboard.press('Tab')
        expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true)
      }
      await sheet.getByRole('button', { name: 'Done' }).click()
      await expect(sheet).toHaveCount(0)
      await expect(width < 1100 ? menu : account).toBeFocused()
    })

    test('the pages behind a page open from what is pressed there', async ({ page }) => {
      await signIn(page)
      for (const [start, steps] of BEHIND) {
        await page.goto(start)
        for (const [name, to, title] of steps) {
          await page.locator('main.main-content').locator('a, button').filter({ hasText: name }).first().click({ timeout: 15_000 })
          await expect(page).toHaveURL(new RegExp(`${to}$`))
          await expect(page.locator('main h1').first()).toHaveText(title)
          await expect(page.locator('main h1').first()).toBeVisible()
        }
      }
      for (const [list, name, to] of FROM_A_LIST) {
        await page.goto(list)
        await page.locator('main.main-content').locator('a, button').filter({ hasText: name }).first().click({ timeout: 15_000 })
        await expect(page).toHaveURL(to)
      }
    })

    // The tabs of a phone and the bar at the top lie over the page.
    test('a keyboard never stands behind the tabs or the bar', async ({ page }) => {
      await signIn(page)
      // Smooth scrolling is on for most readers, and quick keys interrupt it.
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      const FORM = ['street', 'city', 'state', 'zip']
      for (const [path, place, wanted] of [
        ['/my-representative', null, FORM],
        ['/bills', null, ['Search bills', 'Congress', 'Bill type']],
        ['/my-representative', { street: '1 Example St', city: 'Burlington', state: 'VT', zip: '05401' }, [...FORM, 'Find my reps', 'Clear']],
      ] as const) {
        const reached: string[] = []
        // With a place saved, My reps shows the people, and the form with "Clear" is behind "Change address".
        if (place) await page.evaluate(([key, value]) => localStorage.setItem(key, value), [`userData:${user.id}`, JSON.stringify({ address: place })])
        await page.goto(path, { waitUntil: 'networkidle' })
        await expect(page.locator('main h1').first()).toBeVisible()
        if (place) await page.locator('.address-change summary').press('Enter')
        else await page.locator('main.main-content').focus()
        for (const key of [...Array(16).fill('Tab'), ...Array(16).fill('Shift+Tab')]) {
          await page.keyboard.press(key)
          await expect.poll(() => page.evaluate((path) => {
            const el = document.activeElement!
            if (!el.closest('main')) return 'not on the page'
            const box = el.getBoundingClientRect()
            const over = [...document.querySelectorAll('.platform-tabs, .platform-bar')].map((bar) => bar.getBoundingClientRect()).filter((bar) => bar.height > 0)
            return over.some((bar) => box.top < bar.bottom - 1 && box.bottom > bar.top + 1) ? `${path}: ${el.outerHTML.slice(0, 60)} from ${box.top} to ${box.bottom}, the bars ${JSON.stringify(over)}, scrolled ${window.scrollY}` : 'in sight'
          }, path)).not.toMatch(/</)
          // What the keyboard came to, by what a reader knows it by. Behind the page's last control it goes on to the footer.
          reached.push(await page.evaluate(() => { const el = document.activeElement!; return el.closest('main') ? el.id || el.getAttribute('aria-label') || el.textContent!.trim() : 'outside' }))
        }
        for (const keys of [reached.slice(0, 16), reached.slice(16)]) expect(keys, path).toEqual(expect.arrayContaining([...wanted]))
      }
    })

    test('every page of the footer is there to see', async ({ page }) => {
      await signIn(page)
      await page.goto('/about')
      await expectMenu(page, '/about')
      const seen = await inSight(page, '.footer-cols a')
      expect(seen).toEqual(FOOTER)
      // Each can be pressed: it is scrolled to, stands still and has nothing over it.
      for (const to of Object.keys(seen)) await page.locator(`.footer-cols a[href="${to}"]`).first().click({ trial: true, timeout: 10_000 })
      const home = page.locator('.footer-home')
      await expect(home).toHaveAccessibleName('BallotWatch home')
      await expect(home).toHaveAttribute('href', '/')
      await home.click({ trial: true, timeout: 10_000 })
    })

    test('a visitor gets to every page of the top row, to sign-in and to the lookup', async ({ page }) => {
      for (const [name, to] of [['Members', '/members'], ['How it works', '/how-it-works'], ['The government', '/government'], ['Ask your AI', '/ask-your-ai'], ['For developers', '/developers'], ['Sign in', '/auth'], ['Find my reps', '/find-my-representative']]) {
        await page.goto('/')
        if (width < 1100) await page.getByRole('button', { name: 'Open menu' }).click()
        await page.locator(width < 1100 ? '#site-nav' : '.bw-masthead').getByRole('link', { name, exact: true }).click()
        await expect(page).toHaveURL((url) => url.pathname === to)
        await expect(page.locator('main h1').first()).toBeVisible()
      }
    })
  })
}
