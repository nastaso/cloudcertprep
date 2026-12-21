import { spawn } from 'node:child_process'
import { deepStrictEqual, ok } from 'node:assert/strict'
import { cpSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, join, resolve } from 'node:path'
import { parse, TEXT_NODE } from 'ultrahtml'
import { querySelector as one, querySelectorAll as all } from 'ultrahtml/selector'
import { createServer } from 'vite'
import { pagePattern } from './lib/page-pattern.mjs'

const repo = resolve(import.meta.dirname, '..')
const root = mkdtempSync(join(tmpdir(), 'made-up-exam-'))
const read = file => readFileSync(join(root, file), 'utf8')
const write = (file, text) => writeFileSync(join(root, file), text)
const path = '/nimbus/nb-100'
const modules = [path + '/core-ideas', path + '/compute-and-storage']
const publicPages = [path, ...modules]

function prepare() {
  const skip = new Set(['node_modules', 'dist', '.git', '.astro', 'test-results', '.kiro', '.agents', '.aws', '.codex', '.claude', 'playwright-report'])
  cpSync(repo, root, {
    recursive: true,
    filter: file => !skip.has(basename(file)) && !basename(file).startsWith('.env') && file !== join(repo, 'public/og'),
  })
  symlinkSync(join(repo, 'node_modules'), join(root, 'node_modules'), 'dir')

  const fixture = 'tests/fixtures/nimbus'
  const providers = 'src/data/providers.json'
  const registry = 'src/data/certifications.ts'
  const companies = JSON.parse(read(providers))
  const source = read(registry)
  const end = source.match(/^export const CERTIFICATIONS:.* = \{[\s\S]*?\n(?=\})/m)
  if (!end || companies.nimbus || source.includes("'nb-100'")) throw new Error('Cannot add Nimbus to the registry')
  const insert = end.index + end[0].length
  write(providers, JSON.stringify({ ...companies, ...JSON.parse(read(fixture + '/providers.json')) }, null, 2) + '\n')
  write(registry, source.slice(0, insert) + read(fixture + '/registry.txt') + source.slice(insert))
  cpSync(join(root, fixture, 'nb-100'), join(root, 'src/data/nb-100'), { recursive: true })
}

function run(command) {
  const [bin, ...args] = command.split(' ')
  // Prebuild must use the committed stats snapshot. Only the renderer needs a client.
  const env = {
    PATH: process.env.PATH,
    HOME: process.env.HOME,
    CI: 'true',
    ASTRO_TELEMETRY_DISABLED: '1',
    npm_config_offline: 'true',
    VITE_SUPABASE_URL: 'https://placeholder.supabase.co',
    VITE_SUPABASE_ANON_KEY: command === 'npm run prebuild' ? '' : 'placeholder-anon-key-build-only',
    VITE_TURNSTILE_SITE_KEY: '1x00000000000000000000AA',
  }
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { cwd: root, env, stdio: 'inherit' })
    child.on('error', reject)
    child.on('close', code => {
      if (code !== 0) return reject(new Error(`${command} exited with ${code}`))
      console.log(`PASS ${command}`)
      resolve()
    })
  })
}

async function build() {
  // Insert the new baseline between Astro and the normal postbuild guards.
  await run('npm run prebuild')
  await run('npm run build --ignore-scripts')
  await run('node scripts/check-seo-head.mjs --update --add-only')
  await run('npm run postbuild')
  await checkPages()
}

// Load the actual section rules and their import.meta.glob data from the copy.
async function expectedContent() {
  const vite = await createServer({
    root, configFile: false, envFile: false,
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true },
  })
  try {
    const { examSections, otherPublicExams } = await vite.ssrLoadModule('/src/lib/exam-page.ts')
    const { CERTIFICATIONS } = await vite.ssrLoadModule('/src/data/certifications.ts')
    const cert = CERTIFICATIONS['nb-100']
    return {
      hidden: Object.values(examSections(cert)).flat().filter(s => !s.show).map(s => s.id),
      others: otherPublicExams(cert).map(c => `/${c.provider}/${c.code}`),
    }
  } finally {
    await vite.close()
  }
}

function text(node) {
  if (node.type === TEXT_NODE) return node.value
  if (!node.children || ['script', 'style'].includes(node.name)) return ''
  return node.children.map(text).join(' ').replace(/\s+/g, ' ').trim()
}

// The same pattern as an AWS page: kickers and headings, exam words swapped.
function pattern(route, words) {
  const main = one(parse(read(`dist${route}.html`)), 'main')
  const own = all(main, 'p, h2').filter(n => n.name === 'h2' || /\bkicker\b/.test(n.attributes.class ?? ''))
  const cards = new Set(all(main, 'article h2'))
  return pagePattern(own.filter(n => !cards.has(n)).map(text), words)
}

function check(label, condition) {
  ok(condition, label)
  console.log(`PASS ${label}`)
}

async function checkPages() {
  const expected = await expectedContent()
  const site = 'https://www.cloudcertprep.io'
  const pages = [...publicPages, path + '/practice-exam', path + '/domain-practice']
  for (const route of pages) {
    const doc = parse(read(`dist${route}.html`))
    const main = one(doc, 'main')
    check(`${route} has a main element`, main)
    const schemas = all(doc, 'script[type="application/ld+json"]').map(s => JSON.parse(s.children[0].value))
    const schema = type => schemas.find(s => s['@type'] === type)
    const trail = one(main, 'nav[aria-label="Breadcrumb"]')
    const crumbs = schema('BreadcrumbList')?.itemListElement
    check(`${route} breadcrumb`, trail && text(trail).includes('NB-100') && crumbs?.[0].name === 'Home'
      && (route === path ? crumbs.at(-1).name === 'Nimbus Basics' : crumbs[1].item === site + path))

    const links = all(main, 'a').map(a => a.attributes.href)
    const cards = all(main, '.sample-question')
    if (publicPages.includes(route)) {
      check(`${route} question cards`, cards.length === (route === path ? 2 : 5))
      check(`${route} FAQPage`, schema('FAQPage')?.mainEntity.some(q => q.name.includes('NB-100')))
    }
    const saving = text(main).match(/\b(spaced repetition|mastery|sign in)\b/i)
    check(`${route} has no saving prompts${saving ? ' (' + saving[0] + ')' : ''}`, !saving)
    if (route === path) {
      check('Exam links to both modules', modules.every(url => links.includes(url)))
      check('Course JSON-LD', schema('Course')?.url === site + path)
      const headings = all(main, 'h2')
      const others = all(headings.at(-1).parent, 'a')
      deepStrictEqual(others.map(a => a.attributes.href), expected.others)
      console.log('PASS Links to other public exams')
      // Only the links to other exams may name their providers.
      for (const link of others) link.children = []
    } else {
      check(`${route} links back to the exam`, links.includes(path))
    }
    for (const card of cards) card.children = []
    const company = text(main).match(/\b(AWS|Amazon|Azure|Microsoft)\b/i)
    check(`${route} has no unrelated company names${company ? ' (' + company[0] + ')' : ''}`, !company)
  }

  deepStrictEqual(expected.hidden, ['blog', 'blog'])
  const companies = JSON.parse(read('src/data/providers.json'))
  const aws = { code: 'CLF-C02', ...companies.aws }
  const nimbus = { code: 'NB-100', ...companies.nimbus }
  deepStrictEqual(pattern(path, nimbus), pattern('/aws/clf-c02', aws))
  deepStrictEqual(pattern(modules[0], { ...nimbus, domain: 'Core Ideas' }), pattern('/aws/clf-c02/cloud-concepts', { ...aws, domain: 'Cloud Concepts' }))
  console.log('PASS Exam and module pages have the sections and headings of an AWS exam')

  const sitemap = read('dist/sitemap.xml')
  const llms = read('dist/llms.txt')
  check('Sitemap lists exam and modules', publicPages.every(url => sitemap.includes(`<loc>${site}${url}</loc>`)))
  check('llms.txt lists exam, modules and FAQ', publicPages.every(url => llms.includes(`(${site}${url})`))
    && llms.includes('How long is the NB-100 exam?'))
  check('/nimbus redirects to the exam', /^\/nimbus\s+\/nimbus\/nb-100\s+302\s*$/m.test(read('dist/_redirects')))
}

try {
  prepare()
  await run('npm run bank:lastmod')
  await run('npm run sitemap')
  const results = await Promise.allSettled([build(), run('npx vitest run')])
  for (const result of results) {
    if (result.status === 'rejected') {
      console.error(result.reason)
      process.exitCode = 1
    }
  }
} finally {
  if (process.argv.includes('--keep')) console.log(`Kept ${root}`)
  else rmSync(root, { recursive: true, force: true })
}
