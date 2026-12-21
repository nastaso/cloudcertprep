import { describe, expect, it } from 'vitest'
import { CERTIFICATIONS, HOME_PROVIDER, type Certification } from '../data/certifications'
import { examSections } from './exam-page'

const minimal: Certification = {
  code: 'test-100',
  provider: HOME_PROVIDER,
  name: 'Test Basics',
  shortName: 'TEST-100',
  level: 'foundational',
  examQuestionCount: 10,
  examTimeSeconds: 600,
  passingScore: 700,
  domains: [{ id: 1, name: 'Basics', questionCount: 10, examProportion: 1 }],
  status: 'local',
}

const order = {
  exam: ['domains', 'platform', 'realism', 'samples', 'blog', 'faq', 'others'],
  domain: ['intro', 'objectives', 'source', 'samples', 'ready', 'faq', 'blog', 'others'],
}

describe('exam and domain sections', () => {
  for (const cert of [...Object.values(CERTIFICATIONS), minimal]) {
    it(`${cert.code} keeps the common order and explains every omission`, () => {
      const sections = examSections(cert)
      for (const page of ['exam', 'domain'] as const) {
        expect(sections[page].map(s => s.id)).toEqual(order[page])
        for (const section of sections[page]) {
          if (!section.show) expect(section.why.trim(), section.id).not.toBe('')
        }
      }
    })
  }

  it('shows every AZ-900 section except the blog on both pages', () => {
    for (const sections of Object.values(examSections(CERTIFICATIONS['az-900']))) {
      expect(sections.filter(s => !s.show).map(s => s.id)).toEqual(['blog'])
    }
  })
})
