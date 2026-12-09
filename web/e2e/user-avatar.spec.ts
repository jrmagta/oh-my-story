import { expect, test, type Locator, type Page } from '@playwright/test'
import { inviteLink } from './mailpit'

// Runs after shell.spec.ts, which creates the owner. Uses its own workspace and its own member,
// so the owner other specs sign in as keeps initials.
const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const ava = { email: `ava+${Date.now()}@example.com`, name: 'Ava Avatar', password: 'ava-password-123' }
const slug = 'avatars'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

/** The drawn avatar in where: an image from a data: URL. */
const drawn = (where: Locator) => where.locator('img.oms-avatar')
const src = (where: Locator) => drawn(where).getAttribute('src')

test('a person picks a generated avatar, which shows wherever they appear, and goes back to initials', async ({ page, browser }) => {
  await signIn(page)
  const ws = `/api/workspaces/${slug}`
  expect((await page.request.post('/api/workspaces', { data: { name: 'Avatars', slug, keyPrefix: 'AVT' } })).status()).toBe(201)
  const post = async (path: string, data: object) => {
    const r = await page.request.post(path, { data })
    expect(r.status()).toBe(201)
    return (await r.json()) as { id: string; step: { id: string } }
  }
  const map = await post(`${ws}/maps`, { name: 'Faces' })
  const obj = await post(`${ws}/maps/${map.id}/nodes`, { level: 'objective', title: 'Meet' })
  const act = await post(`${ws}/maps/${map.id}/nodes`, { level: 'activity', title: 'Say hello', parentId: obj.id })
  const step = (await post(`${ws}/maps/${map.id}/steps`, { title: 'Wave', activityId: act.id })).step.id

  // Ava joins as an editor and opens the app in her own browser.
  expect((await page.request.post(`${ws}/invites`, { data: { email: ava.email, role: 'editor' } })).status()).toBe(201)
  const token = (await inviteLink(ava.email)).split('/invites/')[1]
  const ctx = await browser.newContext()
  expect((await ctx.request.post(`/api/invites/${token}/accept`, { data: { displayName: ava.name, password: ava.password } })).status()).toBe(201)
  const a = await ctx.newPage()
  await a.goto(`/w/${slug}/maps`)
  const account = a.getByRole('button', { name: `Account: ${ava.name}` })
  await expect(account).toHaveText('AA')

  // She picks the third Open Peeps option.
  await account.click()
  await a.getByRole('button', { name: 'Avatar…' }).click()
  const chooser = a.getByRole('dialog', { name: 'Your avatar' })
  await expect(chooser.getByRole('button', { name: 'Use initials' })).toBeDisabled()
  const openPeeps = chooser.getByRole('group', { name: 'Style' }).getByRole('button', { name: 'Open Peeps' })
  await openPeeps.click()
  await expect(openPeeps).toHaveAttribute('aria-pressed', 'true')
  const options = chooser.getByRole('button', { name: /^Open Peeps avatar \d$/ })
  await expect(options).toHaveCount(9)
  await expect(chooser.locator('.avatar-option img')).toHaveCount(9)
  const picked = await chooser.getByRole('button', { name: 'Open Peeps avatar 3' }).locator('img').getAttribute('src')
  expect(picked).toMatch(/^data:image\/svg\+xml/)
  await chooser.getByRole('button', { name: 'Open Peeps avatar 3' }).click()
  await expect(chooser).toBeHidden()
  await expect(drawn(account)).toHaveAttribute('src', picked!)

  // It stays after a reload, and the chooser shows it first, selected.
  await a.reload()
  await expect(drawn(account)).toHaveAttribute('src', picked!)
  await account.click()
  await a.getByRole('button', { name: 'Avatar…' }).click()
  await expect(chooser.getByRole('button', { name: 'Open Peeps avatar 1' })).toHaveAttribute('aria-pressed', 'true')
  await a.keyboard.press('Escape')
  await expect(chooser).toBeHidden()

  // She is assigned the step and comments on it.
  const me = (await (await ctx.request.get('/api/me')).json()) as { user: { id: string } }
  expect((await ctx.request.patch(`${ws}/maps/${map.id}/steps/${step}`, { data: { assigneeId: me.user.id } })).status()).toBe(200)
  expect((await ctx.request.post(`${ws}/maps/${map.id}/steps/${step}/comments`, { data: { bodyMd: 'Hello!' } })).status()).toBe(201)

  // The owner, in another browser, sees the same picture in Members, on the card, on the comment and
  // in who is on the map.
  await page.goto(`/w/${slug}/members`)
  const row = page.locator('.member-row').filter({ hasText: ava.name })
  expect(await src(row)).toBe(picked)
  await a.goto(`/w/${slug}/maps/${map.id}`)
  await page.goto(`/w/${slug}/maps/${map.id}?step=${step}`)
  expect(await src(page.getByTitle(`Assigned to ${ava.name}`))).toBe(picked)
  const presence = page.getByLabel('On this map now').getByRole('listitem').filter({ hasText: ava.name })
  expect(await src(presence)).toBe(picked)
  await page.getByRole('tab', { name: /^Comments/ }).click()
  expect(await src(page.getByRole('article', { name: `Comment by ${ava.name}` }))).toBe(picked)

  // Use initials puts her initials back.
  await account.click()
  await a.getByRole('button', { name: 'Avatar…' }).click()
  await chooser.getByRole('button', { name: 'Use initials' }).click()
  await expect(chooser).toBeHidden()
  await expect(account).toHaveText('AA')
  await expect(drawn(account)).toHaveCount(0)
  await ctx.close()
})
