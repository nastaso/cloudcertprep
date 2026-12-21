import { afterEach, describe, expect, it } from 'vitest'
import { spawnSync } from 'node:child_process'
import { copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'

const hub = '/nimbus/nb-100'
const other = '/cloud-2/cd-200'
const post = '/blog/our-guide'
const local = '/nimbus/nb-200'
const registry = `
  'nb-100': { provider: 'nimbus', status: 'active',
  },
  'cd-200': { provider: 'cloud-2', status: 'active',
  },
  'nb-200': { provider: 'nimbus', status: 'local',
  },
`
let dir = ''
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true })
  dir = ''
})

function run(changes: Record<string, string[]> = {}, single = false) {
  dir = mkdtempSync(join(tmpdir(), 'link-minimum-'))
  const registryPath = join(dir, 'certifications.ts')
  writeFileSync(registryPath, registry)
  const hubs = single ? [hub] : [hub, other]
  const links: Record<string, string[]> = { '/': [...hubs, '/blog', post], '/blog': [post], [post]: ['/'] }
  for (const exam of hubs) {
    const a = exam + '/a'
    const b = exam + '/b'
    const practice = exam + '/practice-exam'
    links[exam] = [a, b, practice, ...hubs.filter(h => h !== exam)]
    links[a] = [exam, b, post]
    links[b] = [exam, a]
    links[practice] = [a, b, post, local, ...hubs]
  }
  const anchors = (targets: string[]) => targets.map(to => `<a href="${to}">Practice</a>`).join('')
  for (const [route, targets] of Object.entries({ ...links, ...changes })) {
    const file = join(dir, route === '/' ? 'index.html' : route + '.html')
    mkdirSync(dirname(file), { recursive: true })
    const robots = route.endsWith('/practice-exam') ? 'noindex' : 'index'
    writeFileSync(file, `<meta name="robots" content="${robots}"><main id="content">${anchors(targets)}</main>` +
      `<footer>${anchors([hub, other, post, local, hub + '/a'])}</footer>`)
  }
  const result = spawnSync(process.execPath, ['scripts/validate-internal-graph.mjs'], {
    env: { ...process.env, INTERNAL_GRAPH_DIST: dir, INTERNAL_GRAPH_REGISTRY: registryPath },
    encoding: 'utf8',
  })
  return { status: result.status, out: result.stdout + result.stderr }
}

describe('links from main content', () => {
  it('passes at the minimum with one exam', () => {
    expect(run({}, true).status).toBe(0)
  })

  it('counts a second provider with a hyphen and digit', () => {
    const result = run()
    expect(result.out).toContain(`hub ${other}:`)
    expect(result.status).toBe(0)
  })

  it('requires an extra source and a link to another exam when two are public', () => {
    const result = run({ [other]: [other + '/a', other + '/b', other + '/practice-exam'] })
    expect(result.status).toBe(1)
    expect(result.out).toContain(`${hub} has 3 indexable pages linking from <main> (min 4)`)
    expect(result.out).toContain(`${other} links to 0 other public exams`)
  })

  it('ignores repeated links, self links, footers and noindex sources for each part', () => {
    const a = hub + '/a'
    const result = run({
      [hub]: [a, a + '#more', hub + '/b', hub + '/practice-exam'],
      [a]: [a, hub, hub + '/b', post],
      [hub + '/b']: [hub],
    }, true)
    expect(result.status).toBe(1)
    expect(result.out).toContain(`${a} has 1 indexable page linking from <main> (min 2)`)
  })

  it('requires three different sources for a post', () => {
    const result = run({ '/blog': ['/'] }, true)
    expect(result.status).toBe(1)
    expect(result.out).toContain(`${post} has 2 indexable pages linking from <main> (min 3)`)
  })

  it('rejects links to a local exam and its parts even if the target is absent', () => {
    const result = run({ [post]: ['/', local, '..' + local + '/a?from=blog'] })
    expect(result.status).toBe(1)
    expect(result.out).toContain(`HIDDEN: ${post} links to ${local} in <main>`)
    expect(result.out).toContain(`HIDDEN: ${post} links to ${local}/a in <main>`)
  })

  it('rejects a blog link to a local exam before the build', () => {
    dir = mkdtempSync(join(tmpdir(), 'blog-links-'))
    const script = join(dir, 'scripts', 'validate-internal-links.mjs')
    for (const path of ['scripts', 'src/data', 'src/pages', 'src/content/blog']) {
      mkdirSync(join(dir, path), { recursive: true })
    }
    copyFileSync('scripts/validate-internal-links.mjs', script)
    writeFileSync(join(dir, 'src/data/certifications.ts'), registry)
    writeFileSync(join(dir, 'src/content/blog/post.md'), `[Exam](${local}#more)`)
    const result = spawnSync(process.execPath, [script], { encoding: 'utf8' })
    expect(result.status).toBe(1)
    expect(result.stderr).toContain(`[broken internal link] post.md: ${local}#more`)
  })
})
