import { expect, test, type Page } from '@playwright/test'
import { inviteLink } from './mailpit'

// Runs after shell.spec.ts, which creates the owner. Uses its own workspace.
const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const vic = { email: `vic+${Date.now()}@example.com`, name: 'Vic Viewer', password: 'vic-password-123' }
const slug = 'persona-faces'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

/** The Shopper pill on the Grow objective. */
const pill = (page: Page) => page.locator('.map-obj', { hasText: 'Grow' }).locator('.persona', { hasText: 'Shopper' })

test("an editor gives a persona an avatar, which replaces its dot on objectives, live and on share links", async ({ page, browser }) => {
  await signIn(page)
  const ws = `/api/workspaces/${slug}`
  expect((await page.request.post('/api/workspaces', { data: { name: 'Persona faces', slug, keyPrefix: 'PFC' } })).status()).toBe(201)
  const post = async (path: string, data: object) => {
    const r = await page.request.post(path, { data })
    expect(r.status()).toBe(201)
    return (await r.json()) as { id: string; url: string }
  }
  const persona = await post(`${ws}/personas`, { name: 'Shopper', colour: '#3366CC' })
  const map = await post(`${ws}/maps`, { name: 'Store' })
  const obj = await post(`${ws}/maps/${map.id}/nodes`, { level: 'objective', title: 'Grow' })
  expect((await page.request.patch(`${ws}/maps/${map.id}/nodes/${obj.id}`, { data: { personaIds: [persona.id] } })).status()).toBe(200)
  const share = await post(`${ws}/maps/${map.id}/share-links`, {})

  // Vic, a viewer, watches the map in his own browser; Shopper shows as a dot.
  expect((await page.request.post(`${ws}/invites`, { data: { email: vic.email, role: 'viewer' } })).status()).toBe(201)
  const token = (await inviteLink(vic.email)).split('/invites/')[1]
  const ctx = await browser.newContext()
  expect((await ctx.request.post(`/api/invites/${token}/accept`, { data: { displayName: vic.name, password: vic.password } })).status()).toBe(201)
  const v = await ctx.newPage()
  await v.goto(`/w/${slug}/maps/${map.id}`)
  await expect(v.getByRole('status').filter({ hasText: 'Live' })).toBeVisible()
  await expect(pill(v).locator('.persona-dot')).toBeVisible()

  // The owner picks the second Rings option on the Personas page.
  await page.goto(`/w/${slug}/personas`)
  await page.getByRole('button', { name: 'Avatar for Shopper' }).click()
  const chooser = page.getByRole('dialog', { name: 'Avatar for Shopper' })
  await expect(chooser.getByRole('button', { name: 'Use colour dot' })).toBeDisabled()
  await chooser.getByRole('group', { name: 'Style' }).getByRole('button', { name: 'Rings' }).click()
  const option = chooser.getByRole('button', { name: 'Rings avatar 2' })
  const picked = await option.locator('img').getAttribute('src')
  expect(picked).toMatch(/^data:image\/svg\+xml/)
  await option.click()
  await expect(chooser).toBeHidden()
  await expect(page.getByRole('button', { name: 'Avatar for Shopper' }).locator('img')).toHaveAttribute('src', picked!)

  // Vic sees it on the objective without reloading, in place of the dot.
  await expect(pill(v).locator('img')).toHaveAttribute('src', picked!)
  await expect(pill(v).locator('.persona-dot')).toHaveCount(0)

  // He sees it on the Personas page too, but can't change it.
  await v.goto(`/w/${slug}/personas`)
  await expect(v.getByRole('list', { name: 'Personas' }).locator('img')).toHaveAttribute('src', picked!)
  await expect(v.getByRole('button', { name: 'Avatar for Shopper' })).toHaveCount(0)
  expect((await ctx.request.put(`${ws}/personas/${persona.id}/avatar`, { data: { style: 'rings', seed: 'x' } })).status()).toBe(403)

  // Anyone with the share link sees it.
  const anon = await (await browser.newContext()).newPage()
  await anon.goto(new URL(share.url).pathname)
  await expect(pill(anon).locator('img')).toHaveAttribute('src', picked!)

  // Use colour dot puts the dot back.
  await page.getByRole('button', { name: 'Avatar for Shopper' }).click()
  await chooser.getByRole('button', { name: 'Use colour dot' }).click()
  await expect(chooser).toBeHidden()
  await page.goto(`/w/${slug}/maps/${map.id}`)
  await expect(pill(page).locator('.persona-dot')).toBeVisible()
  await expect(pill(page).locator('img')).toHaveCount(0)
  await ctx.close()
})
