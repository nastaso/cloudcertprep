import { describe, it, expect } from 'vitest'
import { tmpdir } from 'node:os'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import {
  CERTIFICATIONS,
  HOME_PROVIDER,
  PROVIDER_HUB_PAGES,
  getActiveTotalQuestions,
  getPublicCerts,
  getSortedCerts,
  providerCrumb,
} from '../data/certifications'
import type { Certification } from '../data/certifications'
import { readExam, readProviders } from '../../scripts/lib/exam-data.mjs'
import { formatCertBlock, llmsFaqEntries, publicCertRedirectLines } from '../../scripts/lib/public-certs.mjs'
import * as hubsScript from '../../scripts/lib/provider-hubs.mjs'

// A second provider can be public (AZ-900 live) while AWS output stays AWS only:
// `/aws` keeps redirecting to `/`, no provider hub reaches the sitemap or
// llms.txt, no AWS exam page grows a provider crumb, and the AWS totals do not
// count Azure. These cases feed the pure helpers a fixture with an active Azure
// cert, so they hold in both switch states.

const aws = CERTIFICATIONS['clf-c02']
const aif = CERTIFICATIONS['aif-c01']
const az = CERTIFICATIONS['az-900']
const activeAz: Certification = { ...az, status: 'active' }
const fixture = [aws, aif, activeAz]

describe('provider hub pages (none exist today)', () => {
  it('the TypeScript set and the build-script mirror are both empty and equal', () => {
    expect(hubsScript.HOME_PROVIDER).toBe(HOME_PROVIDER)
    expect([...PROVIDER_HUB_PAGES]).toEqual([])
    expect([...hubsScript.PROVIDER_HUB_PAGES]).toEqual([...PROVIDER_HUB_PAGES])
  })

  it('no provider crumb for an AWS exam page, even when Azure is public', () => {
    expect(providerCrumb('aws')).toBeNull()
    expect(providerCrumb('azure')).toBeNull()
  })

  it('a provider that has a hub page gets its crumb', () => {
    expect(providerCrumb('aws', new Set(['aws']))).toEqual({ label: 'AWS', to: '/aws' })
    expect(providerCrumb('azure', new Set(['aws']))).toBeNull()
  })

  it('build script: no hub routes while no hub page exists, with Azure public', () => {
    expect(hubsScript.hubProviders(['aws', 'azure'])).toEqual([])
    expect(hubsScript.hubProviders(['aws', 'azure'], new Set(['aws']))).toEqual(['aws'])
  })

  it('build script: /aws keeps its 301 to the home while it has no hub page', () => {
    expect(hubsScript.providerHubRedirectLines(['aws'])).toEqual(['/aws    /    301'])
    expect(hubsScript.providerHubRedirectLines(['aws', 'azure'])).toEqual(['/aws    /    301'])
    expect(hubsScript.providerHubRedirectLines(['aws', 'azure'], new Set(['aws']))).toEqual([])
  })
})

describe('public exam text', () => {
  it('uses Nimbus data for its redirect, guide, modules and FAQ', () => {
    const dir = mkdtempSync(join(tmpdir(), 'exam-data-'))
    try {
      const cert = {
        ...activeAz, provider: 'nimbus', code: 'nb-100', name: 'Nimbus Basics', shortName: 'NB-100',
        domains: [{ name: 'Core Ideas' }, { name: 'Compute' }], totalQuestions: 10, scoreIsBenchmark: false,
      }
      const nimbus = { guideNoun: 'study plan', partName: 'module', disclaimer: 'Independent of Nimbus.' }
      writeFileSync(join(dir, 'providers.json'), JSON.stringify({ nimbus }))
      expect(readExam(cert.code, dir)).toEqual({ code: cert.code })
      expect(llmsFaqEntries(readExam(cert.code, dir))).toEqual([])
      const entry = { question: 'How long?', answer: '45 minutes.' }
      mkdirSync(join(dir, cert.code))
      writeFileSync(join(dir, cert.code, 'exam.json'), JSON.stringify({
        code: cert.code, faq: [entry, { ...entry, excludeFromLlms: true }],
      }))
      expect(llmsFaqEntries(readExam(cert.code, dir))).toEqual([entry])
      expect(publicCertRedirectLines([cert])).toEqual(['/nimbus    /nimbus/nb-100    302'])
      const text = formatCertBlock(cert, 'https://example.org', readProviders(dir).nimbus)
      expect(text).toContain('aligned to the current NB-100 study plan.')
      expect(text).toContain('10 questions across 2 modules (Core Ideas, Compute)')
      expect(text).toContain(nimbus.disclaimer)
      expect(text).not.toMatch(/practice benchmark|a link to/)
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })

  it('keeps the Azure benchmark and documentation wording', () => {
    const text = formatCertBlock({ ...activeAz, totalQuestions: 454 }, 'https://example.org')
    expect(text).toContain('scored 100 to 1000 with 700 shown as a practice benchmark')
    expect(text).toContain('a link to Microsoft documentation, aligned to the current AZ-900 study guide.')
    expect(text).toContain('454 questions across 3 skill areas')
  })
})

describe('AWS totals and lists with a second public provider', () => {
  const sum = (c: Certification) => c.domains.reduce((s, d) => s + d.questionCount, 0)

  it('getActiveTotalQuestions("aws") counts AWS only', () => {
    expect(getActiveTotalQuestions('aws', fixture)).toBe(sum(aws) + sum(aif))
    expect(getActiveTotalQuestions('aws', fixture)).toBe(1469)
  })

  it('getActiveTotalQuestions() with no provider still counts every active cert', () => {
    expect(getActiveTotalQuestions(undefined, fixture)).toBe(sum(aws) + sum(aif) + sum(activeAz))
  })

  it('getActiveTotalQuestions("azure") counts Azure only', () => {
    expect(getActiveTotalQuestions('azure', fixture)).toBe(454)
  })

  it('getPublicCerts: active certs only, AWS filter drops every other provider', () => {
    const all = getPublicCerts()
    expect(all.every(c => c.status === 'active')).toBe(true)
    expect(all).toEqual(getSortedCerts().filter(c => c.status === 'active'))
    const onlyAws = getPublicCerts('aws')
    expect(onlyAws.length).toBeGreaterThan(0)
    expect(onlyAws.every(c => c.provider === 'aws' && c.status === 'active')).toBe(true)
  })
})

// The generated public files, read from the committed copies. PUBLIC_DIR lets a
// scratch build be checked without touching the tree. These hold in the OFF
// state (AZ-900 hidden) and in the ON state (AZ-900 live).
describe('generated public files stay AWS-only for provider hubs', () => {
  const dir = process.env.PUBLIC_DIR ?? 'public'
  const read = (f: string) => readFileSync(join(dir, f), 'utf8')

  it('sitemap lists no provider hub', () => {
    const locs = [...read('sitemap.xml').matchAll(/<loc>([^<]+)<\/loc>/g)].map(m => m[1])
    expect(locs).not.toContain('https://www.cloudcertprep.io/aws')
    expect(locs).not.toContain('https://www.cloudcertprep.io/azure')
  })

  it('_redirects keeps /aws to / as a 301', () => {
    expect(read('_redirects')).toMatch(/^\/aws {4}\/ {4}301$/m)
  })

  it('keeps each AWS exam entry byte-identical to llms.txt', () => {
    for (const cert of [aws, aif]) {
      const totalQuestions = cert.domains.reduce((sum, d) => sum + d.questionCount, 0)
      const text = formatCertBlock({ ...cert, totalQuestions }, 'https://www.cloudcertprep.io')
      expect(read('llms.txt')).toContain(`\n\n${text}\n\n`)
    }
  })

  it('llms.txt has no provider hub bullet', () => {
    const llms = read('llms.txt')
    expect(llms).not.toMatch(/\[AWS Certifications\]/)
    expect(llms).not.toMatch(/\[AZURE Certifications\]/)
  })

  it('the generated question counts file is the generator output, untouched by this step', () => {
    expect(existsSync(join('src', 'lib', 'generated', 'question-counts.ts'))).toBe(true)
    expect(readFileSync(join('src', 'lib', 'generated', 'question-counts.ts'), 'utf8')).not.toContain('AWS_ACTIVE')
  })
})
