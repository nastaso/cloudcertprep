import { test, expect, type Route } from '@playwright/test'
import { seedSession } from './seededSession'
import { getCertDomainSlug, getExamStaticPaths, type Certification } from '../src/data/certifications'
import {
  AZ900_EXAM_URL,
  AZ900_PRACTICE_URL,
  DROPDOWN,
  MATCHING,
  YESNO,
  currentKind,
  routeAz900Bank,
  startAz900Exam,
} from './az900Fixture'

/**
 * Chrome's Google Translate replaces text nodes with nested <font> elements.
 * React can otherwise retain a stale reference to the original text node when
 * a component later swaps a conditional label.
 */
async function emulateGoogleTranslate(page: import('@playwright/test').Page): Promise<void> {
  await page.locator('body').evaluate(() => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
    const textNodes: Text[] = []

    while (walker.nextNode()) {
      const node = walker.currentNode
      if (node.nodeValue?.trim()) textNodes.push(node as Text)
    }

    for (const textNode of textNodes) {
      const outerFont = document.createElement('font')
      const innerFont = document.createElement('font')
      innerFont.textContent = textNode.nodeValue
      outerFont.append(innerFont)
      textNode.parentNode?.replaceChild(outerFont, textNode)
    }
  })
}

/**
 * Wait until every Astro island on the page has hydrated (Astro drops the `ssr`
 * attribute then). Mutating the DOM before an island hydrates makes React report
 * a hydration mismatch (#418) instead of exercising the post-hydration update,
 * and `client:idle` islands hydrate in no fixed order, so wait for all of them.
 */
async function waitForAllIslands(page: import('@playwright/test').Page): Promise<void> {
  await expect(page.locator('astro-island[ssr]')).toHaveCount(0, { timeout: 15000 })
}

/**
 * PR-2: localStorage crash safety + stuck dashboard error state.
 * Runs in CI with the seeded-session fixture (no real backend / Turnstile).
 * Source: EDGE-CASE-FINDINGS-2026-06-28.md, surfaces 3 + 7.
 */

// ---------------------------------------------------------------------------
// Storage crash safety: theme toggle with localStorage blocked
// ---------------------------------------------------------------------------

test('footer theme toggle survives Google Translate DOM changes', async ({ page }) => {
  const pageErrors: Error[] = []
  page.on('pageerror', error => pageErrors.push(error))

  await page.goto('/')

  const toggle = page.getByRole('button', { name: 'Switch to dark mode' })
  await expect(toggle).toBeVisible({ timeout: 15000 })
  await waitForAllIslands(page)
  await emulateGoogleTranslate(page)

  await toggle.click()

  await expect(page.getByRole('button', { name: 'Switch to light mode' })).toBeVisible()
  expect(pageErrors).toEqual([])
})

test('practice exam starts and advances after Google Translate DOM changes', async ({ page }) => {
  await page.goto('/aws/clf-c02/practice-exam')

  const startExam = page.getByRole('button', { name: 'Start exam' })
  await expect(startExam).toBeVisible({ timeout: 15000 })
  await waitForAllIslands(page)

  // Starting the exam swaps the button label for its loading state. Without a
  // stable label wrapper, React tries to remove the text node that Translate
  // already replaced and the app ErrorBoundary takes over.
  await emulateGoogleTranslate(page)
  await startExam.click()
  await expect(page.getByText('Question 1 of 65', { exact: true })).toBeVisible({ timeout: 15000 })

  // Translate also processes the freshly-rendered question and answer text.
  // Moving to the next question must replace those values rather than leaving
  // the previous question visible inside nested <font> elements.
  // Questions are drawn at random, so compare against whatever Question 1 was
  // instead of a fixed stem.
  const stem = page.locator('h2.cc-question-stem')
  const firstStem = (await stem.innerText()).trim()
  await emulateGoogleTranslate(page)
  await page.getByRole('button', { name: 'Next' }).click()

  await expect(page.getByText('Question 2 of 65', { exact: true })).toBeVisible()
  await expect(stem).not.toContainText(firstStem)
  await expect(page.getByText(/something went wrong/i)).toHaveCount(0)
})

test('AZ-900 formats (yes/no, dropdown, reusable matching, points, benchmark) survive Google Translate DOM changes', async ({ page }) => {
  const pageErrors: Error[] = []
  page.on('pageerror', error => pageErrors.push(error))
  await routeAz900Bank(page)

  await page.goto(AZ900_EXAM_URL)
  await expect(page.getByRole('button', { name: 'Start exam' })).toBeVisible({ timeout: 15000 })
  await waitForAllIslands(page)
  await startAz900Exam(page)

  const warning = page.getByRole('dialog', { name: 'Incomplete question' })
  const stem = page.locator('h2.cc-question-stem')
  for (let i = 0; i < 3; i++) {
    await expect(page.getByText(`Question ${i + 1} of 3`, { exact: true })).toBeVisible()
    const kind = await currentKind(page)
    const stemBefore = (await stem.innerText()).trim()
    // Translate the freshly rendered question, then change every text that
    // follows an answer: the yes/no progress line, the flag label, the selects.
    await emulateGoogleTranslate(page)
    if (kind === 'yesno') {
      await expect(page.getByText('Answer all 3 statements', { exact: true })).toBeVisible()
      await page.getByRole('radiogroup', { name: YESNO.statements[0] }).getByRole('radio', { name: 'Yes' }).check()
      await expect(page.getByText('1/3 answered', { exact: true })).toBeVisible()
      await emulateGoogleTranslate(page)
      await page.getByRole('radiogroup', { name: YESNO.statements[1] }).getByRole('radio', { name: 'No' }).check()
      await expect(page.getByText('2/3 answered', { exact: true })).toBeVisible()
    } else if (kind === 'dropdown') {
      const select = page.getByRole('combobox', { name: 'Choose the word or phrase for the blank' })
      await select.selectOption({ label: 'Azure Policy' })
      await emulateGoogleTranslate(page)
      await select.selectOption({ label: 'Azure Advisor' })
    } else {
      await page.getByRole('combobox', { name: `Match for: ${MATCHING.options.A}` }).selectOption({ label: 'Azure Files' })
      await emulateGoogleTranslate(page)
      await page.getByRole('combobox', { name: `Match for: ${MATCHING.options.B}` }).selectOption({ label: 'Azure Files' })
    }
    await page.getByRole('button', { name: 'Flag for review', exact: true }).click()
    await expect(page.getByRole('button', { name: 'Flagged for review', exact: true })).toBeVisible()

    // Part answered or not, Next and the last Submit open the incomplete
    // warning on the yes/no and matching questions (translated, then left).
    if (i < 2) await page.getByRole('button', { name: 'Next', exact: true }).click()
    else await page.getByRole('button', { name: 'Submit exam' }).last().click()
    if (kind !== 'dropdown') {
      await expect(warning).toBeVisible()
      await emulateGoogleTranslate(page)
      await warning.getByRole('button', { name: i < 2 ? 'Go to next question' : 'Go on to submit' }).click()
    }
    if (i < 2) await expect(stem).not.toContainText(stemBefore)
  }

  const summary = page.getByRole('dialog', { name: 'Ready to submit?' })
  await expect(summary).toBeVisible()
  await emulateGoogleTranslate(page)
  await summary.getByRole('button', { name: 'Submit for grading' }).click()

  // Results: the benchmark badge, the points tile and the score explainer.
  await expect(page.getByText('BELOW 700', { exact: true })).toBeVisible({ timeout: 15000 })
  await emulateGoogleTranslate(page)
  await page.getByRole('button', { name: 'Review questions' }).click()

  // Review: switching questions swaps the yes/no result table, the points
  // label and the Learn link under translated text.
  const explanations = [YESNO.explanation, DROPDOWN.explanation, MATCHING.explanation]
  for (let i = 0; i < 3; i++) {
    await emulateGoogleTranslate(page)
    await page.getByRole('button', { name: new RegExp(`^Question ${i + 1}: `) }).click()
    await expect(page.getByRole('link', { name: 'Learn more at Microsoft' })).toBeVisible()
    await expect(page.getByText(/^\d of \d points?$/)).toBeVisible()
    const shown = []
    for (const text of explanations) shown.push(await page.getByText(text).count())
    expect(shown.reduce((a, b) => a + b, 0), 'exactly one explanation, the current question').toBe(1)
  }

  await expect(page.getByText(/something went wrong/i)).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('AZ-900 review: two matching questions in a row keep their own answer and number after Google Translate', async ({ page }) => {
  const pageErrors: Error[] = []
  page.on('pageerror', error => pageErrors.push(error))

  // Two matching questions with different keys, so a stale text node in the
  // "Correct: ..." line or in the "Question N of M" header cannot hide.
  const second = {
    ...MATCHING,
    id: 'az-e2e-matching-2',
    question: 'Match each task to the Azure service that does it.',
    options: { A: 'Send messages between app parts', B: 'Store unstructured files', C: 'Share a folder over SMB', D: '' },
    correctMatches: { A: '3', B: '2', C: '1' },
  }
  const questions = [MATCHING, second]
  await page.route(/\/_astro\/domain(\d)\.[^/]*\.js(\?|$)/, async (route: Route) => {
    const response = await route.fetch()
    const body = await response.text()
    if (!body.includes('"az-q')) {
      await route.fulfill({ response, body })
      return
    }
    const domain = /\/domain(\d)\./.exec(route.request().url())![1]
    await route.fulfill({
      response,
      contentType: 'text/javascript',
      body: `export default ${JSON.stringify(domain === '3' ? questions : [])};`,
    })
  })

  await page.goto(AZ900_EXAM_URL)
  await expect(page.getByRole('button', { name: 'Start exam' })).toBeVisible({ timeout: 15000 })
  await waitForAllIslands(page)
  await page.getByRole('button', { name: 'Start exam', exact: true }).click()
  await page.waitForFunction(() => document.body.dataset.examActive === 'true', { timeout: 25000 })
  await expect(page.getByText('Question 1 of 2', { exact: true })).toBeVisible()

  // Leave both unanswered: every row then shows its "Correct: ..." line.
  const warning = page.getByRole('dialog', { name: 'Incomplete question' })
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Go to next question' }).click()
  await expect(page.getByText('Question 2 of 2', { exact: true })).toBeVisible()
  await page.getByRole('button', { name: 'Submit exam' }).last().click()
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Go on to submit' }).click()
  const summary = page.getByRole('dialog', { name: 'Ready to submit?' })
  await expect(summary).toBeVisible()
  await summary.getByRole('button', { name: 'Submit for grading' }).click()
  await expect(page.getByRole('button', { name: 'Review questions' })).toBeVisible({ timeout: 15000 })
  await page.getByRole('button', { name: 'Review questions' }).click()

  // The draw order is random, so tell the questions apart by their stem.
  // The draw order is random and the rows may be shuffled, so tell the
  // questions apart by their stem and pair each row with its own key by text.
  const seen: string[] = []
  for (let step = 0; step < 4; step++) {
    // Walk 1 -> 2 -> 1 -> 2 so each question is shown right after the other.
    const number = (step % 2) + 1
    await emulateGoogleTranslate(page)
    await page.getByRole('button', { name: new RegExp(`^Question ${number}: `) }).click()
    await expect(page.getByText(`Question ${number} of 2`, { exact: true })).toBeVisible()
    const shown = await page.getByText(/^Match each (requirement|task) to the Azure/).first().innerText().then(t => (t.includes('requirement') ? MATCHING : second))
    seen.push(shown.id)
    // Its own key per row, not the key of the question shown before it.
    // Translate wraps each text node in <font>, so match the row element.
    await expect(page.locator('span.block.text-success').filter({ hasText: 'Correct:' })).toHaveCount(3)
    for (const [key, text] of Object.entries(shown.options)) {
      if (!text) continue
      const row = page.locator('div.rounded-xl').filter({ has: page.getByText(text, { exact: true }) })
      await expect(row.locator('span.block.text-success')).toHaveText(`Correct: ${shown.targets[shown.correctMatches[key as 'A' | 'B' | 'C'] as '1' | '2' | '3']}`)
    }
  }
  expect(new Set(seen).size, 'both questions were shown').toBe(2)

  await expect(page.getByText(/something went wrong/i)).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('AZ-900 domain practice feedback (yes/no result, points, Learn link) survives Google Translate DOM changes', async ({ page }) => {
  const pageErrors: Error[] = []
  page.on('pageerror', error => pageErrors.push(error))
  await routeAz900Bank(page)

  await page.goto(AZ900_PRACTICE_URL)
  const domain1 = page.getByRole('button', { name: /^Practice Cloud Concepts: / })
  await expect(domain1).toBeVisible({ timeout: 15000 })
  await waitForAllIslands(page)
  await domain1.click()
  await page.getByRole('button', { name: 'Start practice', exact: true }).click()
  await page.waitForFunction(() => document.body.dataset.practiceActive === 'true', { timeout: 25000 })

  await emulateGoogleTranslate(page)
  for (const [i, statement] of YESNO.statements.entries()) {
    await page.getByRole('radiogroup', { name: statement }).getByRole('radio', { name: i === 2 ? 'No' : 'Yes' }).check()
  }
  await expect(page.getByText('3/3 answered', { exact: true })).toBeVisible()
  await emulateGoogleTranslate(page)
  await page.getByRole('button', { name: 'Submit answer' }).click()

  // Row 2 and row 3 wrong: 1 of 3 points, partly right, the key per row.
  await expect(page.getByText('1 of 3 points', { exact: true })).toBeVisible()
  await expect(page.getByText('Partly right', { exact: true })).toBeVisible()
  await expect(page.getByText('Correct: No', { exact: true })).toBeVisible()
  await expect(page.getByRole('link', { name: 'Learn more at Microsoft' })).toHaveAttribute('href', YESNO.learnUrl)

  await emulateGoogleTranslate(page)
  await page.getByRole('button', { name: /Finish session|Next question/ }).click()
  await expect(page.getByText(/something went wrong/i)).toHaveCount(0)
  expect(pageErrors).toEqual([])
})

test('useTheme: theme toggles without crashing when localStorage is blocked', async ({ page }) => {
  // Proxy localStorage so setItem throws a SecurityError (storage-blocked browser).
  await page.addInitScript(() => {
    const orig = window.localStorage
    const proxy = new Proxy(orig, {
      get(target, prop) {
        if (prop === 'setItem') {
          return () => { throw new DOMException('SecurityError: storage blocked', 'SecurityError') }
        }
        const val = target[prop as keyof Storage]
        return typeof val === 'function' ? (val as (...args: unknown[]) => unknown).bind(target) : val
      },
    })
    Object.defineProperty(window, 'localStorage', { get: () => proxy, configurable: true })
  })

  await page.goto('/')

  // Theme toggle must be present and interactable
  const toggle = page.getByRole('button', { name: /toggle.*theme|switch.*theme|dark|light/i }).first()
  await expect(toggle).toBeVisible({ timeout: 15000 })

  // Click should not crash - if it did, the no-transition class would be stuck
  // (killing all site transitions) and a second click would fail silently.
  await toggle.click()

  // Double-rAF takes <50ms; wait a bit then verify no-transition was removed.
  await page.waitForTimeout(200)

  const hasNoTransition = await page.evaluate(
    () => document.documentElement.classList.contains('no-transition'),
  )
  expect(
    hasNoTransition,
    '.no-transition must be removed after toggle even when localStorage throws',
  ).toBe(false)

  // A second toggle must also work (state is not jammed).
  await toggle.click()
  await page.waitForTimeout(200)
  const stillStuck = await page.evaluate(
    () => document.documentElement.classList.contains('no-transition'),
  )
  expect(stillStuck, 'second toggle must also clean up no-transition').toBe(false)
})

// ---------------------------------------------------------------------------
// useCert: exam page renders when localStorage.getItem is blocked (surface 7)
// ---------------------------------------------------------------------------

test('useCert: practice-exam renders without crashing when localStorage.getItem is blocked', async ({ page }) => {
  // Block localStorage.getItem to simulate a storage-disabled / sandboxed browser.
  // This is the exact condition that made getStored() throw during render, causing
  // the AppIsland ErrorBoundary to catch it and show "Something went wrong."
  await page.addInitScript(() => {
    const orig = window.localStorage
    const proxy = new Proxy(orig, {
      get(target, prop) {
        if (prop === 'getItem') {
          return () => { throw new DOMException('SecurityError', 'SecurityError') }
        }
        const val = target[prop as keyof Storage]
        return typeof val === 'function' ? (val as (...args: unknown[]) => unknown).bind(target) : val
      },
    })
    Object.defineProperty(window, 'localStorage', { get: () => proxy, configurable: true })
  })

  await page.goto('/aws/clf-c02/practice-exam')

  // The ErrorBoundary must NOT fire.
  await expect(page.getByText(/something went wrong/i)).toHaveCount(0)

  // The exam start screen must render (useCert fell back to DEFAULT_CERT_ID,
  // not an uncaught SecurityError that crashes the island).
  await expect(page.getByRole('button', { name: 'Start exam' })).toBeVisible({ timeout: 15000 })
})

// ---------------------------------------------------------------------------
// Dashboard: error clears on successful re-fetch (surface 7)
// ---------------------------------------------------------------------------

test('CertDashboard: error alert clears when a re-fetch succeeds', async ({ page }) => {
  // Use a closure flag so the route handler switches from fail -> succeed once
  // the test is ready to click "Try again".
  let shouldFail = true

  await seedSession(page, {
    rest: (route: Route) => {
      if (shouldFail) {
        // Abort (network error): caught by the .catch() in CertDashboard, sets dataError=true.
        return route.abort()
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: '[]',
        headers: { 'Content-Range': '0-0/0' },
      })
    },
  })

  await page.goto('/aws/clf-c02')

  // Wait for auth to resolve and the dashboard kicker to appear (proves
  // useAuth().user resolved from the seeded token). The middot separator
  // distinguishes the kicker from the sr-only "Loading your dashboard" status.
  await expect(page.getByText(/·\s*your dashboard/i)).toBeVisible({ timeout: 15000 })

  // With both REST queries aborted, the dashboard must show the error alert.
  await expect(
    page.getByText(/could not load your latest progress/i),
  ).toBeVisible({ timeout: 10000 })

  // Switch the route handler to succeed, then trigger a re-fetch via "Try again".
  shouldFail = false
  await page.getByRole('button', { name: /try again/i }).click()

  // The error alert must disappear (dataError cleared by the success path).
  await expect(
    page.getByText(/could not load your latest progress/i),
  ).toBeHidden({ timeout: 10000 })

  // "Domain mastery" heading is only rendered when !dataError (the section is
  // conditionally removed, not just hidden), so its presence confirms the error
  // state was fully resolved, not merely styled away.
  await expect(
    page.getByRole('heading', { name: 'Domain mastery', exact: true }),
  ).toBeVisible({ timeout: 5000 })
})

// Local exams have a menu but no switcher. Exercise the first domain too.
const examPath = (cert: Certification) => `/${cert.provider}/${cert.code}`
const exams = getExamStaticPaths().map(({ props }) => props.cert)
const publicExams = exams.filter(cert => cert.status === 'active')
const menuPaths = new Map<string, Certification | undefined>([['/', undefined]])
for (const cert of exams) {
  const path = examPath(cert)
  menuPaths.set(path, cert.status === 'active' ? publicExams.find(other => other.code !== cert.code) : undefined)
  menuPaths.set(`${path}/${getCertDomainSlug(cert, cert.domains[0].id)}`, undefined)
}
for (const [path, press] of menuPaths) {
  const title = press
    ? `header menu and cert switcher survive Google Translate DOM changes on ${path}`
    : `header menu survives Google Translate DOM changes on ${path}`
  test(title, async ({ page }) => {
    const pageErrors: Error[] = []
    page.on('pageerror', error => pageErrors.push(error))

    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto(path)
    await waitForAllIslands(page)
    const toggle = page.getByRole('button', { name: 'Toggle menu' })
    await expect(async () => {
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
      await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 15000 })
    const drawer = page.getByRole('dialog', { name: 'Menu' })
    const accordion = drawer.getByRole('button', { name: 'Practice', exact: true })
    await emulateGoogleTranslate(page)
    await accordion.click()
    await expect(accordion).toHaveAttribute('aria-expanded', 'true')
    await emulateGoogleTranslate(page)
    await accordion.click()
    await expect(accordion).toHaveAttribute('aria-expanded', 'false')
    await drawer.getByRole('button', { name: 'Close menu' }).click()
    await expect(drawer).toHaveCount(0)

    await page.setViewportSize({ width: 1280, height: 900 })
    const trigger = page.getByRole('button', { name: 'Practice', exact: true })
    await expect(async () => {
      if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click()
      await expect(page.locator('#site-header a[href$="/practice-exam"]').first()).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 15000 })
    await emulateGoogleTranslate(page)
    await page.keyboard.press('Escape')
    await expect(trigger).toHaveAttribute('aria-expanded', 'false')
    await trigger.click()
    await expect(trigger).toHaveAttribute('aria-expanded', 'true')

    if (press) {
      // Answer the cert switch's document navigation with 204 No Content: the
      // browser stays on this page, so a crash or an error screen from the
      // switcher update is still visible here after the press.
      let navigated = false
      await page.route(url => new URL(url).pathname === examPath(press), route => {
        navigated = true
        return route.fulfill({ status: 204, body: '' })
      })
      await page.keyboard.press('Escape')
      await page.setViewportSize({ width: 390, height: 844 })
      await expect(async () => {
        if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
        await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible({ timeout: 1000 })
      }).toPass({ timeout: 15000 })
      const switchTo = drawer.getByRole('button', { name: new RegExp(`^${press.shortName}`) })
      await expect(switchTo).toBeVisible()
      await emulateGoogleTranslate(page)
      await switchTo.click()
      await expect(drawer).toHaveCount(0)
      await expect.poll(() => navigated).toBe(true)
    }

    await expect(page.getByText(/something went wrong/i)).toHaveCount(0)
    expect(pageErrors).toEqual([])
  })
}
