import { expect, test, type Locator, type Page } from '@playwright/test'
import { inviteLink } from './mailpit'

// Runs after shell.spec.ts, which creates the owner. Uses its own workspace and its own member.
const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const uma = { email: `uma+${Date.now()}@example.com`, name: 'Uma Upload', password: 'uma-password-123' }
const slug = 'avatar-uploads'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

/** A w × h PNG, drawn on a canvas in the page: a picture someone might upload. */
async function picture(page: Page, w: number, h: number): Promise<Buffer> {
  const b64 = await page.evaluate(
    ([w, h]) => {
      const c = document.createElement('canvas')
      c.width = w!
      c.height = h!
      const g = c.getContext('2d')!
      g.fillStyle = '#3a7'
      g.fillRect(0, 0, w!, h!)
      g.fillStyle = '#fff'
      g.fillRect(w! / 3, h! / 3, w! / 3, h! / 3)
      return c.toDataURL('image/png').split(',')[1]!
    },
    [w, h],
  )
  return Buffer.from(b64, 'base64')
}

/** The uploaded picture shown in where, once loaded: its URL. */
async function uploaded(where: Locator, urlPattern: RegExp): Promise<string> {
  const img = where.locator('img.oms-avatar')
  await expect(img).toHaveAttribute('src', urlPattern)
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.complete && i.naturalWidth)).toBe(256)
  return (await img.getAttribute('src'))!
}

async function openChooser(page: Page, account: Locator) {
  await account.click()
  await page.getByRole('button', { name: 'Avatar…' }).click()
  return page.getByRole('dialog', { name: 'Your avatar' })
}

test('people and personas upload pictures, which admins can take away and share links show', async ({ page, browser }) => {
  await signIn(page)
  const ws = `/api/workspaces/${slug}`
  expect((await page.request.post('/api/workspaces', { data: { name: 'Avatar uploads', slug, keyPrefix: 'AUP' } })).status()).toBe(201)
  const post = async (path: string, data: object) => {
    const r = await page.request.post(path, { data })
    expect(r.status()).toBe(201)
    return (await r.json()) as { id: string; url: string }
  }
  const persona = await post(`${ws}/personas`, { name: 'Buyer' })
  const map = await post(`${ws}/maps`, { name: 'Shop' })
  const obj = await post(`${ws}/maps/${map.id}/nodes`, { level: 'objective', title: 'Buy' })
  expect((await page.request.patch(`${ws}/maps/${map.id}/nodes/${obj.id}`, { data: { personaIds: [persona.id] } })).status()).toBe(200)
  const share = await post(`${ws}/maps/${map.id}/share-links`, {})

  // Uma joins as an editor.
  expect((await page.request.post(`${ws}/invites`, { data: { email: uma.email, role: 'editor' } })).status()).toBe(201)
  const token = (await inviteLink(uma.email)).split('/invites/')[1]
  const ctx = await browser.newContext()
  expect((await ctx.request.post(`/api/invites/${token}/accept`, { data: { displayName: uma.name, password: uma.password } })).status()).toBe(201)
  const u = await ctx.newPage()
  await u.goto(`/w/${slug}/maps`)
  const account = u.getByRole('button', { name: `Account: ${uma.name}` })

  // A GIF and a picture over 2 MB are refused with a reason.
  let chooser = await openChooser(u, account)
  const input = chooser.getByLabel('Picture to upload')
  await input.setInputFiles({ name: 'wave.gif', mimeType: 'image/gif', buffer: Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;') })
  await expect(chooser.getByRole('alert')).toContainText('must be a PNG, JPEG or WebP')
  await input.setInputFiles({ name: 'huge.png', mimeType: 'image/png', buffer: Buffer.alloc(3 << 20) })
  await expect(chooser.getByRole('alert')).toContainText('at most 2 MB')

  // A 600 × 400 PNG becomes her avatar, cropped to a 256 px square.
  await input.setInputFiles({ name: 'me.png', mimeType: 'image/png', buffer: await picture(u, 600, 400) })
  await expect(chooser).toBeHidden()
  const mine = await uploaded(account, /^\/api\/avatars\//)

  // The owner sees it in Members, and as an admin takes it away.
  await page.goto(`/w/${slug}/members`)
  const row = page.locator('.member-row').filter({ hasText: uma.name })
  expect(await uploaded(row, /^\/api\/avatars\//)).toBe(mine)
  await row.getByRole('button', { name: `Remove picture ${uma.name}` }).click()
  await row.getByRole('button', { name: `Confirm remove picture: ${uma.name}` }).click()
  await expect(row.locator('img')).toHaveCount(0)
  await expect(row.getByRole('button', { name: /Remove picture/ })).toHaveCount(0)
  expect((await page.request.get(mine)).status()).toBe(404)
  await u.reload()
  await expect(account).toHaveText('UU')

  // Uma gives the persona a picture from the Personas page.
  await u.goto(`/w/${slug}/personas`)
  await u.getByRole('button', { name: 'Avatar for Buyer' }).click()
  chooser = u.getByRole('dialog', { name: 'Avatar for Buyer' })
  await chooser.getByLabel('Picture to upload').setInputFiles({ name: 'buyer.png', mimeType: 'image/png', buffer: await picture(u, 300, 500) })
  await expect(chooser).toBeHidden()
  const buyer = await uploaded(u.getByRole('button', { name: 'Avatar for Buyer' }), /^\/api\/avatars\//)

  // The share link shows it on the objective, through the link.
  const anon = await (await browser.newContext()).newPage()
  await anon.goto(new URL(share.url).pathname)
  const pill = anon.locator('.map-obj', { hasText: 'Buy' }).locator('.persona', { hasText: 'Buyer' })
  const shared = await uploaded(pill, /^\/api\/shared\/[^/]+\/avatars\//)
  expect(shared.split('/').pop()).toBe(buyer.split('/').pop())
  await ctx.close()
})
