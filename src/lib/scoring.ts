import type { Question, QuestionType } from '../types'
import type { Certification } from '../data/certifications'
import { fisherYatesShuffle, getQuestionType, matchesToTokens, yesNoToTokens } from './utils'
import { MIN_VALID_EXAM_SECONDS } from './constants'

/** Lowest and highest score of an exam, from `examFormat.scoringScale` ('100-1000' for AWS, '1-1000' for Microsoft). */
export function scoreRange(cert: Pick<Certification, 'examFormat'>): [number, number] {
  const [min, max] = (cert.examFormat?.scoringScale ?? '100-1000').split('-').map(Number)
  return [min, max]
}

/**
 * Calculate the scaled score: a straight line over the exam's own scale.
 * The passing threshold is per-cert (see `Certification.passingScore`); use
 * `isPassed` to test against it.
 */
export function calculateScaledScore(correct: number, total: number, [min, max]: [number, number] = [100, 1000]): number {
  const scaled = Math.round(min + (correct / total) * (max - min))
  return Math.min(max, Math.max(min, scaled))
}

/**
 * Determine if the exam was passed
 * Pass threshold varies by certification (CLF-C02: 700, AIF-C01: 700, SAA-C03: 720)
 */
export function isPassed(scaledScore: number, passingScore: number): boolean {
  return scaledScore >= passingScore
}

/**
 * Calculate score for a specific domain
 */
export function getDomainScore(
  results: { domainId: number; isCorrect: boolean }[],
  domainId: number
): number {
  const domainQs = results.filter(q => q.domainId === domainId)
  if (domainQs.length === 0) return 0
  const correct = domainQs.filter(q => q.isCorrect).length
  return Math.round((correct / domainQs.length) * 100)
}

/**
 * Calculate per-domain question targets for an exam.
 * Uses remainder algorithm to guarantee exact total (e.g., 65 questions).
 * Returns a map of domain ID to question count.
 */
export function getExamDomainTargets(cert: Certification): Record<number, number> {
  const targets: Record<number, number> = {}
  let assigned = 0

  cert.domains.forEach((domain, i) => {
    if (i === cert.domains.length - 1) {
      // Last domain gets the remainder to guarantee exact total
      targets[domain.id] = cert.examQuestionCount - assigned
    } else {
      const count = Math.round(cert.examQuestionCount * domain.examProportion)
      targets[domain.id] = count
      assigned += count
    }
  })

  return targets
}

/**
 * Select questions for a mock exam based on the certification's domain proportions.
 * Domain breakdown is derived from cert config (no hardcoded values).
 */
export function selectExamQuestions(allQuestions: Question[], cert: Certification): Question[] {
  if (cert.formatTargets) return selectExamQuestionsByFormat(allQuestions, cert)
  const targets = getExamDomainTargets(cert)
  const selected: Question[] = []

  for (const [domainId, count] of Object.entries(targets)) {
    const domainQs = fisherYatesShuffle(
      allQuestions.filter(q => q.domainId === Number(domainId))
    ).slice(0, count)

    selected.push(...domainQs)
  }

  return fisherYatesShuffle(selected)
}

/** A question format as the mock's format targets count it. */
export type MockFormat = 'single' | 'multi' | 'yesno' | 'dropdown' | 'matching'

const MOCK_FORMATS: MockFormat[] = ['single', 'multi', 'yesno', 'dropdown', 'matching']

/**
 * Where a short (domain, format) cell takes its missing questions from, nearest
 * first, always inside the same domain. Single and dropdown are both one answer
 * from a list; yes/no series and matching are both several parts; choose two
 * sits between. Any format without a target (ordering) comes last.
 */
const NEAREST_FORMATS: Record<MockFormat, MockFormat[]> = {
  single: ['dropdown', 'multi', 'yesno', 'matching'],
  dropdown: ['single', 'multi', 'matching', 'yesno'],
  multi: ['single', 'dropdown', 'yesno', 'matching'],
  yesno: ['matching', 'multi', 'single', 'dropdown'],
  matching: ['yesno', 'multi', 'single', 'dropdown'],
}

/** The mock format of a question; `null` for a format with no target (ordering). */
export function mockFormatOf(q: Question): MockFormat | null {
  const type = getQuestionType(q)
  if (type === 'single') return q.display === 'dropdown' ? 'dropdown' : 'single'
  return type === 'ordering' ? null : type
}

/**
 * Questions per (domain, format) for a cert with `formatTargets`. Each domain
 * keeps its exact quota from `getExamDomainTargets`; the format totals across
 * the domains are the largest-remainder rounding of examQuestionCount x target,
 * and each cell starts at the floor of quota x target, then takes one more
 * question where it is furthest below its share, while its domain and its
 * format still need one. For AZ-900 (36 = 10/14/12): totals 19/5/4/4/4.
 */
export function getExamFormatTargets(cert: Certification): Record<number, Record<MockFormat, number>> {
  const domainTargets = getExamDomainTargets(cert)
  const shares = cert.formatTargets!
  const shareSum = MOCK_FORMATS.reduce((sum, f) => sum + shares[f], 0)
  const ideal = (count: number, f: MockFormat) => (count * shares[f]) / shareSum
  // Floor with a little slack, so 10 x 0.1 counts as 1 even after float error.
  const floor = (x: number) => Math.floor(x + 1e-9)
  const domainIds = Object.keys(domainTargets).map(Number)
  const total = domainIds.reduce((sum, d) => sum + domainTargets[d], 0)

  // Format totals: largest remainder, ties to the earlier format.
  const formatTotals = {} as Record<MockFormat, number>
  for (const f of MOCK_FORMATS) formatTotals[f] = floor(ideal(total, f))
  const byRemainder = [...MOCK_FORMATS].sort((a, b) =>
    (ideal(total, b) - formatTotals[b]) - (ideal(total, a) - formatTotals[a]))
  let left = total - MOCK_FORMATS.reduce((sum, f) => sum + formatTotals[f], 0)
  for (let i = 0; left > 0; i++, left--) formatTotals[byRemainder[i % byRemainder.length]]++

  const cells: Record<number, Record<MockFormat, number>> = {}
  for (const d of domainIds) {
    cells[d] = {} as Record<MockFormat, number>
    for (const f of MOCK_FORMATS) cells[d][f] = floor(ideal(domainTargets[d], f))
  }
  const domainNeed = (d: number) => domainTargets[d] - MOCK_FORMATS.reduce((sum, f) => sum + cells[d][f], 0)
  const formatNeed = (f: MockFormat) => formatTotals[f] - domainIds.reduce((sum, d) => sum + cells[d][f], 0)
  for (;;) {
    let best: { d: number; f: MockFormat; gap: number } | null = null
    for (const d of domainIds) {
      if (domainNeed(d) <= 0) continue
      for (const f of MOCK_FORMATS) {
        if (formatNeed(f) <= 0) continue
        const gap = ideal(domainTargets[d], f) - cells[d][f]
        if (!best || gap > best.gap + 1e-9) best = { d, f, gap }
      }
    }
    if (!best) break
    cells[best.d][best.f]++
  }
  return cells
}

/**
 * Mock assembly for a cert with `formatTargets` (AZ-900): each domain
 * gets exactly its quota, split over formats by `getExamFormatTargets`, drawn
 * at random inside each (domain, format) cell. A cell with too few questions
 * is filled from the nearest format of the same domain, never from another
 * domain, so the domain split stays exact whenever the domain has the
 * questions (a smaller domain gives all it has, as the plain draw does).
 */
function selectExamQuestionsByFormat(allQuestions: Question[], cert: Certification): Question[] {
  const plan = getExamFormatTargets(cert)
  const selected: Question[] = []

  for (const [domainId, cells] of Object.entries(plan)) {
    const byFormat = new Map<MockFormat | null, Question[]>()
    for (const q of allQuestions) {
      if (q.domainId !== Number(domainId)) continue
      const f = mockFormatOf(q)
      if (!byFormat.has(f)) byFormat.set(f, [])
      byFormat.get(f)!.push(q)
    }
    const pools = new Map([...byFormat].map(([f, qs]) => [f, fisherYatesShuffle(qs)]))
    const take = (f: MockFormat | null): boolean => {
      const q = pools.get(f)?.pop()
      if (q) selected.push(q)
      return q !== undefined
    }

    const short: MockFormat[] = []
    for (const f of MOCK_FORMATS) {
      for (let i = 0; i < cells[f]; i++) if (!take(f)) short.push(f)
    }
    for (const f of short) {
      for (const g of [...NEAREST_FORMATS[f], null]) if (take(g)) break
    }
  }

  return fisherYatesShuffle(selected)
}

/**
 * Format seconds into MM:SS format
 */
export function formatTime(seconds: number): string {
  const m = Math.floor(seconds / 60).toString().padStart(2, '0')
  const s = (seconds % 60).toString().padStart(2, '0')
  return `${m}:${s}`
}

/**
 * The correct-answer value to compare a user's answer against, in whatever key
 * space `q` is currently in (original bank keys, or shuffled display keys if it
 * went through `shuffleQuestionOptions`). Single/multi use `answer`; ordering
 * uses `correctOrder`; matching is encoded to comparable `K:T` tokens and yesno
 * to `row:Y|N` tokens. Pair with
 * `getQuestionType(q)` when calling `isAnswerCorrect`.
 */
export function correctAnswerFor(q: Question): string | string[] {
  switch (getQuestionType(q)) {
    case 'ordering':
      return q.correctOrder ?? []
    case 'matching':
      return matchesToTokens(q.correctMatches ?? {})
    case 'yesno':
      return yesNoToTokens(q.correctYesNo ?? [])
    default:
      return q.answer
  }
}

/**
 * All-or-nothing correctness across every question format (AWS grades these
 * formats with no partial credit, matching the boolean `is_correct` model that
 * scaled score + domain mastery derive from).
 *
 * The third argument accepts a `boolean` (legacy `isMultiAnswer`, kept so the
 * single/multi call sites and their tests need no change) OR an explicit
 * `QuestionType`. Comparison by type:
 * - single   : strict string equality.
 * - multi    : set equality (order-independent).
 * - matching : set equality over `K:T` tokens (order-independent, same logic as multi).
 * - yesno    : set equality over `row:Y|N` tokens (every statement right).
 * - ordering : positional array equality (order-DEPENDENT).
 */
export function isAnswerCorrect(
  userAnswer: string | string[],
  correctAnswer: string | string[],
  typeOrMulti: boolean | QuestionType
): boolean {
  const type: QuestionType = typeof typeOrMulti === 'boolean'
    ? (typeOrMulti ? 'multi' : 'single')
    : typeOrMulti

  if (type === 'ordering') {
    // Order-dependent: same elements in the same positions.
    if (!Array.isArray(userAnswer) || !Array.isArray(correctAnswer)) return false
    if (userAnswer.length !== correctAnswer.length) return false
    return userAnswer.every((ans, idx) => ans === correctAnswer[idx])
  }

  if (type === 'multi' || type === 'matching' || type === 'yesno') {
    // Set equality. Matching tokens (`A:3`) bind left to right and yesno tokens
    // (`2:N`) bind a row to its answer, so order of the tokens does not matter,
    // exactly like a multi-answer selection set.
    if (!Array.isArray(userAnswer) || !Array.isArray(correctAnswer)) return false
    if (userAnswer.length !== correctAnswer.length) return false
    const sortedUser = [...userAnswer].sort()
    const sortedCorrect = [...correctAnswer].sort()
    return sortedUser.every((ans, idx) => ans === sortedCorrect[idx])
  }

  // Single answer: simple string comparison.
  return userAnswer === correctAnswer
}

/** Points a question is worth and how many of them an answer earned. */
export interface QuestionPoints {
  earned: number
  possible: number
}

/** Split `row:value` tokens into a map; a row given twice counts as unanswered. */
function tokensByRow(tokens: string[]): Map<string, string> {
  const byRow = new Map<string, string>()
  const repeated = new Set<string>()
  for (const t of tokens) {
    const i = t.indexOf(':')
    if (i < 1) continue
    const row = t.slice(0, i)
    if (byRow.has(row)) repeated.add(row)
    byRow.set(row, t.slice(i + 1))
  }
  for (const row of repeated) byRow.delete(row)
  return byRow
}

/**
 * Per-part points for one question: one point per correct part
 * (a simulation choice used only by certs with `partialCredit`, AZ-900 today).
 * `q` and `userAnswer` must be in the same key space (both shuffled display
 * keys, or both original bank keys), as with `isAnswerCorrect`.
 * - single (dropdown too): 1 point, all or nothing.
 * - multi (choose n): n points, one per pick that is in the key. Picks past n
 *   (the UI stops at n) each cancel one point, so picking everything earns 0.
 * - yesno: one point per statement answered right.
 * - matching: one point per option row paired right.
 * - ordering: 1 point, all or nothing.
 */
export function scoreParts(q: Question, userAnswer: string | string[] | null): QuestionPoints {
  const type = getQuestionType(q)
  const picks = Array.isArray(userAnswer) ? userAnswer : userAnswer ? [userAnswer] : []

  if (type === 'multi') {
    const key = new Set(Array.isArray(q.answer) ? q.answer : [q.answer])
    const unique = [...new Set(picks)]
    const right = unique.filter(p => key.has(p)).length
    const excess = Math.max(0, unique.length - key.size)
    return { earned: Math.max(0, right - excess), possible: key.size }
  }

  if (type === 'yesno' || type === 'matching') {
    const correct = tokensByRow(correctAnswerFor(q) as string[])
    const given = tokensByRow(picks)
    let earned = 0
    for (const [row, value] of correct) {
      if (given.get(row) === value) earned++
    }
    return { earned, possible: correct.size }
  }

  // single and ordering: all or nothing.
  const answer = type === 'ordering' ? picks : (userAnswer ?? '')
  return { earned: isAnswerCorrect(answer, correctAnswerFor(q), type) ? 1 : 0, possible: 1 }
}

/**
 * The points one question shows and counts toward the score. Certs with
 * `partialCredit` (AZ-900) get `scoreParts`; every other cert (the AWS exams)
 * stays all or nothing at 1 point per question, so their scores are unchanged.
 */
export function questionPoints(
  q: Question,
  userAnswer: string | string[] | null,
  cert: Pick<Certification, 'partialCredit'> | null | undefined,
): QuestionPoints {
  if (cert?.partialCredit) return scoreParts(q, userAnswer)
  // Same grading as the mock's submit: an empty answer is '' for single, [] otherwise.
  const type = getQuestionType(q)
  const answer = userAnswer || (type === 'single' ? '' : [])
  const correct = isAnswerCorrect(answer, correctAnswerFor(q), type)
  return { earned: correct ? 1 : 0, possible: 1 }
}

/**
 * The percent beside "x/y correct", for every exam: questions fully right of
 * all questions, never the share of points. Attempts saved before December
 * 2026 can hold the share of points in `score_percent`, so no page shows it.
 */
export function percentCorrect(correct: number, total: number): number {
  return total > 0 ? (correct / total) * 100 : 0
}

/**
 * Format total minutes into compact "Xh Ym" display
 */
export function formatTotalTime(minutes: number): string {
  if (minutes < 60) return `${minutes}m`
  const hours = Math.floor(minutes / 60)
  const mins = minutes % 60
  return mins > 0 ? `${hours}h ${mins}m` : `${hours}h`
}

/**
 * Derive the persisted/displayed exam duration and the "too short to save" flag
 * from wall-clock timestamps, defended against a non-monotonic `Date.now()`
 * (device sleep/suspend, NTP or manual clock jumps) corrupting the result.
 *
 * - `timeTaken` is clamped to `[0, examTimeSeconds]`, so a FORWARD jump (waking a
 *   suspended laptop) can no longer inflate the saved/shown time past the exam
 *   length, and a BACKWARD jump can no longer go negative.
 * - `isTooShort` is true only for a genuine sub-minute run (raw elapsed in
 *   `[0, MIN_VALID_EXAM_SECONDS)`). A NEGATIVE raw elapsed signals the clock
 *   moved backward on an otherwise-complete attempt, so it is NOT classified as
 *   too short - the attempt is still saved rather than silently discarded.
 *
 * See EDGE-CASE-FINDINGS-2026-06-28: exam-timer-wallclock-sleep-clockjump.
 */
export function computeExamTiming(
  startTimeMs: number,
  nowMs: number,
  examTimeSeconds: number,
): { timeTaken: number; isTooShort: boolean } {
  const rawElapsed = Math.floor((nowMs - startTimeMs) / 1000)
  const timeTaken = Math.min(Math.max(0, rawElapsed), examTimeSeconds)
  const isTooShort = rawElapsed >= 0 && rawElapsed < MIN_VALID_EXAM_SECONDS
  return { timeTaken, isTooShort }
}
