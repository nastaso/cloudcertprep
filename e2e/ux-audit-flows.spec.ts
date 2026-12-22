import { test, expect, type Page } from '@playwright/test'
import { seedSession } from './seededSession'

// Guest + no-auth e2e for the UX-audit batch. No Supabase/email needed.

const PENDING = {
  certCode: 'clf-c02',
  finishedAt: Date.now(),
  attempt: {
    score_percent: 75, scaled_score: 760, passed: true,
    time_taken_seconds: 1200, total_questions: 4, correct_answers: 3,
    domain_scores: { '1': 100, '2': 50, '3': 100, '4': 0 },
  },
  questions: [
    { question_id: 'q1', user_answer: 'A', correct_answer: 'A', is_correct: true, was_flagged: false, domain_id: 1 },
    { question_id: 'q2', user_answer: 'B', correct_answer: 'C', is_correct: false, was_flagged: false, domain_id: 2 },
    { question_id: 'q3', user_answer: 'A', correct_answer: 'A', is_correct: true, was_flagged: false, domain_id: 3 },
    { question_id: 'q4', user_answer: 'A', correct_answer: 'A', is_correct: true, was_flagged: false, domain_id: 4 },
  ],
}

test('P0-3: expired-link banner shows, strips params, dismisses', async ({ page }) => {
  await page.goto('/?error=access_denied&error_code=otp_expired')
  await expect(page.getByText('That link has expired')).toBeVisible({ timeout: 10000 })
  await page.waitForTimeout(400)
  expect(new URL(page.url()).searchParams.has('error')).toBeFalsy()
  await page.getByRole('button', { name: 'Dismiss' }).click()
  await expect(page.getByText('That link has expired')).toBeHidden()
})

// Emailed links that no longer work. No email is sent: every auth request is
// answered here, and a stand-in captcha hands out a new token on each reset.
async function stubAuth(page: Page, answers: Record<string, [number, object]> = {}) {
  const sent: { path: string; redirect: string | null; body: Record<string, unknown> }[] = []
  await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({
    contentType: 'text/javascript',
    body: `(() => { let n = 0, cb; const give = () => setTimeout(() => { cb('captcha-' + (++n)); document.body.dataset.captcha = String(n) }, 0)
      window.turnstile = { render: (el, o) => { cb = o.callback; give(); return 'w' }, reset: give, remove() {} } })()`,
  }))
  await page.route('**/auth/v1/**', route => {
    const url = new URL(route.request().url())
    const path = url.pathname.split('/').pop() as string
    if (route.request().method() === 'POST') {
      sent.push({ path, redirect: url.searchParams.get('redirect_to'), body: route.request().postDataJSON() })
    }
    const [status, body] = answers[path] ?? [200, {}]
    return route.fulfill({
      status, contentType: 'application/json', body: JSON.stringify(body),
      headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' },
    })
  })
  return sent
}
const submit = (page: Page) => page.locator('form button[type="submit"]')
// Wait for the nth captcha token. A build without a site key has no captcha, so go on.
const captcha = (page: Page, nth = 1) =>
  page.locator(`body[data-captcha="${nth}"]`).waitFor({ timeout: 5000 }).catch(() => {})

test('dead confirm link: Sign in, or a new confirmation link', async ({ page }) => {
  const sent = await stubAuth(page)
  await page.goto('/?error=access_denied&error_code=otp_expired&verified=1')
  const notice = page.getByRole('alert').filter({ hasText: 'Your account may already be confirmed' })
  await expect(notice.getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login')
  await notice.getByRole('link', { name: 'Get a new link' }).click()

  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible()
  await page.locator('#email').fill('someone@example.com')
  await captcha(page)
  await submit(page).click()
  await expect(page.getByText('It comes only if an account with this address exists and is not confirmed yet')).toBeVisible()
  await expect(submit(page)).toHaveText(/Resend in \d+s/)
  await expect(submit(page)).toBeDisabled()
  expect(sent).toHaveLength(1)
  expect(sent[0]).toMatchObject({ path: 'resend', body: { type: 'signup', email: 'someone@example.com' } })
  expect(sent[0].redirect).toBe(`${new URL(page.url()).origin}/?verified=1`)
})

test('dead confirm link: no warning for a person who is signed in', async ({ page }) => {
  await seedSession(page)
  await page.goto('/?error=access_denied&error_code=otp_expired&verified=1')
  await expect(page.getByRole('button', { name: 'Account menu' }).first()).toBeVisible({ timeout: 10000 })
  await page.waitForTimeout(800)
  await expect(page.getByText('That link has expired')).toHaveCount(0)
})

test('dead reset link: the button opens the form for a new reset link', async ({ page }) => {
  const sent = await stubAuth(page)
  await page.goto('/reset-password?error=access_denied&error_code=otp_expired')
  await page.getByRole('button', { name: 'Get a new link' }).click()
  await expect(page.getByRole('heading', { name: 'Reset password' })).toBeVisible()
  await page.locator('#email').fill('someone@example.com')
  await captcha(page)
  await submit(page).click()
  await expect(page.getByText('It comes only if an account with this address exists.')).toBeVisible()
  await expect(page.getByText('If you joined with Google or GitHub')).toBeVisible()
  expect(sent.map(s => s.path)).toEqual(['recover'])

  // The send used the captcha token, so going back must bring a fresh one.
  await page.getByRole('button', { name: 'Back to sign in' }).click()
  await page.locator('#password').fill('Some-Pass-2026')
  await captcha(page, 2)
  await submit(page).click()
  await expect.poll(() => sent.length).toBe(2)
  const token = (i: number) => (sent[i].body.gotrue_meta_security as { captcha_token?: string }).captcha_token
  if (token(0)) expect(token(1)).not.toBe(token(0))
})

for (const url of ['/reset-password?error=access_denied&error_code=otp_expired', '/reset-password#error=access_denied&error_code=otp_expired', '/reset-password?code=made-in-another-browser']) {
  test(`a dead reset link never offers the password form to the person signed in here: ${url}`, async ({ page }) => {
    await seedSession(page)
    await page.goto(url)
    await expect(page.getByRole('heading', { name: 'Reset link invalid or expired' })).toBeVisible({ timeout: 15000 })
    await expect(page.getByText('Your password has not changed.')).toBeVisible()
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    await page.waitForTimeout(800) // the header cleans the address now
    await expect(page.locator('input[type="password"]')).toHaveCount(0)
    // The seeded session comes back on every page load, so only the way out is checked here.
    const signOut = page.waitForRequest(/auth\/v1\/logout\?scope=local/)
    await page.getByRole('button', { name: 'Sign out and get a new link' }).click()
    await signOut
  })
}

test('a good reset link opens the form for its own account, also when another person is signed in here', async ({ page }) => {
  await seedSession(page)
  const jwt = (claims: object) => ['{"alg":"HS256"}', JSON.stringify(claims), 'sig'].map(part => Buffer.from(part).toString('base64url')).join('.')
  const owner = { id: '00000000-0000-4000-8000-0000000000b2', email: 'owner@example.com', aud: 'authenticated', app_metadata: { provider: 'email' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
  const exp = Math.floor(Date.now() / 1000) + 3600
  await stubAuth(page, { token: [200, { access_token: jwt({ sub: owner.id, exp, session_id: 'new' }), refresh_token: 'r', token_type: 'bearer', expires_in: 3600, expires_at: exp, user: owner }] })
  await page.addInitScript(() => {
    for (const key of Object.keys(localStorage)) if (key.endsWith('-auth-token')) localStorage.setItem(`${key}-code-verifier`, JSON.stringify('verifier/recovery'))
  })
  await page.goto('/reset-password?code=made-in-this-browser')
  await expect(page.getByText('Choose a new password for owner@example.com')).toBeVisible({ timeout: 15000 })
  await page.waitForTimeout(800) // the header cleans the address now
  await expect(page.locator('#password')).toBeVisible()
})

test('a dead confirm link with the error only after the # is a dead link, and the address is cleaned', async ({ page }) => {
  await page.goto('/?verified=1#error=access_denied&error_code=otp_expired')
  await expect(page.getByText('That link has expired')).toBeVisible({ timeout: 10000 })
  await expect(page.getByText('Your email is confirmed')).toHaveCount(0)
  await expect.poll(() => new URL(page.url()).hash + new URL(page.url()).search).toBe('')
})

for (const link of ['reset', 'confirm']) {
  test(`asking twice for a ${link} link reads like a sent one (only a real account is refused)`, async ({ page }) => {
    const refused: [number, object] = [429, { code: 'over_email_send_rate_limit', msg: 'For security purposes, you can only request this after 51 seconds.' }]
    await stubAuth(page, { recover: refused, resend: refused })
    await page.goto(`/login?link=${link}`)
    await page.locator('#email').fill('someone@example.com')
    await captcha(page)
    await submit(page).click()
    await expect(page.getByText('It comes only if an account with this address exists')).toBeVisible()
    await expect(page.getByText('security purposes')).toHaveCount(0)
  })
}

test('failed sign-in: same words for a wrong password and an unconfirmed email, with a new link', async ({ page }) => {
  const words: string[] = []
  for (const answer of [{ code: 'invalid_credentials', msg: 'Invalid login credentials' }, { code: 'email_not_confirmed', msg: 'Email not confirmed' }]) {
    await page.unrouteAll()
    await stubAuth(page, { token: [400, answer] })
    await page.goto('/login')
    await page.locator('#email').fill('someone@example.com')
    await page.locator('#password').fill('Some-Pass-2026')
    await captcha(page)
    await submit(page).click()
    await expect(page.locator('#auth-error')).toBeVisible()
    words.push(await page.locator('form').innerText())
  }
  expect(words[1]).toBe(words[0])
  expect(words[0]).toContain('or your email is not confirmed yet')
  await page.getByRole('button', { name: 'Email not confirmed? Get a new link' }).click()
  await expect(page.getByRole('heading', { name: 'Confirm your email' })).toBeVisible()
  await expect(page.locator('#email')).toHaveValue('someone@example.com')
})

test('P0-3: email_unverified does NOT trigger the home banner', async ({ page }) => {
  await page.goto('/?error=email_unverified')
  await page.waitForTimeout(1500)
  await expect(page.getByText('That link has expired')).toHaveCount(0)
})

test('P0-2: verified=1 welcome card (direct, no auth)', async ({ page }) => {
  await page.goto('/?verified=1')
  await expect(page.getByText('Your email is confirmed')).toBeVisible({ timeout: 10000 })
  // No real session here (direct visit, not a confirm redirect): the card must
  // NOT falsely claim "You are signed in" and must offer a Sign in path.
  await expect(page.getByText('You are signed in')).toHaveCount(0)
  await expect(page.getByRole('link', { name: 'Sign in', exact: true })).toBeVisible({ timeout: 10000 })
})

test('P1-4: persistent Practice menu trigger in header on key routes', async ({ page }) => {
  for (const route of ['/', '/about', '/blog', '/aws/clf-c02']) {
    await page.goto(route)
    // Practice is now a disclosure menu (button) present on every route; the
    // ux-audit-practice-menu spec covers its contents.
    await expect(page.getByRole('button', { name: 'Practice', exact: true }).first()).toBeVisible({ timeout: 10000 })
  }
})

test('P1-4: Practice is the first item in the mobile drawer', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/')
  // Open robustly: under load the header island may not have attached its onClick
  // yet, so retry the toggle until aria-expanded flips (idempotent - the guard
  // skips the click once it is already open, so it never toggles back closed).
  const toggle = page.getByRole('button', { name: 'Toggle menu' })
  await expect(async () => {
    if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
    await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible({ timeout: 1000 })
  }).toPass({ timeout: 15000 })
  const drawer = page.getByRole('dialog', { name: 'Menu' })
  await expect(drawer.getByRole('button', { name: 'Practice', exact: true })).toBeVisible()
})

test('P1-6: guest result rehydrates after the login round-trip (marker set)', async ({ page }) => {
  await page.addInitScript((p) => {
    localStorage.setItem('cloudcertprep_pending_attempt', JSON.stringify(p))
    sessionStorage.setItem('cc_resume_results', 'clf-c02')
  }, PENDING)
  await page.goto('/aws/clf-c02/practice-exam')
  // The results screen (not the start screen) is the proof of rehydrate: it has
  // a "Retake exam" button the start screen lacks. Review is hidden because a
  // rehydrated snapshot carries no Question objects.
  await expect(page.getByRole('button', { name: /Retake exam/i })).toBeVisible({ timeout: 15000 })
  await expect(page.getByRole('button', { name: 'Review questions' })).toHaveCount(0)
})

test('P1-6: fresh visit (no marker) shows START, not an old result', async ({ page }) => {
  await page.addInitScript((p) => {
    localStorage.setItem('cloudcertprep_pending_attempt', JSON.stringify(p))
    // deliberately NO cc_resume_results marker
  }, PENDING)
  await page.goto('/aws/clf-c02/practice-exam')
  // Without the marker there is no rehydrate: the START screen shows (its "Start
  // exam" button), never the results screen ("Retake exam").
  await expect(page.getByRole('button', { name: 'Start exam', exact: true })).toBeVisible({ timeout: 15000 })
  await page.waitForTimeout(1500)
  await expect(page.getByRole('button', { name: /Retake exam/i })).toHaveCount(0)
})

test('P1-8: no British spelling in rendered funnel pages', async ({ page }) => {
  for (const route of ['/aws/clf-c02', '/about', '/contribute']) {
    await page.goto(route)
    const txt = await page.locator('body').innerText()
    expect(txt, `British spelling on ${route}`).not.toMatch(/practis|randomis|prioritis|memoris/i)
  }
})

test('P2-12: about + contribute closing CTA + #certifications anchor resolves', async ({ page }) => {
  for (const route of ['/about', '/contribute']) {
    await page.goto(route)
    await expect(page.getByRole('link', { name: /Start practicing free/i })).toBeVisible()
    const browse = page.getByRole('link', { name: /Browse certifications/i })
    await expect(browse).toBeVisible()
    await expect(browse).toHaveAttribute('href', '/#certifications')
  }
  await page.goto('/')
  await expect(page.locator('#certifications')).toHaveCount(1)
})
