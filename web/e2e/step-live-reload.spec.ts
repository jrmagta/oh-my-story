import { expect, test, type Page } from '@playwright/test'

// Runs after shell.spec.ts, which creates the owner. Uses its own workspace.
const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const slug = 'live-reload'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

/** A browser on a map with one step shown and one deleted, whose reloads of the map fail while `down`. */
async function watchMap(page: Page, name: string) {
  const post = async (path: string, data: object = {}) => {
    const r = await page.request.post(path, { data })
    expect(r.ok()).toBe(true)
    return (await r.json()) as { id: string; step: { id: string; key: string } }
  }
  const map = await post(`/api/workspaces/${slug}/maps`, { name })
  const api = `/api/workspaces/${slug}/maps/${map.id}`
  const obj = await post(`${api}/nodes`, { level: 'objective', title: 'Buy' })
  const act = await post(`${api}/nodes`, { level: 'activity', title: 'Pay', parentId: obj.id })
  const { step: shown } = await post(`${api}/steps`, { title: 'Card form', activityId: act.id, releaseId: null })
  const { step: deleted } = await post(`${api}/steps`, { title: 'Receipt', activityId: act.id, releaseId: null })
  expect((await page.request.delete(`${api}/steps/${deleted.id}`, { data: {} })).ok()).toBe(true)

  const reloads = { down: false, failed: 0 }
  await page.route(`**${api}`, async (route) => {
    if (!reloads.down) return route.continue()
    reloads.failed++
    await route.fulfill({ status: 503, json: { error: { code: 'unavailable', message: 'down' } } })
  })
  const frames: string[] = []
  page.on('websocket', (ws) => ws.on('framereceived', (f) => void frames.push(String(f.payload))))

  await page.goto(`/w/${slug}/maps/${map.id}`)
  await expect(page.locator(`[data-step="${shown.id}"]`)).toBeVisible()
  await expect(page.locator(`[data-step="${deleted.id}"]`)).toHaveCount(0)
  await expect.poll(() => frames.some((f) => f.includes('"presence"'))).toBe(true)
  return { api, post, shown, deleted, reloads, frames }
}

test.beforeAll(async ({ browser }) => {
  const page = await (await browser.newContext()).newPage()
  await signIn(page)
  // 409: this hook runs again after a failed test.
  expect([201, 409]).toContain((await page.request.post('/api/workspaces', { data: { name: 'Live reload', slug, keyPrefix: 'LRL' } })).status())
  await page.context().close()
})

// A restored step can't be shown from its event alone, so the map reloads (#117).
test('a change whose reload failed is not skipped when a later change arrives', async ({ page }) => {
  await signIn(page)
  const { api, post, shown, deleted, reloads, frames } = await watchMap(page, 'Later change')

  reloads.down = true
  await post(`${api}/steps/${deleted.id}/restore`)
  await expect.poll(() => reloads.failed).toBeGreaterThan(0)
  await page.waitForTimeout(200) // let the failure reach the page
  const r = await page.request.patch(`${api}/steps/${shown.id}`, { data: { title: 'Card details' } })
  expect(r.ok()).toBe(true)
  await expect.poll(() => frames.some((f) => f.includes('Card details'))).toBe(true)
  reloads.down = false

  await expect(page.locator(`[data-step="${deleted.id}"]`)).toBeVisible({ timeout: 10_000 })
  await expect(page.locator(`[data-step="${shown.id}"]`)).toContainText('Card details')
})

test('a failed reload is tried again without waiting for another change', async ({ page }) => {
  await signIn(page)
  const { api, post, deleted, reloads } = await watchMap(page, 'No later change')

  reloads.down = true
  await post(`${api}/steps/${deleted.id}/restore`)
  await expect.poll(() => reloads.failed).toBeGreaterThan(0)
  reloads.down = false

  await expect(page.locator(`[data-step="${deleted.id}"]`)).toBeVisible({ timeout: 10_000 })
})
