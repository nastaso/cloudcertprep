import { test, expect } from '@playwright/test'
import { DROPDOWN, MATCHING, YESNO, routeAz900Bank } from './az900Fixture'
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

const SEEDED_ATTEMPT_QUESTION = {
  question_id: 'q004',
  user_answer: 'B',
  is_correct: true,
  was_flagged: false,
  domain_id: 1,
}

test('failed details load shows alert, and reopening the exam tries again', async ({ page }) => {
  let detailsGets = 0
  let failDetails = true

  await seedSession(page, {
    rest: async route => {
      const req = route.request()
      if (req.method() === 'GET' && req.url().includes('/rest/v1/attempt_questions')) {
        detailsGets += 1
        if (failDetails) {
          await route.fulfill({
            status: 500,
            contentType: 'application/json',
            body: JSON.stringify({ message: 'Internal server error' }),
          })
        } else {
          await route.fulfill({
            status: 200,
            contentType: 'application/json',
            body: JSON.stringify([SEEDED_ATTEMPT_QUESTION]),
          })
        }
        return
      }
      if (req.method() === 'GET' && req.url().includes('/rest/v1/exam_attempts')) {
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
  const viewDetails = page.getByRole('button', { name: 'View details' })
  await viewDetails.click()

  const details = page.locator(`#attempt-details-${SEEDED_ATTEMPT.id}`)
  const alert = details.getByRole('alert')
  await expect(alert).toBeVisible()
  await expect(alert).toHaveText(
    'We could not load the questions of this exam. Close it and open it again.',
  )
  expect(detailsGets).toBe(1)

  // Closing the exam and opening it again tries once more and works.
  failDetails = false
  await viewDetails.click()
  await expect(details).toBeHidden()

  await viewDetails.click()
  await expect(details.getByRole('button', { name: 'Question 1: correct' })).toBeVisible()
  await expect(details.getByRole('alert')).toBeHidden()
  expect(detailsGets).toBe(2)
})

test('a saved AZ-900 exam speaks of points, the 700 benchmark and skill areas, a CLF exam beside it still of passed', async ({ page }) => {
  await routeAz900Bank(page)
  const az = {
    ...SEEDED_ATTEMPT, id: 'attempt-az', cert_code: 'az-900', scaled_score: 614, score_percent: 57.14, passed: false,
    total_questions: 3, correct_answers: 1, domain_scores: { '1': 33, '2': 0, '3': 100 },
  }
  const answers = [
    { question_id: YESNO.id, user_answer: '1:Y,2:Y,3:N', is_correct: false, was_flagged: false, domain_id: 1 },
    { question_id: DROPDOWN.id, user_answer: 'B', is_correct: false, was_flagged: false, domain_id: 2 },
    { question_id: MATCHING.id, user_answer: 'A:1,B:1,C:2', is_correct: true, was_flagged: false, domain_id: 3 },
  ]
  await seedSession(page, {
    rest: route => {
      const url = route.request().url()
      const attempts = url.includes('cert_code=eq.az-900') ? [az] : [SEEDED_ATTEMPT, az]
      const rows = url.includes('/exam_attempts') ? attempts : url.includes('/attempt_questions') ? answers : []
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(rows) })
    },
  })

  await page.goto('/history')
  await expect(page.getByRole('heading', { name: 'Passed', exact: true })).toBeVisible()
  await expect(page.getByText('52/65 correct (80%)')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Passed or benchmark reached (1)' })).toBeVisible()
  await page.getByRole('button', { name: 'AZ-900 (1)' }).click()
  await expect(page.getByRole('heading', { name: 'Below 700', exact: true })).toBeVisible()
  await expect(page.getByText('1/3 fully right · 57% of points')).toBeVisible()
  await expect(page.getByText('Skill area breakdown')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Below benchmark (1)' })).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/passed|failed|domain/i)

  await page.getByRole('button', { name: 'View details' }).click()
  await expect(page.getByRole('button', { name: 'All Skill areas' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Partly right (1)' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Incorrect (1)' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Question 1: partly right' })).toBeVisible()
  await expect(page.getByText('PARTLY RIGHT', { exact: true })).toBeVisible()

  await page.goto('/azure/az-900')
  await expect(page.getByRole('heading', { name: 'Recent attempts' })).toBeVisible()
  const dashboard = page.locator('main .cc-auth-in')
  await expect(dashboard).toContainText('Below 700')
  await expect(dashboard).toContainText('Skill area mastery')
  await expect(dashboard).toContainText('36 questions · 45 min · benchmark 700')
  await expect(dashboard).not.toContainText(/\b(pass|passed|fail|failed|domain|real exam)\b/i)
})
