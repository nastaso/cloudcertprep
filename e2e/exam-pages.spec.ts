import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { CERTIFICATIONS, getCertDomainSlug, getCertTotalQuestions, type Certification } from '../src/data/certifications'
import type { ExamData } from '../src/data/exams'
import { readExam, readProviders } from '../scripts/lib/exam-data.mjs'
import { pagePattern } from '../scripts/lib/page-pattern.mjs'

const az = CERTIFICATIONS['az-900']
const site: ExamData = readExam(az.code)
const hub = '/azure/az-900'
const active = az.status === 'active'
const total = getCertTotalQuestions(az.code)
const areas = [
  ['cloud-concepts', 'Cloud Concepts', '95+', '25 to 30%'],
  ['architecture-and-services', 'Architecture and Services', '225+', '35 to 40%'],
  ['management-and-governance', 'Management and Governance', '130+', '30 to 35%'],
]
const faqDetails = 'main section[aria-labelledby$="faq-heading"] details'

test.use({ javaScriptEnabled: false, contextOptions: { reducedMotion: 'reduce' } })

test.beforeEach(async ({ page }) => {
  await page.route(url => url.hostname !== 'localhost', route => route.abort())
})

async function checkPage(page: Page, path: string, title: string, meta: string) {
  expect((await page.goto(path))?.status()).toBe(200)
  const url = 'https://www.cloudcertprep.io' + path
  await expect(page).toHaveTitle(title)
  await expect(page.locator('meta[name=description]')).toHaveAttribute('content', meta)
  await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', active ? /^index, follow/ : 'noindex')
  await expect(page.locator('meta[property="og:url"]')).toHaveAttribute('content', url)
  const canonical = page.locator('link[rel=canonical]')
  if (active) await expect(canonical).toHaveAttribute('href', url)
  else await expect(canonical).toHaveCount(0)
  await expect(page.locator('header a[href="/"]').first()).toHaveAttribute('aria-label', 'CloudCertPrep, Cloud Certification Exam Prep, home')
  const footer = page.locator('footer')
  await expect.soft(footer).toContainText('Free, open-source practice exams for AWS and Microsoft Azure certifications.')
  await expect.soft(footer.getByText('Not affiliated with or endorsed by Microsoft.', { exact: true })).toHaveCount(1)

  const main = page.locator('main')
  const text = await main.innerText()
  expect(text).not.toMatch(/\$|\bUSD\b/i)
  expect(text).not.toMatch(/(?:\bexam|\bAZ-900) (?:has|contains|includes|consists of) (?:about )?\d+(?: to \d+)? questions|\d+ questions on the (?:real |AZ-900 )?exam/i)
  const ld = (await main.locator('script[type="application/ld+json"]').allTextContents()).map(s => JSON.parse(s))
  const faq = ld.find(s => s['@type'] === 'FAQPage').mainEntity
  const entries = await page.locator(faqDetails).evaluateAll(nodes => nodes.map(node => ({
    question: node.querySelector('summary')!.textContent!.trim(),
    answer: node.querySelector('p')!.textContent!.trim(),
  })))
  expect(faq).toEqual(entries.map(({ question, answer }) => ({
    '@type': 'Question', name: question, acceptedAnswer: { '@type': 'Answer', text: answer },
  })))
  return entries
}

async function checkSamples(page: Page, path: string) {
  const exam = path === hub
  const cards = page.locator(exam ? 'main #samples .sample-question' : 'main .sample-question')
  await expect(cards).toHaveCount(exam ? 10 : 5)
  await expect(cards.first().locator('.sample-option').first()).toBeVisible()
  if (exam) {
    await expect(page.locator('#samples details.sample-question:not([open]) > summary')).toHaveCount(9)
  }
  for (const [i, card] of (await cards.all()).entries()) {
    if (exam && i > 0) {
      await expect(card.locator('summary')).toContainText(`Q${i + 1}.`)
      await expect(card.locator('.sample-option').first()).toBeHidden()
    }
    const explanation = card.locator('.sample-explanation')
    if (exam) {
      const answers = await card.locator('[data-correct=true] span:last-child').allTextContents()
      expect(answers.length).toBeGreaterThan(0)
      await expect(explanation.locator(':scope > p').first()).toHaveText(`Correct answer: ${answers.join(', ')}`)
    }
    await expect(explanation.locator(':scope > div p').first()).toHaveText(/\S/)
    const url = await card.locator('a', { hasText: 'Suggest a fix on GitHub' }).getAttribute('href')
    const params = new URL(url!).searchParams
    const part = exam ? 'sample' : path.split('/').pop()
    expect(params.get('title')).toMatch(new RegExp(`^Question error: az-900 ${part} az-q[0-9]+$`))
    expect(params.get('body')).toContain(`**Page:** ${path}\n`)
  }
}

test('AZ-900 exam page prints ten answers and the exact custom FAQ without scripts', async ({ page }) => {
  const entries = await checkPage(page, hub, 'Free Microsoft Azure AZ-900 Practice Test · 450+ Qs',
    'Free AZ-900 practice test for Microsoft Azure Fundamentals: 450+ explained questions, sample questions and a 36-question timed mock. No signup, no ads.')
  await expect(page.locator('h1')).toHaveText('Free Microsoft Azure Fundamentals (AZ-900) Practice Test')
  const stage = page.locator('main .stage')
  await expect(stage.getByRole('navigation', { name: 'Breadcrumb' })).toHaveText('Home › AZ-900')
  await expect(stage.getByText('Fundamentals', { exact: true })).toBeVisible()
  await expect(page.locator('#samples')).toContainText(`${total} open-source questions based on Microsoft Learn`)
  await expect(stage.locator('ul').first().locator('li')).toHaveText([
    '36 questions', '45 minutes', 'pass 700/1000', `${total}+ question bank`,
  ])
  await expect(stage.locator('ul:visible li')).toHaveText([
    '36 questions', '45 min', 'pass 700/1000', `${total}+ bank`,
  ])
  // What Microsoft does not publish is said in the table, never guessed.
  await expect(page.locator('section[aria-labelledby=exam-realism-heading] tbody tr')).toHaveText([
    /Exam length\s*Varies\. Most Fundamentals exams: 35 to 50 questions\s*36-question timed mock exam/,
    /Time limit\s*45 minutes\s*45 minutes/,
    /Passing score\s*700 \/ 1000\s*700 \/ 1000$/,
    /Scoring scale\s*1-1000 scaled\s*100-1000 scaled/,
    /Question types\s*Not listed in advance\. Samples show multiple choice, drag and drop, hot area\s*Multiple choice, Multiple response, Yes\/no, Dropdown, Matching/,
    /Question pool\s*One timed sitting\s*454\+ questions, unlimited free attempts/,
  ])
  await checkSamples(page, hub)
  expect(entries).toHaveLength(18)
  expect(entries).toEqual(site.faq!.map(({ question, answer }) => ({ question, answer })))
  for (const [i, entry] of site.faq!.entries()) {
    const links = page.locator(faqDetails).nth(i).locator('p a')
    await expect(links).toHaveText((entry.links ?? []).map(link => link.text))
    for (const [j, link] of (entry.links ?? []).entries()) {
      await expect(links.nth(j)).toHaveAttribute('href', site.sources![link.source])
    }
  }
  for (const [i, [slug]] of areas.entries()) {
    await expect(page.locator(`#domains a[href="${hub}/${slug}"]`)).toContainText(`${az.domains[i].questionCount}+ practice questions`)
  }
})

for (const [i, [slug, name, label, range]] of areas.entries()) {
  test(`${name} has a range, five printed samples and links to the exam page`, async ({ page }) => {
    const keyword = `Azure ${name} Practice Questions`
    const path = `${hub}/${slug}`
    const entries = await checkPage(page, path, `${keyword} (AZ-900)`,
      `${keyword} for AZ-900: ${label} free questions with full explanations. No signup, no ads.`)
    await expect(page.locator('h1')).toHaveText(`AZ-900 ${name} ${keyword}`)
    await expect(page.locator('h1 span')).toHaveText(keyword)
    await expect(page.locator('main header')).toContainText(range)
    const n = az.domains[i].questionCount
    await expect(page.locator('main header')).toContainText(`${n}+ questions`)
    await checkSamples(page, path)
    expect(entries).toHaveLength(5)
    expect(entries[0].answer).toBe(`There are ${n} free practice questions for the ${name} skill area of the Microsoft Azure Fundamentals (AZ-900) exam. They are part of a pool of ${total}+ questions across the whole bank. Every question comes with a full explanation.`)
    const intro = page.locator('main section').filter({ has: page.locator('h2', { hasText: 'How to use these' }) })
    await expect(intro.locator('a')).toHaveText(['AZ-900 practice test', 'AZ-900 sample questions'])
    await expect(intro.locator('a').first()).toHaveAttribute('href', hub)
    await expect(intro.locator('a').last()).toHaveAttribute('href', hub + '#samples')
    const objectives = page.locator('main section').filter({ has: page.getByRole('heading', { name: 'What this skill area covers' }) })
    await expect(objectives.locator('li')).toHaveCount(i === 0 ? 3 : 4)
    await expect(page.getByRole('heading', { name: `Ready to practice ${name}?` })).toBeVisible()
    const others = page.locator('main section').filter({ has: page.locator('h2', { hasText: 'Other AZ-900 skill areas' }) })
    const links = others.locator(`a[href^="${hub}/"]`)
    const siblings = areas.filter(([other]) => other !== slug)
    await expect(links).toHaveText(siblings.map(([, title]) => title))
    for (const [j, [other]] of siblings.entries()) {
      await expect(links.nth(j)).toHaveAttribute('href', `${hub}/${other}`)
    }
    await expect(others.getByRole('link', { name: /Back to all AZ-900 practice/ })).toHaveAttribute('href', hub)
  })
}

test('exam and domain headings follow examSections for CLF, AIF and AZ-900', async ({ page }) => {
  const titles: Record<string, RegExp> = {
    domains: /^Practice .+ by (exam domain|skill area)$/,
    platform: /^Built to mirror the real exam$/,
    realism: /^How our practice exams match the real exam$/,
    samples: /^(Every question includes a detailed explanation|.+ sample questions|Sample .+ questions)$/,
    blog: /^Latest (from the blog|blog posts)$/,
    faq: /^Frequently asked questions$/,
    others: /^Other (practice exams|.+ domains|AZ-900 skill areas)$/,
    intro: /^How to use these .+ practice questions$/,
    objectives: /^What this (domain|skill area) covers$/,
    source: /^publicly auditable on GitHub$/,
    ready: /^Ready to practice .+\?$/,
  }

  // Vite resolves the exam and question files loaded with import.meta.glob.
  const { createServer } = await import('vite')
  const vite = await createServer({
    configFile: false, envFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    const { examSections } = await vite.ssrLoadModule('/src/lib/exam-page.ts') as typeof import('../src/lib/exam-page')
    for (const code of ['clf-c02', 'aif-c01', 'az-900']) {
      const cert = CERTIFICATIONS[code]
      const path = `/${cert.provider}/${cert.code}`
      const sections = examSections(cert, { hasPosts: code !== az.code })
      for (const domain of [undefined, ...cert.domains]) {
        const url = domain ? `${path}/${getCertDomainSlug(cert, domain.id)}` : path
        expect((await page.goto(url))?.status(), url).toBe(200)
        // Blog cards have their own headings. The source aside has just a link.
        const headings = page.locator('main h2:not(article h2), main aside a[href*="/blob/main/src/data/"]')
        const order = domain ? sections.domain : sections.exam
        const expected = order.filter(s => s.show).map(s => expect.stringMatching(titles[s.id]))
        const actual = (await headings.allTextContents()).map(text => text.trim().replace(/\s+/g, ' '))
        expect(actual, url).toEqual(expected)
      }
    }
  } finally {
    await vite.close()
  }
})

/** What a visitor sees in the head of an exam or domain page, without the words. */
async function pageHead(page: Page, url: string) {
  expect((await page.goto(url))?.status(), url).toBe(200)
  return page.locator('main .stage').evaluate(stage => {
    const seen = (el: Element) => el.checkVisibility() && !el.closest('svg')
    const text = stage.querySelector('.stagger')!
    const panel = stage.querySelector('[class*="bg-[#151A22]"]')
    const colours = new Set<string>()
    for (const el of [stage, ...stage.querySelectorAll('*')].filter(seen)) {
      const style = getComputedStyle(el)
      colours.add(style.color).add(style.backgroundColor).add(style.borderTopColor)
    }
    const stamp = [...text.querySelectorAll('p')].at(-1)!
    return {
      order: [...text.querySelectorAll('*')].filter(seen).map(el => el.tagName.toLowerCase()).join(' '),
      // The panel has one row per domain, so its repeated rows count once.
      panel: panel && seen(panel) ? [...new Set([...panel.querySelectorAll('*')].map(el => `${el.tagName} ${el.className}`))] : [],
      linksAndButtons: [...stage.querySelectorAll('a, button')].filter(seen).length,
      colours: [getComputedStyle(stage).getPropertyValue('--stage-glow').trim(), ...[...colours].sort()],
      words: stage.querySelector('h1 ~ p')!.textContent!.trim().split(/\s+/).length,
      stampLines: Math.round(stamp.getBoundingClientRect().height / parseFloat(getComputedStyle(stamp).lineHeight)),
      height: Math.round(stage.getBoundingClientRect().height),
    }
  })
}

// Every exam opens with the same first screen. The AWS exams set the measure;
// an exam of another company, or a new one, may differ in words only.
const home = Object.values(CERTIFICATIONS).filter(c => c.status === 'active' && c.provider === 'aws')
const guests = Object.values(CERTIFICATIONS).filter(c => c.status !== 'coming-soon' && c.provider !== 'aws')
for (const width of [1280, 390]) {
  for (const kind of ['exam', 'domain'] as const) {
    test(`the head of every ${kind} page has the same parts, colours and size at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 })
      const address = (c: typeof az) => `/${c.provider}/${c.code}${kind === 'domain' ? `/${getCertDomainSlug(c, 1)}` : ''}`
      const measure = []
      for (const cert of home) measure.push(await pageHead(page, address(cert)))
      for (const cert of [...home, ...guests]) {
        const url = address(cert)
        const head = await pageHead(page, url)
        for (const key of ['order', 'panel', 'linksAndButtons', 'colours'] as const) {
          expect.soft(head[key], `${url} ${key}`).toEqual(measure[0][key])
        }
        expect.soft(head.words, `${url} words in the first paragraph`).toBeLessThanOrEqual(Math.max(...measure.map(m => m.words)) + 8)
        expect.soft(head.height, `${url} height`).toBeLessThanOrEqual(Math.max(...measure.map(m => m.height)) + 40)
        if (width === 1280) expect.soft(head.stampLines, `${url} lines of the stamp`).toBe(1)
      }
    })
  }
}

/** Kickers and headings, the table's row names and the size of the platform block. */
async function pageShape(page: Page, cert: Certification, domain?: { id: number; name: string }) {
  const url = `/${cert.provider}/${cert.code}${domain ? `/${getCertDomainSlug(cert, domain.id)}` : ''}`
  expect((await page.goto(url))?.status(), url).toBe(200)
  const texts = await page.locator('main .kicker, main h2:not(article h2)').allTextContents()
  return {
    headings: pagePattern(texts, { code: cert.shortName, ...readProviders()[cert.provider], domain: domain?.name }),
    table: await page.locator('main table th').allTextContents().then(all => all.map(text => text.trim())),
    platformPoints: await page.locator('main section', { hasText: 'Built to mirror the real exam' }).locator('h3').count(),
  }
}

test('every exam has the same kickers, headings, table and platform block down the whole page', async ({ page }) => {
  const [first, ...others] = [...home, ...guests]
  const exam = await pageShape(page, first)
  const domain = await pageShape(page, first, first.domains[0])
  expect(exam.headings.length).toBeGreaterThan(8)
  expect(exam.platformPoints).toBe(4)
  for (const cert of others) {
    expect.soft(await pageShape(page, cert), cert.code).toEqual(exam)
    expect.soft(await pageShape(page, cert, cert.domains[0]), `${cert.code} ${cert.domains[0].name}`).toEqual(domain)
  }
})

test.describe('AZ-900 interactive samples', () => {
  test.use({ javaScriptEnabled: true })
  test.beforeEach(async ({ page }) => {
    await page.goto(hub)
    await expect(page.locator('#samples .sample-question').first()).toHaveAttribute('data-ready', 'true')
  })

  test('sample 1 marks a wrong answer and explains it with a Microsoft link', async ({ page }) => {
    const card = page.locator('#samples .sample-question').first()
    const wrong = card.locator('[data-correct=false]').first()
    const explanation = card.locator('.sample-explanation')
    await expect(explanation).toBeHidden()
    await wrong.click()
    await expect(wrong).toHaveAttribute('aria-pressed', 'true')
    await expect(wrong).toHaveClass(/border-danger/)
    await expect(card.locator('[data-correct=true]')).toHaveClass(/border-success/)
    await expect(explanation).toBeVisible()
    await expect(explanation).toContainText('Correct answer:')
    await expect(explanation.locator('div p').first()).toBeVisible()
    const docs = explanation.getByRole('link', { name: 'Microsoft documentation' })
    await expect(docs).toBeVisible()
    await expect(docs).toHaveAttribute('href', /^https:\/\/(learn|azure)\.microsoft\.com\//)
  })

  test('sample 2 opens with a mouse and keyboard', async ({ page }) => {
    const card = page.locator('#samples .sample-question').nth(1)
    const summary = card.locator('summary')
    const option = card.locator('.sample-option').first()
    await expect(option).toBeHidden()
    await summary.click()
    await expect(option).toBeVisible()
    await summary.click()
    await expect(option).toBeHidden()
    await summary.press('Enter')
    await expect(option).toBeVisible()
  })

  test('a two-answer sample is graded only after the second pick', async ({ page }) => {
    const card = page.locator('#samples details[data-answer-count="2"]').first()
    await card.locator('summary').click()
    const correct = card.locator('[data-correct=true]')
    await expect(correct).toHaveCount(2)
    await correct.first().click()
    await expect(correct.first()).toHaveAttribute('aria-pressed', 'true')
    await expect(correct.first()).toBeEnabled()
    await expect(card.locator('.border-success, .border-danger')).toHaveCount(0)
    await expect(card.locator('.sample-explanation')).toBeHidden()
    await correct.last().click()
    await expect(card.locator('.sample-option:enabled')).toHaveCount(0)
    await expect(card.locator('.sample-option.border-success')).toHaveCount(2)
    await expect(card.locator('.sample-explanation')).toBeVisible()
  })
})

test('regression guard: discovery follows the AZ-900 switch', async ({ page, request }) => {
  for (const path of ['/', '/aws/clf-c02', '/aws/aif-c01']) {
    await page.goto(path)
    expect((await page.locator('a[href^="/azure"]').count()) > 0).toBe(active)
    // The support answer is inside a closed FAQ.
    expect((await page.locator('body').textContent())!.includes('AZ-900')).toBe(active)
  }
  for (const [path, term] of [['/sitemap.xml', '/azure'], ['/llms.txt', 'AZ-900']]) {
    const response = await request.get(path)
    expect(response.ok()).toBe(true)
    expect((await response.text()).includes(term)).toBe(active)
  }
})

test.describe('live state', () => {
  test.skip(!active, 'AZ-900 is hidden: the live-state cases run on the switched-on build')
  test.use({ javaScriptEnabled: true })

  test('the 4 pages are indexable with their own canonical', async ({ page }) => {
    for (const path of [hub, ...areas.map(([slug]) => `${hub}/${slug}`)]) {
      await page.goto(path)
      await expect(page.locator('meta[name=robots]')).toHaveAttribute('content', /^index, follow/)
      await expect(page.locator('link[rel=canonical]')).toHaveAttribute('href', 'https://www.cloudcertprep.io' + path)
    }
  })

  test('the sitemap lists 24 addresses with the 4 pages, and /aws keeps its 301', async ({ request }) => {
    const sitemap = await (await request.get('/sitemap.xml')).text()
    const locs = [...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
    expect(locs).toHaveLength(24)
    for (const path of [hub, ...areas.map(([slug]) => `${hub}/${slug}`)]) {
      expect(locs).toContain('https://www.cloudcertprep.io' + path)
    }
    expect(locs.some(loc => /\/(aws|azure)$/.test(loc))).toBe(false)
    // The preview server does not apply _redirects, so read the built file.
    const redirects = readFileSync(new URL('../dist/_redirects', import.meta.url), 'utf8')
    expect(redirects).toMatch(/^\/aws\s+\/\s+301$/m)
    expect(redirects).toMatch(/^\/azure\s+\/azure\/az-900\s+302$/m)
  })

  test('the home exam list links the AZ-900 page', async ({ page }) => {
    await page.goto('/')
    await expect(page.locator(`#certifications a[href="${hub}"]`)).toHaveCount(1)
    // Microsoft publishes no AZ-900 question count: the tile never says "full".
    await expect(page.locator(`#certifications a[href="${hub}"]`)).toContainText('with a timed mock exam and per-question explanations')
    await expect(page.locator(`#certifications a[href="${hub}"]`)).not.toContainText(/full/i)
    await expect(page.locator('#certifications a[href="/aws/clf-c02"]')).toContainText('with full mock exams')
  })

  test('the practice menu and the cert switcher list the 3 live certs', async ({ page }) => {
    await page.goto('/')
    const trigger = page.getByRole('button', { name: 'Practice', exact: true })
    await expect(async () => {
      if ((await trigger.getAttribute('aria-expanded')) !== 'true') await trigger.click()
      await expect(page.locator(`#site-header a[href="${hub}/practice-exam"]`)).toBeVisible({ timeout: 1000 })
    }).toPass({ timeout: 15000 })
    await expect(page.locator('#site-header a[href$="/practice-exam"]')).toHaveCount(3)
    await expect(page.locator('#site-header a[href$="/domain-practice"]')).toHaveCount(3)
    await expect(page.locator(`#site-header a[href="${hub}/practice-exam"]`)).toContainText('36 questions, timed, scored')
    await expect(page.locator(`#site-header a[href="${hub}/domain-practice"]`)).toContainText('One skill area at a time')
    await expect(page.locator('#site-header a[href="/aws/clf-c02/practice-exam"]')).toContainText('Full-length, timed, scored')
    await expect(page.locator('#site-header a[href="/aws/clf-c02/domain-practice"]')).toContainText('One domain at a time')

    // The cert switcher lives in the mobile drawer on cert pages: grouped by
    // provider once a second provider is live.
    await page.setViewportSize({ width: 390, height: 844 })
    for (const [path, current] of [['/aws/clf-c02', 'CLF-C02'], [hub, 'AZ-900']]) {
      await page.goto(path)
      const toggle = page.getByRole('button', { name: 'Toggle menu' })
      await expect(async () => {
        if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click()
        await expect(page.getByRole('dialog', { name: 'Menu' })).toBeVisible({ timeout: 1000 })
      }).toPass({ timeout: 15000 })
      const drawer = page.getByRole('dialog', { name: 'Menu' })
      await expect(drawer.getByText('AWS', { exact: true })).toBeVisible()
      await expect(drawer.getByText('Azure', { exact: true })).toBeVisible()
      for (const code of ['CLF-C02', 'AIF-C01', 'AZ-900']) {
        await expect(drawer.getByRole('button', { name: new RegExp(`^${code}`) })).toHaveCount(1)
      }
      await expect(drawer.getByRole('button', { name: new RegExp(`^${current}`) })).toHaveAttribute('aria-current', 'true')
    }
  })
})
