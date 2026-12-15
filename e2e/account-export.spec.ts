import { readFileSync } from 'node:fs'
import { test, expect } from '@playwright/test'
import { seedSession } from './seededSession'

test('data export orders every paginated table by id and downloads all pages', async ({ page }) => {
  const seenUrls: Record<string, string[]> = {
    exam_attempts: [],
    domain_progress: [],
    attempt_questions: [],
  }

  await seedSession(page, {
    rest: async route => {
      const url = route.request().url()
      const parsed = new URL(url)
      const table = parsed.pathname.split('/rest/v1/')[1]?.split('/')[0] ?? ''

      if (table in seenUrls) {
        seenUrls[table].push(url)
      }

      if (table === 'attempt_questions') {
        if (parsed.searchParams.get('offset') === '0') {
          const rows = Array.from({ length: 1000 }, (_, i) => ({
            id: `aq-${i + 1}`,
            question_id: `q-${i + 1}`,
          }))
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(rows),
          })
          return
        }
        if (parsed.searchParams.get('offset') === '1000') {
          const rows = Array.from({ length: 5 }, (_, i) => ({
            id: `aq-${1000 + i + 1}`,
            question_id: `q-${1000 + i + 1}`,
          }))
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify(rows),
          })
          return
        }
      }

      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '[]',
      })
    },
  })

  await page.goto('/account')

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Download my data (JSON)' }).click(),
  ])

  await expect(page.getByText('Your data has been downloaded.')).toBeVisible()

  expect(seenUrls.exam_attempts.length).toBeGreaterThanOrEqual(1)
  expect(seenUrls.domain_progress.length).toBeGreaterThanOrEqual(1)
  expect(seenUrls.attempt_questions.length).toBe(2)

  for (const table of ['exam_attempts', 'domain_progress', 'attempt_questions'] as const) {
    for (const url of seenUrls[table]) {
      expect(url).toContain('order=id.asc')
    }
  }

  const downloadPath = await download.path()
  expect(downloadPath).toBeTruthy()
  const payload = JSON.parse(readFileSync(downloadPath!, 'utf8')) as {
    attempt_questions: unknown[]
  }
  expect(payload.attempt_questions).toHaveLength(1005)
})
