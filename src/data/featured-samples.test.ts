import { describe, it, expect } from 'vitest'
import { getFeaturedSampleIds } from './featured-samples'
import { CERTIFICATIONS } from './certifications'
import { getExam } from './exams'
import { loadDomainQuestions } from './questions'
import { loadDomainSamples, loadExamSamples } from '../lib/exam-page'

const exams = Object.values(CERTIFICATIONS).filter(c => c.status !== 'coming-soon')

describe('curated domain samples', () => {
  for (const cert of exams) {
    for (const { id } of cert.domains) {
      it(`${cert.code} domain ${id}: five distinct questions the sample card can draw`, async () => {
        const ids = getFeaturedSampleIds(cert.code, id)
        expect(new Set(ids).size).toBe(5)
        // The page shows exactly the picks: none is missing, moved or a type the card cannot draw.
        expect((await loadDomainSamples(cert, id)).map(q => q.id)).toEqual(ids)
        const bank = await loadDomainQuestions(cert.code, id)
        for (const pick of ids) expect(bank.find(q => q.id === pick)?.isMultiAnswer, `${pick} is a "Select N" question`).toBeFalsy()
      })
    }
  }

  it('fills missing picks by topic, so the section is never short', async () => {
    const samples = await loadDomainSamples(CERTIFICATIONS['clf-c02'], 1, ['q013', 'gone'])
    expect(samples).toHaveLength(5)
    expect(samples[0].id).toBe('q013')
    expect(new Set(samples).size).toBe(5)
  })
})

describe('exam page samples', () => {
  it('shows one question when exam.json names none', async () => {
    const [sample, ...rest] = await loadExamSamples(CERTIFICATIONS['clf-c02'])
    expect(rest).toEqual([])
    expect(sample.id).toBe((await loadDomainQuestions('clf-c02', 1))[0].id)
  })

  it('stops the build on a pick that is not in the bank', async () => {
    await expect(loadExamSamples(CERTIFICATIONS['az-900'], { code: 'az-900', samples: { exam: { 1: ['az-q000'] } } }))
      .rejects.toThrow('az-q000')
  })

  it('prints ten AZ-900 samples by weight, none of them on a skill-area page', async () => {
    const samples = await loadExamSamples(CERTIFICATIONS['az-900'])
    expect(samples.map(q => q.domainId)).toEqual([1, 1, 1, 2, 2, 2, 2, 3, 3, 3])
    const area = Object.values(getExam('az-900').samples!.domains!).flat()
    expect(new Set([...samples.map(q => q.id), ...area]).size).toBe(25)
  })
})

describe('AZ-900 bank', () => {
  it('links every explanation to Microsoft documentation', async () => {
    for (const { id } of CERTIFICATIONS['az-900'].domains) {
      for (const q of await loadDomainQuestions('az-900', id)) {
        expect(['https://learn.microsoft.com', 'https://azure.microsoft.com'], q.id).toContain(new URL(q.learnUrl!).origin)
      }
    }
  })
})
