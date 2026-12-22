import { test, expect } from '@playwright/test'
import { seedSession } from './seededSession'

const SEEDED_ATTEMPT = {
  id: 'attempt-1',
  user_id: 'seed-user-0000-0000-0000-000000000000',
  cert_code: 'clf-c02',
  attempted_at: '2026-12-01T12:00:00.000Z',
  score_percent: 80,
  scaled_score: 820,
  passed: true,
  time_taken_seconds: 1800,
  total_questions: 65,
  correct_answers: 52,
  domain_scores: { '1': 85, '2': 80, '3': 75, '4': 80 },
}

test('failed reset shows alert, reloads history, and clears alert on close', async ({ page }) => {
  let historyGets = 0

  await seedSession(page, {
    rest: async route => {
      const req = route.request()
      if (req.method() === 'DELETE') {
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ message: 'Internal server error' }),
        })
        return
      }
      if (req.method() === 'GET' && req.url().includes('/rest/v1/exam_attempts')) {
        historyGets += 1
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([SEEDED_ATTEMPT]),
        })
        return
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '[]',
      })
    },
  })

  await page.goto('/history')
  await page.getByRole('button', { name: 'Reset progress' }).click()

  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()
  const getsBeforeReset = historyGets

  await dialog.getByRole('button', { name: 'Reset everything' }).click()

  const alert = dialog.getByRole('alert')
  await expect(alert).toBeVisible()
  await expect(alert).toHaveText(
    'Your progress could not be fully reset. Check your connection and try again.',
  )
  await expect(dialog).toBeVisible()
  await expect.poll(() => historyGets).toBeGreaterThan(getsBeforeReset)

  // Closing the modal clears the error alert when reopened.
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  await expect(dialog).toBeHidden()

  await page.getByRole('button', { name: 'Reset progress' }).click()
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole('alert')).toBeHidden()
})

test('scoped reset returns to all certs after success and keeps the filter on failure', async ({ page }) => {
  let failDeletes = true
  let historyGets = 0

  await seedSession(page, {
    rest: async route => {
      const req = route.request()
      if (req.method() === 'DELETE') {
        if (failDeletes) {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Internal server error' }),
          })
          return
        }
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: '[]',
        })
        return
      }
      if (req.method() === 'GET' && req.url().includes('/rest/v1/exam_attempts')) {
        historyGets += 1
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify([
            SEEDED_ATTEMPT,
            {
              ...SEEDED_ATTEMPT,
              id: 'attempt-2',
              cert_code: 'aif-c01',
              attempted_at: '2026-12-02T12:00:00.000Z',
              score_percent: 85,
              scaled_score: 850,
              correct_answers: 55,
              domain_scores: { '1': 85, '2': 85, '3': 85, '4': 85, '5': 85 },
            },
          ]),
        })
        return
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '[]',
      })
    },
  })

  await page.goto('/history')

  const clfChip = page.getByRole('button', { name: 'CLF-C02 (1)' })
  await clfChip.click()
  await expect(clfChip).toHaveAttribute('aria-pressed', 'true')

  await page.getByRole('button', { name: 'Reset progress' }).click()
  const dialog = page.getByRole('dialog')
  await expect(dialog).toBeVisible()

  await dialog.getByRole('button', { name: 'Reset CLF-C02' }).click()
  await expect(dialog.getByRole('alert')).toBeVisible()
  await expect.poll(() => historyGets).toBe(2)
  await expect(clfChip).toHaveAttribute('aria-pressed', 'true')

  failDeletes = false
  await dialog.getByRole('button', { name: 'Reset CLF-C02' }).click()
  await expect(dialog).toBeHidden()

  const allCertsChip = page.getByRole('button', { name: 'All certs (1)' })
  await expect(allCertsChip).toHaveAttribute('aria-pressed', 'true')
  await expect(page.getByRole('button', { name: 'AIF-C01 (1)' })).toBeVisible()
  await expect(page.getByText('Showing 1-1 of 1 attempts')).toBeVisible()
})

test('signed-in user with no exam attempts sees reset progress and can open reset modal', async ({ page }) => {
  await seedSession(page)

  await page.goto('/history')
  await expect(page.getByText('No exam attempts yet. Take your first practice exam!')).toBeVisible()

  const resetButton = page.getByRole('button', { name: 'Reset progress' })
  await expect(resetButton).toBeVisible()
  await resetButton.click()
  await expect(page.getByRole('dialog')).toBeVisible()
})
