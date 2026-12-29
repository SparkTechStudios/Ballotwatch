// Value: protects=whoever is signed in gets to every tool, on a real screen: each entry of the menu and the account can be scrolled to and
//     pressed, also on a short phone, and its page opens with the focus on it;
//   fails_when=an entry is cut off, covered or cannot be scrolled to, a page does not open, or the focus stays behind;
//   why_new=Platform.visit.test.jsx cannot see where something is: it stayed green with the end of the menu cut off (review of
//     December 27, 2026); seam=network
//
// Needs no database and no account: the session is made up and every answer from outside is written here.
//   npx vite build && npx vite preview --port 4173 &
//   PLAYWRIGHT_BASE_URL=http://localhost:4173 npx playwright test platform
import { expect, test, type Locator, type Page } from '@playwright/test'
import { ABOUT, BEHIND, EVERY_PAGE, FOOTER, LABELS, TABS, TITLES } from '../helpers/platformTitles.js'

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

// The platform's menu is there, on top and with all its entries, and the website's row and footer are not.
async function expectMenu(page: Page, at: string) {
  const { width } = page.viewportSize()!
  await expect(page.locator('.bw-masthead, footer.footer'), at).toHaveCount(0)
  if (width < 1100) {
    expect(await inSight(page, '.platform-tabs a'), at).toEqual(TABS)
    await page.getByRole('button', { name: 'Open menu' }).click()
  }
  const first = page.locator('.platform-menu a').first()
  await expect.poll(() => first.evaluate((el) => {
    const box = el.getBoundingClientRect()
    return el.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))
  }), { message: at }).toBe(true)
  const seen = await inSight(page, '.platform-menu a')
  if (width >= 1100) {
    for (const section of ['Explore', 'Learn']) {
      const toggle = page.locator('.platform-menu').getByRole('button', { name: section, exact: true })
      if (await toggle.getAttribute('aria-expanded') === 'false') await toggle.click()
      Object.assign(seen, await inSight(page, '.platform-menu a'))
      expect(await doesNotFit(page, true), `${at}, ${section}`).toEqual([])
    }
  } else {
    expect(await doesNotFit(page, true), `${at}, the open menu`).toEqual([])
  }
  expect(seen, at).toEqual(LABELS)
  await expect(page.getByRole('button', { name: 'Your account' }), at).toBeVisible()
  if (width < 1100) await page.keyboard.press('Escape')
}

// What is cut off, on a second line or outside the window in the menu, the rail, the tabs and the corner, and what of the page
// lies under the profile picture, the menu button or the rail at the top, or under a phone's tabs at the end. With the menu open:
// what of the menu can be read under the picture or the close button, however far it is scrolled.
const doesNotFit = (page: Page, menu = false) => page.evaluate((menu) => {
  const wrong: string[] = []
  const seen = (el: Element) => { const box = el.getBoundingClientRect(); return el.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && box.width > 1 && box.height > 1 }
  const lines = (el: Node) => { const range = document.createRange(); range.selectNodeContents(el); return [...range.getClientRects()].filter((box) => box.width > 1 && box.height > 1) }
  for (const el of document.querySelectorAll<HTMLElement>('.platform-nav :is(a, button), .bw-masthead a')) {
    if (!seen(el)) continue
    const box = el.getBoundingClientRect(), name = el.innerText.trim() || el.getAttribute('aria-label')
    if (el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') wrong.push(`${name} is cut off`)
    if (box.left < 0 || box.right > window.innerWidth + 0.5) wrong.push(`${name} is outside the window`)
    // The words alone: an icon beside or above them has a height of its own.
    const words = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    while (words.nextNode()) {
      const rows = words.currentNode.textContent!.trim() ? lines(words.currentNode) : []
      if (rows.some((row) => row.top > rows[0].top + rows[0].height / 2)) wrong.push(`${name} is on two lines`)
    }
  }
  if (menu) {
    const side = document.querySelector('.platform-side')
    const scroller = [side, document.querySelector('.platform-menu')].find((el) => el && el.scrollHeight > el.clientHeight + 1)
    const over = [...document.querySelectorAll('.platform-corner button')].filter(seen).map((el) => el.getBoundingClientRect())
    if (over.some((box) => box.top < 0 || box.bottom > window.innerHeight)) wrong.push('the corner is above or below the window')
    for (let top = 0; side && top <= (scroller ? scroller.scrollHeight - scroller.clientHeight + 7 : 0); top += 8) {
      scroller?.scrollTo({ top, behavior: 'instant' })
      for (const el of side.querySelectorAll('a, h2, .platform-studio')) for (const row of lines(el)) for (const box of over) {
        const [left, right, up, down] = [Math.max(row.left, box.left), Math.min(row.right, box.right), Math.max(row.top, box.top), Math.min(row.bottom, box.bottom)]
        if (right - left < 2 || down - up < 2) continue
        // The strip that keeps the corner free belongs to `side` and lies over the words.
        const here = document.elementsFromPoint((left + right) / 2, (up + down) / 2)
        const words = here.findIndex((found) => el.contains(found))
        if (words >= 0 && words < here.indexOf(side)) wrong.push(`${el.textContent!.trim()} lies under a button of the corner`)
      }
    }
    scroller?.scrollTo({ top: 0, behavior: 'instant' })
    return [...new Set(wrong)]
  }
  const under = (selector: string, when: string) => {
    const walk = document.createTreeWalker(document.querySelector('main')!, NodeFilter.SHOW_TEXT)
    const page: [string, DOMRect][] = [...document.querySelectorAll('main :is(a, button, input, select, img)')].filter((el) => seen(el) && !el.closest('.sky-photo')).map((el) => [el.outerHTML.slice(0, 50), el.getBoundingClientRect()])
    while (walk.nextNode()) if (walk.currentNode.textContent!.trim() && seen(walk.currentNode.parentElement!)) page.push(...lines(walk.currentNode).map((line): [string, DOMRect] => [walk.currentNode.textContent!.trim().slice(0, 40), line]))
    for (const el of document.querySelectorAll(selector)) {
      if (!seen(el)) continue
      const over = el.getBoundingClientRect()
      for (const [what, box] of page) if (box.width < window.innerWidth * 0.98 && box.left < over.right - 1 && box.right > over.left + 1 && box.top < over.bottom - 1 && box.bottom > over.top + 1) wrong.push(`${when}: ${what} under ${el.className}`)
    }
  }
  window.scrollTo({ top: 0, behavior: 'instant' })
  under('.platform-corner .platform-avatar, .platform-burger, .platform-rail, .platform-side', 'at the top')
  window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'instant' })
  under('.platform-tabs', 'at the end')
  window.scrollTo({ top: 0, behavior: 'instant' })
  return [...new Set(wrong)]
}, menu)

const SIZES = [['a short phone', 390, 600], ['a small phone', 320, 568], ['a tablet', 820, 1180], ['a small laptop', 1100, 640], ['a wide window', 1440, 900]] as const
// The sizes between them, for what has to fit.
const MORE_SIZES = [
  ['a phone on its side', 844, 390], ['a small phone on its side', 667, 375], ['the smallest phone on its side', 600, 320],
  // From 830px the menu of a phone on its side has all its columns beside the corner.
  ['the first width of the long menu', 830, 390],
  ['a small tablet', 768, 1024], ['a tablet on its side', 1024, 768],
] as const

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
        const entry = page.locator(`.platform-menu a[href="${to}"]`)
        if (width >= 1100 && !await entry.isVisible()) {
          await press(page, page.locator('.platform-group').filter({ has: page.locator(`a[href="${to}"]`) }).getByRole('button'))
        }
        await press(page, entry)
        await expect(page).toHaveURL(new RegExp(`${to}$`))
        if (width >= 1100) await expect(entry).toBeVisible()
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
      const wrong: string[] = []
      for (const [to, title] of Object.entries(EVERY_PAGE)) {
        await page.evaluate((path) => { window.history.pushState({}, '', path); window.dispatchEvent(new PopStateEvent('popstate', { state: {} })) }, to)
        const heading = page.locator('main.main-content').locator('h1, h2, .error-message').filter({ visible: true }).first()
        await expect(heading, to).toHaveText(title)
        await expect(heading, to).toBeVisible()
        wrong.push(...(await doesNotFit(page)).map((what) => `${to}: ${what}`))
        await expectMenu(page, to)
        expect(new URL(page.url()).pathname).toBe(to)
      }
      expect(wrong).toEqual([])
    })

    // The founder, December 27, 2026: "When I press my profile icon at the top right, it should open a little bit of a panel at the
    // bottom with settings, your actual profile info, and everything else".
    test('the profile picture opens the account and gets the focus back', async ({ page }) => {
      await signIn(page)
      await page.goto('/about')
      const picture = page.getByRole('button', { name: 'Your account' })
      const at = (await picture.boundingBox())!
      expect([at.x + at.width > width - 40, at.y < 90]).toEqual([true, true])
      await press(page, picture)
      const panel = page.getByRole('dialog')
      await expect(panel).toContainText('reader@example.com')
      // Under the picture, or on a phone at the bottom of the window. All of it can be scrolled to.
      const box = (await panel.boundingBox())!
      if (width <= 760) expect(Math.round(box.y + box.height)).toBe(height)
      else expect([Math.abs(box.y - at.y - at.height - 10) <= 1, Math.abs(box.x + box.width - at.x - at.width) <= 1], JSON.stringify([at, box])).toEqual([true, true])
      expect([box.x >= 0, box.y >= 0, box.x + box.width <= width, box.y + box.height <= height]).toEqual([true, true, true, true])
      expect(await inSight(page, '.account-about a')).toEqual(ABOUT)
      await page.getByRole('link', { name: 'Terms' }).click({ trial: true })
      for (let n = 0; n < 6; n++) {
        await page.keyboard.press('Tab')
        expect(await page.evaluate(() => document.activeElement === document.body || Boolean(document.activeElement?.closest('[role="dialog"]')))).toBe(true)
      }
      await panel.getByRole('button', { name: 'Close' }).click()
      await expect(panel).toHaveCount(0)
      await expect(picture).toBeFocused()
      // Dark, and it stays so.
      await picture.click()
      await panel.getByRole('button', { name: 'Dark' }).click()
      await panel.getByRole('link', { name: 'Privacy' }).click()
      await expect(page).toHaveURL(/\/privacy$/)
      await expect(panel).toHaveCount(0)
      await page.reload()
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await expectMenu(page, '/privacy')
    })

    test('the address of the site leads a signed-in reader to the platform', async ({ page }) => {
      await signIn(page)
      await page.goto('/?utm_source=test')
      await expect(page).toHaveURL(/\/my-representative\?utm_source=test$/)
      await expectMenu(page, '/')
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

    // The tabs of a phone lie over the page.
    test('a keyboard never stands behind the tabs', async ({ page }) => {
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
            const whole = el.getBoundingClientRect()
            // Of a long text field the browser shows the line with the cursor, which is the first one here.
            const box = { top: whole.top, bottom: el.matches('textarea') ? Math.min(whole.bottom, whole.top + 60) : whole.bottom, left: whole.left, right: whole.right }
            const over = [...document.querySelectorAll('.platform-tabs')].map((bar) => bar.getBoundingClientRect()).filter((bar) => bar.height > 0)
            return over.some((bar) => box.top < bar.bottom - 1 && box.bottom > bar.top + 1 && box.left < bar.right - 1 && box.right > bar.left + 1) ? `${path}: ${el.outerHTML.slice(0, 60)} from ${box.top} to ${box.bottom}, the bars ${JSON.stringify(over)}, scrolled ${window.scrollY}` : 'in sight'
          }, path)).not.toMatch(/</)
          // What the keyboard came to, by what a reader knows it by. Behind the page's last control it leaves the page.
          reached.push(await page.evaluate(() => { const el = document.activeElement!; return el.closest('main') ? el.id || el.getAttribute('aria-label') || el.textContent!.trim() : 'outside' }))
        }
        for (const keys of [reached.slice(0, 16), reached.slice(16)]) expect(keys, path).toEqual(expect.arrayContaining([...wanted]))
      }
    })

    test('every page of the footer is there to see for a visitor, and the row at the top fits', async ({ page }) => {
      await page.goto('/about')
      await expect(page.locator('main h1').first()).toBeVisible()
      expect(await doesNotFit(page)).toEqual([])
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

test('each expanded desktop section fits in full, even after switching sections', async ({ page, baseURL }) => {
  await answerEverything(page, baseURL)
  await signIn(page)
  await page.goto('/my-representative')
  const menu = page.locator('.platform-menu')
  for (const [width, height] of [[1440, 900], [1100, 600], [1100, 640], [1280, 741]]) {
    await page.setViewportSize({ width, height })
    for (const [section, total] of [['Explore', 11], ['Learn', 10]] as const) {
      await menu.getByRole('button', { name: section, exact: true }).click()
      await expect(menu.getByRole('link')).toHaveCount(total)
      await expect(menu.locator('button[aria-expanded=true]')).toHaveCount(1)
      const clipped = await menu.locator('a:visible, button:visible').evaluateAll((links) => links.filter((link) => {
        const box = link.getBoundingClientRect()
        return [box.top + 1, box.bottom - 1].some((y) => !link.contains(document.elementFromPoint(box.left + box.width / 2, y)))
      }).map((link) => link.textContent))
      expect(clipped, `${width} by ${height}, ${section}`).toEqual([])
    }
  }
})

test('desktop starts with five links and opens the current section on reload', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1100, height: 600 })
  await answerEverything(page, baseURL)
  await signIn(page)
  await page.goto('/my-representative')
  const menu = page.locator('.platform-menu')
  const explore = menu.getByRole('button', { name: 'Explore' })
  await expect(menu.getByRole('link')).toHaveCount(5)
  await expect(explore).toHaveAttribute('aria-expanded', 'false')
  await explore.press('Enter')
  await page.keyboard.press('Tab')
  await expect(menu.getByRole('link', { name: 'District map' })).toBeFocused()
  await explore.press('Space')
  await expect(menu.getByRole('link')).toHaveCount(5)
  await menu.getByRole('button', { name: 'Learn' }).click()
  await menu.getByRole('link', { name: 'Glossary' }).click()
  await expect(page).toHaveURL(/\/glossary$/)
  await page.reload()
  await expect(menu.getByRole('link', { name: 'Glossary' })).toHaveAttribute('aria-current', 'page')
  await expect(explore).toHaveAttribute('aria-expanded', 'false')
  await menu.getByRole('link', { name: 'My reps' }).click()
  await expect(menu.getByRole('link')).toHaveCount(5)
})

// A tablet or a phone is turned while the menu is open, somewhere down the page.
test('the open menu keeps its close button, however the window changes', async ({ page, baseURL }) => {
  await answerEverything(page, baseURL)
  await signIn(page)
  for (const [from, to, down] of [[[820, 900], [900, 412], 480], [[820, 900], [730, 900], 480], [[412, 900], [900, 412], 30], [[390, 600], [390, 600], 24], [[900, 412], [820, 900], 30]]) {
    const what = `${from} to ${to}, ${down} down`
    await page.setViewportSize({ width: from[0], height: from[1] })
    await page.goto('/privacy')
    await expect(page.locator('main h1').first()).toBeVisible()
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), down)
    // What is left of the button in the window, as a finger would.
    const box = (await page.getByRole('button', { name: 'Open menu' }).boundingBox())!
    await page.mouse.click(box.x + box.width / 2, box.y + box.height - 4)
    await expect(page.locator('.platform-side.is-open'), what).toBeVisible()
    await page.setViewportSize({ width: to[0], height: to[1] })
    expect(await doesNotFit(page, true), what).toEqual([])
    await press(page, page.getByRole('button', { name: 'Close menu' }))
    await expect(page.locator('.platform-side.is-open'), what).toHaveCount(0)
  }
})

// The strip about the shutdown leaves while the menu is open, and the picture moves with the page.
test('the account hangs under the picture, also when it is opened from the menu', async ({ page, baseURL }) => {
  await answerEverything(page, baseURL)
  await signIn(page)
  const picture = page.getByRole('button', { name: 'Your account' }), panel = page.getByRole('dialog')
  const gap = async () => { const [above, below] = [(await picture.boundingBox())!, (await panel.boundingBox())!]; return [above.y >= 0, Math.round(below.y - above.y - above.height)] }
  for (const [width, height] of [[820, 900], [1024, 768]]) for (const down of [0, 40, 480]) {
    const what = `${width} by ${height}, ${down} down`
    await page.setViewportSize({ width, height })
    await page.goto('/privacy')
    await expect(page.locator('.shutdown-banner')).toBeVisible()
    await page.evaluate((top) => window.scrollTo({ top, behavior: 'instant' }), down)
    await page.getByRole('button', { name: 'Open menu' }).click()
    await picture.click()
    await page.mouse.move(width / 2, height - 5)
    await expect.poll(gap, { message: what }).toEqual([true, 10])
    await page.setViewportSize({ width: 1280, height: 800 })
    await expect.poll(gap, { message: `${what}, then a wide window` }).toEqual([true, 10])
    await panel.getByRole('button', { name: 'Close' }).click()
    await expect(picture, what).toBeFocused()
  }
  await page.setViewportSize({ width: 820, height: 900 })
  await page.evaluate(() => window.scrollTo({ top: 480, behavior: 'instant' }))
  await page.getByRole('button', { name: 'Open menu' }).click()
  await picture.click()
  await page.keyboard.press('Escape')
  await expect(panel).toHaveCount(0)
  expect(await page.evaluate(() => window.scrollY)).toBe(480)
})

test('the menu button can be seen on a cover, and on the open menu', async ({ page, baseURL }) => {
  await answerEverything(page, baseURL)
  await signIn(page)
  await page.setViewportSize({ width: 390, height: 720 })
  const look = () => page.evaluate(() => {
    const color = (what: string, key: 'color' | 'backgroundColor') => getComputedStyle(document.querySelector(what)!)[key]
    return [color('.platform-burger', 'color'), color('.platform-corner .platform-avatar', 'backgroundColor')]
  })
  const [ink, accent, white] = ['rgb(16, 22, 31)', 'rgb(1, 85, 174)', 'rgb(255, 255, 255)']
  await page.goto('/blog/how-a-bill-becomes-law-2026')
  await expect(page.locator('main h1').first()).toBeVisible()
  expect(await look()).toEqual([white, white])
  await page.getByRole('button', { name: 'Open menu' }).click()
  await expect.poll(look).toEqual([ink, accent])
  await page.goto('/privacy')
  await expect(page.locator('main h1').first()).toBeVisible()
  expect(await look()).toEqual([ink, accent])
})

test.describe('the sizes between', () => {
  test.use({ contextOptions: { reducedMotion: 'reduce' } })
  for (const [name, width, height] of MORE_SIZES) {
    test(`everything fits on ${name}, ${width} by ${height}`, async ({ page, baseURL }) => {
      await page.setViewportSize({ width, height })
      await answerEverything(page, baseURL)
      await page.goto('/about')
      expect(await doesNotFit(page)).toEqual([])
      await signIn(page)
      for (const path of ['/my-representative', '/all', '/bills', '/ai-congress', '/government', '/blog/how-a-bill-becomes-law-2026']) {
        await page.goto(path)
        await expect(page.locator('main.main-content').locator('h1, h2').first()).toBeVisible()
        expect([path, await doesNotFit(page)]).toEqual([path, []])
        await expectMenu(page, path)
      }
    })
  }

  // A browser's "zoom text only", or a phone's text size: words may take a second line, and nothing leaves the window.
  test('with letters a quarter larger everything is still in the window', async ({ page, baseURL }) => {
    await answerEverything(page, baseURL)
    const wrong: string[] = []
    const look = async (who: string) => {
      for (const width of [320, 390, 768, 1024, 1100, 1440]) {
        await page.setViewportSize({ width, height: 800 })
        await page.goto('/about')
        await expect(page.locator('main h1').first()).toBeVisible()
        await page.evaluate(() => {
          for (const el of document.querySelectorAll<HTMLElement>('.platform-nav *, .bw-masthead *')) {
            if ([...el.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim())) el.dataset.size = `${parseFloat(getComputedStyle(el).fontSize) * 1.25}px`
          }
          for (const el of document.querySelectorAll<HTMLElement>('[data-size]')) el.style.fontSize = el.dataset.size!
        })
        wrong.push(...(await doesNotFit(page)).filter((what) => !what.endsWith('on two lines')).map((what) => `${who}, ${width}: ${what}`))
        if (await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth)) wrong.push(`${who}, ${width}: the page is wider than the window`)
        if (width < 1100) await page.getByRole('button', { name: 'Open menu' }).click()
        wrong.push(...(await doesNotFit(page, true)).filter((what) => !what.endsWith('on two lines')).map((what) => `${who}, ${width}, the open menu: ${what}`))
      }
    }
    await look('a visitor')
    await signIn(page)
    await look('signed in')
    expect(wrong).toEqual([])
  })
})
