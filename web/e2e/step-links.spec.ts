import { expect, test, type Page } from '@playwright/test'

// Runs after shell.spec.ts, which creates the owner. Uses its own workspace.
const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const slug = 'links'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test('links attach to steps and activities, count on the card, open in a new tab, and delete with undo', async ({ page, browser }) => {
  await signIn(page)
  expect((await page.request.post('/api/workspaces', { data: { name: 'Links', slug, keyPrefix: 'LNK' } })).status()).toBe(201)
  const post = async (path: string, data: object) => {
    const r = await page.request.post(path, { data })
    expect(r.ok()).toBe(true)
    return (await r.json()) as { id: string; url: string; step: { id: string; key: string } }
  }
  const map = await post(`/api/workspaces/${slug}/maps`, { name: 'Checkout' })
  const api = `/api/workspaces/${slug}/maps/${map.id}`
  const obj = await post(`${api}/nodes`, { level: 'objective', title: 'Buy' })
  const act = await post(`${api}/nodes`, { level: 'activity', title: 'Pay', parentId: obj.id })
  const { step } = await post(`${api}/steps`, { title: 'Card form', activityId: act.id, releaseId: null })
  const mapUrl = `/w/${slug}/maps/${map.id}`

  // A second browser watches the same map.
  const other = await (await browser.newContext()).newPage()
  await signIn(other)
  await other.goto(mapUrl)
  const otherCard = other.locator(`[data-step="${step.id}"]`)
  await expect(otherCard).toBeVisible()

  await page.goto(mapUrl)
  const card = page.locator(`[data-step="${step.id}"]`)
  await card.getByRole('button', { name: `${step.key} Card form`, exact: true }).press('Enter')
  const section = page.getByRole('region', { name: 'Attachments' })

  // A bad address is refused with the server's message; Cancel closes the form.
  await section.getByRole('button', { name: '+ Add link' }).click()
  const form = section.getByRole('form', { name: 'Add link' })
  await form.getByRole('textbox', { name: 'Link address' }).fill('javascript:alert(1)')
  await form.getByRole('button', { name: 'Add link' }).click()
  await expect(form.getByRole('alert')).toHaveText('a link must be a full http:// or https:// address')
  await form.getByRole('button', { name: 'Cancel' }).click()
  await expect(form).toHaveCount(0)

  // Add one with a title and one without; the card counts them, here and in the other browser.
  await section.getByRole('button', { name: '+ Add link' }).click()
  await form.getByRole('textbox', { name: 'Link address' }).fill('https://www.example.com/payments/spec')
  await form.getByRole('textbox', { name: 'Link title' }).fill('Payments spec')
  await form.getByRole('textbox', { name: 'Link title' }).press('Enter')
  await expect(form).toHaveCount(0)
  await section.getByRole('button', { name: '+ Add link' }).click()
  await form.getByRole('textbox', { name: 'Link address' }).fill('https://git.example.com/shop/pull/42')
  await form.getByRole('button', { name: 'Add link' }).click()

  const links = section.getByRole('list', { name: 'Links' })
  await expect(links.getByRole('listitem')).toHaveCount(2)
  const spec = links.getByRole('link', { name: 'Payments spec' })
  await expect(spec).toHaveAttribute('href', 'https://www.example.com/payments/spec')
  await expect(spec).toHaveAttribute('target', '_blank')
  await expect(spec).toHaveAttribute('rel', 'noopener noreferrer')
  await expect(links).toContainText('example.com · Olive Owner · just now')
  await expect(links.getByRole('link', { name: 'https://git.example.com/shop/pull/42' })).toBeVisible()
  await expect(section.getByRole('heading', { name: 'Attachments (2)' })).toBeVisible()
  await expect(card.locator('.comment-count', { hasText: '2' })).toHaveAttribute('title', '2 links')
  await expect(otherCard.locator('.comment-count', { hasText: '2' })).toBeVisible()

  // Deleting offers Undo; the other browser's open panel follows.
  await otherCard.getByRole('button', { name: `${step.key} Card form`, exact: true }).press('Enter')
  const otherLinks = other.getByRole('region', { name: 'Attachments' }).getByRole('list', { name: 'Links' })
  await expect(otherLinks.getByRole('listitem')).toHaveCount(2)
  await links.getByRole('button', { name: 'Delete https://git.example.com/shop/pull/42' }).click()
  await expect(links.getByRole('listitem')).toHaveCount(1)
  await expect(otherLinks.getByRole('listitem')).toHaveCount(1)
  await page.getByRole('button', { name: 'Undo' }).click()
  await expect(links.getByRole('listitem')).toHaveCount(2)
  await expect(otherLinks.getByRole('listitem')).toHaveCount(2)

  // The step's history names the links.
  await page.getByRole('tab', { name: 'History' }).click()
  await expect(page.getByText(`added the link “Payments spec” to ${step.key}`)).toBeVisible()
  await expect(page.getByText(`removed the link “https://git.example.com/shop/pull/42” from ${step.key}`)).toBeVisible()

  // An activity takes links too, counted on its card.
  await page.getByRole('button', { name: 'activity Pay', exact: true }).press('Enter')
  const actPanel = page.getByRole('complementary', { name: 'Activity Pay' })
  await actPanel.getByRole('button', { name: '+ Add link' }).click()
  await actPanel.getByRole('textbox', { name: 'Link address' }).fill('https://design.example.com/checkout')
  await actPanel.getByRole('textbox', { name: 'Link title' }).fill('Checkout flows')
  await actPanel.getByRole('button', { name: 'Add link' }).click()
  await expect(actPanel.getByRole('link', { name: 'Checkout flows' })).toBeVisible()
  await expect(page.getByRole('button', { name: '1 link on activity Pay' })).toBeVisible()

  // Through a share link, with no session, the links show without who added them and can't be deleted.
  const share = await post(`${api}/share-links`, {})
  const anon = await (await browser.newContext()).newPage()
  await anon.goto(new URL(share.url).pathname)
  await anon.locator(`[data-step="${step.id}"]`).getByRole('button', { name: `${step.key} Card form`, exact: true }).click()
  const shared = anon.getByRole('region', { name: 'Attachments' }).getByRole('list', { name: 'Links' })
  await expect(shared.getByRole('listitem')).toHaveCount(2)
  await expect(shared.getByRole('link', { name: 'Payments spec' })).toBeVisible()
  await expect(shared).not.toContainText('Olive Owner')
  await expect(shared.getByRole('button', { name: /^Delete/ })).toHaveCount(0)
  await expect(anon.getByRole('button', { name: '+ Add link' })).toHaveCount(0)
})
