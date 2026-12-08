import { expect, test, type Locator, type Page } from '@playwright/test'

// Runs after shell.spec.ts, which creates the owner. Uses its own workspace.
test.describe.configure({ mode: 'serial' })

const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const slug = 'titles'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

async function centre(locator: Locator) {
  const b = (await locator.boundingBox())!
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
}

let mapUrl = ''
let stepKey = ''

test('a click on a card title renames it in place; elsewhere on the card opens it', async ({ page }) => {
  await signIn(page)
  const post = async (path: string, data: object) => {
    const r = await page.request.post(path, { data })
    expect(r.status(), await r.text()).toBe(201)
    return (await r.json()) as { id: string; step: { id: string; key: string } }
  }
  await post('/api/workspaces', { name: 'Titles', slug, keyPrefix: 'TTL' })
  const map = await post(`/api/workspaces/${slug}/maps`, { name: 'Shop' })
  const api = `/api/workspaces/${slug}/maps/${map.id}`
  const obj = await post(`${api}/nodes`, { level: 'objective', title: 'Buy' })
  const pay = await post(`${api}/nodes`, { level: 'activity', title: 'Pay', parentId: obj.id })
  await post(`${api}/nodes`, { level: 'activity', title: 'Ship', parentId: obj.id })
  stepKey = (await post(`${api}/steps`, { title: 'Card form', activityId: pay.id, releaseId: null })).step.key
  mapUrl = `/w/${slug}/maps/${map.id}`
  await page.goto(mapUrl)

  // Step: click the title, type, Enter.
  const card = page.locator('.step-card', { hasText: 'Card form' })
  await card.getByText('Card form', { exact: true }).click()
  const field = page.getByRole('textbox', { name: `New title for ${stepKey} Card form` })
  await expect(field).toBeFocused()
  await field.fill('Card details form')
  await field.press('Enter')
  const open = page.getByRole('button', { name: `${stepKey} Card details form`, exact: true })
  await expect(open).toBeVisible()
  // Renaming does not open the panel.
  await expect(page).not.toHaveURL(/step=/)

  // Escape leaves the title as it was.
  await page.locator('.step-card').getByText('Card details form', { exact: true }).click()
  await page.getByRole('textbox', { name: `New title for ${stepKey} Card details form` }).fill('Nope')
  await page.keyboard.press('Escape')
  await expect(open).toBeVisible()

  // A click on the card's footer opens the step; so does Enter.
  await page.locator('.step-card .step-key').click()
  await expect(page).toHaveURL(/step=/)
  await expect(page.getByRole('complementary', { name: /^Step / })).toBeVisible()
  await open.press('Enter')
  await expect(page).not.toHaveURL(/step=/)

  // F2 renames from the keyboard.
  await open.focus()
  await page.keyboard.press('F2')
  await page.getByRole('textbox', { name: `New title for ${stepKey} Card details form` }).fill('Card form')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: `${stepKey} Card form`, exact: true })).toBeVisible()

  // Objective and activity titles work the same way.
  await page.locator('.map-obj').getByText('Buy', { exact: true }).click()
  await page.getByRole('textbox', { name: 'New name for objective Buy' }).fill('Purchase')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'objective Purchase', exact: true })).toBeVisible()
  await page.locator('.map-act').getByText('Pay', { exact: true }).click()
  await page.getByRole('textbox', { name: 'New name for activity Pay' }).fill('Checkout')
  await page.keyboard.press('Enter')
  await expect(page.getByRole('button', { name: 'activity Checkout', exact: true })).toBeVisible()
  // Beside the title's text, the activity card opens its details.
  const row = (await page.getByRole('button', { name: 'activity Checkout', exact: true }).boundingBox())!
  await page.mouse.click(row.x + row.width - 40, row.y + row.height / 2)
  await expect(page).toHaveURL(/node=/)

  await page.reload()
  await expect(page.getByRole('button', { name: 'objective Purchase', exact: true })).toBeVisible()
  await expect(page.getByRole('button', { name: `${stepKey} Card form`, exact: true })).toBeVisible()
})

test('a card still drags by its title, without starting a rename', async ({ page }) => {
  await signIn(page)
  await page.goto(mapUrl)
  const title = page.locator('.step-card').getByText('Card form', { exact: true })
  const from = await centre(title)
  const to = await centre(page.getByRole('group', { name: 'Steps in Ship / Unscheduled' }))
  await page.mouse.move(from.x, from.y)
  await page.mouse.down()
  await page.mouse.move(from.x + 12, from.y + 12, { steps: 4 })
  await page.mouse.move(to.x, to.y, { steps: 12 })
  await page.mouse.up()
  await expect(page.getByRole('group', { name: 'Steps in Ship / Unscheduled' }).getByRole('button', { name: `${stepKey} Card form`, exact: true })).toBeVisible()
  await expect(page.getByRole('textbox')).toHaveCount(0)
})

test('viewers open a card from its title', async ({ page }) => {
  await signIn(page)
  await page.goto(mapUrl)
  // A share link is read-only, like a viewer.
  const r = await page.request.post(`/api/workspaces/${slug}/maps/${mapUrl.split('/').pop()}/share-links`, { data: { expiresInDays: null } })
  expect(r.status(), await r.text()).toBe(201)
  const { url } = (await r.json()) as { url: string }
  await page.goto(new URL(url).pathname)
  await page.locator('.step-card').getByText('Card form', { exact: true }).click()
  await expect(page.getByRole('textbox')).toHaveCount(0)
  await expect(page.getByRole('complementary', { name: /^Step / })).toBeVisible()
})
