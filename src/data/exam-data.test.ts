import { describe, it, expect, beforeAll, afterAll } from 'vitest'
import { spawnSync } from 'node:child_process'
import { closeSync, cpSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CERTIFICATIONS, getCertDomainCounts, getCertTotalQuestions, HOME_PROVIDER } from './certifications'
import { getExam, type ExamData } from './exams'
import { loadDomainQuestions } from './questions'
import { isPlayable } from '../lib/exam-page'
import { findLabelViolations, parsePinnedLabel } from '../../scripts/lib/pinned-labels.mjs'
import { fkGrade } from '../../scripts/lib/readability.mjs'
import site from './az-900/exam.json'

const files = import.meta.glob<ExamData>('./*/exam.json', { eager: true, import: 'default' })

for (const [path, exam] of Object.entries(files)) {
  const code = path.split('/')[1]
  const cert = CERTIFICATIONS[code]
  describe(path, () => {
    it('matches its folder and registry entry and uses known placeholders', () => {
      expect(exam.code).toBe(code)
      expect(cert?.code).toBe(code)
      for (const [, name] of JSON.stringify(exam).matchAll(/\{([^{}"]+)\}/g)) {
        expect(['count', 'label', 'total', 'area', 'range']).toContain(name)
      }
    })

    it('keeps labels within bank counts and samples in their own domains', async () => {
      const banks: Record<string, Set<string>> = {}
      const domains: Record<string, number> = {}
      for (const { id } of cert.domains) {
        if (!exam.labels && !exam.samples?.exam?.[id] && !exam.samples?.domains?.[id]) continue
        const bank = await loadDomainQuestions(code, id)
        banks[id] = new Set(bank.map(q => q.id))
        domains[id] = bank.length
      }
      if (exam.labels) {
        const total = Object.values(domains).reduce((sum, n) => sum + n, 0)
        expect(Object.keys(exam.labels.domains)).toEqual(Object.keys(domains))
        expect(findLabelViolations(exam.labels, { total, domains })).toEqual([])
      }
      for (const picks of [exam.samples?.exam, exam.samples?.domains]) {
        for (const [domain, ids] of Object.entries(picks ?? {})) {
          expect(banks[domain], `domain ${domain}`).toBeDefined()
          for (const id of ids) expect(banks[domain], `domain ${domain}`).toContain(id)
        }
      }
    })

    it('resolves FAQ sources and links phrases in the answers', () => {
      const keys = Object.keys(exam.sources ?? {})
      for (const entry of exam.faq ?? []) {
        for (const link of entry.links ?? []) {
          expect(keys, entry.question).toContain(link.source)
          expect(entry.answer, entry.question).toContain(link.text)
        }
      }
    })
  })
}

it('requires a FAQ for each playable exam outside the home provider', () => {
  for (const cert of Object.values(CERTIFICATIONS)) {
    if (isPlayable(cert) && cert.provider !== HOME_PROVIDER) {
      expect(getExam(cert.code).faq?.length ?? 0, cert.code).toBeGreaterThan(0)
    }
  }
})

const lede = site.head.lede
const answer = (question: string) => site.faq.find(entry => entry.question === question)?.answer ?? ''

describe('AZ-900 exam copy', () => {
  it('opens with both practice terms, once each', () => {
    for (const phrase of ['AZ-900 practice test', 'practice exam', 'Microsoft Azure Fundamentals']) {
      expect(lede.split(phrase)).toHaveLength(2)
    }
  })

  it('keeps the FAQ answers at or below grade 9.5', () => {
    expect(fkGrade(site.faq.map(entry => entry.answer).join(' '))).toBeLessThanOrEqual(9.5)
  })

  it('has 18 custom answers, with only the difficulty opinion excluded from llms.txt', () => {
    expect(site.faq).toHaveLength(18)
    expect(site.faq.filter(entry => entry.excludeFromLlms).map(entry => entry.question)).toEqual(['Is the AZ-900 exam hard?'])
    expect(answer('Can I retake the AZ-900 exam if I fail?')).toContain('24 hours after the first attempt')
    expect(answer('Does every question have an explanation?')).toContain('a link to Microsoft documentation')
    expect(JSON.stringify(site.faq)).not.toMatch(/spaced repetition|adaptive|progress tracking/i)
  })

  it('quotes Microsoft only in its own words and with the date its exam page shows', () => {
    expect(answer('Is AZ-900 for beginners?')).toContain('lists the level as Beginner')
    expect(answer('Is AZ-900 for beginners?')).toContain('“a common starting point in a journey towards a career in Azure.”')
    expect(answer('What is AZ-900?')).toContain('“foundational knowledge of cloud concepts, core Azure services, plus Azure management and governance features and tools” (Azure Fundamentals exam page, 20 Jul 2026)')
    expect(answer('Is the AZ-900 exam open book?')).toContain('“access to Learn is NOT available on Fundamentals exams”')
    expect(site.head.lede).not.toMatch(/study guide/i)
    // The exam page shows 07/20/2026. Its meta date (13 Nov) is never printed.
    expect(answer('Is AZ-900 for beginners?')).toContain('exam page (20 Jul 2026)')
    expect(JSON.stringify(site)).not.toContain('13 Nov')
    // One date for the study guide on every page: the date of its skills list.
    expect(JSON.stringify(site)).not.toMatch(/study guide[ ,(]+\d{1,2} \w{3} 2026/)
  })

  it('quotes Microsoft word for word on retakes', () => {
    const retakes = answer('Can I retake the AZ-900 exam if I fail?')
    expect(retakes).toContain('You can retake it 24 hours after the first attempt')
    expect(retakes).toContain('A 14-day waiting period is imposed between all subsequent attempts (up to 5).')
    expect(retakes).toContain('You may not take a given exam more than five (5) times within a 12-month period from the first attempt')
  })

  it('distinguishes the Microsoft assessment and describes the public bank accurately', () => {
    const free = site.faq.find(f => f.question === 'Is there a free AZ-900 practice test?')
    expect(free?.answer).toContain('Its questions \u201care not the same as what you will see on the exam\u201d')
    expect(free?.answer).toContain('There is no PDF download. You can practice online or read the full question bank on GitHub.')
    expect(site.faq.map(f => f.question)).toContain('Do the AZ-900 practice questions cover the current study guide?')
  })

  it('answers count, time, score, fee, retakes and expiry, each with its Microsoft page', () => {
    const sources: Record<string, string[]> = {
      'How many questions are on the AZ-900 exam?': ['expect'],
      'How long is the AZ-900 exam?': ['time'],
      'What is the AZ-900 passing score?': ['score'],
      'How much does the AZ-900 exam cost?': ['exam'],
      'Can I retake the AZ-900 exam if I fail?': ['exam', 'retake'],
      'Does the AZ-900 certification expire?': ['renew'],
    }
    for (const [question, keys] of Object.entries(sources)) {
      expect(site.faq.find(f => f.question === question)?.links?.map(l => l.source), question).toEqual(keys)
    }
  })

  it('links every dated Microsoft page an answer names, with link text taken from the answer', () => {
    for (const entry of site.faq) {
      const links = entry.links ?? []
      for (const link of links) {
        expect(entry.answer).toContain(link.text)
        expect(site.sources).toHaveProperty(link.source)
      }
      // An answer that dates a Microsoft page names it, so it carries a link.
      if (/\((?:\d{1,2} \w{3} 2026|checked \d{1,2} \w{3} 2026)\)|, \d{1,2} \w{3} 2026\)/.test(entry.answer)) {
        expect(links.length, entry.question).toBeGreaterThan(0)
      }
    }
  })

  it('answers the dumps question in full, with no claim about Microsoft rules', () => {
    const dumps = answer('Does CloudCertPrep provide AZ-900 exam dumps?')
    const words = dumps.split(/\s+/).length
    expect(words).toBeGreaterThanOrEqual(50)
    expect(words).toBeLessThanOrEqual(65)
    for (const part of ['original', 'Microsoft Learn', 'free', 'GitHub']) expect(dumps).toContain(part)
    expect(dumps).not.toMatch(/\bwe\b|\bour\b|agreement|revoked/i)
  })

  it('answers scheduling from the Microsoft pages and links the exam page', () => {
    const entry = site.faq.find(f => f.question === 'How do I schedule the AZ-900 exam, and can I take it at home?')
    expect(entry?.answer).toContain('Under Schedule through Pearson Vue, select Schedule exam.')
    expect(entry?.answer).toContain('test center or an online proctored exam at home or in an office')
    expect(entry?.links?.map(l => l.source)).toEqual(['exam', 'online'])
  })
})

const { labels } = site
const real = { total: getCertTotalQuestions(site.code), domains: getCertDomainCounts(site.code) }

describe('parsePinnedLabel', () => {
  it('reads the number of a "N+" label', () => {
    expect(parsePinnedLabel('450+')).toBe(450)
    expect(parsePinnedLabel('95+')).toBe(95)
  })

  it('rejects anything that is not "N+"', () => {
    expect(parsePinnedLabel('457')).toBeNull()
    expect(parsePinnedLabel('about 450+')).toBeNull()
    expect(parsePinnedLabel('')).toBeNull()
  })
})

describe('pinned AZ-900 labels', () => {
  it('are rounded down: 450+ for the exam page, 95+, 225+ and 130+ for the skill areas', () => {
    expect(labels).toEqual({ total: '450+', domains: { 1: '95+', 2: '225+', 3: '130+' } })
  })

  it('fail on a total of 457+', () => {
    const v = findLabelViolations({ ...labels, total: '457+' }, real)
    expect(v).toHaveLength(1)
    expect(v[0]).toContain('457+')
  })

  it('fail on a skill-area label above its count', () => {
    const v = findLabelViolations({ ...labels, domains: { ...labels.domains, 2: '228+' } }, real)
    expect(v.join(' ')).toContain('228+')
  })

  it('fail on a label that is not in the "N+" form, and on a missing domain label', () => {
    expect(findLabelViolations({ ...labels, total: '456' }, real)).toHaveLength(1)
    expect(findLabelViolations({ total: '450+', domains: { 1: '95+' } }, real)).toHaveLength(2)
  })
})

describe('validate-questions fails the build when a label is above the real count', () => {
  const SCRIPT = join(process.cwd(), 'scripts', 'validate-questions.mjs')
  let root = ''
  beforeAll(() => {
    root = mkdtempSync(join(tmpdir(), 'validate-labels-'))
    cpSync(join(process.cwd(), 'src', 'data', 'az-900'), join(root, 'az-900'), { recursive: true })
  })
  afterAll(() => { if (root) rmSync(root, { recursive: true, force: true }) })

  const run = (labels: ExamData['labels']) => {
    writeFileSync(join(root, 'az-900', 'exam.json'), JSON.stringify({ ...site, labels }))
    // Capture both streams in a file so the validator can flush them before exit.
    const log = join(root, 'validation.log')
    const fd = openSync(log, 'w')
    try {
      const result = spawnSync(process.execPath, [SCRIPT], {
        env: { ...process.env, VALIDATE_DATA_DIR: root },
        stdio: ['ignore', fd, fd],
      })
      if (result.error) throw result.error
      return { status: result.status, out: readFileSync(log, 'utf8') }
    } finally {
      closeSync(fd)
    }
  }

  it('passes the pinned labels', () => {
    const { status, out } = run(labels)
    expect(out).toContain('All questions valid.')
    expect(status).toBe(0)
  })

  it('fails a total label of 457+', () => {
    const { status, out } = run({ ...labels, total: '457+' })
    expect(out).toContain('az-900/exam.json: total label "457+"')
    expect(status).toBe(1)
  })

  it('fails a skill-area label above the real count', () => {
    const { status, out } = run({ ...labels, domains: { ...labels.domains, 3: '134+' } })
    expect(out).toContain('az-900/exam.json: domain 3 label "134+"')
    expect(status).toBe(1)
  })
})

describe('question types named on the pages', () => {
  const names: Record<string, string> = { yesno: 'yes/no', dropdown: 'dropdown', matching: 'matching', ordering: 'ordering', multi: 'multiple response', single: 'multiple choice' }

  it('are the ones the AZ-900 bank really holds and the mock draws', async () => {
    const found = new Set<string>()
    for (const { id } of CERTIFICATIONS['az-900'].domains) {
      for (const q of await loadDomainQuestions('az-900', id)) {
        found.add(names[q.display === 'dropdown' ? 'dropdown' : q.type ?? (q.isMultiAnswer ? 'multi' : 'single')])
      }
    }
    const { examFormat, formatTargets } = CERTIFICATIONS['az-900']
    expect([...found].sort()).toEqual([...examFormat!.practiceQuestionTypes!].sort())
    expect(Object.keys(formatTargets!).map(type => names[type]).sort()).toEqual([...found].sort())
  })
})
