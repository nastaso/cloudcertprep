import { describe, it, expect, afterEach } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CERTIFICATIONS, HOME_PROVIDER } from '../data/certifications'
import {
  getHiddenCertCodes,
  getPublicCertPaths,
  isHiddenCertRoute,
  readRegistryCerts,
} from '../../scripts/lib/registry.mjs'

describe('isHiddenCertRoute', () => {
  it('is true for the hub and every page under a hidden cert', () => {
    expect(isHiddenCertRoute('/azure/az-900', ['az-900'])).toBe(true)
    expect(isHiddenCertRoute('/azure/az-900/cloud-concepts', ['az-900'])).toBe(true)
    expect(isHiddenCertRoute('/azure/az-900/practice-exam', ['az-900'])).toBe(true)
  })

  it('is false for AWS certs and for the root, the provider folder and other pages', () => {
    expect(isHiddenCertRoute('/aws/clf-c02', ['az-900'])).toBe(false)
    expect(isHiddenCertRoute('/aws/clf-c02/cloud-concepts', ['az-900'])).toBe(false)
    expect(isHiddenCertRoute('/', ['az-900'])).toBe(false)
    expect(isHiddenCertRoute('/azure', ['az-900'])).toBe(false)
    expect(isHiddenCertRoute('/terms', ['az-900'])).toBe(false)
  })

  it('is false for everything when no cert is hidden (the switch is on)', () => {
    expect(isHiddenCertRoute('/azure/az-900', [])).toBe(false)
  })
})

describe('getPublicCertPaths for the indexing diagnostic', () => {
  const az = (status: string) => ({
    code: 'az-900',
    provider: 'azure',
    status,
    level: 'foundational',
    domains: [
      { name: 'Cloud Concepts', slug: 'cloud-concepts', questionCount: 97 },
      { name: 'Architecture and Services', slug: 'architecture-and-services', questionCount: 226 },
      { name: 'Management and Governance', slug: 'management-and-governance', questionCount: 133 },
    ],
  })
  const clf = { code: 'clf-c02', provider: 'aws', status: 'active', level: 'foundational', domains: [] }

  it('is empty while the switch is off', () => {
    expect(getPublicCertPaths([clf, az('local')])).toEqual([])
  })

  it('lists the exam page and the 3 skill areas when the switch is on, and no AWS page', () => {
    expect(getPublicCertPaths([clf, az('active')])).toEqual([
      '/azure/az-900',
      '/azure/az-900/cloud-concepts',
      '/azure/az-900/architecture-and-services',
      '/azure/az-900/management-and-governance',
    ])
  })

  it('follows the real registry', () => {
    const count = Object.values(CERTIFICATIONS)
      .filter(c => c.status === 'active' && c.provider !== HOME_PROVIDER)
      .reduce((n, c) => n + 1 + c.domains.length, 0)
    expect(getPublicCertPaths(readRegistryCerts())).toHaveLength(count)
  })

  it('adds the Nimbus exam and its modules in registry order', () => {
    const nimbus = { ...clf, provider: 'nimbus', code: 'nb-100', domains: [{ slug: 'core-ideas' }] }
    expect(getPublicCertPaths([clf, az('active'), nimbus])).toEqual([
      ...getPublicCertPaths([az('active')]), '/nimbus/nb-100', '/nimbus/nb-100/core-ideas',
    ])
  })
})

describe('registry parser of the build scripts', () => {
  it('reads every cert of certifications.ts with provider, status and domains', () => {
    const certs = readRegistryCerts()
    expect(certs.map(c => c.code).sort()).toEqual(Object.keys(CERTIFICATIONS).sort())
    const az = certs.find(c => c.code === 'az-900')!
    for (const cert of certs) {
      expect(cert.yesnoRows).toBe(CERTIFICATIONS[cert.code].yesnoRows)
      expect(cert.learnUrlRequired).toBe(CERTIFICATIONS[cert.code].learnUrlRequired ?? false)
    }
    expect(az.provider).toBe('azure')
    expect(az.status).toBe(CERTIFICATIONS['az-900'].status)
    expect(az.domains.map(d => d.slug)).toEqual(['cloud-concepts', 'architecture-and-services', 'management-and-governance'])
  })

  it('lists the local certs as hidden', () => {
    const hidden = getHiddenCertCodes(readRegistryCerts())
    const expected = Object.values(CERTIFICATIONS).filter(c => c.status === 'local').map(c => c.code)
    expect(hidden).toEqual(expected)
  })
})

// The real graph guard on a small fake dist: a noindex cert hub with no inbound
// link fails as ORPHAN while its cert is live-but-noindex, and passes while the
// cert is hidden.
describe('validate-internal-graph with a hidden cert hub', () => {
  const SCRIPT = join(process.cwd(), 'scripts', 'validate-internal-graph.mjs')
  let dir = ''
  afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = '' })

  const page = (path: string, robots: string, links: string[]) =>
    `<!doctype html><html><head><meta name="robots" content="${robots}">` +
    `<link rel="canonical" href="https://www.cloudcertprep.io${path}"></head><body>` +
    '<main>' + links.map(l => `<a href="${l}">Practice questions</a>`).join('') + '</main></body></html>'

  function run(hiddenCodes: string) {
    dir = mkdtempSync(join(tmpdir(), 'graph-hidden-'))
    mkdirSync(join(dir, 'aws', 'clf-c02'), { recursive: true })
    mkdirSync(join(dir, 'azure', 'az-900'), { recursive: true })
    writeFileSync(join(dir, 'index.html'), page('/', 'index, follow', ['/aws/clf-c02']))
    writeFileSync(join(dir, 'aws', 'clf-c02.html'), page('/aws/clf-c02', 'index, follow',
      ['/', '/aws/clf-c02/a', '/aws/clf-c02/b', '/aws/clf-c02/c']))
    for (const n of ['a', 'b', 'c']) {
      const others = ['a', 'b', 'c'].filter(x => x !== n).map(x => `/aws/clf-c02/${x}`)
      writeFileSync(join(dir, 'aws', 'clf-c02', `${n}.html`),
        page(`/aws/clf-c02/${n}`, 'index, follow', ['/aws/clf-c02', '/', ...others]))
    }
    // The hidden hub links out (to the home) but nothing links to it.
    writeFileSync(join(dir, 'azure', 'az-900.html'), page('/azure/az-900', 'noindex, nofollow', ['/']))
    const r = spawnSync(process.execPath, [SCRIPT], {
      env: { ...process.env, INTERNAL_GRAPH_DIST: dir, INTERNAL_GRAPH_HIDDEN: hiddenCodes },
      encoding: 'utf8',
    })
    return { status: r.status, out: `${r.stdout}\n${r.stderr}` }
  }

  it('fails a noindex cert hub that nothing links to when the cert is not hidden', () => {
    const { status, out } = run('')
    expect(out).toContain('ORPHAN: /azure/az-900')
    expect(status).toBe(1)
  })

  it('lets that hub pass while the cert is hidden', () => {
    const { status, out } = run('az-900')
    expect(out).not.toContain('/azure/az-900 has zero inbound')
    expect(out).toContain('0 violations')
    expect(status).toBe(0)
  })
})
