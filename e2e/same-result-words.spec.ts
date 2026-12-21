import { test, expect, type Page } from '@playwright/test'
import { getPublicCerts, type Certification } from '../src/data/certifications'
import { scoreRange } from '../src/lib/scoring'
import { seedSession } from './seededSession'

// One result, one set of words: the same numbers must read the same for every
// public exam. Only the exam's own name and size may differ.

test.use({ reducedMotion: 'reduce' })

const certs = getPublicCerts()

const attempt = (cert: Certification, passed: boolean) => ({
  id: `${cert.code}-${passed}`,
  cert_code: cert.code,
  attempted_at: '2026-12-01T12:00:00.000Z',
  // An older AZ-900 row can hold the share of points here. No page shows it.
  score_percent: 99,
  scaled_score: passed ? 700 : 699,
  passed,
  time_taken_seconds: 1800,
  total_questions: 36,
  correct_answers: passed ? 25 : 4,
  domain_scores: {},
})

async function seedResults(page: Page): Promise<void> {
  await seedSession(page, {
    rest: route => {
      const url = new URL(route.request().url())
      let body: unknown = []
      if (url.pathname.endsWith('/exam_attempts')) {
        const code = url.searchParams.get('cert_code')?.replace('eq.', '')
        body = certs.filter(c => !code || c.code === code).flatMap(c => [attempt(c, true), attempt(c, false)])
      } else if (url.pathname.endsWith('/get_public_exam_stats')) {
        body = {
          cert_stats: certs.map(c => ({
            cert_code: c.code, total_attempts: 10, total_passes: 6, avg_score: 800, avg_time_minutes: 30,
            fastest_pass_seconds: 900, domain_stats: [], recent_passes: [{ scaled_score: 900, passed_at: '2026-12-01T12:00:00.000Z' }],
          })),
        }
      }
      return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) })
    },
  })
}

/** Every exam gives the text of the first one, once its own name and size are out. */
function expectSame(texts: string[]): void {
  const plain = texts.map((text, i) => {
    const { name, shortName } = certs[i]
    return text.replaceAll(name, 'NAME').replaceAll(shortName, 'EXAM').replace(/\d+ questions · \d+ min/, 'SIZE').replace(/\s+/g, ' ').trim()
  })
  for (const [i, text] of plain.entries()) expect(text, certs[i].code).toBe(plain[0])
}

test('history, dashboard and community stats use the same words for every exam', async ({ page }) => {
  expect(certs.length).toBeGreaterThan(1)
  await seedResults(page)

  await page.goto('/history')
  const history: string[] = []
  for (const cert of certs) {
    await page.getByRole('button', { name: `${cert.shortName} (2)` }).click()
    await expect(page.getByRole('button', { name: 'Passed (1)', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Failed (1)', exact: true })).toBeVisible()
    const results = page.locator('main h2').filter({ hasText: /./ }).locator('xpath=../..')
    await expect(results).toHaveCount(2)
    history.push((await results.allInnerTexts()).join(' '))
  }
  expect(history[0]).toContain('25/36 correct (69%)')
  expect(history[0]).toContain('4/36 correct (11%)')
  expectSame(history)

  const dashboards: string[] = []
  for (const cert of certs) {
    await page.goto(`/${cert.provider}/${cert.code}`)
    const attempts = page.locator('main a[href="/history"]').filter({ hasText: '/1000' })
    await expect(attempts).toHaveCount(2)
    const mock = page.getByText(/^\d+ questions · \d+ min · /)
    dashboards.push([await mock.innerText(), ...await attempts.allInnerTexts()].join(' '))
  }
  expect(dashboards[0]).toContain('pass 700/1000')
  expect(dashboards[0]).toContain('69%')
  expect(dashboards[0]).toContain('11%')
  expectSame(dashboards)

  await page.goto('/stats')
  const stats: string[] = []
  for (const cert of certs) {
    const card = page.locator('main div').filter({ has: page.getByRole('heading', { name: cert.shortName, exact: true }) }).filter({ hasText: 'Recent passes' }).last()
    await expect(card).toContainText('Pass rate')
    stats.push(await card.innerText())
  }
  expectSame(stats)
})

test('the result page of a mock exam has the same banner and figures for every exam', async ({ page }) => {
  test.setTimeout(90_000)
  const results: string[] = []
  for (const cert of certs) {
    await page.goto(`/${cert.provider}/${cert.code}/practice-exam`)
    await page.getByRole('button', { name: 'Start exam', exact: true }).click()
    await page.waitForFunction(() => document.body.dataset.examActive === 'true', { timeout: 25000 })
    await page.getByRole('button', { name: 'Submit exam' }).first().click()
    if (cert.incompleteWarning) await page.getByRole('button', { name: 'Go on to submit' }).click()
    await page.getByRole('button', { name: 'Submit for grading' }).click()
    const banner = page.getByRole('status').filter({ hasText: '/1000' })
    await expect(banner).toContainText('0% correct')
    // The score counts up; wait for its end.
    await expect(banner).toContainText(new RegExp(`(^|\\D)${scoreRange(cert)[0]}\\s*/1000`))
    const figures = page.getByText('Pass mark', { exact: true }).locator('xpath=../..')
    // No percent here: half right answers score points with 0% correct.
    await expect(page.getByText(`Scores range from ${scoreRange(cert)[0]} (nothing correct) to 1000 (everything correct). You need ${cert.passingScore}+ to pass.`)).toBeVisible()
    results.push(`${(await banner.innerText()).replace(/\d+\s*\/1000/, 'LOWEST/1000')} ${await figures.innerText()}`)
  }
  expect(results[0]).toContain('FAILED')
  expectSame(results)
})
