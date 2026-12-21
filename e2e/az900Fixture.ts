import { expect, type Page, type Route } from '@playwright/test'

/**
 * A fixed three-question AZ-900 bank for the logged-out e2e specs, one question
 * per domain and one per new format: a yes/no series (domain 1), a dropdown
 * sentence (domain 2) and a matching question with reusable targets (domain 3,
 * a format no seed question uses yet). `routeAz900Bank` swaps it in for the
 * built az-900 domain chunks, so the specs do not depend on the seed bank or on
 * which questions a random draw picks. The mock then holds exactly these three
 * (fewer than the 10/14/12 targets), in random order: `currentKind` tells which
 * one is on screen.
 *
 * Points: yesno 3, dropdown 1, matching 3, so 7 in all.
 */

export const AZ900_EXAM_URL = '/azure/az-900/practice-exam'
export const AZ900_PRACTICE_URL = '/azure/az-900/domain-practice'

export const YESNO = {
  id: 'az-e2e-yesno',
  type: 'yesno',
  question: 'For each of the following statements, select Yes if the statement is true. Otherwise, select No.',
  options: { A: '', B: '', C: '', D: '' },
  answer: '',
  isMultiAnswer: false,
  statements: [
    'An Azure region contains one or more datacenters.',
    'Every Azure region is paired with a region in another country.',
    'Availability zones are separate locations inside one Azure region.',
  ],
  correctYesNo: [true, false, true],
  explanation: 'Fixture explanation for the statement series about regions.',
  learnUrl: 'https://learn.microsoft.com/en-us/training/modules/describe-core-architectural-components-of-azure/',
}

export const DROPDOWN = {
  id: 'az-e2e-dropdown',
  display: 'dropdown',
  question: 'You can stop new resources from being created without a cost center tag by using ____. Select the answer that correctly completes the sentence.',
  options: { A: 'Azure Policy', B: 'Azure Advisor', C: 'Azure Monitor', D: 'Azure Service Health' },
  answer: 'A',
  isMultiAnswer: false,
  explanation: 'Fixture explanation for the dropdown sentence about tags.',
  learnUrl: 'https://learn.microsoft.com/en-us/azure/governance/policy/overview',
}

export const MATCHING = {
  id: 'az-e2e-matching',
  type: 'matching',
  question: 'Match each requirement to the Azure storage service that meets it. Each value may be used once, more than once, or not at all.',
  options: {
    A: 'Open the same documents from office laptops over SMB',
    B: 'Mount one shared folder on many virtual machines',
    C: 'Keep the images a public website serves',
    D: '',
  },
  answer: '',
  isMultiAnswer: false,
  targets: { 1: 'Azure Files', 2: 'Azure Blob Storage', 3: 'Azure Queue Storage' },
  correctMatches: { A: '1', B: '1', C: '2' },
  reuseTargets: true,
  explanation: 'Fixture explanation for the matching question about storage.',
  learnUrl: 'https://learn.microsoft.com/en-us/azure/storage/common/storage-introduction',
}

const BANK: Record<string, unknown[]> = { 1: [YESNO], 2: [DROPDOWN], 3: [MATCHING] }

/** Serve the fixture in place of the built az-900 domain chunks (AWS chunks pass through). */
export async function routeAz900Bank(page: Page): Promise<void> {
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
      body: `export default ${JSON.stringify(BANK[domain] ?? [])};`,
    })
  })
}

export type Kind = 'yesno' | 'dropdown' | 'matching'

/** Which fixture question the mock shows now. */
export async function currentKind(page: Page): Promise<Kind> {
  const stem = page.locator('h2.cc-question-stem')
  await expect(stem).toBeVisible()
  if (await stem.locator('select').count()) return 'dropdown'
  if (await page.getByRole('radiogroup').count()) return 'yesno'
  await expect(page.getByRole('combobox', { name: /^Match for: / }).first()).toBeVisible()
  return 'matching'
}

/** Start the az-900 mock (fixture bank routed) and wait for question 1 of 3. */
export async function startAz900Exam(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start exam', exact: true }).click()
  await page.waitForFunction(() => document.body.dataset.examActive === 'true', { timeout: 25000 })
  await expect(page.getByText('Question 1 of 3', { exact: true })).toBeVisible()
}

/**
 * Keyboard only: focus a native <select> (no click) and press ArrowDown until
 * the option with `text` is chosen. On Windows and Linux a closed select
 * changes its value on the arrow keys and fires change each time.
 */
export async function chooseByKeyboard(page: Page, select: import('@playwright/test').Locator, text: string): Promise<void> {
  await select.focus()
  for (let i = 0; i < 8; i++) {
    const chosen = await select.evaluate((el: HTMLSelectElement) => el.selectedOptions[0]?.textContent ?? '')
    if (chosen === text) return
    await page.keyboard.press('ArrowDown')
  }
  await expect(select.locator('option:checked')).toHaveText(text)
}
