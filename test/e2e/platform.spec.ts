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
import { TITLES } from '../helpers/platformTitles.js'

const part = (value: object) => Buffer.from(JSON.stringify(value)).toString('base64url')
const expires = Math.floor(Date.now() / 1000) + 3600
const user = { id: '00000000-0000-4000-8000-000000000001', aud: 'authenticated', role: 'authenticated', email: 'reader@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const session = { access_token: `${part({ alg: 'HS256' })}.${part({ sub: user.id, exp: expires, role: 'authenticated' })}.x`, refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: expires, user }
const PELOSI = { bioguideId: 'P000197', name: 'Pelosi, Nancy', state: 'California', district: 11, partyName: 'Democratic', terms: { item: [{ chamber: 'House of Representatives', startYear: 1987 }] } }

async function signIn(page: Page, baseURL = 'http://localhost:4173') {
  // The database client names the key after its address: VITE_SUPABASE_URL is http://127.0.0.1:54321 here.
  await page.addInitScript(([key, value]) => localStorage.setItem(key, value), ['sb-127-auth-token', JSON.stringify(session)])
  await page.route((url) => url.origin !== new URL(baseURL).origin, (route) => route.abort())
  await page.route(/127\.0\.0\.1:54321/, (route) => route.fulfill({ json: /\/auth\//.test(route.request().url()) ? user : [], headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' } }))
  await page.route('**/api/**', (route) => route.fulfill({ json: /\/member\/congress\//.test(route.request().url()) ? { members: [PELOSI], pagination: { count: 1 } } : {} }))
  await page.route('**/_vercel/**', (route) => route.abort())
}

// Presses it as a person does. Playwright's own click also scrolls what only a script can scroll, so it would press an entry that
// nobody can get to. Here the wheel turns over the menu until the entry is there, with nothing lying over it.
async function press(page: Page, link: Locator) {
  await expect(link).toBeVisible()
  const { width, height } = page.viewportSize()!
  await page.mouse.move(width < 1100 ? width / 2 : 130, height / 2)
  await page.mouse.wheel(0, -3000)
  let turns = 0
  await expect(async () => {
    const at = await link.evaluate((el) => {
      const box = el.getBoundingClientRect()
      const spot = { x: box.left + box.width / 2, y: box.top + box.height / 2 }
      return { ...spot, there: el.contains(document.elementFromPoint(spot.x, spot.y)) }
    })
    if (!at.there && turns++) await page.mouse.wheel(0, 100)
    expect(at.there, 'on the screen, with nothing over it').toBe(true)
    await page.mouse.click(at.x, at.y)
  }).toPass({ intervals: [100], timeout: 10_000 })
}

const SIZES = [['a short phone', 390, 600], ['a small phone', 320, 568], ['a tablet', 820, 1180], ['a small laptop', 1100, 640], ['a wide window', 1440, 900]] as const

for (const [name, width, height] of SIZES) {
  test.describe(`${name}, ${width} by ${height}`, () => {
    test.use({ viewport: { width, height }, reducedMotion: 'reduce' })
    test.beforeEach(({ page, baseURL }) => signIn(page, baseURL))

    test('every entry of the menu can be pressed and opens its page', async ({ page }) => {
      test.setTimeout(120_000)
      await page.goto('/about')
      for (const [to, title] of Object.entries(TITLES)) {
        if (width < 1100) await page.getByRole('button', { name: 'Open menu' }).click()
        await press(page, page.locator(`.platform-menu a[href="${to}"]`))
        await expect(page).toHaveURL(new RegExp(`${to}$`))
        await expect(page.locator('main h1').first()).toHaveText(title)
        await expect.poll(() => page.evaluate(() => [document.activeElement?.closest('main') !== null, window.scrollY]), { message: to }).toEqual([true, 0])
        // Nothing hangs over the side of the window, the menu button above all.
        expect([to, await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)]).toEqual([to, 0])
        // The page itself, not only its title.
        if (to === '/all') await expect(page.getByRole('link', { name: 'Nancy Pelosi' }).first()).toBeVisible()
      }
    })

    test('the account opens from the menu and gives the focus back', async ({ page }) => {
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
  })
}

test('the pages behind "For developers" open one after the other', async ({ page, baseURL }) => {
  await signIn(page, baseURL)
  await page.goto('/developers')
  await page.getByRole('link', { name: 'Get your API key' }).click()
  await expect(page.locator('main h1')).toHaveText('API Keys')
  await page.getByRole('button', { name: 'View usage' }).click()
  await expect(page).toHaveURL(/\/developers\/usage$/)
  await expect(page.locator('main h1')).toHaveText('API Usage')
  await expect(page.getByLabel('Period')).toBeVisible()
})
