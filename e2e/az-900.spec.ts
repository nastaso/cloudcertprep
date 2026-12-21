import { test, expect, type Page } from '@playwright/test'
import {
  AZ900_EXAM_URL,
  AZ900_PRACTICE_URL,
  DROPDOWN,
  MATCHING,
  YESNO,
  chooseByKeyboard,
  currentKind,
  routeAz900Bank,
  startAz900Exam,
  type Kind,
} from './az900Fixture'

/**
 * AZ-900 (local, logged out): the three new formats answered by keyboard, and
 * the exam behaviour (incomplete-answer warning, review flag,
 * explanations hidden until the end, points per question, the 700 practice
 * benchmark, auto submit at time out). The bank is the fixed fixture of
 * az900Fixture.ts. No backend: a guest exam is graded in the page.
 */

test.use({ reducedMotion: 'reduce' })

const EXPLANATIONS = [YESNO.explanation, DROPDOWN.explanation, MATCHING.explanation]

/** Answer the current question fully with the keyboard only (focus, then keys). */
async function answerByKeyboard(page: Page, kind: Kind): Promise<void> {
  if (kind === 'yesno') {
    const rows = YESNO.statements.map(s => page.getByRole('radiogroup', { name: s }))
    // Row 1: Space checks the focused Yes. Tab goes to the next row (one tab
    // stop per radio group), the arrow key moves Yes to No inside it.
    await rows[0].getByRole('radio', { name: 'Yes' }).focus()
    await page.keyboard.press('Space')
    await page.keyboard.press('Tab')
    await expect(rows[1].getByRole('radio', { name: 'Yes' })).toBeFocused()
    await page.keyboard.press('ArrowRight')
    await page.keyboard.press('Tab')
    await expect(rows[2].getByRole('radio', { name: 'Yes' })).toBeFocused()
    await page.keyboard.press('Space')

    await expect(rows[0].getByRole('radio', { name: 'Yes' })).toBeChecked()
    await expect(rows[1].getByRole('radio', { name: 'No' })).toBeChecked()
    await expect(rows[2].getByRole('radio', { name: 'Yes' })).toBeChecked()
    await expect(page.getByText('3/3 answered', { exact: true })).toBeVisible()
    return
  }
  if (kind === 'dropdown') {
    const select = page.getByRole('combobox', { name: 'Choose the word or phrase for the blank' })
    // The sentence around the blank is its description, so a screen reader
    // tabbing straight to the select hears the context.
    await expect(select).toHaveAccessibleDescription(/You can stop new resources from being created without a cost center tag by using/)
    await chooseByKeyboard(page, select, 'Azure Policy')
    return
  }
  // Matching with reusable targets: two rows share Azure Files. The question
  // text says the values may be reused; the control does not repeat it.
  await expect(page.getByText(MATCHING.question)).toBeVisible()
  expect((await page.locator('main').innerText()).split('more than once, or not at all')).toHaveLength(2)
  const pairs: [string, string][] = [
    [MATCHING.options.A, 'Azure Files'],
    [MATCHING.options.B, 'Azure Files'],
    [MATCHING.options.C, 'Azure Blob Storage'],
  ]
  for (const [left, target] of pairs) {
    const select = page.getByRole('combobox', { name: `Match for: ${left}` })
    await chooseByKeyboard(page, select, target)
  }
}

/** Next, or Submit exam on the last question. */
async function advance(page: Page, index: number): Promise<void> {
  if (index < 2) await page.getByRole('button', { name: 'Next', exact: true }).click()
  else await page.getByRole('button', { name: 'Submit exam' }).last().click()
}

async function submitForGrading(page: Page): Promise<void> {
  const dialog = page.getByRole('dialog', { name: 'Ready to submit?' })
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: 'Submit for grading' }).click()
  await expect(page.getByRole('button', { name: 'Review questions' })).toBeVisible({ timeout: 15000 })
}

test.beforeEach(async ({ page }) => {
  await routeAz900Bank(page)
})

test('a yes/no series, a dropdown sentence and a reusable matching question are answered by keyboard only', async ({ page }) => {
  await page.goto(AZ900_EXAM_URL)
  await startAz900Exam(page)

  const seen: Kind[] = []
  for (let i = 0; i < 3; i++) {
    await expect(page.getByText(`Question ${i + 1} of 3`, { exact: true })).toBeVisible()
    const kind = await currentKind(page)
    seen.push(kind)
    await answerByKeyboard(page, kind)
    await advance(page, i)
    // A complete answer never raises the incomplete-answer warning.
    await expect(page.getByRole('dialog', { name: 'Incomplete question' })).toHaveCount(0)
  }
  expect([...seen].sort()).toEqual(['dropdown', 'matching', 'yesno'])

  await submitForGrading(page)
  // Every part right: 7 of 7 points, scaled 1000.
  await expect(page.getByText('7 of 7', { exact: true })).toBeVisible()
  await expect(page.getByText('ABOVE 700', { exact: true })).toBeVisible()
  await expect(page.getByText('100% of points', { exact: true })).toBeVisible()
})

test('an AZ-900 exam warns on incomplete answers, keeps the review flag, hides explanations until the end and shows points and the 700 benchmark', async ({ page }) => {
  await page.goto(AZ900_EXAM_URL)
  await startAz900Exam(page)

  // Next with nothing answered: the warning, and "Stay" keeps question 1.
  await page.getByRole('button', { name: 'Next', exact: true }).click()
  const warning = page.getByRole('dialog', { name: 'Incomplete question' })
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Stay on this question' }).click()
  await expect(warning).toHaveCount(0)
  await expect(page.getByText('Question 1 of 3', { exact: true })).toBeVisible()

  const order: Kind[] = []
  for (let i = 0; i < 3; i++) {
    await expect(page.getByText(`Question ${i + 1} of 3`, { exact: true })).toBeVisible()
    // No explanation and no Microsoft Learn link while the exam runs.
    for (const text of EXPLANATIONS) await expect(page.getByText(text)).toHaveCount(0)
    await expect(page.getByRole('link', { name: 'Learn more at Microsoft' })).toHaveCount(0)

    const kind = await currentKind(page)
    order.push(kind)
    if (kind === 'yesno') {
      // One statement of three: answered only in part.
      await page.getByRole('radiogroup', { name: YESNO.statements[0] }).getByRole('radio', { name: 'Yes' }).check()
      await expect(page.getByText('1/3 answered', { exact: true })).toBeVisible()
    } else if (kind === 'dropdown') {
      await page.getByRole('combobox', { name: 'Choose the word or phrase for the blank' }).selectOption({ label: 'Azure Policy' })
      const flag = page.getByRole('button', { name: 'Flag for review', exact: true })
      await flag.click()
      await expect(page.getByRole('button', { name: 'Flagged for review', exact: true })).toHaveAttribute('aria-pressed', 'true')
      // The question navigator marks it too.
      await expect(page.getByRole('button', { name: `Question ${i + 1}, current, answered, flagged for review` })).toBeVisible()
    } else {
      await page.getByRole('combobox', { name: `Match for: ${MATCHING.options.A}` }).selectOption({ label: 'Azure Files' })
      await page.getByRole('combobox', { name: `Match for: ${MATCHING.options.B}` }).selectOption({ label: 'Azure Files' })
      await page.getByRole('combobox', { name: `Match for: ${MATCHING.options.C}` }).selectOption({ label: 'Azure Blob Storage' })
    }

    await advance(page, i)
    if (kind === 'yesno') {
      // Part answered also warns; "go on" moves on with it incomplete.
      await expect(warning).toBeVisible()
      await warning.getByRole('button', { name: i < 2 ? 'Go to next question' : 'Go on to submit' }).click()
    }
    await expect(warning).toHaveCount(0)
  }

  // The submit summary counts the flag and the part-answered question.
  const summary = page.getByRole('dialog', { name: 'Ready to submit?' })
  await expect(summary).toContainText('You have answered 3 of 3 questions.')
  await expect(summary).toContainText('1 question is flagged for review.')
  await expect(summary).toContainText('1 question is answered only in part and earns points only for the parts answered.')
  await submitForGrading(page)

  // Score: yesno 1 of 3 + dropdown 1 of 1 + matching 3 of 3 = 5 of 7 points,
  // 100 + 5/7 x 900 = 743, above the 700 practice benchmark.
  await expect(page.getByText('ABOVE 700', { exact: true })).toBeVisible()
  await expect(page.getByText('700 is a practice benchmark, not a pass prediction.')).toBeVisible()
  await expect(page.getByText('71% of points', { exact: true })).toBeVisible()
  await expect(page.getByText('Practice benchmark', { exact: true })).toBeVisible()
  await expect(page.getByText('700/1000', { exact: true })).toBeVisible()
  await expect(page.getByText('How this score works:')).toBeVisible()
  await expect(page.getByText('5 of 7', { exact: true })).toBeVisible()
  await expect(page.getByText('PASSED', { exact: true })).toHaveCount(0)
  await expect(page.getByText(/^743\s*\/1000$/)).toBeVisible()
  // Local only: nothing is saved, and the page says so instead of offering a sign in.
  await expect(page.getByText('AZ-900 results are not saved to an account yet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Sign in to save this attempt' })).toHaveCount(0)

  // Review: points per question, the explanation and the Learn link appear now.
  await page.getByRole('button', { name: 'Review questions' }).click()
  await expect(page.getByRole('button', { name: 'Flagged (1)' })).toBeVisible()
  // The part-answered yes/no is partly right in the grid and the filters, as on its card.
  const yesnoNumber = order.indexOf('yesno') + 1
  await expect(page.getByRole('button', { name: `Question ${yesnoNumber}: partly right` })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Partly right (1)' })).toBeEnabled()
  await expect(page.getByRole('button', { name: 'Incorrect (0)' })).toBeDisabled()
  const expected: Record<Kind, { points: string; badge: string; explanation: string; learnUrl: string }> = {
    yesno: { points: '1 of 3 points', badge: 'PARTLY RIGHT', explanation: YESNO.explanation, learnUrl: YESNO.learnUrl },
    dropdown: { points: '1 of 1 point', badge: 'CORRECT', explanation: DROPDOWN.explanation, learnUrl: DROPDOWN.learnUrl },
    matching: { points: '3 of 3 points', badge: 'CORRECT', explanation: MATCHING.explanation, learnUrl: MATCHING.learnUrl },
  }
  for (let i = 0; i < 3; i++) {
    await page.getByRole('button', { name: new RegExp(`^Question ${i + 1}: `) }).click()
    const want = expected[order[i]]
    await expect(page.getByText(want.explanation)).toBeVisible()
    await expect(page.getByText(want.points, { exact: true })).toBeVisible()
    await expect(page.getByText(want.badge, { exact: true })).toBeVisible()
    const learn = page.getByRole('link', { name: 'Learn more at Microsoft' })
    await expect(learn).toHaveAttribute('href', want.learnUrl)
    await expect(learn).toHaveAttribute('target', '_blank')
    if (order[i] === 'yesno') {
      // Each statement row of the result table says what was answered.
      const row = (n: number) => page.getByText(YESNO.statements[n], { exact: true }).locator('..')
      await expect(row(0)).toContainText('Your answer: Yes')
      await expect(row(1)).toContainText('Not answered')
      await expect(row(1)).toContainText('Correct: No')
      await expect(row(2)).toContainText('Not answered')
      await expect(row(2)).toContainText('Correct: Yes')
    }
  }
})

test('the AZ-900 exam submits itself when the 45 minutes run out', async ({ page }) => {
  // Playwright's fake clock: time runs normally until fastForward jumps it.
  await page.clock.install()
  await page.goto(AZ900_EXAM_URL)
  await startAz900Exam(page)

  // Answer the current question fully so the result is not all zero.
  const kind = await currentKind(page)
  if (kind === 'dropdown') {
    await page.getByRole('combobox', { name: 'Choose the word or phrase for the blank' }).selectOption({ label: 'Azure Policy' })
  } else if (kind === 'yesno') {
    for (const [i, s] of YESNO.statements.entries()) {
      await page.getByRole('radiogroup', { name: s }).getByRole('radio', { name: YESNO.correctYesNo[i] ? 'Yes' : 'No' }).check()
    }
  } else {
    await page.getByRole('combobox', { name: `Match for: ${MATCHING.options.A}` }).selectOption({ label: 'Azure Files' })
    await page.getByRole('combobox', { name: `Match for: ${MATCHING.options.B}` }).selectOption({ label: 'Azure Files' })
    await page.getByRole('combobox', { name: `Match for: ${MATCHING.options.C}` }).selectOption({ label: 'Azure Blob Storage' })
  }
  const earned = kind === 'dropdown' ? 1 : 3

  await page.clock.fastForward('45:01')

  // Graded without the submit dialog, with the points answered so far.
  await expect(page.getByRole('button', { name: 'Review questions' })).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('dialog', { name: 'Ready to submit?' })).toHaveCount(0)
  await expect(page.getByText(`${earned} of 7`, { exact: true })).toBeVisible()
  await expect(page.getByText('BELOW 700', { exact: true })).toBeVisible()
  await expect(page.getByText('45m', { exact: true })).toBeVisible()

  // A 45 minute guest run is long enough to be saved on an AWS exam; a local
  // cert stores no guest snapshot for the sign-in to send to the database.
  expect(await page.evaluate(() => localStorage.getItem('cloudcertprep_pending_attempt'))).toBeNull()
  await expect(page.getByRole('button', { name: 'Sign in to save this attempt' })).toHaveCount(0)
  await expect(page.getByText('AZ-900 results are not saved to an account yet.')).toBeVisible()
})

test('a part-answered question shows in the navigator, the toolbar Submit warns, and the summary links back to it', async ({ page }) => {
  await page.goto(AZ900_EXAM_URL)
  // The start screen offers no sign in to save either (local cert).
  await expect(page.getByText('Save your score and progress')).toHaveCount(0)
  await startAz900Exam(page)
  // Benchmark wording in the page description, no pass mark; tab title counts the questions served.
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', /700 as a practice benchmark, not a pass prediction/)
  await expect(page.locator('meta[name="description"]')).not.toHaveAttribute('content', /to pass/)
  await expect(page).toHaveTitle('Question 1 of 3 · CloudCertPrep')

  // Find the yes/no question through the navigator (no warning on grid moves).
  let yesno = 0
  for (let n = 1; n <= 3 && !yesno; n++) {
    await page.getByRole('button', { name: new RegExp(`^Question ${n}, `) }).click()
    if ((await currentKind(page)) === 'yesno') yesno = n
  }
  expect(yesno).toBeGreaterThan(0)
  await page.getByRole('radiogroup', { name: YESNO.statements[0] }).getByRole('radio', { name: 'Yes' }).check()

  // Move away through the grid: the cell now says "answered in part".
  const other = yesno === 1 ? 2 : 1
  await page.getByRole('button', { name: new RegExp(`^Question ${other}, `) }).click()
  await expect(page.getByRole('button', { name: `Question ${yesno}, answered in part` })).toBeVisible()

  // Back on it, the toolbar Submit warns like Next does.
  await page.getByRole('button', { name: new RegExp(`^Question ${yesno}, `) }).click()
  await page.getByRole('button', { name: 'Submit exam' }).first().click()
  const warning = page.getByRole('dialog', { name: 'Incomplete question' })
  await expect(warning).toBeVisible()
  await warning.getByRole('button', { name: 'Go on to submit' }).click()

  // The summary names the part-answered question and goes back to it.
  const summary = page.getByRole('dialog', { name: 'Ready to submit?' })
  await expect(summary).toContainText('1 question is answered only in part')
  await summary.getByRole('button', { name: `Go to question ${yesno}` }).click()
  await expect(summary).toHaveCount(0)
  await expect(page.getByText(`Question ${yesno} of 3`, { exact: true })).toBeVisible()
  await expect(page.getByText('1/3 answered', { exact: true })).toBeVisible()
})

test('AZ-900 practice tells a screen reader "Partly right" and the points, as the screen shows', async ({ page }) => {
  await page.goto(AZ900_PRACTICE_URL)
  await expect(page.getByText('Unlock spaced repetition and saved mastery')).toHaveCount(0)
  const domain1 = page.getByRole('button', { name: /^Practice Cloud Concepts: / })
  await expect(domain1).toBeVisible({ timeout: 15000 })
  await expect(page).toHaveTitle('AZ-900 Skill Area Practice · CloudCertPrep')
  await expect(page.locator('meta[name="description"]')).toHaveAttribute('content', 'Practice Microsoft Azure Fundamentals questions by skill area. Get feedback and an explanation after each answer.')
  await domain1.click()
  await expect(page.getByText('Choose how many questions to answer. You get feedback after each question. AZ-900 results are not saved yet.')).toBeVisible()
  await expect(page.locator('main')).not.toContainText(/spaced repetition|smart practice|sign in to save/i)
  await page.getByRole('button', { name: 'Start practice', exact: true }).click()

  // Two of three statements right: Yes, No, No against the key Yes, No, Yes.
  const picks = ['Yes', 'No', 'No']
  for (const [i, statement] of YESNO.statements.entries()) {
    await page.getByRole('radiogroup', { name: statement }).getByRole('radio', { name: picks[i] }).check()
  }
  await page.getByRole('button', { name: 'Submit answer' }).click()

  await expect(page.getByText('Partly right', { exact: true })).toBeVisible()
  await expect(page.getByText('2 of 3 points', { exact: true })).toBeVisible()
  // The spoken line (role=status, half a second late) matches the screen.
  await expect(page.getByRole('status').filter({ hasText: /^Partly right\. 2 of 3 points\.$/ })).toHaveCount(1)
  await expect(page.getByRole('status').filter({ hasText: /^Incorrect/ })).toHaveCount(0)

  await page.getByRole('button', { name: 'End session' }).click()
  const confirm = page.getByRole('dialog', { name: 'End this session?' })
  await expect(confirm).toContainText('You can review your answers when you finish. AZ-900 results are not saved yet.')
  await expect(confirm).not.toContainText(/will be saved|sign in to save/i)
  await confirm.getByRole('button', { name: 'Keep practicing' }).click()

  await page.getByRole('button', { name: /Finish session|Next question/ }).click()
  await expect(page.getByText('AZ-900 results are not saved to an account yet.')).toBeVisible()
  await expect(page.getByRole('button', { name: 'Question 1: partly right' })).toBeVisible()
  await expect(page.getByText("Don't lose this progress")).toHaveCount(0)
})
