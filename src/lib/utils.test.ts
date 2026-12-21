import { describe, it, expect } from 'vitest'
import {
  answerAnnouncement,
  multiAnswerLimit,
  visibleOptionEntries,
  fisherYatesShuffle,
  toggleMultiAnswer,
  toOriginalAnswer,
  shuffleQuestionOptions,
  shuffleAndMapQuestions,
  getQuestionType,
  matchesToTokens,
  toOriginalMatchTokens,
  encodeAnswerForDb,
  yesNoToTokens,
  answerProgress,
  isAnswerComplete,
  groupBy,
  gradedOptionState,
} from './utils'
import type { Question } from '../types'

describe('fisherYatesShuffle', () => {
  it('preserves length', () => {
    const arr = [1, 2, 3, 4, 5]
    const shuffled = fisherYatesShuffle(arr)
    expect(shuffled).toHaveLength(arr.length)
  })

  it('preserves the set of elements (no loss, no duplication)', () => {
    const arr = [1, 2, 3, 4, 5]
    const shuffled = fisherYatesShuffle(arr)
    expect(shuffled.sort()).toEqual([...arr].sort())
  })

  it('does not mutate the input array', () => {
    const arr = [1, 2, 3, 4, 5]
    const snapshot = [...arr]
    fisherYatesShuffle(arr)
    expect(arr).toEqual(snapshot)
  })

  it('handles empty and single-element arrays', () => {
    expect(fisherYatesShuffle([])).toEqual([])
    expect(fisherYatesShuffle([42])).toEqual([42])
  })
})

describe('toggleMultiAnswer', () => {
  it('adds an unselected answer when below the limit', () => {
    expect(toggleMultiAnswer(['A'], 'B', 2)).toEqual(['A', 'B'])
  })

  it('removes a selected answer (toggle off)', () => {
    expect(toggleMultiAnswer(['A', 'B'], 'A', 2)).toEqual(['B'])
  })

  it('refuses to add when the maximum is reached', () => {
    expect(toggleMultiAnswer(['A', 'B'], 'C', 2)).toEqual(['A', 'B'])
  })

  it('still allows toggling off when at the maximum', () => {
    // Removing should always work, even when at limit.
    expect(toggleMultiAnswer(['A', 'B'], 'A', 2)).toEqual(['B'])
  })

  it('handles starting from an empty selection', () => {
    expect(toggleMultiAnswer([], 'A', 2)).toEqual(['A'])
  })
})

describe('toOriginalAnswer', () => {
  const keyMap = { A: 'C', B: 'A', C: 'B', D: 'D' }

  it('translates a single answer through the key map', () => {
    expect(toOriginalAnswer('A', keyMap)).toBe('C')
  })

  it('translates a multi-answer array through the key map', () => {
    expect(toOriginalAnswer(['A', 'B'], keyMap)).toEqual(['C', 'A'])
  })

  it('returns empty string for empty single answer', () => {
    expect(toOriginalAnswer('', keyMap)).toBe('')
  })

  it('falls through unmapped keys (defensive default)', () => {
    expect(toOriginalAnswer('Z', keyMap)).toBe('Z')
  })
})

describe('shuffleQuestionOptions', () => {
  const baseQuestion: Question = {
    id: 'q1',
    domainId: 1,
    question: 'Sample',
    // Question type requires all 5 OptionKey values; E is empty for 4-option
    // questions (validate-questions.mjs filters out empty options at runtime).
    options: { A: 'apple', B: 'banana', C: 'cherry', D: 'date', E: '' },
    answer: 'B',
    explanation: '',
    isMultiAnswer: false,
  }

  it('keeps the same set of non-empty option values, just possibly reordered', () => {
    const { question } = shuffleQuestionOptions(baseQuestion)
    // Filter out the empty E slot the Question type requires (see fixture comment).
    const values = Object.values(question.options).filter(v => v !== '').sort()
    expect(values).toEqual(['apple', 'banana', 'cherry', 'date'])
  })

  it('produces a key map that round-trips correctly', () => {
    const { question, keyMap } = shuffleQuestionOptions(baseQuestion)
    // The display answer points at the same value the user originally would pick.
    const displayAnswerKey = question.answer as string
    const originalKey = keyMap[displayAnswerKey]
    expect(baseQuestion.options[originalKey as keyof typeof baseQuestion.options]).toBe('banana')
  })

  it('handles multi-answer questions', () => {
    const multi: Question = {
      ...baseQuestion,
      answer: ['A', 'C'],
      isMultiAnswer: true,
    }
    const { question } = shuffleQuestionOptions(multi)
    expect(Array.isArray(question.answer)).toBe(true)
    expect((question.answer as string[]).length).toBe(2)
  })

  it('remaps an ordering correctOrder so the step-text sequence is preserved', () => {
    const ordering: Question = {
      ...baseQuestion,
      answer: '',
      type: 'ordering',
      options: { A: 'first', B: 'second', C: 'third', D: 'fourth', E: '' },
      correctOrder: ['A', 'B', 'C', 'D'],
    }
    const { question } = shuffleQuestionOptions(ordering)
    // Reading correctOrder against the shuffled options must yield the same
    // ordered list of step texts as the original.
    const originalTexts = ordering.correctOrder!.map(k => ordering.options[k as keyof typeof ordering.options])
    const shuffledTexts = question.correctOrder!.map(k => question.options[k as keyof typeof question.options])
    expect(shuffledTexts).toEqual(originalTexts)
  })

  it('remaps matching correctMatches keys so each left keeps its correct target', () => {
    const matching: Question = {
      ...baseQuestion,
      answer: '',
      type: 'matching',
      options: { A: 'left-a', B: 'left-b', C: 'left-c', D: '', E: '' },
      targets: { '1': 'r1', '2': 'r2', '3': 'r3' },
      correctMatches: { A: '2', B: '3', C: '1' },
    }
    const { question } = shuffleQuestionOptions(matching)
    // Targets are not shuffled; each left text must still map to its target key.
    for (const [origKey, targetKey] of Object.entries(matching.correctMatches!)) {
      const leftText = matching.options[origKey as keyof typeof matching.options]
      const displayKey = Object.keys(question.options).find(
        k => question.options[k as keyof typeof question.options] === leftText,
      )!
      expect(question.correctMatches![displayKey]).toBe(targetKey)
    }
  })
})

describe('shuffleAndMapQuestions', () => {
  const baseQuestion: Question = {
    id: 'q1',
    domainId: 1,
    question: 'Sample',
    options: { A: 'apple', B: 'banana', C: 'cherry', D: 'date', E: '' },
    answer: 'B',
    explanation: '',
    isMultiAnswer: false,
  }

  it('creates one key map for each question ID', () => {
    const questions = ['q1', 'q2', 'q3'].map(id => ({ ...baseQuestion, id }))

    const { keyMaps } = shuffleAndMapQuestions(questions)

    expect(keyMaps.size).toBe(3)
    questions.forEach(question => {
      expect(keyMaps.has(question.id)).toBe(true)
    })
  })

  it('preserves every non-empty option value for each question', () => {
    const questions = ['q1', 'q2', 'q3'].map((id, index) => ({
      ...baseQuestion,
      id,
      options: {
        A: `apple-${index}`,
        B: `banana-${index}`,
        C: `cherry-${index}`,
        D: `date-${index}`,
        E: '',
      },
    }))

    const { questions: shuffled } = shuffleAndMapQuestions(questions)

    questions.forEach((original, index) => {
      const originalValues = Object.values(original.options).filter(value => value !== '').sort()
      const shuffledValues = Object.values(shuffled[index].options).filter(value => value !== '').sort()
      expect(shuffledValues).toEqual(originalValues)
    })
  })

  it('round-trips a single answer to its original key', () => {
    // Repeated rather than a single shuffle: the shuffle is random, and a
    // broken toOriginalAnswer can still pass by luck whenever the shuffle
    // happens to leave 'D' at 'D' (a fixed point) - confirmed by mutation
    // testing, an identity-function toOriginalAnswer only failed this
    // assertion on ~40% of single runs. Looping drives that false-negative
    // probability to negligible.
    for (let i = 0; i < 30; i++) {
      const original: Question = { ...baseQuestion, id: 'single-round-trip', answer: 'D' }
      const { questions, keyMaps } = shuffleAndMapQuestions([original])
      const keyMap = keyMaps.get(original.id)

      expect(keyMap).toBeDefined()
      expect(toOriginalAnswer(questions[0].answer, keyMap!)).toBe('D')
    }
  })

  it('round-trips a multi-answer set to its original keys', () => {
    // Looped for the same reason as the single-answer test: one shuffle can
    // leave A and C in place, so a broken toOriginalAnswer would pass by luck.
    for (let i = 0; i < 30; i++) {
      const original: Question = {
        ...baseQuestion,
        id: 'multi-round-trip',
        answer: ['A', 'C'],
        isMultiAnswer: true,
      }
      const { questions, keyMaps } = shuffleAndMapQuestions([original])
      const keyMap = keyMaps.get(original.id)

      expect(keyMap).toBeDefined()
      const roundTripped = toOriginalAnswer(questions[0].answer, keyMap!) as string[]
      expect([...roundTripped].sort()).toEqual([...(original.answer as string[])].sort())
    }
  })
})

describe('getQuestionType', () => {
  it('infers single/multi from isMultiAnswer when type is absent', () => {
    expect(getQuestionType({ isMultiAnswer: false })).toBe('single')
    expect(getQuestionType({ isMultiAnswer: true })).toBe('multi')
  })

  it('uses the explicit type when present', () => {
    expect(getQuestionType({ isMultiAnswer: false, type: 'ordering' })).toBe('ordering')
    expect(getQuestionType({ isMultiAnswer: false, type: 'matching' })).toBe('matching')
  })

  it('returns yesno for a statement series (AZ-900)', () => {
    expect(getQuestionType({ isMultiAnswer: false, type: 'yesno' })).toBe('yesno')
  })

  it('lets an explicit type win over isMultiAnswer', () => {
    expect(getQuestionType({ isMultiAnswer: true, type: 'yesno' })).toBe('yesno')
    expect(getQuestionType({ isMultiAnswer: true, type: 'single' })).toBe('single')
  })

  it('treats a dropdown sentence as a single (display is not a type)', () => {
    const dropdown = { isMultiAnswer: false, display: 'dropdown' as const }
    expect(getQuestionType(dropdown)).toBe('single')
  })
})

describe('matchesToTokens', () => {
  it('serialises a match map to sorted K:T tokens', () => {
    expect(matchesToTokens({ B: '2', A: '3', C: '1' })).toEqual(['A:3', 'B:2', 'C:1'])
  })
})

describe('toOriginalMatchTokens', () => {
  const keyMap = { A: 'C', B: 'A', C: 'B' } // display -> original

  it('remaps only the left option key, keeping the target key', () => {
    expect(toOriginalMatchTokens(['A:3', 'B:2', 'C:1'], keyMap)).toEqual(['A:2', 'B:1', 'C:3'])
  })
})

describe('encodeAnswerForDb', () => {
  const keyMap = { A: 'C', B: 'A', C: 'B', D: 'D' } // display -> original

  it('encodes a single answer', () => {
    expect(encodeAnswerForDb('A', keyMap, 'single')).toBe('C')
  })

  it('encodes a multi answer as a comma list', () => {
    expect(encodeAnswerForDb(['A', 'B'], keyMap, 'multi')).toBe('C,A')
  })

  it('encodes an ordering sequence as a comma list', () => {
    expect(encodeAnswerForDb(['A', 'B', 'C', 'D'], keyMap, 'ordering')).toBe('C,A,B,D')
  })

  it('encodes matching tokens, remapping only left keys', () => {
    expect(encodeAnswerForDb(['A:3', 'B:2'], keyMap, 'matching')).toBe('A:2,C:3')
  })

  it('encodes a null/empty answer to an empty string', () => {
    expect(encodeAnswerForDb(null, keyMap, 'single')).toBe('')
    expect(encodeAnswerForDb(null, keyMap, 'matching')).toBe('')
  })

  it('encodes yesno row tokens untouched, sorted', () => {
    expect(encodeAnswerForDb(['3:Y', '1:N'], keyMap, 'yesno')).toBe('1:N,3:Y')
    expect(encodeAnswerForDb(null, keyMap, 'yesno')).toBe('')
  })
})

describe('yesNoToTokens', () => {
  it('encodes one 1-based row token per statement', () => {
    expect(yesNoToTokens([true, false, true])).toEqual(['1:Y', '2:N', '3:Y'])
    expect(yesNoToTokens([])).toEqual([])
  })
})

describe('groupBy', () => {
  it('returns an empty Map for empty input', () => {
    const result = groupBy([], (n: number) => n)
    expect(result.size).toBe(0)
  })

  it('buckets items by the derived key', () => {
    const certs = [
      { id: 'clf', provider: 'aws' },
      { id: 'aif', provider: 'aws' },
      { id: 'az900', provider: 'azure' },
    ]
    const result = groupBy(certs, c => c.provider)
    expect([...result.keys()]).toEqual(['aws', 'azure'])
    expect(result.get('aws')).toEqual([
      { id: 'clf', provider: 'aws' },
      { id: 'aif', provider: 'aws' },
    ])
    expect(result.get('azure')).toEqual([{ id: 'az900', provider: 'azure' }])
  })

  it('preserves the original array order within each bucket', () => {
    const items = [
      { id: 1, group: 'a' },
      { id: 2, group: 'a' },
      { id: 3, group: 'a' },
    ]
    const result = groupBy(items, i => i.group)
    expect(result.get('a')!.map(i => i.id)).toEqual([1, 2, 3])
  })

  it('orders keys by first appearance in the input', () => {
    // azure is seen first, then aws, then azure again: key order is azure, aws.
    const certs = [
      { id: 'az900', provider: 'azure' },
      { id: 'clf', provider: 'aws' },
      { id: 'az104', provider: 'azure' },
    ]
    const result = groupBy(certs, c => c.provider)
    expect([...result.keys()]).toEqual(['azure', 'aws'])
  })

  it('supports non-string keys (number and boolean)', () => {
    const byLevel = groupBy([1, 2, 3, 4], n => n % 2 === 0)
    expect([...byLevel.keys()]).toEqual([false, true])
    expect(byLevel.get(false)).toEqual([1, 3])
    expect(byLevel.get(true)).toEqual([2, 4])

    const byNumber = groupBy([1.1, 2.2, 1.9], n => Math.floor(n))
    expect([...byNumber.keys()]).toEqual([1, 2])
    expect(byNumber.get(1)).toEqual([1.1, 1.9])
  })
})

describe('gradedOptionState', () => {
  // Issue #204: a correct option the user did not pick must not look like one they did.
  it('tells the four graded states apart', () => {
    expect(gradedOptionState(true, true)).toBe('correct')
    expect(gradedOptionState(true, false)).toBe('wrong')
    expect(gradedOptionState(false, true)).toBe('missed')
    expect(gradedOptionState(false, false)).toBe('default')
  })
})

describe('answerAnnouncement', () => {
  const q = { options: { A: 'Amazon EC2', B: 'Amazon S3', C: 'Amazon RDS' }, answer: 'B' } as unknown as Question
  it('names the right option by letter and text', () => {
    expect(answerAnnouncement(q, false)).toBe('Incorrect. Correct answer: B, Amazon S3.')
    expect(answerAnnouncement({ ...q, answer: ['A', 'C'] }, false)).toBe('Incorrect. Correct answer: A, Amazon EC2; C, Amazon RDS.')
  })
  it('stays short when right, and for ordering and matching', () => {
    expect(answerAnnouncement(q, true)).toBe('Correct.')
    expect(answerAnnouncement({ ...q, answer: '' }, false)).toBe('Incorrect.')
  })
})

describe('answerAnnouncement with points (per-part scoring certs)', () => {
  const yesno = { type: 'yesno', options: { A: '', B: '', C: '', D: '' }, answer: '' } as unknown as Question
  const multi = { options: { A: 'Azure Files', B: 'Azure Blob Storage', C: 'Azure Queue Storage' }, answer: ['A', 'B'], isMultiAnswer: true } as unknown as Question
  it('says Partly correct and the points when some parts earned a point, as the screen does', () => {
    expect(answerAnnouncement(yesno, false, { earned: 2, possible: 3 })).toBe('Partly correct. 2 of 3 points.')
    expect(answerAnnouncement(multi, false, { earned: 1, possible: 2 })).toBe('Partly correct. 1 of 2 points. Correct answer: A, Azure Files; B, Azure Blob Storage.')
  })
  it('says Incorrect with 0 points, and Correct with the full points', () => {
    expect(answerAnnouncement(yesno, false, { earned: 0, possible: 3 })).toBe('Incorrect. 0 of 3 points.')
    expect(answerAnnouncement(yesno, true, { earned: 3, possible: 3 })).toBe('Correct. 3 of 3 points.')
    expect(answerAnnouncement({ ...multi, answer: 'A', isMultiAnswer: false } as Question, true, { earned: 1, possible: 1 })).toBe('Correct. 1 of 1 point.')
  })
  it('without points (AWS) the text is as before', () => {
    expect(answerAnnouncement(multi, false, null)).toBe('Incorrect. Correct answer: A, Azure Files; B, Azure Blob Storage.')
    expect(answerAnnouncement(multi, true, undefined)).toBe('Correct.')
  })
})

describe('multiAnswerLimit', () => {
  it('caps a choose n at n picks', () => {
    expect(multiAnswerLimit({ answer: ['A', 'B'] })).toBe(2)
    expect(multiAnswerLimit({ answer: ['A', 'B', 'C'] })).toBe(3)
  })
  it('falls back to the old cap of 2 when the key is not an array', () => {
    expect(multiAnswerLimit({ answer: 'A' })).toBe(2)
    expect(multiAnswerLimit({ answer: [] })).toBe(2)
  })
  it('a choose three can be completed: the third pick is kept', () => {
    const q = { answer: ['A', 'B', 'C'] }
    let picks: string[] = []
    for (const k of ['A', 'B', 'C', 'D']) picks = toggleMultiAnswer(picks, k, multiAnswerLimit(q))
    expect(picks).toEqual(['A', 'B', 'C'])
  })
})

describe('visibleOptionEntries', () => {
  it('drops empty option values so no blank answer button renders', () => {
    expect(visibleOptionEntries({ A: 'a', B: 'b', C: 'c', D: '' })).toEqual([['A', 'a'], ['B', 'b'], ['C', 'c']])
    expect(visibleOptionEntries({ A: 'a', B: 'b', C: 'c' } as unknown as Question['options'])).toHaveLength(3)
  })
  it('keeps every option of a full question in order', () => {
    const options = { A: 'a', B: 'b', C: 'c', D: 'd' }
    expect(visibleOptionEntries(options)).toEqual(Object.entries(options))
  })
})

describe('answerAnnouncement for a dropdown', () => {
  it('names the right value by text only (a select shows no letters)', () => {
    const q = { options: { A: 'a region', B: 'a zone' }, answer: 'B', display: 'dropdown' } as unknown as Question
    expect(answerAnnouncement(q, false)).toBe('Incorrect. Correct answer: a zone.')
  })
})

describe('answerProgress / isAnswerComplete', () => {
  const single = { options: { A: 'x', B: 'y' }, answer: 'A', isMultiAnswer: false } as unknown as Question
  const multi = { options: { A: 'x', B: 'y', C: 'z' }, answer: ['A', 'C'], isMultiAnswer: true } as unknown as Question
  const yesno = { type: 'yesno', options: { A: '', B: '', C: '', D: '' }, answer: '', statements: ['s1', 's2', 's3'], correctYesNo: [true, false, true] } as unknown as Question
  const matching = { type: 'matching', options: { A: 'a', B: 'b', C: 'c', D: '' }, answer: '', targets: { 1: 't1', 2: 't2' }, correctMatches: { A: '1', B: '2', C: '1' } } as unknown as Question

  it('single and dropdown need one pick', () => {
    expect(answerProgress(single, null)).toEqual({ done: 0, needed: 1 })
    expect(isAnswerComplete(single, '')).toBe(false)
    expect(isAnswerComplete(single, 'B')).toBe(true)
  })
  it('choose n needs n picks', () => {
    expect(answerProgress(multi, ['A'])).toEqual({ done: 1, needed: 2 })
    expect(isAnswerComplete(multi, ['A', 'B'])).toBe(true)
  })
  it('yesno needs one answer per statement', () => {
    expect(answerProgress(yesno, ['1:Y', '3:N'])).toEqual({ done: 2, needed: 3 })
    expect(isAnswerComplete(yesno, ['1:Y', '2:N', '3:N'])).toBe(true)
  })
  it('matching needs one value per option row, repeats allowed', () => {
    expect(answerProgress(matching, ['A:1', 'B:1'])).toEqual({ done: 2, needed: 3 })
    expect(isAnswerComplete(matching, ['A:1', 'B:1', 'C:1'])).toBe(true)
  })
})
