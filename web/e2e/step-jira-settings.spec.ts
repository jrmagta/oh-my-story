import { expect, test, type Page } from '@playwright/test'

// Runs after shell.spec.ts, which creates the owner. Uses its own workspace.
// The fake Jira (cmd/fake-jira) listens on 127.0.0.1:18090 and accepts one token.
const owner = { email: 'owner@example.com', password: 'owner-password-123' }
const slug = 'jira'
const jiraUrl = 'http://127.0.0.1:18090'
const fakeToken = 'fake-jira-pat'

async function signIn(page: Page) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(owner.email)
  await page.getByLabel('Password').fill(owner.password)
  await page.getByRole('button', { name: 'Sign in', exact: true }).click()
  await expect(page).not.toHaveURL(/\/login/)
}

test('an admin connects the workspace to Jira, tests it, overrides a field and disconnects', async ({ page }) => {
  await signIn(page)
  expect((await page.request.post('/api/workspaces', { data: { name: 'Jira', slug, keyPrefix: 'JRA' } })).status()).toBe(201)
  await page.goto(`/w/${slug}/settings`)

  const section = page.getByRole('region', { name: 'Jira', exact: true })
  const form = section.getByRole('form', { name: 'Jira connection' })
  const url = form.getByRole('textbox', { name: 'Jira URL' })
  const token = form.getByLabel('Personal access token')
  const status = section.getByRole('region', { name: 'Jira connection status' })

  // A wrong token is saved with Jira's refusal, so it can be fixed.
  await url.fill(jiraUrl)
  await token.fill('not-the-token')
  await form.getByRole('button', { name: 'Connect' }).click()
  await expect(status).toContainText('Not connected')
  await expect(status).toContainText('Jira refused the token (401)')

  // The right token connects: version, service account, fields and issue types.
  await token.fill(fakeToken)
  await form.getByRole('button', { name: 'Save and test' }).click()
  await expect(status).toContainText('Connected to Fake Jira (10.3.26) as Oh My Story Sync (svc-oms@example.com)')
  await expect(status).toContainText('customfield_10102')
  await expect(status).toContainText('customfield_10200')
  await expect(status).toContainText('Initiative ✓ · Epic ✓')
  await expect(token).toHaveValue('')

  // After a reload the token isn't shown, and Test connection uses the saved one.
  await page.reload()
  await expect(token).toHaveValue('')
  await expect(token).toHaveAttribute('placeholder', 'Saved. Enter a new one to replace it.')
  await expect(url).toHaveValue(jiraUrl)
  await status.getByRole('button', { name: 'Test connection' }).click()
  await expect(status).toContainText('Tested just now')
  await expect(status).toContainText('Connected to Fake Jira')

  // An override replaces a field found automatically.
  await form.getByText('Field overrides').click()
  await form.getByRole('textbox', { name: 'Story Points field id' }).fill('customfield_10300')
  await form.getByRole('button', { name: 'Save and test' }).click()
  await expect(status).toContainText('customfield_10300 "Team" · override')

  // Another URL needs the token again.
  await url.fill('http://localhost:18090')
  await expect(form.getByRole('button', { name: 'Save and test' })).toBeDisabled()
  await url.fill(jiraUrl)

  // Disconnecting forgets it.
  await status.getByRole('button', { name: 'Disconnect Jira' }).click()
  await status.getByRole('button', { name: 'Confirm disconnect: Jira' }).click()
  await expect(status).toHaveCount(0)
  await expect(form.getByRole('button', { name: 'Connect' })).toBeVisible()
  await expect(url).toHaveValue('')
})
