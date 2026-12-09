import { expect, test, type Locator, type Page } from '@playwright/test'
import { fileURLToPath } from 'node:url'

// Screenshots for the user guide (guide/images). Skipped in the normal e2e run;
// `make guide-shots` runs it alone against a fresh database.
test.skip(!process.env.GUIDE_SHOTS, 'run with make guide-shots')
test.describe.configure({ mode: 'serial' })

const out = fileURLToPath(new URL('../../guide/images/', import.meta.url))
const owner = { email: 'alex@example.com', displayName: 'Alex Rivera', password: 'guide-password-123' }
const slug = 'acme'

let page: Page
let mapUrl = ''

async function shot(name: string, target: Page | Locator = page) {
  await page.mouse.move(0, 0)
  await target.screenshot({ path: `${out}${name}.png`, animations: 'disabled', caret: 'hide' })
}

test.beforeAll(async ({ browser }) => {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 860 } })
  await ctx.addInitScript(() => {
    if (!localStorage.getItem('oms-theme')) localStorage.setItem('oms-theme', 'oms-light')
  })
  page = await ctx.newPage()
  expect((await page.request.post('/api/setup', { data: owner })).ok()).toBe(true)
  // Setting up signs the owner in.
  await page.goto('/')
  await expect(page).not.toHaveURL(/\/(login|setup)/)
})

type Made = { id: string; step: { id: string; key: string } }
const call = async (method: 'post' | 'patch', path: string, data: object) => {
  const r = await page.request[method](path, { data })
  expect(r.ok(), `${method} ${path}: ${await r.text()}`).toBe(true)
  return (await r.json()) as Made
}

test('seed a demo workspace', async () => {
  const ws = `/api/workspaces/${slug}`
  await call('post', '/api/workspaces', { name: 'Acme', slug, keyPrefix: 'SHOP' })
  await call('patch', ws, { estimateUnit: 'points' })
  const me = (await (await page.request.get('/api/me')).json()) as { user: { id: string } }
  const flows = (await (await page.request.get(`${ws}/workflows`)).json()) as { statuses: { id: string; category: string }[] }[]
  const status = (c: string) => flows[0]!.statuses.find((s) => s.category === c)!.id

  const shopper = await call('post', `${ws}/personas`, { name: 'Shopper', description: 'Buys things, often on a phone', colour: '#3B82C4' })
  // Fixed seeds, so the drawn avatars are the same on every run. Store admin keeps its colour dot.
  expect((await page.request.put(`${ws}/personas/${shopper.id}/avatar`, { data: { style: 'notionists', seed: 'shopper-3' } })).ok()).toBe(true)
  expect((await page.request.put('/api/me/avatar', { data: { style: 'notionists', seed: 'alex-rivera' } })).ok()).toBe(true)
  await call('post', `${ws}/personas`, { name: 'Store admin', description: 'Runs the catalogue and orders', colour: '#7E57C2' })
  const mvpLabel = await call('post', `${ws}/labels`, { name: 'payments' })
  await call('post', `${ws}/labels`, { name: 'search' })
  await call('post', `${ws}/labels`, { name: 'accessibility' })

  const map = await call('post', `${ws}/maps`, { name: 'Online shop', description: 'Everything a shopper does, from finding a product to getting it.' })
  await call('post', `${ws}/maps`, { name: 'Store admin', description: 'Running the catalogue.' })
  const api = `${ws}/maps/${map.id}`
  mapUrl = `/w/${slug}/maps/${map.id}`

  const mvp = await call('post', `${api}/releases`, { name: 'MVP', targetDate: '2027-03-01' })
  const r2 = await call('post', `${api}/releases`, { name: 'Release 2', targetDate: '2027-06-01' })

  const obj = async (title: string, colour: string) => call('post', `${api}/nodes`, { level: 'objective', title, colour })
  const act = async (title: string, parentId: string) => call('post', `${api}/nodes`, { level: 'activity', title, parentId })
  type S = { title: string; rel: string | null; st: string; est?: number; labels?: string[]; mine?: boolean }
  const steps = async (activityId: string, list: S[]) => {
    const made: Record<string, Made['step']> = {}
    for (const s of list) {
      const { step } = await call('post', `${api}/steps`, { title: s.title, activityId, releaseId: s.rel })
      await call('patch', `${api}/steps/${step.id}`, {
        statusId: status(s.st),
        estimate: s.est ?? null,
        labelIds: s.labels ?? [],
        assigneeId: s.mine ? me.user.id : null,
      })
      made[s.title] = step
    }
    return made
  }

  const find = await obj('Find a product', '#3B82C4')
  await call('patch', `${api}/nodes/${find.id}`, { personaIds: [shopper.id] })
  const search = await act('Search', find.id)
  const browse = await act('Browse categories', find.id)
  const buy = await obj('Buy', '#549334')
  await call('patch', `${api}/nodes/${buy.id}`, {
    personaIds: [shopper.id],
    description: 'Get from a full basket to a paid order with as little typing as we can.',
  })
  const basket = await act('Basket', buy.id)
  const pay = await act('Pay', buy.id)
  const get = await obj('Get it', '#FCB131')
  const track = await act('Track the order', get.id)

  await steps(search.id, [
    { title: 'Search by name', rel: mvp.id, st: 'done', est: 3, labels: [] },
    { title: 'Filter results by price', rel: mvp.id, st: 'doing', est: 2, mine: true },
    { title: 'Suggest as you type', rel: r2.id, st: 'todo', est: 5 },
  ])
  await steps(browse.id, [
    { title: 'Category pages', rel: mvp.id, st: 'done', est: 3 },
    { title: 'Sort by popularity', rel: r2.id, st: 'todo', est: 2 },
  ])
  await steps(basket.id, [
    { title: 'Add to basket', rel: mvp.id, st: 'done', est: 2 },
    { title: 'Change quantities', rel: mvp.id, st: 'doing', est: 1 },
    { title: 'Save for later', rel: null, st: 'todo' },
  ])
  const s4 = await steps(pay.id, [
    { title: 'Pay by card', rel: mvp.id, st: 'blocked', est: 5, labels: [mvpLabel.id], mine: true },
    { title: 'Payment provider account', rel: mvp.id, st: 'doing', est: 2, labels: [mvpLabel.id] },
    { title: 'Pay with a wallet', rel: r2.id, st: 'todo', est: 3, labels: [mvpLabel.id] },
  ])
  const confirm = await steps(track.id, [
    { title: 'Order confirmation email', rel: mvp.id, st: 'todo', est: 2 },
    { title: 'Delivery status page', rel: r2.id, st: 'todo', est: 3 },
  ])
  const card = s4['Pay by card']!
  const account = s4['Payment provider account']!
  await call('post', `${api}/dependencies`, { blockerId: account.id, blockedId: card.id })
  await call('patch', `${api}/steps/${card.id}`, {
    descriptionMd:
      'Take Visa and Mastercard on the checkout page.\n\n**Done when**\n- the card form validates as you type\n- a declined card says why\n- 3-D Secure works',
  })
  const c = await call('post', `${api}/steps/${card.id}/comments`, { bodyMd: 'Blocked until the provider account is approved; they said Friday.' })
  await call('post', `${api}/steps/${card.id}/comments`, { bodyMd: 'Thanks. I will pick it up on Monday.', parentId: c.id })
  await call('post', `${api}/nodes/${pay.id}/comments`, { bodyMd: 'Do we need invoices for business customers in the MVP?' })
  await call('post', `${api}/steps/${card.id}/links`, { url: 'https://wiki.example.com/payments/card-checkout', title: 'Card checkout spec' })
  await call('post', `${api}/steps/${card.id}/links`, { url: 'https://git.example.com/shop/pull/218' })
  const people: Record<string, string> = {}
  for (const [q, role] of [['alice', 'editor'], ['bob', 'commenter']] as const) {
    const [hit] = (await (await page.request.get(`${ws}/directory?q=${q}`)).json()) as { id: string }[]
    const m = (await call('post', `${ws}/members`, { directoryId: hit!.id, role })) as unknown as { userId: string }
    people[q] = m.userId
  }
  await call('patch', `${api}/steps/${account.id}`, { assigneeId: people.alice })
  const email = Object.values(confirm)[0]!
  await call('post', `${api}/dependencies`, { blockerId: card.id, blockedId: email.id })
  await call('post', `${ws}/api-tokens`, { name: 'Release notes script', scope: 'read', expiresInDays: 90 })
  await call('post', `${ws}/webhooks`, { url: 'https://chat.example.com/hooks/oms', events: ['step.create', 'step.update', 'comment.create'] })
  await call('post', `${ws}/invites`, { email: 'sam@example.com', role: 'editor' })
  await call('post', `${ws}/invites`, { email: 'jo@example.com', role: 'commenter' })
})

test('workspaces and maps', async () => {
  await page.goto('/')
  await shot('workspaces')
  await page.goto(`/w/${slug}/maps`)
  await expect(page.getByText('Online shop').first()).toBeVisible()
  await shot('maps')
})

test('the map', async () => {
  await page.goto(mapUrl)
  await expect(page.getByRole('button', { name: 'objective Buy', exact: true })).toBeVisible()
  await shot('map')
  // The rest read better without the minimap over the corner.
  await page.getByRole('button', { name: 'Minimap' }).click()
})

test('a step and its panel', async () => {
  await page.goto(mapUrl)
  await page.getByRole('button', { name: 'SHOP-9 Pay by card', exact: true }).press('Enter')
  const panel = page.getByRole('complementary', { name: 'Step SHOP-9' })
  await expect(panel.getByRole('region', { name: 'Description' })).toContainText('3-D Secure')
  await shot('step-details')
  const attached = panel.getByRole('region', { name: 'Attachments' })
  await attached.scrollIntoViewIfNeeded()
  await expect(attached.getByRole('list', { name: 'Links' }).getByRole('listitem')).toHaveCount(2)
  await shot('step-links', attached)
  await panel.getByRole('tab', { name: /^Comments/ }).click()
  await expect(panel.getByRole('article').first()).toBeVisible()
  await shot('step-comments')
  await panel.getByRole('tab', { name: 'History' }).click()
  await expect(panel.getByRole('list').first()).toBeVisible()
  await shot('step-history', panel)
})

test('dependencies', async () => {
  await page.goto(mapUrl)
  await page.getByRole('button', { name: 'Lines', exact: true }).click()
  await shot('dependencies')
  await page.getByRole('button', { name: 'Lines', exact: true }).click()
})

test('an objective and its panel', async () => {
  await page.goto(mapUrl)
  await page.getByRole('button', { name: 'objective Buy', exact: true }).press('Enter')
  await expect(page.getByRole('complementary', { name: 'Objective Buy' })).toBeVisible()
  await shot('objective-details')
  await page.getByRole('button', { name: 'Actions for activity Pay' }).click()
  await shot('card-menu', page.getByRole('group', { name: 'Actions for activity Pay' }))
  await page.keyboard.press('Escape')
})

test('summary, filter and views', async () => {
  await page.goto(mapUrl)
  await page.getByRole('button', { name: /^3 objectives/ }).click()
  await shot('summary', page.getByRole('group', { name: 'Map summary' }))
  await page.keyboard.press('Escape')
  const bar = page.getByRole('region', { name: 'Filter' })
  await bar.getByRole('button', { name: 'Filter' }).click()
  await bar.getByRole('group', { name: 'Filter by' }).getByLabel('payments').check()
  await expect(bar.getByText(/3 of 13 steps match/)).toBeVisible()
  await shot('filter')
  await page.keyboard.press('Escape')
})

test('roadmap', async () => {
  await page.goto(mapUrl)
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Roadmap' }).click()
  await shot('roadmap')
  await page.getByRole('group', { name: 'View' }).getByRole('button', { name: 'Map', exact: true }).click()
})

test('sharing and the map menu', async () => {
  await page.goto(mapUrl)
  await page.getByRole('button', { name: 'Actions for map Online shop' }).click()
  await shot('map-menu', page.getByRole('group', { name: 'Actions for map Online shop' }))
  await page.getByRole('button', { name: 'Share…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Share this map' })
  await dialog.getByRole('button', { name: 'Make a link' }).click()
  await expect(dialog.getByLabel('New link')).toBeVisible()
  await shot('share', dialog)
})

test('search', async () => {
  await page.goto(mapUrl)
  await page.getByRole('button', { name: 'Search steps' }).click()
  await page.getByRole('combobox', { name: 'Search steps by key or words' }).fill('pay')
  await expect(page.getByRole('dialog', { name: 'Search steps' }).getByRole('option').first()).toBeVisible()
  await shot('search')
  await page.keyboard.press('Escape')
})

test('admin pages', async () => {
  for (const [path, name] of [
    ['members', 'members'],
    ['workflows', 'workflows'],
    ['personas', 'personas'],
    ['labels', 'labels'],
    ['settings', 'settings'],
  ] as const) {
    await page.goto(`/w/${slug}/${path}`)
    await expect(page.getByRole('heading').first()).toBeVisible()
    await page.waitForLoadState('networkidle')
    await shot(name)
  }
  await page.getByRole('region', { name: 'API tokens' }).scrollIntoViewIfNeeded()
  await shot('api-tokens', page.getByRole('region', { name: 'API tokens' }))
  await shot('webhooks', page.getByRole('region', { name: 'Webhooks' }))
})

test('avatars', async () => {
  // The chooser's options come from random seeds; number them instead, so the picture is stable.
  await page.evaluate(() => {
    let n = 0
    crypto.randomUUID = () => `guide-${++n}-0000-0000-0000-000000000000` as `${string}-${string}-${string}-${string}-${string}`
  })
  await page.getByRole('button', { name: /^Account:/ }).click()
  await page.getByRole('button', { name: 'Avatar…' }).click()
  const chooser = page.getByRole('dialog', { name: 'Your avatar' })
  await expect(chooser.locator('.avatar-option img')).toHaveCount(9)
  await shot('avatar-chooser', chooser)
  await page.keyboard.press('Escape')

  await page.goto(mapUrl)
  const buy = page.locator('.map-obj', { hasText: 'Buy' })
  await expect(buy.locator('.persona img')).toBeVisible()
  await shot('persona-chips', buy)
})

test('API docs', async () => {
  await page.goto('/docs/api')
  await expect(page.locator('.swagger-ui .opblock').first()).toBeVisible()
  await shot('api-docs')
})

test('dark theme', async () => {
  await page.evaluate(() => localStorage.setItem('oms-theme', 'oms-dark'))
  await page.goto(mapUrl)
  await expect(page.getByRole('button', { name: 'objective Buy', exact: true })).toBeVisible()
  await shot('map-dark')
  await page.evaluate(() => localStorage.setItem('oms-theme', 'oms-light'))
})
