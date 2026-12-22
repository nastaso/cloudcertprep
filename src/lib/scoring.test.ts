import { describe, it, expect } from 'vitest'
import {
  calculateScaledScore,
  scoreRange,
  isPassed,
  getDomainScore,
  formatTime,
  formatTotalTime,
  isAnswerCorrect,
  correctAnswerFor,
  getExamDomainTargets,
  selectExamQuestions,
  computeExamTiming,
  scoreParts,
  percentCorrect,
  questionPoints,
} from './scoring'
import { MIN_VALID_EXAM_SECONDS } from './constants'
import { CERTIFICATIONS, type Certification } from '../data/certifications'
import type { Question } from '../types'

const AWS = scoreRange(CERTIFICATIONS['clf-c02'])

describe('scoreRange', () => {
  it('gives every exam in the registry the scale of its company', () => {
    for (const cert of Object.values(CERTIFICATIONS)) {
      expect(scoreRange(cert), cert.code).toEqual(cert.provider === 'aws' ? [100, 1000] : [1, 1000])
    }
  })
})

describe('calculateScaledScore', () => {
  it('returns 100 when no questions are answered correctly', () => {
    expect(calculateScaledScore(0, 65, AWS)).toBe(100)
  })

  it('returns 1000 when all questions are answered correctly', () => {
    expect(calculateScaledScore(65, 65, AWS)).toBe(1000)
  })

  it('scales linearly between 100 and 1000', () => {
    // 50% correct -> roughly midpoint of the 100-1000 scale
    expect(calculateScaledScore(33, 65, AWS)).toBeCloseTo(557, 0)
  })

  it('clamps to 100 floor even with negative inputs (defensive)', () => {
    expect(calculateScaledScore(-5, 65, AWS)).toBe(100)
  })

  it('clamps to 1000 ceiling even with overflowing inputs (defensive)', () => {
    expect(calculateScaledScore(70, 65, AWS)).toBe(1000)
  })
})

describe('isPassed', () => {
  it('passes at exactly the CLF-C02 threshold (700)', () => {
    expect(isPassed(700, 700)).toBe(true)
  })

  it('fails one point below the CLF-C02 threshold', () => {
    expect(isPassed(699, 700)).toBe(false)
  })

  it('respects cert-specific thresholds (SAA-C03 = 720)', () => {
    expect(isPassed(700, 720)).toBe(false)
    expect(isPassed(720, 720)).toBe(true)
    expect(isPassed(721, 720)).toBe(true)
  })
})

describe('getDomainScore', () => {
  it('returns 0 when no questions exist for the domain', () => {
    expect(getDomainScore([], 1)).toBe(0)
    expect(getDomainScore([{ domainId: 2, isCorrect: true }], 1)).toBe(0)
  })

  it('returns the percentage of correct answers within the domain', () => {
    const results = [
      { domainId: 1, isCorrect: true },
      { domainId: 1, isCorrect: false },
      { domainId: 1, isCorrect: true },
      { domainId: 1, isCorrect: true },
      { domainId: 2, isCorrect: false }, // unrelated domain, must be ignored
    ]
    expect(getDomainScore(results, 1)).toBe(75)
  })

  it('returns 100 when all domain answers are correct', () => {
    const results = [
      { domainId: 3, isCorrect: true },
      { domainId: 3, isCorrect: true },
    ]
    expect(getDomainScore(results, 3)).toBe(100)
  })
})

describe('getExamDomainTargets', () => {
  it('respects examProportion and guarantees the exact total', () => {
    const cert: Certification = {
      code: 'test',
      name: 'Test cert',
      shortName: 'TEST',
      status: 'active',
      examQuestionCount: 65,
      examTimeSeconds: 90 * 60,
      passingScore: 700,
      domains: [
        { id: 1, name: 'D1', examProportion: 0.24, questionCount: 100 },
        { id: 2, name: 'D2', examProportion: 0.30, questionCount: 100 },
        { id: 3, name: 'D3', examProportion: 0.34, questionCount: 100 },
        { id: 4, name: 'D4', examProportion: 0.12, questionCount: 100 },
      ],
    }
    const targets = getExamDomainTargets(cert)
    const sum = Object.values(targets).reduce((a, b) => a + b, 0)
    expect(sum).toBe(65) // never drifts because last domain absorbs remainder
    expect(targets[1]).toBe(16) // round(65 * 0.24)
    expect(targets[2]).toBe(20) // round(65 * 0.30)
    expect(targets[3]).toBe(22) // round(65 * 0.34)
    expect(targets[4]).toBe(7) // remainder = 65 - 16 - 20 - 22
  })
})

describe('selectExamQuestions', () => {
  const cert: Certification = {
    code: 'test',
    provider: 'aws',
    level: 'foundational',
    name: 'Test cert',
    shortName: 'TEST',
    status: 'active',
    examQuestionCount: 10,
    examTimeSeconds: 90 * 60,
    passingScore: 700,
    domains: [
      { id: 1, name: 'D1', examProportion: 0.5, questionCount: 10 },
      { id: 2, name: 'D2', examProportion: 0.5, questionCount: 10 },
    ],
  }
  const targets = getExamDomainTargets(cert)

  function makeQuestions(domainId: number, count: number): Question[] {
    return Array.from({ length: count }, (_, index) => ({
      id: `d${domainId}-q${index + 1}`,
      domainId,
      question: `Domain ${domainId} question ${index + 1}`,
      options: { A: 'a', B: 'b', C: 'c', D: 'd', E: '' },
      answer: 'A',
      explanation: '',
      isMultiAnswer: false,
    }))
  }

  it('selects the exact target count from each exact-quota domain pool', () => {
    const pool = cert.domains.flatMap(domain => makeQuestions(domain.id, targets[domain.id]))

    const selected = selectExamQuestions(pool, cert)

    expect(selected).toHaveLength(cert.examQuestionCount)
    expect(selected.map(question => question.id).sort()).toEqual(pool.map(question => question.id).sort())
    cert.domains.forEach(domain => {
      expect(selected.filter(question => question.domainId === domain.id)).toHaveLength(targets[domain.id])
    })
  })

  it('returns every available question when a domain pool is below quota', () => {
    const scarceDomainQuestions = makeQuestions(1, 2)
    const otherDomainQuestions = makeQuestions(2, targets[2])
    const pool = [...scarceDomainQuestions, ...otherDomainQuestions]

    const selected = selectExamQuestions(pool, cert)
    const selectedScarceIds = selected
      .filter(question => question.domainId === 1)
      .map(question => question.id)
      .sort()
    const expectedLength = cert.examQuestionCount - (targets[1] - scarceDomainQuestions.length)

    expect(selectedScarceIds).toEqual(scarceDomainQuestions.map(question => question.id).sort())
    expect(selected).toHaveLength(expectedLength)
  })

  it('does not return duplicate question IDs in a full run', () => {
    const pool = cert.domains.flatMap(domain => makeQuestions(domain.id, targets[domain.id] + 2))

    const selected = selectExamQuestions(pool, cert)
    const selectedIds = selected.map(question => question.id)

    expect(selected).toHaveLength(cert.examQuestionCount)
    expect(new Set(selectedIds).size).toBe(selectedIds.length)
    cert.domains.forEach(domain => {
      expect(selected.filter(question => question.domainId === domain.id)).toHaveLength(targets[domain.id])
    })
  })
})

describe('formatTime', () => {
  it('pads minutes and seconds to two digits', () => {
    expect(formatTime(0)).toBe('00:00')
    expect(formatTime(5)).toBe('00:05')
    expect(formatTime(65)).toBe('01:05')
    expect(formatTime(3599)).toBe('59:59')
  })

  it('handles long durations (over an hour) without overflow logic', () => {
    // The mock exam tops out at 90:00; formatter just keeps counting minutes.
    expect(formatTime(3600)).toBe('60:00')
    expect(formatTime(5400)).toBe('90:00')
  })
})

describe('formatTotalTime', () => {
  it('shows minutes only under an hour', () => {
    expect(formatTotalTime(0)).toBe('0m')
    expect(formatTotalTime(45)).toBe('45m')
    expect(formatTotalTime(59)).toBe('59m')
  })

  it('shows hours only on exact-hour values', () => {
    expect(formatTotalTime(60)).toBe('1h')
    expect(formatTotalTime(120)).toBe('2h')
  })

  it('combines hours and minutes', () => {
    expect(formatTotalTime(75)).toBe('1h 15m')
    expect(formatTotalTime(135)).toBe('2h 15m')
  })
})

describe('isAnswerCorrect', () => {
  describe('single-answer', () => {
    it('returns true when keys match', () => {
      expect(isAnswerCorrect('A', 'A', false)).toBe(true)
    })

    it('returns false when keys differ', () => {
      expect(isAnswerCorrect('A', 'B', false)).toBe(false)
    })
  })

  describe('multi-answer', () => {
    it('returns true regardless of selection order', () => {
      expect(isAnswerCorrect(['A', 'B'], ['B', 'A'], true)).toBe(true)
    })

    it('returns false when selections are missing', () => {
      expect(isAnswerCorrect(['A'], ['A', 'B'], true)).toBe(false)
    })

    it('returns false when extra selections are present', () => {
      expect(isAnswerCorrect(['A', 'B', 'C'], ['A', 'B'], true)).toBe(false)
    })

    it('returns false if user/correct types are mismatched', () => {
      expect(isAnswerCorrect('A', ['A'], true)).toBe(false)
      expect(isAnswerCorrect(['A'], 'A', true)).toBe(false)
    })
  })

  describe('ordering (order-dependent)', () => {
    it('returns true only when the sequence matches positionally', () => {
      expect(isAnswerCorrect(['B', 'C', 'D', 'A'], ['B', 'C', 'D', 'A'], 'ordering')).toBe(true)
    })

    it('returns false when the same elements are in the wrong order', () => {
      expect(isAnswerCorrect(['C', 'B', 'D', 'A'], ['B', 'C', 'D', 'A'], 'ordering')).toBe(false)
    })

    it('returns false on a length mismatch (incomplete order)', () => {
      expect(isAnswerCorrect(['B', 'C'], ['B', 'C', 'D', 'A'], 'ordering')).toBe(false)
    })

    it('returns false when the user value is not an array', () => {
      expect(isAnswerCorrect('', ['B', 'C', 'D', 'A'], 'ordering')).toBe(false)
    })
  })

  describe('yesno (row token set equality)', () => {
    it('returns true when every statement is answered right, in any order', () => {
      expect(isAnswerCorrect(['3:Y', '1:Y', '2:N'], ['1:Y', '2:N', '3:Y'], 'yesno')).toBe(true)
    })

    it('returns false when one statement is wrong or unanswered', () => {
      expect(isAnswerCorrect(['1:Y', '2:Y', '3:Y'], ['1:Y', '2:N', '3:Y'], 'yesno')).toBe(false)
      expect(isAnswerCorrect(['1:Y', '3:Y'], ['1:Y', '2:N', '3:Y'], 'yesno')).toBe(false)
    })
  })

  describe('matching (token set equality)', () => {
    it('returns true regardless of token order', () => {
      expect(isAnswerCorrect(['C:1', 'A:3', 'B:2'], ['A:3', 'B:2', 'C:1'], 'matching')).toBe(true)
    })

    it('returns false when any pairing is wrong', () => {
      expect(isAnswerCorrect(['A:3', 'B:1', 'C:2'], ['A:3', 'B:2', 'C:1'], 'matching')).toBe(false)
    })

    it('returns false when a pairing is missing (incomplete)', () => {
      expect(isAnswerCorrect(['A:3', 'B:2'], ['A:3', 'B:2', 'C:1'], 'matching')).toBe(false)
    })
  })
})

describe('correctAnswerFor', () => {
  const base: Question = {
    id: 'q1', domainId: 1, question: 'Q',
    options: { A: 'a', B: 'b', C: 'c', D: 'd', E: '' },
    answer: '', explanation: '', isMultiAnswer: false,
  }

  it('returns the answer string for single questions', () => {
    expect(correctAnswerFor({ ...base, answer: 'B' })).toBe('B')
  })

  it('returns the answer array for multi questions', () => {
    expect(correctAnswerFor({ ...base, isMultiAnswer: true, answer: ['A', 'C'] })).toEqual(['A', 'C'])
  })

  it('returns correctOrder for ordering questions', () => {
    expect(correctAnswerFor({ ...base, type: 'ordering', correctOrder: ['B', 'A', 'C', 'D'] }))
      .toEqual(['B', 'A', 'C', 'D'])
  })

  it('returns sorted K:T tokens for matching questions', () => {
    expect(correctAnswerFor({ ...base, type: 'matching', correctMatches: { B: '2', A: '3', C: '1' } }))
      .toEqual(['A:3', 'B:2', 'C:1'])
  })
})

describe('correctAnswerFor (yesno)', () => {
  it('returns one row:Y|N token per statement', () => {
    const q: Question = {
      id: 'az-q1', domainId: 1, question: 'Q', type: 'yesno',
      options: { A: '', B: '', C: '', D: '' }, answer: '', explanation: '', isMultiAnswer: false,
      statements: ['s1', 's2', 's3'], correctYesNo: [true, false, true],
    }
    expect(correctAnswerFor(q)).toEqual(['1:Y', '2:N', '3:Y'])
  })
})

describe('scoreParts (per-part points)', () => {
  const base: Question = {
    id: 'q1', domainId: 1, question: 'Q',
    options: { A: 'a', B: 'b', C: 'c', D: 'd', E: 'e' },
    answer: 'B', explanation: '', isMultiAnswer: false,
  }
  const multi: Question = { ...base, isMultiAnswer: true, answer: ['A', 'C'] }
  const yesno: Question = {
    ...base, type: 'yesno', options: { A: '', B: '', C: '', D: '' }, answer: '',
    statements: ['s1', 's2', 's3'], correctYesNo: [true, false, true],
  }
  const matching: Question = {
    ...base, type: 'matching', options: { A: 'a', B: 'b', C: 'c', D: '' }, answer: '',
    targets: { 1: 't1', 2: 't2', 3: 't3', 4: 't4' }, correctMatches: { A: '2', B: '1', C: '4' },
  }

  it('single (and dropdown) is 1 point, all or nothing', () => {
    expect(scoreParts(base, 'B')).toEqual({ earned: 1, possible: 1 })
    expect(scoreParts(base, 'A')).toEqual({ earned: 0, possible: 1 })
    expect(scoreParts({ ...base, display: 'dropdown' }, 'B')).toEqual({ earned: 1, possible: 1 })
    expect(scoreParts(base, null)).toEqual({ earned: 0, possible: 1 })
  })

  it('choose n gives one point per correct pick, out of n', () => {
    expect(scoreParts(multi, ['C', 'A'])).toEqual({ earned: 2, possible: 2 })
    expect(scoreParts(multi, ['A', 'B'])).toEqual({ earned: 1, possible: 2 })
    expect(scoreParts(multi, ['A'])).toEqual({ earned: 1, possible: 2 })
    expect(scoreParts(multi, ['B', 'D'])).toEqual({ earned: 0, possible: 2 })
    expect(scoreParts(multi, [])).toEqual({ earned: 0, possible: 2 })
  })

  it('choose n cannot be gamed by picking more than n', () => {
    expect(scoreParts(multi, ['A', 'B', 'C', 'D', 'E'])).toEqual({ earned: 0, possible: 2 })
    expect(scoreParts(multi, ['A', 'C', 'D'])).toEqual({ earned: 1, possible: 2 })
    expect(scoreParts(multi, ['A', 'A'])).toEqual({ earned: 1, possible: 2 })
  })

  it('yesno gives one point per statement answered right', () => {
    expect(scoreParts(yesno, ['1:Y', '2:N', '3:Y'])).toEqual({ earned: 3, possible: 3 })
    expect(scoreParts(yesno, ['1:Y', '2:Y', '3:Y'])).toEqual({ earned: 2, possible: 3 })
    expect(scoreParts(yesno, ['2:N'])).toEqual({ earned: 1, possible: 3 })
    expect(scoreParts(yesno, null)).toEqual({ earned: 0, possible: 3 })
  })

  it('a row answered twice earns nothing', () => {
    expect(scoreParts(yesno, ['1:Y', '1:N', '2:N'])).toEqual({ earned: 1, possible: 3 })
  })

  it('matching gives one point per row paired right', () => {
    expect(scoreParts(matching, ['A:2', 'B:1', 'C:4'])).toEqual({ earned: 3, possible: 3 })
    expect(scoreParts(matching, ['A:2', 'B:3', 'C:4'])).toEqual({ earned: 2, possible: 3 })
    expect(scoreParts(matching, ['C:4'])).toEqual({ earned: 1, possible: 3 })
  })

  it('matching with reused targets scores per row', () => {
    const reuse: Question = { ...matching, reuseTargets: true, correctMatches: { A: '2', B: '2', C: '1' } }
    expect(scoreParts(reuse, ['A:2', 'B:2', 'C:1'])).toEqual({ earned: 3, possible: 3 })
    expect(scoreParts(reuse, ['A:2', 'B:2', 'C:2'])).toEqual({ earned: 2, possible: 3 })
  })

  it('choose three is capped at three picks as well', () => {
    const three: Question = { ...base, isMultiAnswer: true, answer: ['A', 'B', 'D'] }
    expect(scoreParts(three, ['A', 'B', 'D'])).toEqual({ earned: 3, possible: 3 })
    expect(scoreParts(three, ['A', 'B', 'D', 'C'])).toEqual({ earned: 2, possible: 3 })
    expect(scoreParts(three, ['A', 'B', 'C', 'D', 'E'])).toEqual({ earned: 1, possible: 3 })
    expect(scoreParts(three, ['C', 'E'])).toEqual({ earned: 0, possible: 3 })
  })

  it('never goes below 0 or above the points possible', () => {
    const answers: (string[] | null)[] = [
      null, [], ['A'], ['A', 'C'], ['A', 'B', 'C'], ['A', 'B', 'C', 'D', 'E'], ['B', 'D', 'E'],
    ]
    for (const a of answers) {
      const { earned, possible } = scoreParts(multi, a)
      expect(earned, String(a)).toBeGreaterThanOrEqual(0)
      expect(earned, String(a)).toBeLessThanOrEqual(possible)
    }
  })

  it('yesno ignores malformed tokens and rows past the last statement', () => {
    expect(scoreParts(yesno, ['1:Y', 'junk', ':N', '4:Y', '5:N'])).toEqual({ earned: 1, possible: 3 })
    expect(scoreParts(yesno, [])).toEqual({ earned: 0, possible: 3 })
  })

  it('yesno points do not depend on token order', () => {
    expect(scoreParts(yesno, ['3:Y', '1:Y', '2:N'])).toEqual({ earned: 3, possible: 3 })
  })

  it('a matching row paired twice earns nothing', () => {
    expect(scoreParts(matching, ['A:2', 'A:3', 'B:1', 'C:4'])).toEqual({ earned: 2, possible: 3 })
    expect(scoreParts(matching, null)).toEqual({ earned: 0, possible: 3 })
  })

  it('ordering is 1 point, all or nothing', () => {
    const ordering: Question = { ...base, type: 'ordering', answer: '', correctOrder: ['B', 'A', 'C', 'D', 'E'] }
    expect(scoreParts(ordering, ['B', 'A', 'C', 'D', 'E'])).toEqual({ earned: 1, possible: 1 })
    expect(scoreParts(ordering, ['A', 'B', 'C', 'D', 'E'])).toEqual({ earned: 0, possible: 1 })
  })

  it('full points exactly when isAnswerCorrect says correct', () => {
    const cases: [Question, string | string[]][] = [
      [base, 'B'], [base, 'C'], [multi, ['A', 'C']], [multi, ['A', 'D']],
      [yesno, ['1:Y', '2:N', '3:Y']], [yesno, ['1:N', '2:N', '3:Y']],
      [matching, ['A:2', 'B:1', 'C:4']], [matching, ['A:1', 'B:2', 'C:4']],
    ]
    for (const [q, a] of cases) {
      const { earned, possible } = scoreParts(q, a)
      expect(earned === possible).toBe(isAnswerCorrect(a, correctAnswerFor(q), q.type ?? (q.isMultiAnswer ? 'multi' : 'single')))
    }
  })
})

describe('questionPoints', () => {
  const multi: Question = {
    id: 'q1', domainId: 1, question: 'Q',
    options: { A: 'a', B: 'b', C: 'c', D: 'd' },
    answer: ['A', 'C'], explanation: '', isMultiAnswer: true,
  }

  it('stays all or nothing, 1 point a question, for certs without partialCredit (AWS)', () => {
    expect(questionPoints(multi, ['A', 'B'], { partialCredit: undefined })).toEqual({ earned: 0, possible: 1 })
    expect(questionPoints(multi, ['A', 'C'], {})).toEqual({ earned: 1, possible: 1 })
    expect(questionPoints(multi, null, null)).toEqual({ earned: 0, possible: 1 })
  })

  it('gives per-part points for partialCredit certs', () => {
    expect(questionPoints(multi, ['A', 'B'], { partialCredit: true })).toEqual({ earned: 1, possible: 2 })
  })

  it('an unanswered question earns 0 of its parts on a partialCredit cert', () => {
    const yesno: Question = {
      ...multi, type: 'yesno', isMultiAnswer: false, answer: '', options: { A: '', B: '', C: '', D: '' },
      statements: ['s1', 's2', 's3'], correctYesNo: [false, true, false],
    }
    expect(questionPoints(yesno, null, { partialCredit: true })).toEqual({ earned: 0, possible: 3 })
    expect(questionPoints(yesno, null, {})).toEqual({ earned: 0, possible: 1 })
  })

  it('uses the registry flags: AZ-900 per part, every AWS exam all or nothing', () => {
    expect(questionPoints(multi, ['A', 'B'], CERTIFICATIONS['az-900'])).toEqual({ earned: 1, possible: 2 })
    for (const code of ['clf-c02', 'aif-c01', 'saa-c03']) {
      expect(questionPoints(multi, ['A', 'B'], CERTIFICATIONS[code]), code).toEqual({ earned: 0, possible: 1 })
      expect(questionPoints(multi, ['C', 'A'], CERTIFICATIONS[code]), code).toEqual({ earned: 1, possible: 1 })
    }
  })

  it('an AZ-900 score maps points in a straight line to 1 to 1,000 against the 700 pass mark', () => {
    const range = scoreRange(CERTIFICATIONS['az-900'])
    // 5 of 7 points (yesno 1 of 3, dropdown 1 of 1, matching 3 of 3), the e2e exam.
    expect(calculateScaledScore(5, 7, range)).toBe(715)
    expect(isPassed(calculateScaledScore(5, 7, range), CERTIFICATIONS['az-900'].passingScore)).toBe(true)
    expect(calculateScaledScore(0, 7, range)).toBe(1)
    expect(calculateScaledScore(7, 7, range)).toBe(1000)
    expect(isPassed(calculateScaledScore(4, 7, range), CERTIFICATIONS['az-900'].passingScore)).toBe(false)
  })

  it('the percent beside "x/y correct" counts questions, never points', () => {
    expect(Math.round(percentCorrect(4, 36))).toBe(11)
    expect(Math.round(percentCorrect(58, 65))).toBe(89)
    expect(percentCorrect(0, 0)).toBe(0)
  })

  it('summed over an AWS exam, gives exactly the old correct count and scaled score', () => {
    const answers: (string[] | null)[] = [['A', 'C'], ['A', 'B'], null, ['C', 'A']]
    const earned = answers.reduce((sum, a) => sum + questionPoints(multi, a, {}).earned, 0)
    const correct = answers.filter(a => isAnswerCorrect(a || [], correctAnswerFor(multi), 'multi')).length
    expect(earned).toBe(correct)
    expect(calculateScaledScore(earned, answers.length, AWS)).toBe(calculateScaledScore(correct, answers.length, AWS))
  })
})

describe('computeExamTiming', () => {
  // 90-minute exam, like CLF-C02.
  const EXAM_SECONDS = 90 * 60

  it('reports the real elapsed time for a normal full-length attempt', () => {
    const start = 1_000_000
    const now = start + 45 * 60 * 1000 // 45 minutes later
    expect(computeExamTiming(start, now, EXAM_SECONDS)).toEqual({
      timeTaken: 45 * 60,
      isTooShort: false,
    })
  })

  it('flags a genuine sub-minute attempt as too short', () => {
    const start = 1_000_000
    const now = start + 30 * 1000 // 30 seconds
    const { timeTaken, isTooShort } = computeExamTiming(start, now, EXAM_SECONDS)
    expect(timeTaken).toBe(30)
    expect(timeTaken).toBeLessThan(MIN_VALID_EXAM_SECONDS)
    expect(isTooShort).toBe(true)
  })

  it('treats exactly MIN_VALID_EXAM_SECONDS as long enough (boundary)', () => {
    const start = 1_000_000
    const now = start + MIN_VALID_EXAM_SECONDS * 1000
    expect(computeExamTiming(start, now, EXAM_SECONDS).isTooShort).toBe(false)
  })

  it('clamps a forward clock jump / device sleep to the exam length (no inflated time)', () => {
    // Laptop slept for ~3.5h mid-exam, then woke past the deadline.
    const start = 1_000_000
    const now = start + 3.5 * 60 * 60 * 1000
    const { timeTaken, isTooShort } = computeExamTiming(start, now, EXAM_SECONDS)
    expect(timeTaken).toBe(EXAM_SECONDS) // capped, not 3h30m
    expect(isTooShort).toBe(false)
  })

  it('does NOT discard a completed attempt when the clock jumps backward (negative elapsed)', () => {
    // NTP / manual correction moved the wall clock back during the exam.
    const start = 1_000_000
    const now = start - 5 * 60 * 1000 // "now" is before start
    const { timeTaken, isTooShort } = computeExamTiming(start, now, EXAM_SECONDS)
    expect(timeTaken).toBe(0) // floored, never negative
    // The completed attempt must NOT be classified as a sub-minute throwaway.
    expect(isTooShort).toBe(false)
  })
})
