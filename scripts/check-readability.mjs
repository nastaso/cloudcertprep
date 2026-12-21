/**
 * check-readability.mjs — Flesch-Kincaid grade gate for learner-facing prose.
 *
 * Scores the reading intro of every prerendered domain landing page in dist/
 * (in each registered provider folder, the `<section>` between
 * the hero and the task-statement card) plus each page's FAQ answers. It also
 * counts the pages it graded and fails when a domain landing the registry says
 * is built was skipped (a selector drift would otherwise skip it silently).
 * Learner copy should sit at or below roughly a US
 * grade-9 reading level: short sentences, common words, active voice. The
 * syllable counter is a heuristic (vowel groups, silent trailing e), which is
 * standard for FK implementations and stable enough to gate on.
 *
 * No dependencies (project rule: no new deps). Run via `npm run check:readability`
 * after a build. Exits 1 when any page exceeds MAX_GRADE.
 */
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { fkGrade } from './lib/readability.mjs'
import { readRegistryCerts } from './lib/registry.mjs'

const DIST = 'dist'
const MAX_GRADE = 9.5

const certs = readRegistryCerts(process.env.READABILITY_REGISTRY)
const providers = [...new Set(certs.map(c => c.provider))]
if (!providers.some(provider => existsSync(join(DIST, provider)))) {
  console.error(`check-readability: no provider folder found in ${DIST}. Run \`npm run build\` first.`)
  process.exit(1)
}

function stripTags(html) {
  return html
    .replace(/<script[\s\S]*?<\/script>/g, ' ')
    .replace(/<style[\s\S]*?<\/style>/g, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&[a-z#0-9]+;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

// Collect every prerendered HTML page under each provider folder of the
// registry (build.format may emit either <name>.html or <name>/index.html);
// the intro-section regex below filters to domain landings.
const pages = []
function walk(dir, routeBase) {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    if (statSync(full).isDirectory()) {
      walk(full, `${routeBase}/${entry}`)
    } else if (entry.endsWith('.html')) {
      const route = entry === 'index.html' ? routeBase : `${routeBase}/${entry.replace(/\.html$/, '')}`
      pages.push({ route, file: full })
    }
  }
}
for (const provider of providers) {
  if (existsSync(join(DIST, provider))) walk(join(DIST, provider), `/${provider}`)
}

// The domain landings that must be graded: every domain of a cert that is
// built (local or active) and has its hub page in dist. A cert with no hub
// page (coming soon, or a hidden cert whose pages do not exist yet) expects none.
const expectedRoutes = new Set()
for (const cert of certs) {
  if (cert.status !== 'active' && cert.status !== 'local') continue
  if (!existsSync(join(DIST, cert.provider, `${cert.code}.html`)) &&
      !existsSync(join(DIST, cert.provider, cert.code, 'index.html'))) continue
  for (const d of cert.domains) expectedRoutes.add(`/${cert.provider}/${cert.code}/${d.slug}`)
}
const gradedRoutes = new Set()

let failed = false
let checked = 0

for (const { route, file } of pages) {
  const html = readFileSync(file, 'utf8')
  // The domain-landing intro section (prose bump classes are its signature).
  const intro = html.match(/<section class="space-y-4 text-text-muted[^"]*"[\s\S]*?<\/section>/)
  if (!intro) continue
  checked++
  gradedRoutes.add(route)

  const introGrade = fkGrade(stripTags(intro[0]))
  const faqAnswers = [...html.matchAll(/<details[\s\S]*?<\/summary>([\s\S]*?)<\/details>/g)]
    .map(m => stripTags(m[1]))
    .join(' ')
  const faqGrade = faqAnswers ? fkGrade(faqAnswers) : null

  const parts = [`intro FK ${introGrade.toFixed(1)}`]
  if (faqGrade !== null) parts.push(`faq FK ${faqGrade.toFixed(1)}`)
  const worst = Math.max(introGrade, faqGrade ?? 0)
  const ok = worst <= MAX_GRADE
  if (!ok) failed = true
  console.log(`${ok ? '✓' : '✗'} ${route}: ${parts.join(', ')}${ok ? '' : ` (max ${MAX_GRADE})`}`)
}

if (checked === 0) {
  console.error('check-readability: no domain landing intros found in dist (selector drift?)')
  process.exit(1)
}

const skipped = [...expectedRoutes].filter(r => !gradedRoutes.has(r))
if (skipped.length > 0) {
  console.error(`check-readability: ${skipped.length} domain landing(s) were not graded (selector drift or page missing): ${skipped.join(', ')}`)
  process.exit(1)
}

if (failed) {
  console.error(`\n✗ readability: at least one page exceeds FK grade ${MAX_GRADE}. Shorten sentences / simplify words.`)
  process.exit(1)
}
console.log(`\n✓ readability: ${checked} domain pages at or below FK grade ${MAX_GRADE}`)
