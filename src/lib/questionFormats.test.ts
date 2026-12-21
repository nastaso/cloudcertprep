import { describe, it, expect, vi } from 'vitest'
import {
  EXPLANATION_REQUIRED,
  checkYesNo,
  checkDisplay,
  checkMatchingTargets,
  checkLearnUrl,
  checkTypeAgreement,
  checkChoiceOptions,
} from '../../scripts/question-formats.mjs'

vi.mock(import('../../scripts/lib/registry.mjs'), async original => {
  const registry = await original()
  return {
    ...registry,
    readRegistryCerts: () => [
      ...registry.readRegistryCerts(),
      { provider: 'nimbus', code: 'nb-100', yesnoRows: 4, learnUrlRequired: true },
    ],
  }
})

vi.mock(import('../../scripts/lib/exam-data.mjs'), async original => {
  const data = await original()
  return {
    ...data,
    readProviders: () => ({ ...data.readProviders(), nimbus: { learnUrlHosts: ['docs.nimbus.example'] } }),
  }
})

const EMPTY = { A: '', B: '', C: '', D: '' }

function yesno(over: Record<string, unknown> = {}) {
  return {
    id: 'az-q999',
    type: 'yesno',
    question: 'For each of the following statements, select Yes if the statement is true. Otherwise, select No.',
    options: { ...EMPTY },
    answer: '',
    isMultiAnswer: false,
    statements: ['First statement.', 'Second statement.', 'Third statement.'],
    correctYesNo: [true, false, true],
    ...over,
  }
}

describe('checkYesNo', () => {
  it('accepts a well-formed az-900 series of 3', () => {
    expect(checkYesNo(yesno(), 'az-900')).toEqual([])
  })

  it('needs exactly 3 statements for az-900', () => {
    const q = yesno({ statements: ['One.', 'Two.'], correctYesNo: [true, false] })
    expect(checkYesNo(q, 'az-900')).toEqual([expect.stringContaining('exactly 3 statements')])
  })

  it('allows 2 to 5 statements for other certs', () => {
    expect(checkYesNo(yesno({ statements: ['One.', 'Two.'], correctYesNo: [true, false] }), 'clf-c02')).toEqual([])
    const six = ['1.', '2.', '3.', '4.', '5.', '6.'].map(s => `Statement ${s}`)
    expect(checkYesNo(yesno({ statements: six, correctYesNo: six.map(() => true) }), 'clf-c02'))
      .toEqual([expect.stringContaining('2 to 5')])
  })

  it('refuses empty or repeated statements', () => {
    expect(checkYesNo(yesno({ statements: ['One.', '', 'Three.'] }), 'az-900'))
      .toEqual([expect.stringContaining('non-empty')])
    expect(checkYesNo(yesno({ statements: ['One.', 'One.', 'Three.'] }), 'az-900'))
      .toEqual([expect.stringContaining('unique')])
  })

  it('needs one boolean per statement', () => {
    expect(checkYesNo(yesno({ correctYesNo: [true, false] }), 'az-900'))
      .toEqual([expect.stringContaining('2 values for 3 statements')])
    expect(checkYesNo(yesno({ correctYesNo: ['Y', 'N', 'Y'] }), 'az-900'))
      .toEqual([expect.stringContaining('array of booleans')])
    expect(checkYesNo(yesno({ correctYesNo: undefined }), 'az-900'))
      .toEqual([expect.stringContaining('array of booleans')])
  })

  it('refuses a series with no statements array or 4 statements on az-900', () => {
    expect(checkYesNo(yesno({ statements: undefined }), 'az-900'))
      .toEqual([expect.stringContaining('missing statements')])
    const four = ['One.', 'Two.', 'Three.', 'Four.']
    expect(checkYesNo(yesno({ statements: four, correctYesNo: [true, true, false, false] }), 'az-900'))
      .toEqual([expect.stringContaining('exactly 3 statements for az-900, has 4')])
  })

  it('keeps options empty, answer empty and isMultiAnswer false', () => {
    const errors = checkYesNo(yesno({ options: { ...EMPTY, A: 'Yes' }, answer: 'A', isMultiAnswer: true }), 'az-900')
    expect(errors).toHaveLength(3)
  })
})

describe('checkDisplay', () => {
  const single = { question: 'An Azure region is ____. Select the answer that correctly completes the sentence.', display: 'dropdown' }

  it('passes questions without display', () => {
    expect(checkDisplay({ question: 'Plain stem' }, 'single')).toEqual([])
  })

  it('accepts a single with one ____ blank', () => {
    expect(checkDisplay(single, 'single')).toEqual([])
  })

  it('refuses a stem with no blank or two blanks', () => {
    expect(checkDisplay({ ...single, question: 'No blank here.' }, 'single')).toEqual([expect.stringContaining('found 0')])
    expect(checkDisplay({ ...single, question: 'One ____ and two ____.' }, 'single')).toEqual([expect.stringContaining('found 2')])
    expect(checkDisplay({ ...single, question: 'A longer ______ blank.' }, 'single')).toEqual([expect.stringContaining('exactly one ____')])
  })

  it('refuses dropdown on other types and unknown display values', () => {
    expect(checkDisplay(single, 'multi')).toEqual([expect.stringContaining('only for single')])
    expect(checkDisplay({ ...single, display: 'list' }, 'single')).toEqual([expect.stringContaining('invalid display')])
  })
})

describe('checkMatchingTargets', () => {
  const optionKeys = ['A', 'B', 'C']
  const targetKeys = ['1', '2', '3', '4']

  it('keeps the one-to-one rule without reuseTargets (AWS banks unchanged)', () => {
    expect(checkMatchingTargets({ correctMatches: { A: '1', B: '2', C: '3' } }, optionKeys, targetKeys)).toEqual([])
    expect(checkMatchingTargets({ correctMatches: { A: '1', B: '1', C: '3' } }, optionKeys, targetKeys))
      .toEqual(['correctMatches must be one-to-one - 3 option(s) map to only 2 distinct target(s)'])
  })

  it('allows repeated and unused targets with reuseTargets', () => {
    expect(checkMatchingTargets({ reuseTargets: true, correctMatches: { A: '1', B: '1', C: '2' } }, optionKeys, targetKeys)).toEqual([])
  })

  it('still needs 2 distinct targets with reuseTargets', () => {
    expect(checkMatchingTargets({ reuseTargets: true, correctMatches: { A: '1', B: '1', C: '1' } }, optionKeys, targetKeys))
      .toEqual([expect.stringContaining('at least 2 distinct targets')])
  })

  it('keeps the one-to-one rule when reuseTargets is false', () => {
    expect(checkMatchingTargets({ reuseTargets: false, correctMatches: { A: '1', B: '1', C: '2' } }, optionKeys, targetKeys))
      .toEqual([expect.stringContaining('one-to-one')])
  })

  it('refuses a reuseTargets that is not a boolean', () => {
    expect(checkMatchingTargets({ reuseTargets: 'yes', correctMatches: { A: '1', B: '2', C: '3' } }, optionKeys, targetKeys))
      .toEqual([expect.stringContaining('true or false')])
  })
})

describe('checkLearnUrl', () => {
  it('uses the Nimbus host list and exam rules independently of other providers', () => {
    expect(checkYesNo(yesno(), 'nb-100')).toEqual([expect.stringContaining('exactly 4 statements')])
    expect(EXPLANATION_REQUIRED.has('nb-100')).toBe(true)
    expect(checkLearnUrl({}, 'nb-100')).toEqual([expect.stringContaining('required')])
    const q = { learnUrl: 'https://docs.nimbus.example/guide' }
    expect(checkLearnUrl(q, 'nb-100')).toEqual([])
    expect(checkLearnUrl(q, 'az-900')).toHaveLength(1)
    expect(checkLearnUrl({ learnUrl: 'https://learn.microsoft.com/' }, 'nb-100')).toHaveLength(1)
    expect(checkLearnUrl(q, 'clf-c02')).toEqual([])
    expect(checkLearnUrl({ learnUrl: 'http://docs.nimbus.example/' }, 'clf-c02')).toHaveLength(1)
  })

  it('requires a learnUrl on az-900 and leaves it optional on clf-c02', () => {
    expect(checkLearnUrl({}, 'az-900')).toEqual([expect.stringContaining('required')])
    expect(checkLearnUrl({}, 'clf-c02')).toEqual([])
  })

  it('accepts Microsoft Learn and azure.microsoft.com links', () => {
    expect(checkLearnUrl({ learnUrl: 'https://learn.microsoft.com/en-us/azure/virtual-desktop/overview' }, 'az-900')).toEqual([])
    expect(checkLearnUrl({ learnUrl: 'https://azure.microsoft.com/en-us/pricing/calculator/' }, 'az-900')).toEqual([])
  })

  it.each([
    'http://learn.microsoft.com/en-us/azure/',
    'https://docs.microsoft.com/en-us/azure/',
    'https://learn.microsoft.com.example.com/x',
    'not a url',
    ' https://learn.microsoft.com/en-us/azure/',
    'https://learn.microsoft.com/en-us/azure/ ',
    'https://aws.amazon.com/what-is/cloud-computing/',
    '',
    42,
  ])('refuses %j', (learnUrl) => {
    expect(checkLearnUrl({ learnUrl }, 'az-900')).toEqual([expect.stringContaining('must be an https link')])
  })
})

describe('yesno options and isMultiAnswer (strict)', () => {
  it.each([[[]], [{}], [{ A: '', B: '' }], [null]])('refuses options %j', (options) => {
    expect(checkYesNo(yesno({ options }), 'az-900')).toContain('yesno options must be an object with A, B, C and D all empty strings')
  })
  it.each(['false', 0, undefined, true])('refuses isMultiAnswer %j', (isMultiAnswer) => {
    expect(checkYesNo(yesno({ isMultiAnswer }), 'az-900')).toContain('yesno question must have isMultiAnswer false')
  })
})

describe('checkTypeAgreement', () => {
  it('accepts agreeing or inferred types', () => {
    expect(checkTypeAgreement({ isMultiAnswer: false })).toEqual([])
    expect(checkTypeAgreement({ isMultiAnswer: true })).toEqual([])
    expect(checkTypeAgreement({ type: 'multi', isMultiAnswer: true })).toEqual([])
    expect(checkTypeAgreement({ type: 'matching', isMultiAnswer: false })).toEqual([])
    expect(checkTypeAgreement({ type: 'ordering' })).toEqual([])
  })
  it('refuses a type that contradicts isMultiAnswer', () => {
    expect(checkTypeAgreement({ type: 'single', isMultiAnswer: true })).toEqual(['type "single" needs isMultiAnswer false'])
    expect(checkTypeAgreement({ type: 'multi', isMultiAnswer: false })).toEqual(['type "multi" needs isMultiAnswer true'])
  })
  it('refuses a non-boolean isMultiAnswer', () => {
    expect(checkTypeAgreement({ isMultiAnswer: 'false' })).toEqual(['isMultiAnswer must be true or false, is "false"'])
  })
})

describe('checkChoiceOptions', () => {
  it('refuses an empty option on single and multi', () => {
    expect(checkChoiceOptions({ options: { A: 'a', B: 'b', C: 'c', D: '' } }, 'single')).toEqual([
      'option D is an empty string (a 3-option question leaves the key out)',
    ])
    expect(checkChoiceOptions({ options: { A: 'a', B: '', C: 'c' } }, 'multi')).toHaveLength(1)
  })
  it('accepts a 3-option single that leaves the key out, and empty slots on other formats', () => {
    expect(checkChoiceOptions({ options: { A: 'a', B: 'b', C: 'c' } }, 'single')).toEqual([])
    expect(checkChoiceOptions({ options: { A: 'a', B: 'b', C: 'c', D: '' } }, 'matching')).toEqual([])
    expect(checkChoiceOptions({ options: { A: '', B: '', C: '', D: '' } }, 'yesno')).toEqual([])
  })
})
