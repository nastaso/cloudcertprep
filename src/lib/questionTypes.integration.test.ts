import { describe, it, expect } from 'vitest'
import aifD1 from '../data/aif-c01/domain1.json'
import aifD2 from '../data/aif-c01/domain2.json'
import azD1 from '../data/az-900/domain1.json'
import azD2 from '../data/az-900/domain2.json'
import azD3 from '../data/az-900/domain3.json'
import { CERTIFICATIONS } from '../data/certifications'
import type { Question } from '../types'
import { shuffleQuestionOptions, encodeAnswerForDb, getQuestionType } from './utils'
import { isAnswerCorrect, correctAnswerFor, scoreParts, questionPoints } from './scoring'

// End-to-end round-trip on the REAL seeded AIF-C01 ordering/matching questions:
// shuffle (display-space remap) -> answer in display space -> grade -> encode to
// the persisted DB string -> assert it equals the original-bank-space encoding.
// This is the integration guard the shuffle/scoring/encode unit tests support.
const ordering = (aifD1 as unknown as Question[]).find(q => q.id === 'aif-q457')!
const matching = (aifD2 as unknown as Question[]).find(q => q.id === 'aif-q460')!

function matchTokens(matches: Record<string, string>): string[] {
  return Object.keys(matches).sort().map(k => `${k}:${matches[k]}`)
}

describe('ordering round-trip (real seed aif-q457)', () => {
  it('is well-formed seed data', () => {
    expect(getQuestionType(ordering)).toBe('ordering')
    expect(ordering.correctOrder).toBeDefined()
  })

  it('grades a correct display-space answer and encodes to the original DB string', () => {
    const { question: shuffled, keyMap } = shuffleQuestionOptions(ordering)
    const type = getQuestionType(shuffled)
    const userDisplay = [...shuffled.correctOrder!]

    expect(isAnswerCorrect(userDisplay, correctAnswerFor(shuffled), type)).toBe(true)

    const encUser = encodeAnswerForDb(userDisplay, keyMap, type)
    const encCorrect = encodeAnswerForDb(correctAnswerFor(shuffled), keyMap, type)
    expect(encUser).toBe(encCorrect)
    // The display-space answer decodes back to the original bank sequence.
    expect(encUser).toBe(ordering.correctOrder!.join(','))
  })

  it('grades a wrong order as incorrect (all-or-nothing)', () => {
    const { question: shuffled } = shuffleQuestionOptions(ordering)
    const wrong = [...shuffled.correctOrder!]
    ;[wrong[0], wrong[1]] = [wrong[1], wrong[0]]
    expect(isAnswerCorrect(wrong, correctAnswerFor(shuffled), 'ordering')).toBe(false)
  })
})

describe('matching round-trip (real seed aif-q460)', () => {
  it('is well-formed seed data', () => {
    expect(getQuestionType(matching)).toBe('matching')
    expect(matching.correctMatches).toBeDefined()
    expect(matching.targets).toBeDefined()
  })

  it('grades correct display-space matches and encodes to the original DB token string', () => {
    const { question: shuffled, keyMap } = shuffleQuestionOptions(matching)
    const type = getQuestionType(shuffled)
    const userTokens = matchTokens(shuffled.correctMatches!)

    expect(isAnswerCorrect(userTokens, correctAnswerFor(shuffled), type)).toBe(true)

    const encUser = encodeAnswerForDb(userTokens, keyMap, type)
    const encCorrect = encodeAnswerForDb(correctAnswerFor(shuffled), keyMap, type)
    expect(encUser).toBe(encCorrect)
    expect(encUser).toBe(matchTokens(matching.correctMatches!).join(','))
  })

  it('grades a wrong pairing as incorrect (all-or-nothing)', () => {
    const { question: shuffled } = shuffleQuestionOptions(matching)
    const tokens = matchTokens(shuffled.correctMatches!)
    const k0 = Object.keys(shuffled.correctMatches!).sort()[0]
    const wrongTarget = Object.keys(shuffled.targets!).find(t => t !== shuffled.correctMatches![k0])!
    const wrongTokens = tokens.map(tok => (tok.startsWith(`${k0}:`) ? `${k0}:${wrongTarget}` : tok))
    expect(isAnswerCorrect(wrongTokens, correctAnswerFor(shuffled), 'matching')).toBe(false)
  })

  it('grades an incomplete matching (missing pair) as incorrect', () => {
    const { question: shuffled } = shuffleQuestionOptions(matching)
    const tokens = matchTokens(shuffled.correctMatches!).slice(0, -1) // drop one pair
    expect(isAnswerCorrect(tokens, correctAnswerFor(shuffled), 'matching')).toBe(false)
  })
})

// AZ-900 seed (local only): the same round trip for the new formats.
const azAll = [
  ...(azD1 as unknown as Omit<Question, 'domainId'>[]).map(q => ({ ...q, domainId: 1 })),
  ...(azD2 as unknown as Omit<Question, 'domainId'>[]).map(q => ({ ...q, domainId: 2 })),
  ...(azD3 as unknown as Omit<Question, 'domainId'>[]).map(q => ({ ...q, domainId: 3 })),
] as Question[]
const azById = (id: string) => azAll.find(q => q.id === id)!
const az900 = CERTIFICATIONS['az-900']

describe('yesno round-trip (real seed az-q008)', () => {
  const yesno = azById('az-q008')

  it('is well-formed seed data', () => {
    expect(getQuestionType(yesno)).toBe('yesno')
    expect(yesno.statements).toHaveLength(3)
    expect(yesno.correctYesNo).toHaveLength(3)
  })

  it('grades, scores per statement and encodes to the DB token string', () => {
    const { question: shuffled, keyMap } = shuffleQuestionOptions(yesno)
    const type = getQuestionType(shuffled)
    // Statements are never shuffled, so the correct tokens survive the shuffle.
    expect(correctAnswerFor(shuffled)).toEqual(correctAnswerFor(yesno))
    const user = ['3:Y', '1:Y', '2:N']
    expect(isAnswerCorrect(user, correctAnswerFor(shuffled), type)).toBe(true)
    expect(encodeAnswerForDb(user, keyMap, type)).toBe('1:Y,2:N,3:Y')
    expect(scoreParts(shuffled, ['1:Y', '2:Y', '3:Y'])).toEqual({ earned: 2, possible: 3 })
    expect(isAnswerCorrect(['1:Y', '2:Y', '3:Y'], correctAnswerFor(shuffled), type)).toBe(false)
  })
})

describe('dropdown single round-trip (real seed az-q026)', () => {
  const dropdown = azById('az-q026')

  it('is a single with display dropdown and one blank', () => {
    expect(getQuestionType(dropdown)).toBe('single')
    expect(dropdown.display).toBe('dropdown')
    expect(dropdown.question.match(/____/g)).toHaveLength(1)
  })

  it('grades and encodes like any single', () => {
    const { question: shuffled, keyMap } = shuffleQuestionOptions(dropdown)
    const pick = shuffled.answer as string
    expect(isAnswerCorrect(pick, correctAnswerFor(shuffled), 'single')).toBe(true)
    expect(encodeAnswerForDb(pick, keyMap, 'single')).toBe(dropdown.answer)
    expect(scoreParts(shuffled, pick)).toEqual({ earned: 1, possible: 1 })
  })
})

describe('matching per-row points (real seed az-q027)', () => {
  const matching = azById('az-q027')

  it('scores one point per row in display space and encodes to the original tokens', () => {
    const { question: shuffled, keyMap } = shuffleQuestionOptions(matching)
    const tokens = matchTokens(shuffled.correctMatches!)
    expect(scoreParts(shuffled, tokens)).toEqual({ earned: 4, possible: 4 })
    expect(scoreParts(shuffled, tokens.slice(1))).toEqual({ earned: 3, possible: 4 })
    expect(encodeAnswerForDb(tokens, keyMap, 'matching')).toBe(matchTokens(matching.correctMatches!).join(','))
  })
})

describe('matching with reuseTargets (fixture: no seed item reuses a target yet)', () => {
  const reuse: Question = {
    id: 'fixture-reuse', domainId: 1, type: 'matching', isMultiAnswer: false,
    question: 'Match each workload to the service model.', answer: '', explanation: 'x\ny',
    options: { A: 'Rent virtual machines', B: 'Rent a managed database', C: 'Use email in a browser', D: '' },
    targets: { 1: 'IaaS', 2: 'PaaS', 3: 'SaaS' },
    correctMatches: { A: '1', B: '2', C: '2' },
    reuseTargets: true,
  }

  it('grades two rows on the same target after a shuffle and encodes back', () => {
    const { question: shuffled, keyMap } = shuffleQuestionOptions(reuse)
    const tokens = matchTokens(shuffled.correctMatches!)
    expect(isAnswerCorrect(tokens, correctAnswerFor(shuffled), 'matching')).toBe(true)
    expect(scoreParts(shuffled, tokens)).toEqual({ earned: 3, possible: 3 })
    expect(encodeAnswerForDb(tokens, keyMap, 'matching')).toBe('A:1,B:2,C:2')
  })
})

describe('every AZ-900 seed question earns full points with its own key', () => {
  it.each(azAll.map(q => [q.id, q] as const))('%s', (_id, q) => {
    const { question: shuffled } = shuffleQuestionOptions(q)
    const key = correctAnswerFor(shuffled)
    const pts = questionPoints(shuffled, key, az900)
    expect(pts.possible).toBeGreaterThan(0)
    expect(pts.earned).toBe(pts.possible)
    // AWS-style all-or-nothing agrees on a full answer.
    expect(questionPoints(shuffled, key, {})).toEqual({ earned: 1, possible: 1 })
  })
})
