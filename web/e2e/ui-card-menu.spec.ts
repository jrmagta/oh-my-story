import { expect, test, type Locator, type Page } from '@playwright/test'

// Runs after shell.spec.ts, which creates the owner. Uses its own workspace.
const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const slug = 'card-menus'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

/** Whether every corner and the centre of the menu are the menu, not something drawn over it. */
async function onTop(menu: Locator) {
  return menu.evaluate((el) => {
    const r = el.getBoundingClientRect()
    const points: [number, number][] = [
      [r.left + 4, r.top + 4],
      [r.right - 4, r.top + 4],
      [r.left + 4, r.bottom - 4],
      [r.right - 4, r.bottom - 4],
      [r.left + r.width / 2, r.top + r.height / 2],
    ]
    return points.every(([x, y]) => el.contains(document.elementFromPoint(x, y)))
  })
}

async function inWindow(page: Page, menu: Locator) {
  const box = await menu.boundingBox()
  const size = page.viewportSize()
  expect(box).not.toBeNull()
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(size!.width)
  expect(box!.y + box!.height).toBeLessThanOrEqual(size!.height)
}

test('card menus open over the cards around them, stay in the window, and close', async ({ page }) => {
  await signIn(page)
  expect((await page.request.post('/api/workspaces', { data: { name: 'Card menus', slug, keyPrefix: 'CMN' } })).status()).toBe(201)
  const post = async (path: string, data: object) => {
    const r = await page.request.post(path, { data })
    expect(r.status()).toBe(201)
    return (await r.json()) as { id: string }
  }
  const map = await post(`/api/workspaces/${slug}/maps`, { name: 'Shop' })
  const api = `/api/workspaces/${slug}/maps/${map.id}`
  const obj = await post(`${api}/nodes`, { level: 'objective', title: 'Buy' })
  const browse = await post(`${api}/nodes`, { level: 'activity', title: 'Browse', parentId: obj.id })
  const search = await post(`${api}/nodes`, { level: 'activity', title: 'Search', parentId: obj.id })
  const rel = await post(`${api}/releases`, { name: 'MVP' })
  for (const a of [browse, search]) {
    for (const title of ['First', 'Second']) await post(`${api}/steps`, { title, activityId: a.id, releaseId: rel.id })
  }
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.goto(`/w/${slug}/maps/${map.id}`)

  // Over the left edge: the menus of the first column stay in the window.
  await page.getByRole('button', { name: 'Actions for activity Browse' }).click()
  const browseMenu = page.getByRole('group', { name: 'Actions for activity Browse' })
  await inWindow(page, browseMenu)
  expect(await onTop(browseMenu)).toBe(true)

  // Another ⋯ closes the first menu.
  await page.getByRole('button', { name: 'Actions for CMN-3 First' }).click()
  await expect(browseMenu).toBeHidden()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Actions for CMN-1 First' }).click()
  await page.getByRole('button', { name: 'Colour…' }).click()
  const colours = page.getByRole('group', { name: 'Actions for CMN-1 First' })
  await inWindow(page, colours)
  expect(await onTop(colours)).toBe(true)
  // Escape closes it, even with focus gone from the menu after Colour…, and the panel stays shut.
  await page.keyboard.press('Escape')
  await expect(colours).toBeHidden()
  await expect(page.getByRole('button', { name: 'Actions for CMN-1 First' })).toBeFocused()
  await expect(page).not.toHaveURL(/[?&]step=/)

  // The second column's menu reaches over the first column and the cards below: nothing shows through.
  await page.getByRole('button', { name: 'Actions for CMN-3 First' }).click()
  await page.getByRole('button', { name: 'Colour…' }).click()
  const over = page.getByRole('group', { name: 'Actions for CMN-3 First' })
  expect(await onTop(over)).toBe(true)
  // A press elsewhere closes it.
  await page.mouse.click(900, 500)
  await expect(over).toBeHidden()

  // Its items still work: a colour applies and closes the menu.
  await page.getByRole('button', { name: 'Actions for CMN-3 First' }).click()
  await page.getByRole('button', { name: 'Colour…' }).click()
  await over.getByRole('button', { name: 'Blue' }).click()
  await expect(over).toBeHidden()
  await expect(page).not.toHaveURL(/[?&]step=/)
})
