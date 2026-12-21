#!/usr/bin/env node
/**
 * Question-bank coverage report. A report, not a guard: it always exits 0,
 * except when an input cannot be read (exit 2).
 *
 *   npm run coverage
 *   node scripts/coverage.mjs [--out DIR] [--tolerance POINTS]
 *   node scripts/coverage.mjs --exam az-900 --bank <dir of domainN.json | one JSON array file>
 *                             --guide GUIDE.json --services SERVICES.json
 *
 * For every exam in src/data/certifications.ts whose bank folder exists
 * (src/data/<code>/domainN.json), plus the optional extra exam given with
 * --exam, it writes coverage.json and index.html (default folder
 * reports/coverage/, gitignored) with:
 *   - questions per domain against the guide weight (range), flagged under or
 *     over when the share is more than --tolerance points (default 2) outside
 *     the range;
 *   - questions per task statement, flagged "gap" (0, or under half of an even
 *     split of its domain's expected count) or "overweight" (over twice that
 *     split), and the questions with no task tag; under 90% tagged the tasks
 *     are not judged ("few tags", and null gap and overweight counts);
 *   - per service of the vocabulary: the questions tagged with it, and where
 *     its name or an alias appears: in a right answer, only in the stem, or only
 *     in wrong options; flagged "never correct" and "never used";
 *   - the format mix (and, for yesno, the statements).
 *
 * Reading the registry: Node 24 strips TypeScript types on import, and
 * certifications.ts holds only erasable syntax (interfaces, type annotations,
 * no enum or namespace, no imports), so the script imports the real file.
 * There is no regex parse to drift from the source. If the file ever gains
 * TS-only runtime syntax the import fails and the script exits 2 with that
 * message; the end-to-end test in src/lib/coverage.test.ts catches it in CI.
 *
 * The "right vs wrong only" rule for services is the one of the question-bank
 * skill (scripts/coverage.py), so both tools agree:
 *   - single/multi: the right text is the keyed options, the wrong text the rest;
 *   - ordering: every option is part of the answer, so all of it is right text;
 *   - matching: the paired items and targets are right text (coverage.py counts
 *     every part; here a target no item is paired with counts as wrong text);
 *   - yesno: Yes statements are right text, No statements wrong text;
 *   - a service counts "right" when it appears in right text, else "named
 *     only" when it appears in the stem, else "wrong only" in wrong text.
 * Names match whole words, case sensitive, with the ALIAS table and the short
 * forms of coverage.py. Additions: a match that lies inside a longer match
 * of another service does not count ("Azure Monitor" inside "Azure Monitor
 * alerts", "Azure AD" inside "Azure AD Connect", "Amazon Q" inside "Amazon Q
 * Business"); the vocabulary name itself is a form; ALIAS_ADDED; abbreviations
 * may hold digits ("A2I"); "_" is a word character ("S3_BUCKET" is not S3).
 */

import { readFileSync, writeFileSync, mkdirSync, existsSync, statSync, readdirSync } from 'node:fs'
import { join, dirname, resolve, basename } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const __filename = fileURLToPath(import.meta.url)
const ROOT = resolve(dirname(__filename), '..')

export const KNOWN_TYPES = ['single', 'multi', 'ordering', 'matching', 'yesno']
export const DEFAULT_TOLERANCE = 2

/** The response format of a question: one of KNOWN_TYPES, or 'other'. */
export function questionType(q) {
  if (!q || typeof q !== 'object' || Array.isArray(q)) return 'other'
  if (q.type !== undefined && q.type !== null) return KNOWN_TYPES.includes(q.type) ? q.type : 'other'
  return q.isMultiAnswer === true || Array.isArray(q.answer) ? 'multi' : 'single'
}

// Copied from the question-bank skill (scripts/coverage.py ALIAS): names the bank
// writes another way, or whose short form means something else.
export const ALIAS = {
  'Amazon Quick': ['Amazon Quick', 'QuickSight'], 'Amazon Q': ['Amazon Q'], 'Amazon Connect': ['Amazon Connect'],
  'AWS Cost and Usage Reports': ['Cost and Usage Report', 'Cost and Usage Reports'], 'AWS Cost and Usage Report': ['Cost and Usage Report', 'Cost and Usage Reports'],
  'Amazon EC2': ['EC2', 'Elastic Compute Cloud'], 'Amazon RDS': ['RDS', 'Relational Database Service'], 'Amazon S3': ['S3', 'Simple Storage Service'],
  'Amazon VPC': ['VPC', 'VPCs', 'Virtual Private Cloud'], 'AWS CLI': ['CLI', 'Command Line Interface'], 'Amazon S3 Glacier': ['Glacier'],
  'AWS Support': ['AWS Support', 'Support plan', 'Support plans', 'Business Support', 'Enterprise Support', 'Developer Support', 'Basic Support'],
  'AWS Resource Access Manager (AWS RAM)': ['Resource Access Manager', 'AWS RAM'], 'Amazon SageMaker AI': ['SageMaker'],
  'AWS IAM Identity Center': ['IAM Identity Center', 'AWS Single Sign-On', 'AWS SSO'], 'AWS Health Dashboard': ['Health Dashboard', 'AWS Health'],
  'Amazon AppStream 2.0': ['AppStream', 'WorkSpaces Applications'], 'Amazon WorkSpaces Secure Browser': ['WorkSpaces Secure Browser', 'WorkSpaces Web'],
}

// Additions of this tool, not in coverage.py: the bare word is an ML or DR term
// ("Batch transform", "Backup and restore"), and "S3 Glacier" must be one match
// that holds "S3", so it does not also count as Amazon S3.
export const ALIAS_ADDED = {
  'AWS Batch': ['AWS Batch'], 'AWS Backup': ['AWS Backup'], 'Amazon S3 Glacier': ['S3 Glacier', 'Glacier'],
}
const FORMS = { ...ALIAS, ...ALIAS_ADDED }

/**
 * The written forms of a service name, as coverage.py builds them: the ALIAS
 * entry, or the name without a trailing "(ABBR)" plus the abbreviation, both
 * without a leading "AWS " or "Amazon ". Extra aliases (SERVICES.json) are added.
 * One change: an abbreviation may hold digits after its first letter ("A2I").
 */
export function serviceForms(name, aliases = []) {
  let forms = FORMS[name]
  if (!forms) {
    const { full, short } = splitName(name)
    forms = [full, ...(/^(AWS |Amazon )?[A-Z][A-Z0-9]*$/.test(short) ? [short] : [])].map((x) => x.replace(/^(AWS|Amazon) /, ''))
  }
  const all = [...forms, ...aliases].filter((f) => typeof f === 'string' && f.trim())
  return [...new Set(all)]
}

function splitName(name) {
  const stripped = name.replace(/\)+$/, '')
  const at = stripped.indexOf(' (')
  return { full: at === -1 ? stripped : stripped.slice(0, at), short: at === -1 ? '' : stripped.slice(at + 2) }
}

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * One matcher per service: a global regex over its forms, longest form first.
 * A form starts and ends at a word edge; letters, digits and "_" are word
 * characters.
 */
export function buildMatchers(vocab) {
  return vocab.map(({ name, aliases }) => {
    const forms = serviceForms(name, aliases || []).sort((a, b) => b.length - a.length)
    const re = forms.length ? new RegExp(forms.map((f) => '(?<![A-Za-z0-9_])' + escapeRe(f) + '(?![A-Za-z0-9_])').join('|'), 'g') : /(?!)/g
    return { name, forms, re }
  })
}

/**
 * The services named in one text. A match wholly inside a strictly longer
 * match of another service is dropped, so "Azure Monitor alerts" does not
 * also count as "Azure Monitor". A match reaches back over an "AWS " or
 * "Amazon " written just before it, because the short forms lose that prefix:
 * so "Amazon Q" lies inside "Amazon Q Business" and "Amazon WorkSpaces"
 * inside "Amazon WorkSpaces Web".
 */
export function findServices(text, matchers) {
  if (typeof text !== 'string' || !text) return new Set()
  const hits = []
  for (const m of matchers) {
    for (const r of text.matchAll(m.re)) {
      const lead = /(?:AWS|Amazon) $/.exec(text.slice(Math.max(0, r.index - 7), r.index))
      hits.push({ name: m.name, start: r.index - (lead ? lead[0].length : 0), end: r.index + r[0].length })
    }
  }
  const found = new Set()
  for (const h of hits) {
    const inside = hits.some((o) => o.name !== h.name && o.start <= h.start && o.end >= h.end && o.end - o.start > h.end - h.start)
    if (!inside) found.add(h.name)
  }
  return found
}

const str = (v) => (typeof v === 'string' ? v : '')
const textsOf = (obj) => (obj && typeof obj === 'object' ? Object.values(obj).filter((v) => typeof v === 'string' && v.trim()) : [])

/**
 * The texts of a question split by role: right (part of the correct answer),
 * wrong (a wrong option or a No statement) and stem (the question, plus any
 * part whose role cannot be read, such as every part of an unknown type).
 */
export function answerParts(q) {
  const type = questionType(q)
  const stem = [str(q && q.question)]
  const right = []
  const wrong = []
  const options = q && q.options && typeof q.options === 'object' ? q.options : {}
  if (type === 'single' || type === 'multi') {
    const key = new Set((Array.isArray(q.answer) ? q.answer : [q.answer]).filter((k) => typeof k === 'string'))
    for (const [k, v] of Object.entries(options)) {
      if (typeof v !== 'string' || !v.trim()) continue
      ;(key.has(k) ? right : wrong).push(v)
    }
  } else if (type === 'ordering') {
    right.push(...textsOf(options))
  } else if (type === 'matching') {
    const pairs = q.correctMatches && typeof q.correctMatches === 'object' ? q.correctMatches : null
    const targets = q.targets && typeof q.targets === 'object' ? q.targets : {}
    if (!pairs) {
      stem.push(...textsOf(options), ...textsOf(targets))
    } else {
      const usedTargets = new Set(Object.values(pairs).filter((v) => typeof v === 'string' || typeof v === 'number').map(String))
      for (const [k, v] of Object.entries(options)) {
        if (typeof v !== 'string' || !v.trim()) continue
        ;(k in pairs ? right : wrong).push(v)
      }
      for (const [k, v] of Object.entries(targets)) {
        if (typeof v !== 'string' || !v.trim()) continue
        ;(usedTargets.has(String(k)) ? right : wrong).push(v)
      }
    }
  } else if (type === 'yesno') {
    const statements = Array.isArray(q.statements) ? q.statements : []
    const yes = Array.isArray(q.correctYesNo) ? q.correctYesNo : []
    statements.forEach((s, i) => {
      if (typeof s !== 'string' || !s.trim()) return
      if (yes[i] === true) right.push(s)
      else if (yes[i] === false) wrong.push(s)
      else stem.push(s)
    })
  } else {
    stem.push(...textsOf(options), ...textsOf(q && q.targets))
    if (q && Array.isArray(q.statements)) stem.push(...q.statements.filter((s) => typeof s === 'string'))
  }
  return { type, right, wrong, stem: stem.filter(Boolean) }
}

const pct = (n, d) => (d > 0 ? Math.round((n / d) * 1000) / 10 : 0)
const round1 = (x) => Math.round(x * 10) / 10

/**
 * The coverage of one exam.
 * @param exam {code, title, domains: [{id, name, weightMin, weightMax, weightSource?}], tasks: [{id, domainId, name}], services: [{name, aliases?}] | null}
 * @param questions [{q, domain}] where domain is the bank's domain for that question
 * @param opts {tolerance}
 */
export function analyzeExam(exam, questions, opts = {}) {
  const tolerance = opts.tolerance ?? DEFAULT_TOLERANCE
  const total = questions.length
  const domainIds = new Set(exam.domains.map((d) => d.id))
  const ids = questions.map(({ q }, i) => (q && typeof q.id === 'string' && q.id ? q.id : `#${i + 1}`))
  const seen = new Map()
  for (const id of ids) seen.set(id, (seen.get(id) || 0) + 1)
  const duplicateIds = [...seen].filter(([, n]) => n > 1).map(([id]) => id)
  // A question in domainN.json whose own domainId names another domain: the
  // file wins, as on the site (questions.ts loads by file), and it is listed.
  const domainIdMismatch = questions.flatMap(({ declaredDomain, domain }, i) => (declaredDomain !== undefined && declaredDomain !== domain ? [{ id: ids[i], file: domain, domainId: declaredDomain }] : []))

  // Domains
  const perDomain = new Map(exam.domains.map((d) => [d.id, 0]))
  const unknownDomain = []
  questions.forEach(({ domain }, i) => {
    if (domainIds.has(domain)) perDomain.set(domain, perDomain.get(domain) + 1)
    else unknownDomain.push(ids[i])
  })
  const domains = exam.domains.map((d) => {
    const count = perDomain.get(d.id)
    const share = pct(count, total)
    const exact = total > 0 ? (count / total) * 100 : 0 // compare before rounding: 26.01% is over 26
    const mid = (d.weightMin + d.weightMax) / 2
    let flag = 'ok'
    if (total > 0 && exact < d.weightMin - tolerance) flag = 'under'
    else if (total > 0 && exact > d.weightMax + tolerance) flag = 'over'
    return {
      id: d.id, name: d.name, count, share,
      weightMin: d.weightMin, weightMax: d.weightMax, weightSource: d.weightSource || 'guide',
      expectedMin: round1((total * d.weightMin) / 100), expectedMax: round1((total * d.weightMax) / 100),
      expected: round1((total * mid) / 100), flag,
    }
  })

  // Task statements
  const taskById = new Map(exam.tasks.map((t) => [t.id, t]))
  const taskCount = new Map(exam.tasks.map((t) => [t.id, 0]))
  const untaggedTask = []
  const unknownTask = []
  const taskDomainMismatch = []
  let taggedTask = 0
  questions.forEach(({ q, domain }, i) => {
    const raw = q && typeof q === 'object' ? q.taskStatement : undefined
    if (raw !== undefined && raw !== null && typeof raw !== 'string') {
      unknownTask.push({ id: ids[i], task: `${JSON.stringify(raw)} (${typeof raw}, not text)` })
      return
    }
    const t = typeof raw === 'string' ? raw.trim() : ''
    if (!t) { untaggedTask.push(ids[i]); return }
    const task = taskById.get(t)
    if (!task) { unknownTask.push({ id: ids[i], task: t }); return }
    taggedTask++
    // A tag from another domain is listed, and not counted for the task, so it
    // cannot fill a task of a domain the question is not in.
    if (task.domainId !== domain) taskDomainMismatch.push({ id: ids[i], task: t, domain })
    else taskCount.set(t, taskCount.get(t) + 1)
  })
  // Under 90% tagged (CLF today: 11 of 1050) the per-task counts say little,
  // so tasks are not judged: flag "few tags", and the summary counts are null.
  const judged = total > 0 && taggedTask >= 0.9 * total
  const tasks = exam.tasks.map((t) => {
    const d = domains.find((x) => x.id === t.domainId)
    const inDomain = exam.tasks.filter((x) => x.domainId === t.domainId).length
    // Even split of the domain's expected count. The base is the questions
    // that carry a known task tag, so a mostly untagged bank does not flag
    // every task; for a fully tagged bank this is the bank size.
    const mid = d ? (d.weightMin + d.weightMax) / 2 : 0
    const evenSplit = inDomain ? (taggedTask * mid) / 100 / inDomain : 0
    const count = taskCount.get(t.id)
    let flag = 'ok'
    if (!judged) flag = 'few tags'
    else if (count === 0 || count < evenSplit / 2) flag = 'gap'
    else if (count > evenSplit * 2) flag = 'overweight'
    return { id: t.id, domainId: t.domainId, name: t.name, count, shareOfDomain: pct(count, d ? d.count : 0), evenSplit: round1(evenSplit), flag }
  })

  // Services
  let services = null
  const untaggedServices = []
  const unknownServiceTags = []
  if (exam.services && exam.services.length) {
    const matchers = buildMatchers(exam.services)
    const names = new Set(exam.services.map((s) => s.name))
    const rows = new Map(exam.services.map((s) => [s.name, { name: s.name, forms: serviceForms(s.name, s.aliases || []), tagged: [], right: [], namedOnly: [], wrongOnly: [] }]))
    questions.forEach(({ q }, i) => {
      const tags = q && Array.isArray(q.services) ? q.services.filter((s) => typeof s === 'string' && s) : []
      if (!tags.length) untaggedServices.push(ids[i])
      for (const t of new Set(tags)) {
        if (names.has(t)) rows.get(t).tagged.push(ids[i])
        else unknownServiceTags.push({ id: ids[i], tag: t })
      }
      const parts = answerParts(q || {})
      const inAll = (texts) => { const s = new Set(); for (const x of texts) for (const n of findServices(x, matchers)) s.add(n); return s }
      const r = inAll(parts.right)
      const st = inAll(parts.stem)
      const w = inAll(parts.wrong)
      for (const row of rows.values()) {
        if (r.has(row.name)) row.right.push(ids[i])
        else if (st.has(row.name)) row.namedOnly.push(ids[i])
        else if (w.has(row.name)) row.wrongOnly.push(ids[i])
      }
    })
    services = [...rows.values()].map((row) => {
      const used = row.tagged.length + row.right.length + row.namedOnly.length + row.wrongOnly.length > 0
      return { ...row, flag: !used ? 'never used' : row.right.length === 0 ? 'never correct' : 'ok' }
    })
  } else {
    questions.forEach(({ q }, i) => { if (!(q && Array.isArray(q.services) && q.services.length)) untaggedServices.push(ids[i]) })
  }

  // Format mix
  const typeCounts = Object.fromEntries([...KNOWN_TYPES, 'other'].map((t) => [t, 0]))
  const otherTypes = []
  const yesno = { questions: 0, statements: 0, yes: 0, no: 0, byStatementCount: {}, series: 0, inSeries: 0, malformed: [] }
  const seriesIds = new Set()
  questions.forEach(({ q }, i) => {
    const t = questionType(q)
    typeCounts[t]++
    if (t === 'other') otherTypes.push({ id: ids[i], type: q && typeof q === 'object' && !Array.isArray(q) ? (typeof q.type === 'string' ? q.type : String(JSON.stringify(q.type))) : '(not a question object)' })
    if (t === 'yesno') {
      const n = Array.isArray(q.statements) ? q.statements.length : 0
      const answers = Array.isArray(q.correctYesNo) ? q.correctYesNo : []
      yesno.questions++
      yesno.statements += n
      yesno.byStatementCount[n] = (yesno.byStatementCount[n] || 0) + 1
      // Only one answer per statement counts; a missing, extra or non-boolean answer is listed.
      for (const v of answers.slice(0, n)) { if (v === true) yesno.yes++; else if (v === false) yesno.no++ }
      if (!n || answers.length !== n || !answers.every((v) => typeof v === 'boolean')) yesno.malformed.push(ids[i])
      if (typeof q.seriesId === 'string' && q.seriesId) { yesno.inSeries++; seriesIds.add(q.seriesId) }
    }
  })
  yesno.series = seriesIds.size
  const formats = Object.entries(typeCounts).map(([type, count]) => ({ type, count, share: pct(count, total) }))

  const summary = {
    total,
    untaggedTask: untaggedTask.length,
    untaggedServices: untaggedServices.length,
    gaps: judged ? tasks.filter((t) => t.flag === 'gap').length : null,
    overweight: judged ? tasks.filter((t) => t.flag === 'overweight').length : null,
    neverCorrect: services ? services.filter((s) => s.flag === 'never correct').length : null,
    neverUsed: services ? services.filter((s) => s.flag === 'never used').length : null,
    domainsOff: domains.filter((d) => d.flag !== 'ok').length,
    unknownDomain: unknownDomain.length,
    duplicateIds: duplicateIds.length,
  }
  return {
    code: exam.code, title: exam.title || exam.code, source: exam.source || '', tolerance, summary,
    domains, unknownDomain, domainIdMismatch, duplicateIds,
    tasks, tasksJudged: judged, taggedTask, untaggedTask, unknownTask, taskDomainMismatch,
    services, untaggedServices, unknownServiceTags,
    formats, otherTypes, yesno,
  }
}

// ---------------------------------------------------------------- HTML

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;')
const range = (a, b) => (a === b ? `${a}%` : `${a}-${b}%`)
const badge = (flag) => (flag === 'ok' ? '<span class="ok">ok</span>' : flag === 'few tags' ? '<span class="muted">few tags</span>' : `<span class="flag">${esc(flag)}</span>`)
const idList = (list, max = 40) => {
  if (!list.length) return '<span class="muted">none</span>'
  const shown = list.slice(0, max).map((x) => esc(typeof x === 'string' ? x : JSON.stringify(x))).join(', ')
  return list.length > max ? `${shown} <span class="muted">and ${list.length - max} more (all in coverage.json)</span>` : shown
}
const details = (title, list, fmt = (x) => x) =>
  `<details><summary>${esc(title)} (${list.length})</summary><p class="ids">${idList(list.map(fmt), 2000)}</p></details>`

function renderExam(e) {
  const s = e.summary
  const anchor = `exam-${e.code}`
  const out = []
  out.push(`<section id="${esc(anchor)}" aria-labelledby="${esc(anchor)}-h">`)
  out.push(`<h2 id="${esc(anchor)}-h">${esc(e.code.toUpperCase())} <span class="muted">${esc(e.title)}</span></h2>`)
  if (e.source) out.push(`<p class="muted small">Bank: ${esc(e.source)}</p>`)
  out.push('<ul class="stats">')
  const stat = (label, v, warn) => out.push(`<li${warn ? ' class="warn"' : ''}><b>${esc(v === null ? '-' : v)}</b> ${esc(label)}</li>`)
  stat('questions', s.total)
  stat('no task tag', s.untaggedTask, s.untaggedTask > 0)
  stat('no services tag', s.untaggedServices, false)
  const why = e.tasksJudged || !e.tasks.length ? '' : ` (not judged: ${e.taggedTask} tagged)`
  stat('task gaps' + why, s.gaps, s.gaps > 0)
  stat('tasks overweight' + why, s.overweight, s.overweight > 0)
  stat('services never correct', s.neverCorrect, s.neverCorrect > 0)
  stat('services never used', s.neverUsed, s.neverUsed > 0)
  stat('domains off weight', s.domainsOff, s.domainsOff > 0)
  out.push('</ul>')
  if (e.duplicateIds.length) out.push(`<p class="note">${e.duplicateIds.length} ids are used by more than one question, so a list below can name two questions with one id: ${idList(e.duplicateIds, 20)}.</p>`)

  out.push('<h3>Domains</h3>')
  out.push(`<p class="small muted">Flag: share more than ${esc(e.tolerance)} points outside the guide weight.</p>`)
  out.push('<div class="scroll"><table><thead><tr><th scope="col">Domain</th><th scope="col">Flag</th><th scope="col" class="n">Questions</th><th scope="col" class="n">Share</th><th scope="col" class="n">Guide weight</th><th scope="col" class="n">Expected</th></tr></thead><tbody>')
  for (const d of e.domains) {
    const w = range(d.weightMin, d.weightMax) + (d.weightSource !== 'guide' ? ' *' : '')
    const exp = d.expectedMin === d.expectedMax ? `${d.expected}` : `${d.expectedMin}-${d.expectedMax}`
    out.push(`<tr><td>${esc(d.id)}. ${esc(d.name)}</td><td>${badge(d.flag)}</td><td class="n">${d.count}</td><td class="n">${d.share}%</td><td class="n">${esc(w)}</td><td class="n">${esc(exp)}</td></tr>`)
  }
  out.push('</tbody></table></div>')
  if (e.domains.some((d) => d.weightSource !== 'guide')) out.push('<p class="small muted">* No guide weight in the registry: the mock-exam proportion is used.</p>')
  if (e.unknownDomain.length) {
    out.push(`<p class="note">${e.unknownDomain.length} of ${s.total} questions are in no listed domain (in a single-file bank every question needs a domainId). They count in the total, so the shares above are low.</p>`)
    out.push(details('Questions in no listed domain', e.unknownDomain))
  }
  if (e.domainIdMismatch.length) out.push(details('domainId that disagrees with the file (the file is used, as on the site)', e.domainIdMismatch, (x) => `${x.id} (in domain${x.file}.json, domainId ${x.domainId})`))

  out.push('<h3>Task statements</h3>')
  if (!e.tasks.length) {
    out.push('<p class="muted">No task statements for this exam.</p>')
  } else {
    out.push(`<p class="small muted">${e.taggedTask} of ${e.summary.total} questions carry a known task tag. Gap: 0, or under half of an even split of the domain's expected count; overweight: over twice that split. The split uses the ${e.taggedTask} tagged questions; a tag from another domain is listed below and not counted.</p>`)
    if (!e.tasksJudged && s.total) out.push(`<p class="note">Only ${e.taggedTask} of ${s.total} questions are tagged (under 90%), so tasks are not judged: no gap or overweight flag until the bank is tagged.</p>`)
    out.push('<div class="scroll"><table><thead><tr><th scope="col">Task</th><th scope="col">Flag</th><th scope="col" class="n">Questions</th><th scope="col" class="n">Share of domain</th><th scope="col" class="n">Even split</th></tr></thead><tbody>')
    for (const t of e.tasks) out.push(`<tr><td>${esc(t.id)} ${esc(t.name)}</td><td>${badge(t.flag)}</td><td class="n">${t.count}</td><td class="n">${t.shareOfDomain}%</td><td class="n">${t.evenSplit}</td></tr>`)
    out.push('</tbody></table></div>')
  }
  out.push(details('Questions with no task tag', e.untaggedTask))
  if (e.unknownTask.length) out.push(details('Questions tagged with a task not in the list', e.unknownTask, (x) => `${x.id} (${x.task})`))
  if (e.taskDomainMismatch.length) out.push(details('Task tag from another domain', e.taskDomainMismatch, (x) => `${x.id} (${x.task} in domain ${x.domain})`))

  out.push('<h3>Services</h3>')
  if (!e.services) {
    out.push('<p class="muted">No services vocabulary for this exam.</p>')
  } else {
    out.push('<p class="small muted">Right: the name or an alias is in a correct option, a Yes statement or a correct matching pair. Stem only: named in the question only. Wrong only: only in wrong options or No statements. Never correct: used but never in a right answer. Never used: no tag and no mention.</p>')
    const order = { 'never correct': 0, 'never used': 1, ok: 2 }
    const rows = [...e.services].sort((a, b) => order[a.flag] - order[b.flag] || a.right.length - b.right.length || a.name.localeCompare(b.name))
    out.push('<div class="scroll"><table><thead><tr><th scope="col">Service</th><th scope="col">Flag</th><th scope="col" class="n">Tagged</th><th scope="col" class="n">Right</th><th scope="col" class="n">Stem only</th><th scope="col" class="n">Wrong only</th><th scope="col" class="where">Where (when never correct)</th></tr></thead><tbody>')
    for (const r of rows) {
      const where = r.flag === 'never correct' ? idList([...r.wrongOnly, ...r.namedOnly, ...r.tagged.filter((x) => !r.wrongOnly.includes(x) && !r.namedOnly.includes(x))], 8) : ''
      // On a narrow screen the list moves under the name (CSS), so the table fits a phone.
      const under = where ? `<div class="small where-under">${where}</div>` : ''
      out.push(`<tr><td>${esc(r.name)}${under}</td><td>${badge(r.flag)}</td><td class="n">${r.tagged.length}</td><td class="n">${r.right.length}</td><td class="n">${r.namedOnly.length}</td><td class="n">${r.wrongOnly.length}</td><td class="small where">${where}</td></tr>`)
    }
    out.push('</tbody></table></div>')
  }
  out.push(details('Questions with no services tag', e.untaggedServices))
  if (e.unknownServiceTags.length) out.push(details('Service tags not in the vocabulary', e.unknownServiceTags, (x) => `${x.id} (${x.tag})`))

  out.push('<h3>Format mix</h3>')
  out.push('<div class="scroll"><table><thead><tr><th scope="col">Type</th><th scope="col" class="n">Questions</th><th scope="col" class="n">Share</th></tr></thead><tbody>')
  for (const f of e.formats) if (f.count || f.type !== 'other') out.push(`<tr><td>${esc(f.type)}</td><td class="n">${f.count}</td><td class="n">${f.share}%</td></tr>`)
  out.push('</tbody></table></div>')
  if (e.yesno.questions) {
    const by = Object.entries(e.yesno.byStatementCount).map(([n, c]) => `${c} with ${n}`).join(', ')
    out.push(`<p>Yes/no: ${e.yesno.questions} questions, ${e.yesno.statements} statements (${e.yesno.yes} Yes, ${e.yesno.no} No); ${esc(by)}. Series: ${e.yesno.series} (${e.yesno.inSeries} questions).</p>`)
    if (e.yesno.malformed.length) out.push(`<p class="note">${e.yesno.malformed.length} yes/no questions do not have one true or false answer per statement; their unanswered statements count as stem text: ${idList(e.yesno.malformed, 20)}.</p>`)
  }
  if (e.otherTypes.length) out.push(details('Questions of an unknown type', e.otherTypes, (x) => `${x.id} (${x.type})`))
  out.push('</section>')
  return out.join('\n')
}

export function renderHtml(report) {
  const nav = report.exams.map((e) => `<a href="#exam-${esc(e.code)}">${esc(e.code.toUpperCase())}</a>`).join('\n')
  const head = report.exams.map((e) => {
    const s = e.summary
    const v = (x) => (x === null ? '-' : x)
    return `<tr><th scope="row"><a href="#exam-${esc(e.code)}">${esc(e.code.toUpperCase())}</a></th><td class="n">${s.total}</td><td class="n">${s.untaggedTask}</td><td class="n">${s.untaggedServices}</td><td class="n">${v(s.gaps)}</td><td class="n">${v(s.overweight)}</td><td class="n">${v(s.neverCorrect)}</td><td class="n">${s.domainsOff}</td></tr>`
  }).join('\n')
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="color-scheme" content="light dark">
<title>Question-bank coverage</title>
<style>
:root{color-scheme:light dark;--bg:#ffffff;--fg:#16181d;--muted:#5d6470;--line:#d9dde3;--head:#f3f5f8;--flag-bg:#fde8d7;--flag-fg:#8a3200;--ok:#1d6b3a;--accent:#c2560c}
@media (prefers-color-scheme:dark){:root{--bg:#121418;--fg:#e8eaee;--muted:#a3aab5;--line:#2e333b;--head:#1b1e24;--flag-bg:#4a2a12;--flag-fg:#ffc9a3;--ok:#7fd49c;--accent:#ff9a4d}}
*{box-sizing:border-box}
body{margin:0;background:var(--bg);color:var(--fg);font-family:system-ui,-apple-system,"Segoe UI",Roboto,"Helvetica Neue",Arial,sans-serif;line-height:1.5;font-size:16px}
main{max-width:1100px;margin:0 auto;padding:16px}
h1{font-size:1.6rem;margin:.5rem 0}
h2{font-size:1.35rem;margin:2.5rem 0 .5rem;padding-top:.5rem;border-top:2px solid var(--line)}
section,h2{scroll-margin-top:4rem}
h3{font-size:1.1rem;margin:1.5rem 0 .4rem}
a{color:var(--accent)}
nav{position:sticky;top:0;background:var(--bg);border-bottom:1px solid var(--line);padding:8px 0;display:flex;flex-wrap:wrap;gap:8px;z-index:1}
nav a{display:inline-block;padding:4px 10px;border:1px solid var(--line);border-radius:6px;text-decoration:none;font-weight:600}
.muted{color:var(--muted)}
.small{font-size:.875rem}
.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch}
table{border-collapse:collapse;width:100%;font-size:.9rem;margin:.25rem 0 .75rem}
th,td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left;vertical-align:top}
thead th{background:var(--head);font-weight:600;white-space:nowrap}
tbody th{white-space:nowrap;font-weight:600}
td.n,th.n{text-align:right;font-variant-numeric:tabular-nums;white-space:nowrap}
.flag{display:inline-block;background:var(--flag-bg);color:var(--flag-fg);border-radius:4px;padding:0 6px;font-weight:600;white-space:nowrap}
.ok{color:var(--ok)}
.stats{list-style:none;padding:0;margin:.5rem 0;display:flex;flex-wrap:wrap;gap:8px}
.stats li{border:1px solid var(--line);border-radius:6px;padding:4px 10px}
.stats li.warn{border-color:var(--accent)}
.note{border-left:3px solid var(--accent);padding:4px 10px;background:var(--head)}
details{margin:.4rem 0}
summary{cursor:pointer}
.ids{font-size:.85rem;word-break:break-word}
.where-under{display:none;color:var(--muted);word-break:break-word}
@media (max-width:640px){main{padding:8px}nav{flex-wrap:nowrap;overflow-x:auto}table{font-size:.8rem}th,td{padding:4px 2px}td{overflow-wrap:anywhere}thead th{white-space:normal;font-size:.75rem;hyphens:auto}th.n{white-space:normal}td.n,.flag{overflow-wrap:normal}.flag{white-space:normal}.where{display:none}.where-under{display:block}}
</style>
</head>
<body>
<main>
<h1>Question-bank coverage</h1>
<p class="muted small">Built ${esc(report.generated)} by scripts/coverage.mjs. A report, not a guard. Data: coverage.json next to this page.</p>
<nav aria-label="Exams">
${nav}
</nav>
<h2 id="summary">Summary</h2>
<div class="scroll"><table><thead><tr><th scope="col">Exam</th><th scope="col" class="n">Questions</th><th scope="col" class="n">No task tag</th><th scope="col" class="n">No services tag</th><th scope="col" class="n">Task gaps</th><th scope="col" class="n">Tasks overweight</th><th scope="col" class="n">Never-correct services</th><th scope="col" class="n">Domains off weight</th></tr></thead><tbody>
${head}
</tbody></table></div>
<p class="small muted">A dash: tasks not judged (under 90% of the questions carry a task tag) or no services vocabulary.</p>
${report.exams.map(renderExam).join('\n')}
</main>
</body>
</html>
`
}

// ---------------------------------------------------------------- input

export class InputError extends Error {}

function readJson(path, what) {
  let text
  try { text = readFileSync(path, 'utf8') } catch (err) { throw new InputError(`cannot read ${what} ${path}: ${err.message}`) }
  if (!text.trim()) throw new InputError(`${what} ${path} is an empty file (write [] for an empty bank)`)
  try { return JSON.parse(text) } catch (err) { throw new InputError(`${what} ${path} is not valid JSON: ${err.message}`) }
}

/** [{q, domain}] from a folder of domainN.json files or one JSON array file. */
export function loadBank(path) {
  if (!existsSync(path)) throw new InputError(`bank not found: ${path}`)
  if (statSync(path).isDirectory()) {
    const files = readdirSync(path).map((f) => [f, /^domain(\d+)\.json$/.exec(f)]).filter(([, m]) => m).sort((a, b) => +a[1][1] - +b[1][1])
    if (!files.length) throw new InputError(`no domainN.json in ${path}`)
    const out = []
    for (const [f, m] of files) {
      const arr = readJson(join(path, f), 'bank file')
      if (!Array.isArray(arr)) throw new InputError(`bank file ${join(path, f)} is not a JSON array`)
      for (const q of arr) {
        const declared = q && typeof q === 'object' && q.domainId !== undefined && q.domainId !== null ? Number(q.domainId) : undefined
        out.push({ q, domain: +m[1], ...(declared === undefined ? {} : { declaredDomain: declared }) })
      }
    }
    return out
  }
  const arr = readJson(path, 'bank file')
  if (!Array.isArray(arr)) throw new InputError(`bank file ${path} is not a JSON array`)
  return arr.map((q) => ({ q, domain: q && typeof q === 'object' ? Number(q.domainId) : NaN }))
}

/** Exams from src/data/certifications.ts, imported with Node's type stripping. */
export async function loadRegistry(file = join(ROOT, 'src/data/certifications.ts')) {
  let mod
  try { mod = await import(pathToFileURL(file).href) } catch (err) {
    throw new InputError(`cannot import ${file} (Node type stripping needs Node 22.18+ and erasable TS syntax only): ${err.message}`)
  }
  if (!mod.CERTIFICATIONS || typeof mod.CERTIFICATIONS !== 'object') throw new InputError(`${file} exports no CERTIFICATIONS`)
  return Object.values(mod.CERTIFICATIONS).map((c) => ({
    code: c.code,
    title: c.name,
    domains: (c.domains || []).map((d) => {
      const w = typeof d.weight === 'number' ? d.weight : Math.round((d.examProportion || 0) * 10000) / 100
      return { id: d.id, name: d.name, weightMin: w, weightMax: w, weightSource: typeof d.weight === 'number' ? 'guide' : 'examProportion' }
    }),
    tasks: (c.taskStatements || []).map((t) => ({ id: t.id, domainId: t.domainId, name: t.name })),
    services: (c.services || []).map((name) => ({ name, aliases: [] })),
  }))
}

/** An exam that is not registered yet, from GUIDE.json and SERVICES.json. */
export function loadGuideExam(code, guidePath, servicesPath) {
  const g = readJson(guidePath, 'guide')
  if (!g || !Array.isArray(g.domains) || !g.domains.length) throw new InputError(`guide ${guidePath} has no domains[]`)
  const domains = g.domains.map((d) => {
    const min = Number(d.weightMin)
    const max = Number(d.weightMax)
    if (!Number.isFinite(min) || !Number.isFinite(max)) throw new InputError(`guide domain ${d.id} has no weightMin/weightMax`)
    return { id: Number(d.id), name: String(d.name || ''), weightMin: min, weightMax: max, weightSource: 'guide' }
  })
  const objectives = Array.isArray(g.objectives)
    ? g.objectives.map((o) => ({ ...o, domainId: o.domainId ?? Number(String(o.id).split('.')[0]) }))
    : g.domains.flatMap((d) => (Array.isArray(d.objectives) ? d.objectives : []).map((o) => ({ ...o, domainId: Number(d.id) })))
  const tasks = objectives.map((o) => ({ id: String(o.id), domainId: Number(o.domainId), name: String(o.name || '') }))
  let services = null
  if (servicesPath) {
    const s = readJson(servicesPath, 'services file')
    if (!s || !Array.isArray(s.services)) throw new InputError(`services file ${servicesPath} has no services[]`)
    services = s.services.filter((x) => x && typeof x.name === 'string').map((x) => ({ name: x.name, aliases: Array.isArray(x.aliases) ? x.aliases : [] }))
  }
  return { code, title: g.title || code, domains, tasks, services }
}

export function parseArgs(argv) {
  const opts = { out: join(ROOT, 'reports/coverage'), tolerance: DEFAULT_TOLERANCE }
  const valued = { '--out': 'out', '--exam': 'exam', '--bank': 'bank', '--guide': 'guide', '--services': 'services', '--tolerance': 'tolerance' }
  for (let i = 0; i < argv.length; i++) {
    const k = valued[argv[i]]
    if (!k || i + 1 >= argv.length) throw new InputError(`unknown or incomplete argument: ${argv[i]}`)
    opts[k] = argv[++i]
  }
  opts.tolerance = Number(opts.tolerance)
  if (!Number.isFinite(opts.tolerance) || opts.tolerance < 0) throw new InputError('--tolerance needs a number of points, 0 or more')
  if ((opts.bank || opts.guide || opts.services) && !opts.exam) throw new InputError('--bank, --guide and --services need --exam')
  if (opts.services && !opts.guide) throw new InputError('--services needs --guide (a registered exam takes its vocabulary from the registry)')
  return opts
}

export async function main(argv = process.argv.slice(2)) {
  const opts = parseArgs(argv)
  const registry = await loadRegistry()
  const jobs = []
  const extraIsRegistered = opts.exam && registry.some((c) => c.code === opts.exam)
  for (const cert of registry) {
    if (opts.exam && extraIsRegistered && !opts.bank && cert.code !== opts.exam) continue
    if (opts.exam && cert.code === opts.exam && (opts.bank || opts.guide)) continue
    const dir = join(ROOT, 'src/data', cert.code)
    if (!existsSync(dir) || !readdirSync(dir).some((f) => /^domain\d+\.json$/.test(f))) continue
    jobs.push({ exam: { ...cert, source: `src/data/${cert.code}/domainN.json` }, bank: loadBank(dir) })
  }
  if (opts.exam && (opts.bank || opts.guide || !extraIsRegistered)) {
    let exam
    if (opts.guide) exam = loadGuideExam(opts.exam, opts.guide, opts.services)
    else if (extraIsRegistered) exam = registry.find((c) => c.code === opts.exam)
    else throw new InputError(`${opts.exam} is not in the registry: give --guide (and --services)`)
    const bankPath = opts.bank || join(ROOT, 'src/data', opts.exam)
    jobs.push({ exam: { ...exam, source: opts.bank ? basename(dirname(resolve(bankPath))) + '/' + basename(bankPath) : `src/data/${opts.exam}/domainN.json` }, bank: loadBank(bankPath) })
  }
  const report = {
    generated: new Date().toISOString(),
    tool: 'scripts/coverage.mjs',
    registryMethod: 'import of src/data/certifications.ts with Node type stripping',
    tolerance: opts.tolerance,
    exams: jobs.map(({ exam, bank }) => analyzeExam(exam, bank, { tolerance: opts.tolerance })),
  }
  const out = resolve(opts.out)
  try {
    mkdirSync(out, { recursive: true })
    writeFileSync(join(out, 'coverage.json'), JSON.stringify(report, null, 1) + '\n')
    writeFileSync(join(out, 'index.html'), renderHtml(report))
  } catch (err) {
    throw new InputError(`cannot write the report to ${out}: ${err.message}`)
  }
  for (const e of report.exams) {
    const s = e.summary
    console.log(`${e.code}: ${s.total} questions, ${s.untaggedTask} with no task tag, ${s.untaggedServices} with no services tag, ${s.gaps ?? '-'} task gaps, ${s.overweight ?? '-'} overweight${e.tasksJudged || !e.tasks.length ? '' : ` (tasks not judged: ${e.taggedTask} tagged)`}, ${s.neverCorrect ?? '-'} services never correct, ${s.neverUsed ?? '-'} never used, ${s.domainsOff} domains off weight`)
  }
  console.log(`Report: ${join(out, 'index.html')}`)
  return report
}

if (process.argv[1] && resolve(process.argv[1]) === __filename) {
  main().catch((err) => {
    console.error(`coverage: ${err instanceof InputError ? err.message : err && err.stack ? err.stack : err}`)
    process.exit(2)
  })
}
