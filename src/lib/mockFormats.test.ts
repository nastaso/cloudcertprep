import { describe, it, expect, vi, afterEach } from 'vitest'
import azD1 from '../data/az-900/domain1.json'
import azD2 from '../data/az-900/domain2.json'
import azD3 from '../data/az-900/domain3.json'
import clfD1 from '../data/clf-c02/domain1.json'
import clfD2 from '../data/clf-c02/domain2.json'
import clfD3 from '../data/clf-c02/domain3.json'
import clfD4 from '../data/clf-c02/domain4.json'
import { CERTIFICATIONS, type Certification } from '../data/certifications'
import type { Question } from '../types'
import { fisherYatesShuffle } from './utils'
import {
  getExamDomainTargets,
  getExamFormatTargets,
  mockFormatOf,
  selectExamQuestions,
  type MockFormat,
} from './scoring'

// The AZ-900 mock draws formats toward the targets inside the
// exact 10/14/12 domain split. Every draw here runs on a seeded Math.random, so
// a failure replays exactly.

const FORMATS: MockFormat[] = ['single', 'multi', 'yesno', 'dropdown', 'matching']
const az = CERTIFICATIONS['az-900']
const clf = CERTIFICATIONS['clf-c02']
const MOCKS = 1000

function mulberry32(seed: number): () => number {
  let a = seed >>> 0
  return () => {
    a = (a + 0x6d2b79f5) >>> 0
    let t = a
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

function seeded(seed: number): void {
  vi.spyOn(Math, 'random').mockImplementation(mulberry32(seed))
}

afterEach(() => {
  vi.restoreAllMocks()
})

function withDomain(json: unknown, domainId: number): Question[] {
  return (json as Omit<Question, 'domainId'>[]).map(q => ({ ...q, domainId }) as Question)
}

function makeQuestion(id: string, domainId: number, format: MockFormat): Question {
  const base = {
    id,
    domainId,
    question: 'q',
    options: { A: 'a', B: 'b', C: 'c', D: 'd', E: '' },
    answer: 'A',
    explanation: '',
    isMultiAnswer: false,
  } as Question
  if (format === 'multi') return { ...base, answer: ['A', 'B'], isMultiAnswer: true } as Question
  if (format === 'dropdown') return { ...base, display: 'dropdown' }
  if (format === 'yesno') return { ...base, type: 'yesno', answer: '' } as Question
  if (format === 'matching') return { ...base, type: 'matching', answer: '' } as Question
  return base
}

// The planned full bank (phase3/FORMAT-PLAN.md, per domain): 456 questions,
// 99/227/130 by domain; single 44.1%, multi 14.5%, yesno 21.3%, dropdown
// 10.1%, matching 10.1% overall.
const PLANNED: Record<number, Record<MockFormat, number>> = {
  1: { single: 42, multi: 22, yesno: 15, dropdown: 11, matching: 9 },
  2: { single: 105, multi: 27, yesno: 52, dropdown: 20, matching: 23 },
  3: { single: 54, multi: 17, yesno: 30, dropdown: 15, matching: 14 },
}
const plannedBank: Question[] = Object.entries(PLANNED).flatMap(([d, counts]) =>
  FORMATS.flatMap(f => Array.from({ length: counts[f] }, (_, i) => makeQuestion(`syn-d${d}-${f}-${i + 1}`, Number(d), f))),
)
const realBank: Question[] = [...withDomain(azD1, 1), ...withDomain(azD2, 2), ...withDomain(azD3, 3)]

function countBy<T>(items: T[], key: (item: T) => string | number): Record<string, number> {
  const out: Record<string, number> = {}
  for (const item of items) out[key(item)] = (out[key(item)] ?? 0) + 1
  return out
}

function formatCounts(mock: Question[]): Record<MockFormat, number> {
  const c = countBy(mock, q => mockFormatOf(q) ?? 'other')
  return Object.fromEntries(FORMATS.map(f => [f, c[f] ?? 0])) as Record<MockFormat, number>
}

describe('getExamFormatTargets (az-900)', () => {
  it('keeps the 10/14/12 split and rounds the format totals to 19/5/4/4/4', () => {
    const plan = getExamFormatTargets(az)
    expect(plan).toEqual({
      1: { single: 5, multi: 1, yesno: 1, dropdown: 1, matching: 2 },
      2: { single: 8, multi: 2, yesno: 2, dropdown: 1, matching: 1 },
      3: { single: 6, multi: 2, yesno: 1, dropdown: 2, matching: 1 },
    })
    const domains = getExamDomainTargets(az)
    for (const [d, cells] of Object.entries(plan)) {
      expect(FORMATS.reduce((s, f) => s + cells[f], 0)).toBe(domains[Number(d)])
    }
    for (const f of FORMATS) {
      const total = Object.values(plan).reduce((s, cells) => s + cells[f], 0)
      // Every format total within 1 question of 36 x target (largest remainder).
      expect(Math.abs(total - 36 * az.formatTargets![f])).toBeLessThan(1)
    }
  })
})

describe('selectExamQuestions with formatTargets', () => {
  // Tolerance, full supply only: each mock's count of each format is within
  // 0.5 question of 36 x target (the integer plan is 19/5/4/4/4 against
  // 19.08/5.4/4.32/3.6/3.6, so the real gap is at most 0.4), and the share
  // averaged over 1,000 mocks is within 0.5/36 (1.4 percentage points). The
  // targets hold only where every (domain, format) cell has the questions;
  // a short cell takes the nearest format of the same domain instead, so a
  // mock follows the bank's supply (the short-cell test below) and not the
  // targets.
  const PER_MOCK_TOLERANCE = 0.5
  const AVERAGE_SHARE_TOLERANCE = PER_MOCK_TOLERANCE / 36

  it('planned 456-question bank: 1,000 mocks, exact 10/14/12, unique ids, formats on target', () => {
    seeded(231)
    const domains = getExamDomainTargets(az)
    const plan = getExamFormatTargets(az)
    const sums: Record<MockFormat, number> = { single: 0, multi: 0, yesno: 0, dropdown: 0, matching: 0 }
    const seen = new Set<string>()
    const distinct = new Set<string>()

    for (let m = 0; m < MOCKS; m++) {
      const mock = selectExamQuestions(plannedBank, az)
      const ids = mock.map(q => q.id)
      expect(mock).toHaveLength(36)
      expect(new Set(ids).size).toBe(36)
      expect(countBy(mock, q => q.domainId)).toEqual({ 1: domains[1], 2: domains[2], 3: domains[3] })
      for (const d of [1, 2, 3]) {
        expect(formatCounts(mock.filter(q => q.domainId === d))).toEqual(plan[d])
      }
      const counts = formatCounts(mock)
      for (const f of FORMATS) {
        expect(Math.abs(counts[f] - 36 * az.formatTargets![f])).toBeLessThanOrEqual(PER_MOCK_TOLERANCE)
        sums[f] += counts[f]
      }
      ids.forEach(id => seen.add(id))
      distinct.add([...ids].sort().join(','))
    }

    for (const f of FORMATS) {
      expect(Math.abs(sums[f] / MOCKS / 36 - az.formatTargets![f])).toBeLessThanOrEqual(AVERAGE_SHARE_TOLERANCE)
    }
    // Random inside each cell: every question of the bank shows up, no two mocks alike.
    expect(seen.size).toBe(plannedBank.length)
    expect(distinct.size).toBe(MOCKS)
  })

  it('a short cell fills from the nearest format of the same domain, never another domain', () => {
    seeded(7)
    // Domain 1 has no yes/no and only one matching: its 1 yes/no and 2
    // matching slots come from matching first, then choose two.
    const bank = plannedBank.filter(q =>
      !(q.domainId === 1 && (mockFormatOf(q) === 'yesno' || (mockFormatOf(q) === 'matching' && !q.id.endsWith('-1')))),
    )
    for (let m = 0; m < MOCKS; m++) {
      const mock = selectExamQuestions(bank, az)
      expect(countBy(mock, q => q.domainId)).toEqual({ 1: 10, 2: 14, 3: 12 })
      expect(new Set(mock.map(q => q.id)).size).toBe(36)
      expect(formatCounts(mock.filter(q => q.domainId === 1))).toEqual(
        { single: 5, multi: 3, yesno: 0, dropdown: 1, matching: 1 },
      )
    }
  })

  it('real 454-question bank: cells as loaded, 1,000 mocks, exact 10/14/12, unique ids, formats on target', () => {
    seeded(900)
    // The loaded bank is the plan after the fact-checks moved az-q045 (multi)
    // and az-q049 (matching) from domain 1 to domain 3, and az-q398 (yesno)
    // from domain 2 to domain 3 (97/226/133), then one review retired az-q179
    // (yesno, domain 2) and az-q076 (multi, domain 3): 97/225/132. Every cell still holds far more
    // than a mock takes, so the full-supply tolerance applies to it as well.
    const LOADED: Record<number, Record<MockFormat, number>> = {
      1: { ...PLANNED[1], multi: 21, matching: 8 },
      2: { ...PLANNED[2], yesno: 50 },
      3: { ...PLANNED[3], multi: 17, yesno: 31, matching: 15 },
    }
    for (const d of [1, 2, 3]) {
      expect(formatCounts(realBank.filter(q => q.domainId === d))).toEqual(LOADED[d])
    }
    const domains = getExamDomainTargets(az)
    const plan = getExamFormatTargets(az)
    for (let m = 0; m < MOCKS; m++) {
      const mock = selectExamQuestions(realBank, az)
      expect(mock).toHaveLength(36)
      expect(new Set(mock.map(q => q.id)).size).toBe(36)
      expect(countBy(mock, q => q.domainId)).toEqual({ 1: domains[1], 2: domains[2], 3: domains[3] })
      for (const d of [1, 2, 3]) {
        expect(formatCounts(mock.filter(q => q.domainId === d))).toEqual(plan[d])
      }
    }
  })

  it('real bank, an 18-question mock: exact domain split, each cell as full as supply allows', () => {
    seeded(18)
    const small: Certification = { ...az, examQuestionCount: 18 }
    const domains = getExamDomainTargets(small)
    const plan = getExamFormatTargets(small)
    expect(domains).toEqual({ 1: 5, 2: 7, 3: 6 })
    const supply = (d: number, f: MockFormat) => realBank.filter(q => q.domainId === d && mockFormatOf(q) === f).length
    for (let m = 0; m < MOCKS; m++) {
      const mock = selectExamQuestions(realBank, small)
      expect(new Set(mock.map(q => q.id)).size).toBe(18)
      expect(countBy(mock, q => q.domainId)).toEqual({ 1: domains[1], 2: domains[2], 3: domains[3] })
      for (const d of [1, 2, 3]) {
        const got = formatCounts(mock.filter(q => q.domainId === d))
        for (const f of FORMATS) {
          expect(got[f]).toBeGreaterThanOrEqual(Math.min(plan[d][f], supply(d, f)))
        }
      }
    }
  })
})

describe('selectExamQuestions without formatTargets (AWS unchanged)', () => {
  // The draw before format targets, kept here as the reference.
  function previousSelect(allQuestions: Question[], cert: Certification): Question[] {
    const targets = getExamDomainTargets(cert)
    const selected: Question[] = []
    for (const [domainId, count] of Object.entries(targets)) {
      selected.push(...fisherYatesShuffle(allQuestions.filter(q => q.domainId === Number(domainId))).slice(0, count))
    }
    return fisherYatesShuffle(selected)
  }

  it('has no AWS cert with formatTargets', () => {
    for (const cert of Object.values(CERTIFICATIONS).filter(c => c.provider === 'aws')) {
      expect(cert.formatTargets, cert.code).toBeUndefined()
    }
  })

  it('clf-c02: the same draw for the same seed as before format targets (frozen ids)', () => {
    // A bank shaped like clf-c02 (187/247/384/232). The ids below were drawn
    // with seed 2026 by the code before this change.
    const pool = clf.domains.flatMap(d =>
      Array.from({ length: d.questionCount }, (_, i) => makeQuestion(`clf-d${d.id}-${i + 1}`, d.id, 'single')),
    )
    seeded(2026)
    expect(selectExamQuestions(pool, clf).map(q => q.id)).toEqual(
      ["clf-d3-55", "clf-d2-101", "clf-d3-93", "clf-d2-91", "clf-d2-1", "clf-d1-36", "clf-d3-184", "clf-d3-339", "clf-d3-283", "clf-d3-88", "clf-d1-149", "clf-d3-28", "clf-d1-147", "clf-d3-179", "clf-d3-275", "clf-d4-163", "clf-d1-173", "clf-d4-208", "clf-d3-95", "clf-d2-7", "clf-d3-365", "clf-d1-152", "clf-d3-183", "clf-d2-54", "clf-d3-331", "clf-d2-214", "clf-d2-110", "clf-d4-41", "clf-d3-334", "clf-d2-128", "clf-d2-164", "clf-d2-17", "clf-d3-231", "clf-d1-167", "clf-d3-250", "clf-d1-113", "clf-d2-49", "clf-d3-299", "clf-d4-114", "clf-d3-376", "clf-d1-72", "clf-d3-205", "clf-d1-75", "clf-d2-100", "clf-d1-159", "clf-d4-67", "clf-d2-181", "clf-d2-70", "clf-d3-163", "clf-d1-31", "clf-d2-152", "clf-d3-169", "clf-d2-84", "clf-d1-48", "clf-d4-130", "clf-d2-157", "clf-d2-126", "clf-d2-219", "clf-d2-232", "clf-d1-37", "clf-d1-171", "clf-d1-115", "clf-d1-148", "clf-d3-361", "clf-d4-105"],
    )
  })

  it('clf-c02 real bank: identical to the previous draw for 50 seeds', () => {
    const bank = [...withDomain(clfD1, 1), ...withDomain(clfD2, 2), ...withDomain(clfD3, 3), ...withDomain(clfD4, 4)]
    for (let seed = 1; seed <= 50; seed++) {
      seeded(seed)
      const now = selectExamQuestions(bank, clf).map(q => q.id)
      vi.restoreAllMocks()
      seeded(seed)
      const before = previousSelect(bank, clf).map(q => q.id)
      vi.restoreAllMocks()
      expect(now).toEqual(before)
      expect(now).toHaveLength(65)
    }
  })
})
