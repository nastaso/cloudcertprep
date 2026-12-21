#!/usr/bin/env node
/**
 * SEO <head> snapshot guard (plan 27, step 4 - "Full <head> snapshot guard for
 * SEO").
 *
 * WHY: the existing locked-SEO guards pin only SPECIFIC things - citation
 * phrases (check-citation), the internal-link graph (check-graph), and the
 * platform WebSite/Organization/Person JSON-LD byte-for-byte (check-person-
 * graph). A refactor that silently moves a <title>, meta description, canonical,
 * robots directive, an Open Graph / Twitter card, or a PER-PAGE JSON-LD block
 * (BlogPosting, FAQPage, BreadcrumbList, Course, ...) on most pages trips NONE of
 * them; Lighthouse only checks a score threshold, not content. This guard closes
 * that gap: it snapshots the full SEO-critical <head> surface of every indexable
 * page from the built dist/ and diffs it against a committed baseline, so any
 * future PR that moves locked SEO output fails a VISIBLE test with a precise
 * diff, not a silent regression.
 *
 * DETERMINISTIC BY CONSTRUCTION: reads the static build output only - no browser,
 * no rendering, no network, no new dependency. Build- and environment-varying
 * tokens are normalized before snapshotting so builds match across machines and
 * CI (a local build with live Supabase creds vs a CI build on a placeholder URL
 * with the committed stats snapshot). Normalized:
 *   - hashed /_astro/ asset URLs (defensive; not in the head surface today) and
 *     ISO dates/datetimes (Course.dateModified is `new Date()` at build time) -
 *     string-level, see `normalize` below;
 *   - Course.totalHistoricalEnrollment (live community stats: value changes
 *     every refresh and the field is omitted at 0, so presence varies too) -
 *     deleted by parsing each JSON-LD block, see `stripEnrollment` below.
 *
 * SCOPE - which pages: exactly the INDEXABLE pages, detected self-containedly as
 * "not a redirect stub AND robots is not noindex". That is the same 18 pages the
 * internal-graph audit counts. noindex app routes (login, account, history,
 * /stats, practice-exam, ...) and the meta-refresh redirect stub are excluded on
 * purpose - they carry no indexing equity and some (e.g. /stats) embed live,
 * build-varying snapshot numbers.
 *
 * PREVIEW BUILDS: Cloudflare PR-preview deployments set PUBLIC_NOINDEX=true, which
 * forces every page to robots=noindex and suppresses canonicals (BaseLayout), so
 * the production SEO surface is neutralized. This guard SKIPS such builds
 * (detected by the env var or the `x-intended-robots` sentinel the preview emits);
 * the production-like CI build - which does not set PUBLIC_NOINDEX - is the gate.
 *
 * SCOPE - which fields: <title>, meta description, meta robots, meta keywords,
 * link rel=canonical, every og:* and twitter:* meta, and every PER-PAGE JSON-LD
 * block. The platform WebSite/Organization/Person JSON-LD nodes are DELIBERATELY
 * excluded here - check-person-graph already byte-locks them on every page, and
 * re-capturing them would just duplicate that contract (and its re-bless burden)
 * and bloat this baseline.
 *
 * INTENTIONAL-UPDATE PATH: when you deliberately change an indexable page's SEO
 * head (retitle a page, edit a meta description, add an FAQ, ...) this guard will
 * fail with a diff. Re-bless the baseline in the SAME commit as the change:
 *
 *     npm run build                 # produce the new dist/
 *     node scripts/check-seo-head.mjs --update    # rewrite the baseline
 *     git add scripts/seo-head-baseline.json      # commit alongside the change
 *
 * (Equivalently: UPDATE_SEO_HEAD_BASELINE=1 node scripts/check-seo-head.mjs.)
 * The baseline diff in code review is the point: the reviewer sees exactly which
 * SEO output moved. If you touch the platform graph (rare - e.g. a Person.sameAs
 * addition), you must also re-bless check-person-graph's SNAPSHOT.
 *
 * Exams outside the main baseline use seo-head-baseline.<code>.json
 * while public. A plain --update writes the main baseline only.
 * To add new exam pages without changing existing entries, run
 *
 *     node scripts/check-seo-head.mjs --update --add-only
 *
 * Runs in the postbuild chain, after astro build. Exits non-zero on any drift,
 * any new/removed indexable page, or a missing baseline.
 */
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve, relative, sep } from 'node:path'
import { CERT_REGISTRY_PATH, readRegistryCerts } from './lib/registry.mjs'

const __dirname = dirname(fileURLToPath(import.meta.url))
// The paths can be pointed elsewhere by env for the tests of this guard
// (a small fake dist and fake baselines); a real build never sets them.
const DIST = process.env.SEO_HEAD_DIST ? resolve(process.env.SEO_HEAD_DIST) : resolve(__dirname, '../dist')
const BASELINE = process.env.SEO_HEAD_BASELINE
  ? resolve(process.env.SEO_HEAD_BASELINE)
  : resolve(__dirname, 'seo-head-baseline.json')
const REGISTRY = process.env.SEO_HEAD_REGISTRY || CERT_REGISTRY_PATH
const UPDATE =
  process.argv.includes('--update') || process.env.UPDATE_SEO_HEAD_BASELINE === '1'
const ADD_ONLY = process.argv.includes('--add-only')

// Platform JSON-LD nodes locked by check-person-graph; excluded from this guard.
const PLATFORM_IDS = new Set([
  'https://www.cloudcertprep.io/#organization',
  'https://www.cloudcertprep.io/#author',
])

function fail(msg) {
  console.error(`\n❌ ${msg}`)
  process.exit(1)
}

function walkHtml(dir) {
  const out = []
  for (const entry of readdirSync(dir)) {
    const full = resolve(dir, entry)
    if (statSync(full).isDirectory()) out.push(...walkHtml(full))
    else if (entry.endsWith('.html')) out.push(full)
  }
  return out
}

// Normalize build-varying tokens so the snapshot is stable across builds AND
// across environments (a local build with live Supabase creds vs a CI build
// with a placeholder URL and the committed stats snapshot).
function normalize(s) {
  return (
    s
      // Hashed Astro asset URLs (defensive; not in the head SEO surface today).
      .replace(/(\/_astro\/[^"'\s)]*?\.)[A-Za-z0-9_-]{8}(\.[a-z0-9]+)/g, '$1<HASH>$2')
      // Dates in JSON-LD. Course.dateModified is `new Date()` at BUILD time
      // ([cert].astro), so it drifts every day; blog datePublished/dateModified
      // come from frontmatter (stable) but are normalized too for uniformity.
      // Datetime first so the date half of an ISO datetime is not partly matched.
      .replace(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?/g, '<DATETIME>')
      .replace(/\d{4}-\d{2}-\d{2}/g, '<DATE>')
  )
}

// Course.totalHistoricalEnrollment is LIVE community data from the stats
// snapshot: its value changes every stats refresh AND the field is omitted
// entirely when a cert has 0 completed attempts, so both value and presence
// vary by build environment. Delete it so the guard locks the SEO structure,
// not the live number. We PARSE the JSON-LD and recursively delete the key
// wherever it occurs rather than matching a positional `,"key":123` regex: a
// future refactor that reorders the Course object (e.g. makes this the FIRST
// key, dropping its leading comma) would silently defeat the regex and false-
// fail every build. JSON.stringify preserves insertion order, so every other
// key stays byte-identical.
function stripEnrollment(value) {
  if (Array.isArray(value)) {
    for (const item of value) stripEnrollment(item)
  } else if (value && typeof value === 'object') {
    delete value.totalHistoricalEnrollment
    for (const key of Object.keys(value)) stripEnrollment(value[key])
  }
  return value
}

function headOf(html) {
  const m = html.match(/<head[\s\S]*?<\/head>/i)
  return m ? m[0] : html
}

function isRedirectStub(html) {
  return /<meta\s+http-equiv=["']refresh["']/i.test(html)
}

function getAttr(tag, attr) {
  const m = tag.match(new RegExp(`${attr}=["']([\\s\\S]*?)["']`, 'i'))
  return m ? m[1] : null
}

function extractTitle(head) {
  const m = head.match(/<title>([\s\S]*?)<\/title>/i)
  return m ? m[1].trim() : null
}

function extractCanonical(head) {
  const m = head.match(/<link\s+[^>]*rel=["']canonical["'][^>]*>/i)
  return m ? getAttr(m[0], 'href') : null
}

// Collect the SEO meta tags into a key -> value(s) map. Key is the tag's `name`
// or `property`; we keep description, robots, keywords, and all og:*/twitter:*.
function extractMeta(head) {
  const meta = {}
  const re = /<meta\s+[^>]*>/gi
  let m
  while ((m = re.exec(head)) !== null) {
    const tag = m[0]
    const key = getAttr(tag, 'name') || getAttr(tag, 'property')
    if (!key) continue
    const lower = key.toLowerCase()
    const keep =
      lower === 'description' ||
      lower === 'robots' ||
      lower === 'keywords' ||
      lower.startsWith('og:') ||
      lower.startsWith('twitter:')
    if (!keep) continue
    const content = getAttr(tag, 'content')
    if (content == null) continue
    // Preserve every occurrence (e.g. multiple og:image) as an array; collapse
    // to a scalar for the common single-value case so the baseline stays terse.
    if (key in meta) {
      meta[key] = [].concat(meta[key], content)
    } else {
      meta[key] = content
    }
  }
  // Sort keys for a stable, diff-friendly serialization.
  return Object.fromEntries(Object.entries(meta).sort(([a], [b]) => a.localeCompare(b)))
}

// Per-page JSON-LD block bodies, platform nodes removed, order preserved. Each
// body is parsed, stripped of the live enrollment stat (see stripEnrollment),
// and re-serialized. A <head> JSON-LD block that does not parse is a defect, so
// fail loudly rather than snapshotting garbage.
function extractJsonLd(head) {
  const bodies = []
  const re = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi
  let m
  while ((m = re.exec(head)) !== null) {
    const body = m[1].trim()
    let node
    try {
      node = JSON.parse(body)
    } catch (err) {
      fail(`Unparseable JSON-LD in a <head> block: ${err.message}\n      body: ${body.slice(0, 200)}`)
    }
    const type = node && node['@type']
    const id = node && node['@id']
    const isPlatform = type === 'WebSite' || (typeof id === 'string' && PLATFORM_IDS.has(id))
    if (isPlatform) continue
    bodies.push(JSON.stringify(stripEnrollment(node)))
  }
  return bodies
}

function snapshotPage(html) {
  const head = normalize(headOf(html))
  return {
    title: extractTitle(head),
    canonical: extractCanonical(head),
    meta: extractMeta(head),
    jsonld: extractJsonLd(head),
  }
}

// --- Build the current snapshot over indexable pages ---
let files
try {
  files = walkHtml(DIST)
} catch {
  fail(`Cannot read ${DIST}. Run \`npm run build\` first.`)
}
if (files.length === 0) fail(`No HTML files found under ${DIST}.`)

// Skip on a noindex-preview build. Cloudflare PR-preview deployments set
// PUBLIC_NOINDEX=true, which forces EVERY page to robots=noindex, suppresses
// canonicals, and emits an `x-intended-robots` meta with the real value instead
// (BaseLayout). The production SEO surface this guard locks is intentionally
// neutralized there, so there is nothing to compare - every page would look like
// a robots/canonical drift. The authoritative gate stays the production-like CI
// build (which does not set PUBLIC_NOINDEX). Detect via the env var OR, as a
// self-contained backup, the `x-intended-robots` sentinel the preview emits.
const htmlByFile = new Map(files.map((f) => [f, readFileSync(f, 'utf8')]))
const isNoindexPreview =
  process.env.PUBLIC_NOINDEX === 'true' ||
  [...htmlByFile.values()].some((h) => /name=["']x-intended-robots["']/i.test(h))
if (isNoindexPreview) {
  console.log(
    '\nℹ️  SEO <head> snapshot SKIPPED: noindex-preview build detected ' +
      '(PUBLIC_NOINDEX / x-intended-robots). The production-like CI build is the gate.',
  )
  process.exit(0)
}

const current = {}
for (const file of files) {
  const html = htmlByFile.get(file)
  if (isRedirectStub(html)) continue
  const head = headOf(html)
  const robots = (head.match(/<meta\s+name=["']robots["']\s+content=["']([^"']*)["']/i) || [])[1] || ''
  if (/noindex/i.test(robots)) continue
  const route = relative(DIST, file).split(sep).join('/')
  current[route] = snapshotPage(html)
}

const currentKeys = Object.keys(current).sort()

function readBaseline(path) {
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null
}

// Compare a baseline against the build. Returns the problems found.
function diffField(route, field, expected, actual) {
  const e = JSON.stringify(expected)
  const a = JSON.stringify(actual)
  return e !== a ? [`${route} > ${field} DRIFTED\n      expected: ${e}\n      actual:   ${a}`] : []
}
function diffPage(route, base, cur) {
  const out = [
    ...diffField(route, 'title', base.title, cur.title),
    ...diffField(route, 'canonical', base.canonical, cur.canonical),
  ]
  // Per-meta-key diff so the failure names the exact tag that moved.
  const metaKeys = new Set([...Object.keys(base.meta || {}), ...Object.keys(cur.meta || {})])
  for (const k of [...metaKeys].sort()) {
    out.push(...diffField(route, `meta[${k}]`, (base.meta || {})[k] ?? null, (cur.meta || {})[k] ?? null))
  }
  out.push(...diffField(route, 'jsonld', base.jsonld, cur.jsonld))
  return out
}

const main = readBaseline(BASELINE)
if (!main && (!UPDATE || ADD_ONLY)) {
  fail(`No baseline at ${BASELINE}. Generate it with node scripts/check-seo-head.mjs --update`)
}

const certs = readRegistryCerts(REGISTRY)
function examFor(route) {
  return certs.find(c => {
    const root = `${c.provider}/${c.code}`
    return route === `${root}.html` || route.startsWith(root + '/')
  })
}

function examFile(cert) {
  return resolve(dirname(BASELINE), `seo-head-baseline.${cert.code}.json`)
}

function inMain(cert) {
  if (!cert) return true
  // When creating the first baseline, preserve any separate exam files.
  return main ? `${cert.provider}/${cert.code}.html` in main : !existsSync(examFile(cert))
}

const problems = []
for (const route of currentKeys) {
  const cert = examFor(route)
  if (cert && cert.status !== 'active') {
    problems.push(`${route} is indexable while the switch is off (${cert.code} status is not active)`)
  }
}

if (UPDATE && !ADD_ONLY) {
  if (problems.length) fail(problems.join('\n'))
  const mainKeys = currentKeys.filter(route => inMain(examFor(route)))
  const mainSorted = Object.fromEntries(mainKeys.map(k => [k, current[k]]))
  writeFileSync(BASELINE, JSON.stringify(mainSorted, null, 2) + '\n')
  console.log(`\n✅ SEO <head> baseline updated: ${mainKeys.length} indexable page(s) written to ${BASELINE}`)
  process.exit(0)
}

const baseline = { ...main }
const extras = new Map()
for (const cert of certs) {
  if (cert.status !== 'active') continue
  const entries = readBaseline(examFile(cert)) ?? {}
  for (const [route, entry] of Object.entries(entries)) {
    if (route in baseline) problems.push(`${route} is in both baseline files`)
    else if (examFor(route) !== cert || inMain(cert)) problems.push(`${route} does not belong in ${examFile(cert)}`)
    else baseline[route] = entry
  }
  if (!inMain(cert)) extras.set(cert, entries)
}

const changed = new Set()
for (const route of currentKeys) {
  if (route in baseline) {
    problems.push(...diffPage(route, baseline[route], current[route]))
    continue
  }
  const cert = examFor(route)
  if (UPDATE && ADD_ONLY && extras.has(cert)) {
    extras.get(cert)[route] = current[route]
    changed.add(cert)
  } else {
    problems.push(`NEW indexable page not in baseline: ${route}`)
  }
}
for (const route of Object.keys(baseline).sort()) {
  if (!(route in current)) problems.push(`indexable page MISSING from build: ${route}`)
}

if (UPDATE && ADD_ONLY) {
  // Check all files before writing any additions.
  if (problems.length) fail(`--add-only REFUSED, nothing written:\n   - ${problems.join('\n   - ')}`)
  for (const cert of changed) {
    const entries = extras.get(cert)
    const sorted = Object.fromEntries(Object.keys(entries).sort().map(k => [k, entries[k]]))
    writeFileSync(examFile(cert), JSON.stringify(sorted, null, 2) + '\n')
    console.log(`✅ --add-only: added new pages to ${examFile(cert)}`)
  }
  if (!changed.size) console.log('--add-only: no new exam pages. Nothing written.')
  process.exit(0)
}

if (problems.length > 0) {
  fail(
    `SEO <head> snapshot DRIFTED: ${problems.length} change(s) vs baseline:\n   - ${problems.join('\n   - ')}\n\n` +
      `If this SEO change is INTENTIONAL, re-bless the baseline in the same commit:\n` +
      `   npm run build && node scripts/check-seo-head.mjs --update && git add scripts/seo-head-baseline.json\n` +
      `New public exam pages only: node scripts/check-seo-head.mjs --update --add-only`,
  )
}

console.log(
  `\n✅ SEO <head> snapshot PASSED: title / description / canonical / robots / og / twitter / ` +
    `per-page JSON-LD byte-identical to baseline across all ${currentKeys.length} indexable page(s)`,
)
