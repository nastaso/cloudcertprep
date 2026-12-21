import { describe, it, expect, afterEach } from 'vitest'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { CERTIFICATIONS } from '../data/certifications'
import { getCertDomainSlug } from '../data/certifications'

// scripts/check-readability.mjs run inside a small fake dist (it reads `dist/`
// from the working directory).
const SCRIPT = join(process.cwd(), 'scripts', 'check-readability.mjs')
let dir = ''
afterEach(() => { if (dir) rmSync(dir, { recursive: true, force: true }); dir = '' })

const INTRO = '<section class="space-y-4 text-text-muted"><p>Cloud ideas are easy. Read each one. Then try a question.</p></section>'
const NO_INTRO = '<main><p>Nothing to grade here.</p></main>'

function build(opts: { azure: boolean; skip?: string }) {
  dir = mkdtempSync(join(tmpdir(), 'readability-'))
  const certs = ['clf-c02', ...(opts.azure ? ['az-900'] : [])]
  for (const code of certs) {
    const cert = CERTIFICATIONS[code]
    const folder = join(dir, 'dist', cert.provider)
    mkdirSync(join(folder, code), { recursive: true })
    writeFileSync(join(folder, `${code}.html`), NO_INTRO)
    for (const d of cert.domains) {
      const slug = getCertDomainSlug(cert, d.id)
      const html = `/${cert.provider}/${code}/${slug}` === opts.skip ? NO_INTRO : INTRO
      writeFileSync(join(folder, code, `${slug}.html`), html)
    }
  }
  const r = spawnSync(process.execPath, [SCRIPT], { cwd: dir, encoding: 'utf8' })
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` }
}

describe('check-readability', () => {
  it('grades a build with only Nimbus pages', () => {
    dir = mkdtempSync(join(tmpdir(), 'readability-'))
    const registry = join(dir, 'certifications.ts')
    writeFileSync(registry, `'nb-100': {
      provider: 'nimbus', status: 'active',
      domains: [{ id: 1, name: 'Core Ideas', questionCount: 5, examProportion: 1 }],
    },`)
    const folder = join(dir, 'dist', 'nimbus')
    mkdirSync(join(folder, 'nb-100'), { recursive: true })
    writeFileSync(join(folder, 'nb-100.html'), NO_INTRO)
    writeFileSync(join(folder, 'nb-100', 'core-ideas.html'), INTRO)
    const result = spawnSync(process.execPath, [SCRIPT], {
      cwd: dir, env: { ...process.env, READABILITY_REGISTRY: registry }, encoding: 'utf8',
    })
    expect(result.stdout).toContain('/nimbus/nb-100/core-ideas')
    expect(result.status).toBe(0)
  })

  it('grades the AWS pages and passes (4 Cloud Practitioner domains)', () => {
    const { status, out } = build({ azure: false })
    expect(out).toContain('4 domain pages')
    expect(status).toBe(0)
  })

  it('also grades the Azure skill-area pages once their hub page exists (4 + 3)', () => {
    const { status, out } = build({ azure: true })
    expect(out).toContain('/azure/az-900/cloud-concepts')
    expect(out).toContain('7 domain pages')
    expect(status).toBe(0)
  })

  it('fails when a skill-area page the registry expects has no graded intro', () => {
    const { status, out } = build({ azure: true, skip: '/azure/az-900/management-and-governance' })
    expect(out).toContain('not graded')
    expect(out).toContain('/azure/az-900/management-and-governance')
    expect(status).toBe(1)
  })
})
