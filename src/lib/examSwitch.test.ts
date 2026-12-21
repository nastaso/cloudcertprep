import { describe, it, expect, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CERTIFICATIONS,
  getCertTotalQuestions,
  isCertPublic,
  providerOf,
  savesAttempts,
  type Certification,
} from '../data/certifications'
import * as registry from '../data/certifications'
import { extraProviders, footerPracticeLinks } from '../components/footer-links'
import { FAQ_ENTRIES } from './seo-data'
import { getFaqEntries, insertSupportSentence, SUPPORTED_CERTS_QUESTION } from './faq-entries'
import site from '../data/az-900/exam.json'
import * as publicCerts from '../../scripts/lib/public-certs.mjs'

const az = CERTIFICATIONS['az-900']
const live = az.status === 'active'
const fixture = (status: Certification['status']): Record<string, Certification> => ({
  'clf-c02': CERTIFICATIONS['clf-c02'],
  'aif-c01': CERTIFICATIONS['aif-c01'],
  'saa-c03': { ...CERTIFICATIONS['saa-c03'], status: 'coming-soon' },
  'az-900': { ...az, status },
})

describe('isCertPublic (the one switch)', () => {
  it('is true only for an active cert', () => {
    expect(isCertPublic('az-900', fixture('active'))).toBe(true)
    expect(isCertPublic('az-900', fixture('local'))).toBe(false)
    expect(isCertPublic('saa-c03', fixture('active'))).toBe(false)
    expect(isCertPublic('nope')).toBe(false)
    expect(isCertPublic('clf-c02')).toBe(true)
  })

  it('reads the real switch', () => {
    expect(isCertPublic('az-900')).toBe(live)
  })
})

describe('savesAttempts (saving no longer follows the switch)', () => {
  it('an active cert with saveAttempts false saves nothing', () => {
    expect(savesAttempts({ ...az, status: 'active', saveAttempts: false })).toBe(false)
  })

  it('an active cert without the flag saves as today', () => {
    expect(savesAttempts({ ...az, status: 'active', saveAttempts: undefined })).toBe(true)
    expect(savesAttempts(CERTIFICATIONS['clf-c02'])).toBe(true)
    expect(savesAttempts(CERTIFICATIONS['aif-c01'])).toBe(true)
  })

  it('a local cert never saves', () => {
    expect(savesAttempts({ ...az, status: 'local', saveAttempts: undefined })).toBe(false)
  })

  it('AZ-900 saves nothing in both switch states', () => {
    expect(az.saveAttempts).toBe(false)
    expect(savesAttempts(fixture('local')['az-900'])).toBe(false)
    expect(savesAttempts(fixture('active')['az-900'])).toBe(false)
  })

  it('the mock and domain practice decide saving and sign-in nudges through savesAttempts only', () => {
    for (const file of ['src/pages/_MockExam.tsx', 'src/pages/_DomainPractice.tsx']) {
      const src = readFileSync(file, 'utf8')
      expect(src, file).not.toMatch(/cert\.status/)
      expect(src, file).toMatch(/savesAttempts\(cert\)/)
      expect(src, file).not.toContain('is a preview')
      expect(src, file).toContain('results are not saved to an account yet.')
    }
  })
})

describe('footer practice links', () => {
  const aws = [
    { href: '/aws/clf-c02', label: 'Cloud Practitioner' },
    { href: '/aws/aif-c01', label: 'AI Practitioner' },
  ]
  const azure = { href: '/azure/az-900', label: 'Azure Fundamentals' }

  it.each(['local', 'active'] as const)('lists the public exams with AZ-900 %s', status => {
    const certs = Object.values(fixture(status)).filter(cert => cert.status === 'active')
    const spy = vi.spyOn(registry, 'getPublicCerts').mockReturnValue(certs)
    try {
      expect(footerPracticeLinks()).toEqual(status === 'active' ? [...aws, azure] : aws)
    } finally {
      spy.mockRestore()
    }
  })

  it('follows the real switch by default', () => {
    expect(footerPracticeLinks().some(link => link.href === azure.href)).toBe(live)
    expect(footerPracticeLinks()).toHaveLength(Object.values(CERTIFICATIONS).filter(c => c.status === 'active').length)
    expect(extraProviders().some(p => p.code === az.provider)).toBe(live)
  })

  it('includes the Microsoft notice on its own pages in both states', () => {
    expect(extraProviders(az.provider)).toContainEqual(providerOf(az))
    expect(providerOf(az).disclaimer).toBe('Not affiliated with or endorsed by Microsoft.')
  })
})

describe('generic FAQ answer', () => {
  const generic = FAQ_ENTRIES.find(e => e.question === SUPPORTED_CERTS_QUESTION)!

  it('the literal answer in seo-data.ts is unchanged (the llms.txt parser reads it)', () => {
    expect(generic.answer.startsWith('CloudCertPrep currently supports AWS Certified Cloud Practitioner (CLF-C02) and AWS Certified AI Practitioner (AIF-C01). Additional')).toBe(true)
  })

  it('leaves the registry entries untouched while AZ-900 is local', () => {
    expect(getFaqEntries(fixture('local'))).toBe(FAQ_ENTRIES)
  })

  it('adds the sentence to that answer only when AZ-900 is public', () => {
    const entries = getFaqEntries(fixture('active'))
    expect(entries).toHaveLength(FAQ_ENTRIES.length)
    const answer = entries.find(e => e.question === SUPPORTED_CERTS_QUESTION)!.answer
    expect(answer).toBe(
      'CloudCertPrep currently supports AWS Certified Cloud Practitioner (CLF-C02) and AWS Certified AI Practitioner (AIF-C01). ' +
        `${site.supportSentence} ` +
        generic.answer.split('(AIF-C01). ')[1],
    )
    const changed = entries.filter((e, i) => e !== FAQ_ENTRIES[i])
    expect(changed.map(e => e.question)).toEqual([SUPPORTED_CERTS_QUESTION])
  })

  it('the build script inserts the same sentence the same way', () => {
    expect(publicCerts.insertSupportSentence(generic.answer, site.supportSentence)).toBe(
      insertSupportSentence(generic.answer, site.supportSentence),
    )
  })
})

describe('build script helpers (scripts/lib/public-certs.mjs)', () => {
  it('/azure redirect only when AZ-900 is public', () => {
    expect(publicCerts.publicCertRedirectLines(Object.values(fixture('local')))).toEqual([])
    expect(publicCerts.publicCertRedirectLines(Object.values(fixture('active')))).toEqual(['/azure    /azure/az-900    302'])
  })

  it('the llms.txt FAQ entries for AZ-900 are the JSON answers without the voice one', () => {
    const entries = publicCerts.llmsFaqEntries(site)
    expect(entries).toHaveLength(site.faq.length - 1)
    expect(entries.map((e: { question: string }) => e.question)).not.toContain('Is the AZ-900 exam hard?')
    expect(entries[0]).toEqual({ question: site.faq[0].question, answer: site.faq[0].answer })
  })

  it('the AZ-900 llms.txt entry says study guide, skill areas and practice benchmark, never a pass mark', () => {
    const totalQuestions = getCertTotalQuestions(az.code)
    const entry = publicCerts.formatCertBlock({ ...az, totalQuestions }, 'https://www.cloudcertprep.io')
    expect(entry).toContain('**Microsoft Azure Fundamentals (AZ-900)**')
    expect(entry).toContain('(https://www.cloudcertprep.io/azure/az-900): 36-question practice mock, 45 minutes, scored 100 to 1000 with 700 shown as a practice benchmark')
    expect(entry).toContain('aligned to the current AZ-900 study guide')
    expect(entry).toContain('[Cloud Concepts](https://www.cloudcertprep.io/azure/az-900/cloud-concepts)')
    expect(entry).toContain(`${totalQuestions} questions across 3 skill areas`)
    expect(entry).toContain(providerOf(az).disclaimer)
    expect(entry).not.toMatch(/to pass|exam guide|domains/)
  })
})

describe('Microsoft trademark wording', () => {
  it('does not make Microsoft trademark claims', () => {
    const files = [
      'src/pages/terms.astro',
      'src/components/Footer.tsx',
      'src/components/footer-links.ts',
      'src/layouts/BaseLayout.astro',
      'src/data/az-900/exam.json',
      'src/data/providers.json',
    ]
    for (const file of files) {
      const text = readFileSync(file, 'utf8')
        .split('\n')
        .filter(line => !/^\s*(\/\/|\/?\*)/.test(line))
        .join('\n')
      const sentences = text.split(/\."?,?\s+/)
      const bad = sentences.filter(s => /Microsoft/.test(s) && /trademark/i.test(s))
      expect(bad, file).toEqual([])
    }
  })
})

describe('public files follow the switch', () => {
  const dir = process.env.PUBLIC_DIR ?? 'public'
  const llms = readFileSync(join(dir, 'llms.txt'), 'utf8')
  const redirects = readFileSync(join(dir, '_redirects'), 'utf8')

  it('llms.txt names AZ-900 and the support sentence only when public', () => {
    expect(llms.includes(site.supportSentence)).toBe(live)
    expect(llms.includes('**Microsoft Azure Fundamentals (AZ-900)**')).toBe(live)
  })

  it('_redirects has the /azure 302 only when public, and the /aws 301 always', () => {
    expect(/^\/azure\s+\/azure\/az-900\s+302$/m.test(redirects)).toBe(live)
    expect(redirects).toMatch(/^\/aws\s+\/\s+301$/m)
  })
})
