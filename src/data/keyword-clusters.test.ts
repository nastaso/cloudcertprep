import { describe, expect, it } from 'vitest'
import {
  fixKeywordInitialisms,
  getKeywordCluster,
  getSampleKeywordTerms,
  titleCaseKeyword,
} from './keyword-clusters'

describe('titleCaseKeyword', () => {
  it('keeps known initialisms and hyphenated certification codes uppercase', () => {
    expect(titleCaseKeyword('aws practice for aif-c01 and clf-c02')).toBe(
      'AWS Practice for AIF-C01 and CLF-C02',
    )
  })

  it('lowercases function words in the middle of a title', () => {
    expect(titleCaseKeyword('security and compliance for the cloud')).toBe(
      'Security and Compliance for the Cloud',
    )
  })

  it('capitalizes a function word when it is the first word', () => {
    expect(titleCaseKeyword('for aws and the cloud')).toBe('For AWS and the Cloud')
  })
})

describe('fixKeywordInitialisms', () => {
  it('uppercases official certification codes without title-casing other words', () => {
    expect(fixKeywordInitialisms('aif-c01 and clf-c02 practice questions')).toBe(
      'AIF-C01 and CLF-C02 practice questions',
    )
  })

  it('keeps the spelling of a company name', () => {
    expect(fixKeywordInitialisms('azure cloud concepts')).toBe('Azure cloud concepts')
  })
})

describe('getSampleKeywordTerms', () => {
  it('removes generic exam-prep tokens', () => {
    expect(getSampleKeywordTerms('clf-c02', 1)).toEqual(['cloud', 'concepts'])
  })

  it('removes tokens shorter than three characters', () => {
    expect(getSampleKeywordTerms('aif-c01', 1)).toEqual(['fundamentals'])
  })

  it('preserves first-seen order while removing duplicate tokens', () => {
    expect(getSampleKeywordTerms('aif-c01', 3)).toEqual([
      'foundation',
      'models',
      'applications',
    ])
  })
})

describe('AZ-900 keyword clusters', () => {
  it('uses the three primaries of the keyword map', () => {
    expect(getKeywordCluster('az-900', 1).primary).toBe('azure cloud concepts practice questions')
    expect(getKeywordCluster('az-900', 2).primary).toBe('azure architecture and services practice questions')
    expect(getKeywordCluster('az-900', 3).primary).toBe('azure management and governance practice questions')
  })

  it('keeps the AWS and AIF primaries as they were', () => {
    expect(getKeywordCluster('clf-c02', 1).primary).toBe('cloud concepts practice questions')
    expect(getKeywordCluster('aif-c01', 3).primary).toBe('foundation models practice questions')
  })

  it('strips azure, az and 900 from the topical sample tokens', () => {
    expect(getSampleKeywordTerms('az-900', 1)).toEqual(['cloud', 'concepts'])
    expect(getSampleKeywordTerms('az-900', 2)).toEqual(['architecture', 'services'])
    expect(getSampleKeywordTerms('az-900', 3)).toEqual(['management', 'governance'])
  })
})
