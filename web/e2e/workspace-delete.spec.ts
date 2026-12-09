import { expect, test, type Page } from '@playwright/test'

// Runs after shell.spec.ts, which creates the owner. Uses its own workspace.
const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const slug = 'doomed'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test('an owner deletes a workspace by typing its name', async ({ page }) => {
  await signIn(page)
  expect((await page.request.post('/api/workspaces', { data: { name: 'Doomed', slug, keyPrefix: 'DMD' } })).status()).toBe(201)
  const map = await page.request.post(`/api/workspaces/${slug}/maps`, { data: { name: 'Checkout' } })
  expect(map.status()).toBe(201)
  await page.goto(`/w/${slug}/settings`)

  const section = page.getByRole('region', { name: 'Delete workspace' })
  const confirm = section.getByLabel('Type Doomed to confirm')
  const remove = section.getByRole('button', { name: 'Delete workspace' })
  await expect(section).toContainText("It can't be undone.")

  // Only the exact name unlocks the button.
  await expect(remove).toBeDisabled()
  await confirm.fill('doomed')
  await expect(remove).toBeDisabled()
  await confirm.fill('Doomed')
  await remove.click()

  await expect(page).toHaveURL(/\/$/)
  await expect(page.getByRole('link', { name: 'Doomed' })).toHaveCount(0)
  expect((await page.request.get(`/api/workspaces/${slug}`)).status()).toBe(404)
})
