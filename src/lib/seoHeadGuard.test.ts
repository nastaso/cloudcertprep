import { describe, it, expect, afterEach } from 'vitest'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

// The real SEO head guard (scripts/check-seo-head.mjs) on a small fake dist.
// The AZ-900 pages have their own baseline file. It is required only while the
// switch is on (status 'active') and it must be absent from the build while the
// switch is off. `--update --add-only` writes only new exam pages and refuses
// to touch any entry that already exists.

const SCRIPT = join(process.cwd(), 'scripts/check-seo-head.mjs')

const AZ_ROUTES = ['azure/az-900.html', 'azure/az-900/cloud-concepts.html']

function page(route: string, title: string, robots: string) {
  const path = '/' + route.replace(/\.html$/, '').replace(/^index$/, '')
  return (
    `<!doctype html><html><head><title>${title}</title>` +
    `<meta name="description" content="About ${title}">` +
    `<meta name="robots" content="${robots}">` +
    `<link rel="canonical" href="https://www.cloudcertprep.io${path}">` +
    `<meta property="og:title" content="${title}">` +
    `</head><body>x</body></html>`
  )
}

function registry(status: string) {
  return (
    `export const CERTIFICATIONS = {\n` +
    `  'nb-100': {\n    provider: 'nimbus',\n    status: 'active',\n  },\n` +
    `  'clf-c02': {\n    provider: 'aws',\n    status: 'active',\n  },\n` +
    `  'az-900': {\n    provider: 'azure',\n    status: '${status}',\n  },\n}\n`
  )
}

let dir = ''
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

type Opts = { status: 'local' | 'active'; clfTitle?: string; azIndexable?: boolean }

// Writes a fake dist and the registry. AZ-900 pages are indexable only when asked.
function setup({ status, clfTitle = 'CLF practice', azIndexable = status === 'active' }: Opts) {
  dir = mkdtempSync(join(tmpdir(), 'seo-head-'))
  const put = (rel: string, html: string) => {
    mkdirSync(dirname(join(dir, 'dist', rel)), { recursive: true })
    writeFileSync(join(dir, 'dist', rel), html)
  }
  put('index.html', page('index', 'Home', 'index, follow'))
  put('aws/clf-c02.html', page('aws/clf-c02', clfTitle, 'index, follow'))
  for (const r of AZ_ROUTES) put(r, page(r, 'AZ ' + r, azIndexable ? 'index, follow' : 'noindex'))
  writeFileSync(join(dir, 'certifications.ts'), registry(status))
  return {
    main: join(dir, 'main.json'),
    az: join(dir, 'seo-head-baseline.az-900.json'),
  }
}

function run(files: { main: string; az: string }, ...args: string[]) {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], {
    env: {
      ...process.env,
      SEO_HEAD_DIST: join(dir, 'dist'),
      SEO_HEAD_BASELINE: files.main,
      SEO_HEAD_REGISTRY: join(dir, 'certifications.ts'),
    },
    encoding: 'utf8',
  })
  return { status: r.status, out: `${r.stdout}\n${r.stderr}` }
}

// Blesses the main baseline (AWS pages only, from an off build), then the
// AZ-900 baseline (from an on build of the same tree).
function bless(files: { main: string; az: string }) {
  // off build: main baseline holds the 2 AWS pages
  writeFileSync(join(dir, 'certifications.ts'), registry('local'))
  for (const r of AZ_ROUTES) writeFileSync(join(dir, 'dist', r), page(r, 'AZ ' + r, 'noindex'))
  expect(run(files, '--update').status).toBe(0)
  // on build: indexable AZ-900 pages
  writeFileSync(join(dir, 'certifications.ts'), registry('active'))
  for (const r of AZ_ROUTES) writeFileSync(join(dir, 'dist', r), page(r, 'AZ ' + r, 'index, follow'))
  const added = run(files, '--update', '--add-only')
  expect(added.status).toBe(0)
}

describe('check-seo-head with the AZ-900 baseline file', () => {
  it('passes an off build: the AZ-900 file is present but its pages are not in the build', () => {
    const files = setup({ status: 'local' })
    bless(files)
    writeFileSync(join(dir, 'certifications.ts'), registry('local'))
    for (const r of AZ_ROUTES) writeFileSync(join(dir, 'dist', r), page(r, 'AZ ' + r, 'noindex'))
    const { status, out } = run(files)
    expect(out).toContain('PASSED')
    expect(status).toBe(0)
  })

  it('passes an on build: 2 AWS pages from the main file and 2 AZ-900 pages from the extra file', () => {
    const files = setup({ status: 'active' })
    bless(files)
    const { status, out } = run(files)
    expect(out).toContain('PASSED')
    expect(out).toContain('4 indexable page(s)')
    expect(status).toBe(0)
  })

  it('fails an off build when an AZ-900 page is indexable anyway', () => {
    const files = setup({ status: 'active' })
    bless(files)
    writeFileSync(join(dir, 'certifications.ts'), registry('local'))
    const { status, out } = run(files)
    expect(out).toMatch(/azure\/az-900\.html is indexable while the switch is off/)
    expect(status).toBe(1)
  })

  it('fails an on build when an AZ-900 page is missing from the build', () => {
    const files = setup({ status: 'active' })
    bless(files)
    writeFileSync(join(dir, 'dist', 'azure/az-900/cloud-concepts.html'), page('azure/az-900/cloud-concepts.html', 'x', 'noindex'))
    const { status, out } = run(files)
    expect(out).toContain('indexable page MISSING from build: azure/az-900/cloud-concepts.html')
    expect(status).toBe(1)
  })

  it('fails an on build when an AZ-900 title drifts', () => {
    const files = setup({ status: 'active' })
    bless(files)
    writeFileSync(join(dir, 'dist', 'azure/az-900.html'), page('azure/az-900.html', 'Another title', 'index, follow'))
    const { status, out } = run(files)
    expect(out).toContain('azure/az-900.html > title DRIFTED')
    expect(status).toBe(1)
  })

  it('still fails an AWS title drift on an on build', () => {
    const files = setup({ status: 'active' })
    bless(files)
    writeFileSync(join(dir, 'dist', 'aws/clf-c02.html'), page('aws/clf-c02.html', 'CLF changed', 'index, follow'))
    const { status, out } = run(files)
    expect(out).toContain('aws/clf-c02.html > title DRIFTED')
    expect(status).toBe(1)
  })

  it('fails when the same page sits in both baseline files', () => {
    const files = setup({ status: 'active' })
    bless(files)
    const main = JSON.parse(readFileSync(files.main, 'utf8'))
    const az = JSON.parse(readFileSync(files.az, 'utf8'))
    main['azure/az-900.html'] = az['azure/az-900.html']
    writeFileSync(files.main, JSON.stringify(main))
    const { status, out } = run(files)
    expect(out).toContain('in both baseline files')
    expect(status).toBe(1)
  })
})

describe('check-seo-head --update --add-only', () => {
  it('keeps Nimbus in its own file and rejects changes before adding pages to any file', () => {
    const files = setup({ status: 'active' })
    bless(files)
    const nb = join(dir, 'seo-head-baseline.nb-100.json')
    const route = 'nimbus/nb-100.html'
    mkdirSync(join(dir, 'dist', 'nimbus'))
    writeFileSync(join(dir, 'dist', route), page(route, 'Nimbus', 'index, follow'))
    const mainBefore = readFileSync(files.main, 'utf8')
    const azBefore = readFileSync(files.az, 'utf8')
    expect(run(files, '--update', '--add-only').status).toBe(0)
    const nbBefore = readFileSync(nb, 'utf8')
    expect(Object.keys(JSON.parse(nbBefore))).toEqual([route])
    expect(run(files, '--update').status).toBe(0)
    expect(readFileSync(files.main, 'utf8')).toBe(mainBefore)
    expect(run(files).status).toBe(0)

    writeFileSync(join(dir, 'dist', 'azure/az-900/new.html'), page('new', 'New', 'index, follow'))
    for (const robots of ['index, follow', 'noindex']) {
      writeFileSync(join(dir, 'dist', route), page(route, 'Changed', robots))
      const result = run(files, '--update', '--add-only')
      expect(result.status).toBe(1)
      expect(result.out).toContain(route)
      expect(readFileSync(nb, 'utf8')).toBe(nbBefore)
      expect(readFileSync(files.az, 'utf8')).toBe(azBefore)
    }
  })

  it('refuses when an existing AWS title moved, and writes neither baseline file', () => {
    const files = setup({ status: 'active' })
    bless(files)
    const mainBefore = readFileSync(files.main, 'utf8')
    const azBefore = readFileSync(files.az, 'utf8')
    // one new AZ-900 page plus a one-word change to the CLF title
    writeFileSync(join(dir, 'dist', 'azure/az-900/architecture.html'), page('azure/az-900/architecture.html', 'New', 'index, follow'))
    writeFileSync(join(dir, 'dist', 'aws/clf-c02.html'), page('aws/clf-c02.html', 'CLF practices', 'index, follow'))
    const { status, out } = run(files, '--update', '--add-only')
    expect(out).toContain('aws/clf-c02.html')
    expect(out).toMatch(/refus|would change/i)
    expect(status).not.toBe(0)
    expect(readFileSync(files.main, 'utf8')).toBe(mainBefore)
    expect(readFileSync(files.az, 'utf8')).toBe(azBefore)
  })

  it('refuses when an existing AZ-900 entry would change', () => {
    const files = setup({ status: 'active' })
    bless(files)
    const azBefore = readFileSync(files.az, 'utf8')
    writeFileSync(join(dir, 'dist', 'azure/az-900.html'), page('azure/az-900.html', 'Changed', 'index, follow'))
    const { status } = run(files, '--update', '--add-only')
    expect(status).not.toBe(0)
    expect(readFileSync(files.az, 'utf8')).toBe(azBefore)
  })

  it('refuses a new page outside the registry and writes nothing', () => {
    const files = setup({ status: 'active' })
    bless(files)
    const mainBefore = readFileSync(files.main, 'utf8')
    const azBefore = readFileSync(files.az, 'utf8')
    writeFileSync(join(dir, 'dist', 'aws/aif-c01.html'), page('aws/aif-c01.html', 'AIF', 'index, follow'))
    const { status, out } = run(files, '--update', '--add-only')
    expect(out).toContain('aws/aif-c01.html')
    expect(status).not.toBe(0)
    expect(readFileSync(files.main, 'utf8')).toBe(mainBefore)
    expect(readFileSync(files.az, 'utf8')).toBe(azBefore)
  })

  it('writes only the new AZ-900 page into the AZ-900 file and leaves the main file alone', () => {
    const files = setup({ status: 'active' })
    bless(files)
    const mainBefore = readFileSync(files.main, 'utf8')
    writeFileSync(join(dir, 'dist', 'azure/az-900/architecture.html'), page('azure/az-900/architecture.html', 'New', 'index, follow'))
    const { status } = run(files, '--update', '--add-only')
    expect(status).toBe(0)
    expect(readFileSync(files.main, 'utf8')).toBe(mainBefore)
    expect(Object.keys(JSON.parse(readFileSync(files.az, 'utf8'))).sort()).toEqual([
      'azure/az-900.html',
      'azure/az-900/architecture.html',
      'azure/az-900/cloud-concepts.html',
    ])
    expect(run(files).status).toBe(0)
  })

  it('creates the AZ-900 file from an on build, with only the AZ-900 pages', () => {
    const files = setup({ status: 'active' })
    // main baseline from the off tree first
    writeFileSync(join(dir, 'certifications.ts'), registry('local'))
    for (const r of AZ_ROUTES) writeFileSync(join(dir, 'dist', r), page(r, 'AZ ' + r, 'noindex'))
    expect(run(files, '--update').status).toBe(0)
    expect(existsSync(files.az)).toBe(false)
    writeFileSync(join(dir, 'certifications.ts'), registry('active'))
    for (const r of AZ_ROUTES) writeFileSync(join(dir, 'dist', r), page(r, 'AZ ' + r, 'index, follow'))
    expect(run(files, '--update', '--add-only').status).toBe(0)
    expect(Object.keys(JSON.parse(readFileSync(files.az, 'utf8'))).sort()).toEqual(AZ_ROUTES.slice().sort())
  })

  it('does nothing on an off build and exits 0', () => {
    const files = setup({ status: 'local' })
    writeFileSync(join(dir, 'certifications.ts'), registry('local'))
    expect(run(files, '--update').status).toBe(0)
    const mainBefore = readFileSync(files.main, 'utf8')
    const { status } = run(files, '--update', '--add-only')
    expect(status).toBe(0)
    expect(readFileSync(files.main, 'utf8')).toBe(mainBefore)
    expect(existsSync(files.az)).toBe(false)
  })
})
