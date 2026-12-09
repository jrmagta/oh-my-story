import { expect, test, type Page } from '@playwright/test'

// playwright.config.ts sets OMS_BANNER_TEXT, so the bars are on every page in e2e.
// Runs after shell.spec.ts, which creates the owner. Uses its own workspace.
const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const slug = 'banner'
const text = 'E2E TEST BANNER'

async function bars(page: Page) {
  const top = page.locator('.oms-banner-top')
  const bottom = page.locator('.oms-banner-bottom')
  const height = page.viewportSize()!.height
  for (const bar of [top, bottom]) {
    await expect(bar).toHaveText(text)
    await expect(bar).toHaveCSS('background-color', 'rgb(200, 16, 46)')
    await expect(bar).toHaveCSS('color', 'rgb(255, 255, 255)')
    await expect(bar).toHaveCSS('text-align', 'center')
  }
  expect(await top.boundingBox()).toMatchObject({ y: 0, height: 20 })
  expect(await bottom.boundingBox()).toMatchObject({ y: height - 20, height: 20 })
  // Only the top bar is read out.
  await expect(page.getByRole('note')).toHaveText(text)
}

test('the banner sits at the top and bottom of every page, clear of what is under it', async ({ page }) => {
  await page.goto('/login')
  await bars(page)

  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
  await bars(page)

  expect((await page.request.post('/api/workspaces', { data: { name: 'Banner', slug, keyPrefix: 'BNR' } })).status()).toBe(201)
  const map = await (await page.request.post(`/api/workspaces/${slug}/maps`, { data: { name: 'Checkout' } })).json()
  await page.goto(`/w/${slug}/maps/${map.id}`)
  await bars(page)

  // The top bar of the app starts under the banner, and the map ends above the bottom one,
  // so the page itself doesn't scroll.
  const height = page.viewportSize()!.height
  expect((await page.locator('.topbar').boundingBox())!.y).toBe(20)
  const mapPage = (await page.locator('.map-page').boundingBox())!
  expect(mapPage.y + mapPage.height).toBe(height - 20)
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height)

  // The theme changes the app, not the banner.
  await page.evaluate(() => localStorage.setItem('oms-theme', 'oms-dark'))
  await page.reload()
  await bars(page)
})
